import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { afterEach, expect, it } from 'vitest';
import { serveClient } from './static';

const cleanups: (() => Promise<void>)[] = [];
afterEach(async () => { for (const close of cleanups.reverse()) await close(); cleanups.length = 0; });

it('serves same-origin assets and deep links, keeping API and filesystem boundaries', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'simplecooking-static-'));
  cleanups.push(() => rm(directory, { recursive: true, force: true }));
  const client = join(directory, 'dist');
  await mkdir(client);
  await writeFile(join(client, 'index.html'), '<html lang="ru"><main>SimpleCooking</main></html>');
  await writeFile(join(client, 'app.js'), 'window.ready = true;');
  await writeFile(join(directory, 'private.txt'), 'private fixture');
  await symlink(join(directory, 'private.txt'), join(client, 'outside.txt'));
  const server = createServer(async (req, res) => {
    if (await serveClient(req, res, new URL(req.url!, 'http://localhost').pathname, client)) return;
    res.writeHead(404); res.end();
  });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  cleanups.push(() => new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve())));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP address');
  const origin = `http://127.0.0.1:${address.port}`;
  const page = await fetch(`${origin}/recipes/some-id?catalog=q%3Dsalad`);
  expect(page.status).toBe(200);
  expect(page.headers.get('content-type')).toContain('text/html');
  expect(page.headers.get('cache-control')).toBe('no-store');
  expect(await page.text()).toContain('SimpleCooking');
  const script = await fetch(`${origin}/app.js`);
  expect(script.headers.get('content-type')).toContain('javascript');
  expect(await script.text()).toContain('window.ready');
  const head = await fetch(`${origin}/profile`, { method: 'HEAD' });
  expect(head.status).toBe(200);
  expect(await head.text()).toBe('');
  for (const path of ['/api/unknown', '/missing.js', '/outside.txt', '/%2e%2e%2fprivate.txt']) {
    const response = await fetch(`${origin}${path}`);
    expect(response.status).toBe(404);
    expect(await response.text()).not.toContain('private fixture');
  }
  expect((await fetch(`${origin}/recipes`, { method: 'POST' })).status).toBe(404);
});
