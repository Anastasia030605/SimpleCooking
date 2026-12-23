import { readFile, realpath } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg', '.ico': 'image/x-icon', '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

/** Serves the built client on the API origin; deep links fall back to index.html. */
export async function serveClient(request: IncomingMessage, response: ServerResponse,
  pathname: string, directory: string): Promise<boolean> {
  if (!['GET', 'HEAD'].includes(request.method ?? '') || pathname === '/api' || pathname.startsWith('/api/')) return false;
  let decoded: string;
  try { decoded = decodeURIComponent(pathname); } catch { return false; }
  if (decoded.includes('\0') || decoded.includes('\\') || decoded.split('/').includes('..')) return false;
  let root: string;
  try { root = await realpath(directory); } catch { return false; }
  const candidate = resolve(root, `.${decoded}`);
  if (candidate !== root && !candidate.startsWith(root + sep)) return false;
  async function load(path: string) {
    const actual = await realpath(path);
    if (!actual.startsWith(root + sep)) throw new Error('Outside client directory');
    return { body: await readFile(actual), extension: extname(actual) };
  }
  let file: Awaited<ReturnType<typeof load>>;
  try { file = await load(candidate); }
  catch {
    if (extname(decoded)) return false;
    try { file = await load(resolve(root, 'index.html')); } catch { return false; }
  }
  response.writeHead(200, {
    'Content-Type': types[file.extension] ?? 'application/octet-stream',
    'Content-Length': file.body.length,
    'Cache-Control': file.extension === '.html' ? 'no-store' : 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  response.end(request.method === 'HEAD' ? undefined : file.body);
  return true;
}
