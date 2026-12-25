import type { IncomingMessage, ServerResponse } from 'node:http';
import { CatalogHttpError } from './catalog/service';

export function json(response: ServerResponse, status: number, body?: unknown): void {
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  if (status === 204) { response.writeHead(status); response.end(); return; }
  const serialized = JSON.stringify(body);
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(serialized) });
  response.end(serialized);
}

export async function readJson(request: IncomingMessage, limit = 256 * 1024): Promise<unknown> {
  const chunks = await new Promise<Buffer[]>((resolve, reject) => {
    const received: Buffer[] = [];
    let length = 0;
    function cleanup() {
      request.off('data', data); request.off('end', end); request.off('error', failed); request.off('aborted', failed);
    }
    function failed() { cleanup(); reject(new CatalogHttpError(400, 'INVALID_BODY', 'Не удалось прочитать запрос.')); }
    function data(chunk: Buffer) {
      length += chunk.length;
      if (length > limit) {
        cleanup(); request.once('error', () => {}); request.resume();
        reject(new CatalogHttpError(413, 'PAYLOAD_TOO_LARGE', 'Запрос слишком большой.')); return;
      }
      received.push(chunk);
    }
    function end() { cleanup(); resolve(received); }
    request.on('data', data); request.once('end', end); request.once('error', failed); request.once('aborted', failed);
  });
  try { return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}; }
  catch { throw new CatalogHttpError(400, 'INVALID_JSON', 'Некорректный JSON.'); }
}

export function checkMutation(request: IncomingMessage, origin: string): void {
  if (request.headers.origin && request.headers.origin !== origin) {
    throw new CatalogHttpError(403, 'ORIGIN_FORBIDDEN', 'Запрос с другого сайта запрещён.');
  }
  if (request.headers['sec-fetch-site'] === 'cross-site') {
    throw new CatalogHttpError(403, 'ORIGIN_FORBIDDEN', 'Запрос с другого сайта запрещён.');
  }
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new CatalogHttpError(415, 'JSON_REQUIRED', 'Используйте application/json.');
  }
}

export function method(request: IncomingMessage, response: ServerResponse, allowed: readonly string[]): void {
  if (!allowed.includes(request.method ?? '')) {
    response.setHeader('Allow', allowed.join(', '));
    throw new CatalogHttpError(405, 'METHOD_NOT_ALLOWED', 'Метод не поддерживается.');
  }
}

export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new CatalogHttpError(400, 'INVALID_DATA', 'Проверьте заполненные поля.');
  }
  return value as Record<string, unknown>;
}
