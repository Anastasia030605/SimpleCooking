import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { databaseConfig } from './pool';
import { migrate } from './migrate';

/** Each harness gets its own schema, only inside an explicitly named test database. */
export async function createTestDatabase() {
  const connectionString = process.env.TEST_DATABASE_URL;
  if (!connectionString) throw new Error('TEST_DATABASE_URL is required for database tests.');
  let url: URL;
  try { url = new URL(connectionString); } catch { throw new Error('Invalid TEST_DATABASE_URL.'); }
  if (!decodeURIComponent(url.pathname).endsWith('_test')) throw new Error('Test database name must end in _test.');
  if (connectionString === process.env.DATABASE_URL) throw new Error('Test and application databases must differ.');
  const config = databaseConfig({ DATABASE_URL: connectionString, DATABASE_SSL: process.env.TEST_DATABASE_SSL });
  const admin = new pg.Pool({ ...config, max: 1 });
  const schema = `test_${randomUUID().replaceAll('-', '')}`;
  // Schema is generated internally using a fixed prefix and hex, never user input.
  await admin.query(`CREATE SCHEMA "${schema}"`);
  const pool = new pg.Pool({ ...config, options: `-c search_path=${schema}`, max: 4 });
  pool.on('error', () => {});
  async function close() {
    await pool.end();
    try { await admin.query(`DROP SCHEMA "${schema}" CASCADE`); } finally { await admin.end(); }
  }
  try { await migrate(pool); } catch (error) { await close(); throw error; }
  return { pool, close };
}
