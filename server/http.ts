import { serveClient } from './static';
import type { ApplicationHandler } from './application';
import { createServer } from 'node:http';
import type { ServerResponse } from 'node:http';
import { CATALOG_LIMITS } from '../src/domain/catalog';
import type { ApiErrorResponse } from '../src/domain/catalog';
import { CatalogParameterError } from '../src/domain/catalog-query';
import { CatalogUnavailableError } from './catalog/repository';
import type { CatalogRepository } from './catalog/repository';
import { CatalogHttpError, listProducts, searchCatalog } from './catalog/service';

interface ServerOptions {
  repository: CatalogRepository;
  clientDirectory?: string;
  application?: ApplicationHandler;
  /** Только безопасные метаданные; исходное исключение БД может содержать секреты. */
  onInternalError?: (event: { code: 'INTERNAL_ERROR'; path: string }) => void;
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  if (response.destroyed || response.writableEnded) return;
  const json = JSON.stringify(body);
  response.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(json),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(json);
}

function errorResponse(error: unknown): { status: number; body: ApiErrorResponse } {
  if (error instanceof CatalogParameterError) {
    const tooLong = error.details.some(({ code }) => code === 'QUERY_TOO_LONG');
    return { status: tooLong ? 414 : 400, body: { error: {
      code: tooLong ? 'QUERY_TOO_LONG' : 'INVALID_QUERY', message: error.message, details: error.details,
    } } };
  }
  if (error instanceof CatalogHttpError) return { status: error.status, body: { error: {
    code: error.code, message: error.message, details: error.details,
  } } };
  if (error instanceof CatalogUnavailableError) return { status: 503, body: { error: {
    code: 'SERVICE_UNAVAILABLE', message: 'Источник рецептов пока недоступен. Попробуйте позже.', details: [],
  } } };
  return { status: 500, body: { error: {
    code: 'INTERNAL_ERROR', message: 'Не удалось загрузить данные. Попробуйте ещё раз.', details: [],
  } } };
}

/** Самостоятельный HTTP-сервер или основа для подключения обработчиков к общему серверу. */
export function createCatalogServer({ repository, application, clientDirectory, onInternalError }: ServerOptions) {
  return createServer({ maxHeaderSize: 32 * 1024, requestTimeout: 15_000, headersTimeout: 10_000 }, async (request, response) => {
    const controller = new AbortController();
    const abort = () => { if (!response.writableFinished) controller.abort(); };
    request.once('aborted', abort);
    response.once('close', abort);
    let path = '';
    try {
      const target = request.url ?? '/';
      const queryIndex = target.indexOf('?');
      if (queryIndex !== -1 && Buffer.byteLength(target.slice(queryIndex + 1), 'utf8') > CATALOG_LIMITS.queryBytes) {
        throw new CatalogHttpError(414, 'QUERY_TOO_LONG', 'Слишком длинный запрос.');
      }
      // Фиксированный origin: Host и Forwarded не используются для маршрутизации.
      const url = new URL(target, 'http://localhost');
      path = url.pathname;
      if (clientDirectory && await serveClient(request, response, path, clientDirectory)) return;
      if (application && await application(request, response, url)) return;
      if (path !== '/api/recipes' && path !== '/api/products') {
        throw new CatalogHttpError(404, 'NOT_FOUND', 'Эндпоинт не найден.');
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        response.setHeader('Allow', 'GET, HEAD');
        throw new CatalogHttpError(405, 'METHOD_NOT_ALLOWED', 'Для чтения каталога используйте GET.');
      }
      const context = { signal: controller.signal };
      const body = path === '/api/recipes'
        ? await searchCatalog(repository, url.searchParams, context)
        : await listProducts(repository, url.searchParams, context);
      if (!controller.signal.aborted) sendJson(response, 200, body);
    } catch (error) {
      if (controller.signal.aborted) return;
      const result = errorResponse(error);
      if (result.status === 500) {
        try { onInternalError?.({ code: 'INTERNAL_ERROR', path }); } catch { /* Ошибка логирования не ломает HTTP-ответ. */ }
      }
      if (result.status === 503) response.setHeader('Retry-After', '5');
      sendJson(response, result.status, result.body);
    } finally {
      request.removeListener('aborted', abort);
      response.removeListener('close', abort);
    }
  });
}
