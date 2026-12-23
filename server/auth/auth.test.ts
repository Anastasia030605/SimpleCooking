import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDatabase } from '../db/testing';
import { createProductionCatalogRepository } from '../catalog/production-repository';
import { createApplication } from '../application';
import { listenForTest } from '../testing/http-server';

const credentials = { name: 'Повар', email: 'chef@example.test', password: 'a-strong-password-123' };

describe('accounts and PostgreSQL sessions', () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let app: Awaited<ReturnType<typeof listenForTest>>;
  beforeEach(async () => {
    db = await createTestDatabase();
    app = await listenForTest({ repository: createProductionCatalogRepository(db.pool),
      application: createApplication(db.pool, { origin: 'https://cooking.example', secureCookies: true }) });
  });
  afterEach(async () => { await app?.close(); await db?.close(); });
  const post = (path: string, body: unknown, cookie?: string, origin = 'https://cooking.example') => fetch(`${app.url}/api/auth/${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body),
  });
  const me = (cookie?: string) => fetch(`${app.url}/api/auth/me`, { headers: cookie ? { Cookie: cookie } : {} });
  const cookieOf = (response: Response) => response.headers.get('set-cookie')!.split(';')[0];

  it('registers, persists a session across requests and logs out', async () => {
    expect(await (await me()).json()).toEqual({ user: null });
    const registered = await post('register', credentials);
    expect(registered.status).toBe(201);
    expect(registered.headers.get('set-cookie')).toContain('HttpOnly');
    expect(registered.headers.get('set-cookie')).toContain('SameSite=Lax');
    expect(registered.headers.get('set-cookie')).toContain('Secure');
    expect(registered.headers.get('set-cookie')).toContain('__Host-sc_session=');
    const { user } = await registered.json();
    expect(user).toEqual({ id: expect.any(String), name: credentials.name });
    const cookie = cookieOf(registered);
    expect(await (await me(cookie)).json()).toEqual({ user });
    const stored = await db.pool.query('SELECT password_hash FROM users');
    expect(stored.rows[0].password_hash).toMatch(/^\$argon2id\$/);
    const session = await db.pool.query('SELECT token_hash FROM sessions');
    expect(session.rows[0].token_hash).not.toEqual(cookie.split('=')[1]);
    const logout = await post('logout', {}, cookie);
    expect(logout.status).toBe(204);
    expect(logout.headers.get('set-cookie')).toContain('Max-Age=0');
    expect(await (await me(cookie)).json()).toEqual({ user: null });
  });

  it('logs in on another browser, rotates sessions and normalizes email', async () => {
    const registration = await post('register', credentials);
    const old = cookieOf(registration);
    const login = await post('login', { email: ' CHEF@EXAMPLE.TEST ', password: credentials.password }, old);
    expect(login.status).toBe(200);
    const fresh = cookieOf(login);
    expect(fresh).not.toBe(old);
    expect(await (await me(old)).json()).toEqual({ user: null });
    expect((await (await me(fresh)).json()).user.name).toBe(credentials.name);
    const another = await post('login', credentials);
    expect((await (await me(cookieOf(another))).json()).user.name).toBe(credentials.name);
  });

  it('uses the same login error for unknown email and wrong password; duplicate registration is generic', async () => {
    await post('register', credentials);
    const wrong = await post('login', { ...credentials, password: 'incorrect-password-123' });
    const missing = await post('login', { ...credentials, email: 'missing@example.test' });
    expect(wrong.status).toBe(401); expect(missing.status).toBe(401);
    expect(await wrong.json()).toEqual(await missing.json());
    const duplicate = await post('register', credentials);
    expect(duplicate.status).toBe(400);
    expect(await duplicate.text()).not.toContain('email');
  });

  it('rejects invalid credentials, cross-origin and non-JSON mutations', async () => {
    expect((await post('register', { ...credentials, password: 'short' })).status).toBe(400);
    expect((await post('register', { ...credentials, name: 'bad\0name' })).status).toBe(400);
    expect((await post('register', credentials, undefined, 'https://foreign.example')).status).toBe(403);
    expect((await fetch(`${app.url}/api/auth/register`, { method: 'POST', body: 'x=y' })).status).toBe(415);
    const malformed = await fetch(`${app.url}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
    expect(malformed.status).toBe(400);
  });

  it('expires sessions and rejects malformed cookies without a database read', async () => {
    const registration = await post('register', credentials);
    const cookie = cookieOf(registration);
    await db.pool.query("UPDATE sessions SET expires_at=now()-interval '1 second'");
    expect(await (await me(cookie)).json()).toEqual({ user: null });
    expect(await (await me('__Host-sc_session=malformed')).json()).toEqual({ user: null });
  });

  it('returns a safe 503 when session storage fails', async () => {
    const registration = await post('register', credentials);
    await db.pool.query('DROP TABLE sessions');
    const response = await me(cookieOf(registration));
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('sessions');
  });

  it('only accepts real client IP from an explicitly trusted loopback proxy', async () => {
    const proxyApp = await listenForTest({ repository: createProductionCatalogRepository(db.pool),
      application: createApplication(db.pool, { origin: 'https://cooking.example', trustedProxyLoopback: true }) });
    const attempt = (base: string, address: string) => fetch(`${base}/api/auth/login`, { method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Real-IP': address }, body: JSON.stringify({email:'invalid',password:'short'}) });
    try {
      let last: Response | undefined;
      for (let i=0; i<31; i++) last = await attempt(proxyApp.url, '198.51.100.10');
      expect(last!.status).toBe(429);
      expect((await attempt(proxyApp.url, '198.51.100.11')).status).toBe(401);
      for (let i=0; i<31; i++) last = await attempt(app.url, `198.51.100.${i+1}`);
      expect(last!.status).toBe(429);
    } finally { await proxyApp.close(); }
  });

  it('limits repeated credential attempts', async () => {
    let last: Response | undefined;
    for (let i=0; i<31; i++) last = await post('login', {email:'invalid',password:'short'});
    expect(last!.status).toBe(429);
  });
});
