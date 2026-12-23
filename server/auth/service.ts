import { randomBytes, randomUUID, createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { hash, verify } from '@node-rs/argon2';
import type { Pool, PoolClient } from 'pg';
import type { User } from '../../src/domain/recipe';
import { CatalogHttpError } from '../catalog/service';
import { CatalogUnavailableError } from '../catalog/repository';
import { object } from '../http-body';

const sessionSeconds = 7 * 24 * 60 * 60;
const passwordOptions = { algorithm: 2 /* Argon2id; numeric enum avoids ambient const enum with isolatedModules */, memoryCost: 19456, timeCost: 2, parallelism: 1, outputLen: 32 };
let dummyHash: Promise<string> | undefined;
const authFailure = (status: number) => new CatalogHttpError(status, 'AUTH_FAILED', 'Не удалось выполнить вход или регистрацию. Проверьте данные.');
export const digestToken = (token: string) => createHash('sha256').update(token).digest('hex');

export function createAuth(pool: Pool | undefined, secure: boolean) {
  const cookieName = secure ? '__Host-sc_session' : 'sc_session';
  function token(request: IncomingMessage): string | undefined {
    const value = request.headers.cookie?.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${cookieName}=`))?.slice(cookieName.length + 1);
    return value && /^[a-f0-9]{64}$/.test(value) ? value : undefined;
  }
  function cookie(response: ServerResponse, value: string, seconds: number): void {
    response.setHeader('Set-Cookie', `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure ? '; Secure' : ''}`);
  }
  async function database<T>(fn: (client: PoolClient) => Promise<T>): Promise<T> {
    if (!pool) throw new CatalogUnavailableError();
    let client: PoolClient | undefined;
    try { client = await pool.connect(); return await fn(client); }
    catch (error) {
      if (error instanceof CatalogHttpError) throw error;
      throw new CatalogUnavailableError();
    } finally { client?.release(); }
  }
  async function issue(client: PoolClient, user: User, request: IncomingMessage) {
    const value = randomBytes(32).toString('hex');
    const previous = token(request);
    if (previous) await client.query('DELETE FROM sessions WHERE token_hash = $1', [digestToken(previous)]);
    await client.query('DELETE FROM sessions WHERE expires_at <= now()');
    await client.query('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES ($1,$2,now() + $3 * interval \'1 second\')',
      [digestToken(value), user.id, sessionSeconds]);
    return value;
  }
  const current = async (request: IncomingMessage): Promise<User | null> => {
    const value = token(request);
    if (!value) return null;
    return database(async (client) => {
      const result = await client.query(`SELECT u.id,u.name FROM sessions s JOIN users u ON u.id=s.user_id
        WHERE s.token_hash=$1 AND s.expires_at > now()`, [digestToken(value)]);
      return result.rows[0] ?? null;
    });
  };
  function credentials(body: unknown, register: boolean) {
    const data = object(body);
    const email = typeof data.email === 'string' ? data.email.trim().toLowerCase() : '';
    const password = typeof data.password === 'string' ? data.password : '';
    const name = typeof data.name === 'string' ? data.name.trim() : '';
    if ([email, password, name].some((value) => value.includes('\0')) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length < 12 || password.length > 128
      || (register && (!name || name.length > 100))) throw authFailure(register ? 400 : 401);
    return { email, password, name };
  }
  return {
    current,
    async requireUser(request: IncomingMessage) {
      const user = await current(request);
      if (!user) throw new CatalogHttpError(401, 'AUTH_REQUIRED', 'Войдите в учётную запись.');
      return user;
    },
    async register(request: IncomingMessage, response: ServerResponse, body: unknown) {
      const { name, email, password } = credentials(body, true);
      const passwordHash = await hash(password, passwordOptions);
      const result = await database(async (client) => {
        await client.query('BEGIN');
        try {
          const user = { id: randomUUID(), name };
          const inserted = await client.query(`INSERT INTO users(id,name,email,password_hash) VALUES ($1,$2,$3,$4)
            ON CONFLICT DO NOTHING RETURNING id`, [user.id, name, email, passwordHash]);
          if (!inserted.rowCount) throw authFailure(400);
          const value = await issue(client, user, request);
          await client.query('COMMIT');
          return { user, value };
        } catch (error) { await client.query('ROLLBACK'); throw error; }
      });
      cookie(response, result.value, sessionSeconds);
      return result.user;
    },
    async login(request: IncomingMessage, response: ServerResponse, body: unknown) {
      const { email, password } = credentials(body, false);
      const result = await database(async (client) => {
        const found = await client.query('SELECT id,name,password_hash FROM users WHERE email=$1', [email]);
        const row = found.rows[0];
        dummyHash ??= hash('invalid-account-placeholder-password', passwordOptions);
        const valid = await verify(row?.password_hash ?? await dummyHash, password).catch(() => false);
        if (!row || !valid) throw authFailure(401);
        const user = { id: row.id as string, name: row.name as string };
        await client.query('BEGIN');
        try {
          const value = await issue(client, user, request);
          await client.query('COMMIT');
          return { user, value };
        } catch (error) { await client.query('ROLLBACK'); throw error; }
      });
      cookie(response, result.value, sessionSeconds);
      return result.user;
    },
    async logout(request: IncomingMessage, response: ServerResponse) {
      const value = token(request);
      if (value) await database(async (client) => { await client.query('DELETE FROM sessions WHERE token_hash=$1', [digestToken(value)]); });
      cookie(response, '', 0);
    },
  };
}
