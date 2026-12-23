import pg from 'pg';
import type { PoolConfig } from 'pg';

export type DatabasePool = pg.Pool;
export type DatabaseEnvironment = Record<string, string | undefined>;

/** Never include a connection URL or driver error in a public error/log. */
export function databaseConfig(environment: DatabaseEnvironment = process.env): PoolConfig {
  const value = environment.DATABASE_URL;
  if (!value) throw new Error('DATABASE_URL is required.');
  let url: URL;
  try { url = new URL(value); } catch { throw new Error('Invalid database configuration.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || url.pathname === '/') {
    throw new Error('Invalid database configuration.');
  }
  // URL SSL options could silently override certificate verification in node-postgres.
  for (const key of url.searchParams.keys()) {
    if (key.startsWith('ssl')) throw new Error('Configure TLS using DATABASE_SSL, not URL parameters.');
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  const mode = environment.DATABASE_SSL ?? (local ? 'disable' : 'verify-full');
  if (mode !== 'disable' && mode !== 'verify-full') throw new Error('Invalid DATABASE_SSL.');
  return {
    connectionString: value,
    ssl: mode === 'verify-full' ? { rejectUnauthorized: true } : false,
    max: 10,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    statement_timeout: 10000,
    query_timeout: 15000,
  };
}

export function createDatabasePool(environment: DatabaseEnvironment = process.env): DatabasePool {
  const pool = new pg.Pool(databaseConfig(environment));
  // Idle connection errors must not terminate the process or log credentials.
  pool.on('error', () => {});
  return pool;
}
