import { createDatabasePool } from './pool';
import { seedProducts } from './products';

let pool;
try {
  pool = createDatabasePool();
  await seedProducts(pool);
  console.info('Product reference data initialized.');
} catch {
  console.error('Product initialization failed. Check connection and run database migrations first.');
  process.exitCode = 1;
} finally { await pool?.end(); }
