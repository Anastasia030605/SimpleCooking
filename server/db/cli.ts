import { createDatabasePool } from './pool';
import { migrate } from './migrate';

let pool;
try {
  pool = createDatabasePool();
  await migrate(pool);
  console.info('Database migrations applied.');
} catch {
  console.error('Database migration failed. Check connection settings and migration state.');
  process.exitCode = 1;
} finally { await pool?.end(); }
