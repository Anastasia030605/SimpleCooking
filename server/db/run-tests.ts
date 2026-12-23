import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import EmbeddedPostgres from 'embedded-postgres';

const args = process.argv.slice(2);
const browser = args[0] === '--browser';
if (browser) args.shift();
async function test(environment: NodeJS.ProcessEnv) {
  const child = spawn(process.execPath, browser ? ['node_modules/@playwright/test/cli.js', 'test', ...args] : ['node_modules/vitest/vitest.mjs', 'run', ...args], { stdio: 'inherit', env: environment });
  const interrupt = () => child.kill('SIGTERM');
  process.once('SIGINT', interrupt);
  process.once('SIGTERM', interrupt);
  try {
    return await new Promise<number>((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code) => resolve(code ?? 1));
    });
  } finally { process.off('SIGINT', interrupt); process.off('SIGTERM', interrupt); }
}

if (process.env.TEST_DATABASE_URL) {
  process.exitCode = await test(process.env);
} else {
  const listener = createServer();
  await new Promise<void>((resolve, reject) => { listener.once('error', reject); listener.listen(0, '127.0.0.1', resolve); });
  const address = listener.address();
  if (!address || typeof address === 'string') throw new Error('Cannot allocate database port.');
  const port = address.port;
  await new Promise<void>((resolve, reject) => listener.close((error) => error ? reject(error) : resolve()));
  const directory = await mkdtemp(join(tmpdir(), 'simplecooking-pg-'));
  const password = randomBytes(24).toString('hex');
  const database = new EmbeddedPostgres({
    databaseDir: directory, port, user: 'test_user', password,
    persistent: false, authMethod: 'scram-sha-256',
    initdbFlags: ['--locale-provider=builtin', '--builtin-locale=C.UTF-8', '--encoding=UTF8'],
    postgresFlags: ['-h', '127.0.0.1'], onLog: () => {}, onError: () => {},
  });
  let started = false;
  try {
    await database.initialise();
    await database.start();
    started = true;
    await database.createDatabase('simplecooking_test');
    console.info('Testing against isolated PostgreSQL 17 (temporary database).');
    process.exitCode = await test({ ...process.env,
      TEST_DATABASE_URL: `postgresql://test_user:${password}@127.0.0.1:${port}/simplecooking_test`, TEST_DATABASE_SSL: 'disable' });
  } catch {
    console.error('Isolated PostgreSQL tests failed to start. Install platform binaries or set TEST_DATABASE_URL.');
    process.exitCode = 1;
  } finally {
    if (started) await database.stop();
    await rm(directory, { recursive: true, force: true });
  }
}
