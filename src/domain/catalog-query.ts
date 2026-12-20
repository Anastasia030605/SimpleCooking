import { CATALOG_LIMITS, DEFAULT_PAGE_SIZE, PRODUCT_ID_PATTERN, normalizeCategoryName, normalizeProductSelection } from './catalog';
import type { ApiErrorDetail, CatalogRequest } from './catalog';

/** Общий транспортный контракт. Не зависит от React, localStorage или слоя страниц. */
export const CATALOG_API_PARAMS = ['q', 'maxMinutes', 'category', 'include', 'exclude', 'mode', 'sort', 'page', 'pageSize'] as const;

export class CatalogParameterError extends Error {
  constructor(public readonly details: ApiErrorDetail[]) {
    super('Проверьте параметры поиска.');
    this.name = 'CatalogParameterError';
  }
}

/** Строгая граница API; существование ID проверяет обработчик с доступом к общей БД. */
export function normalizeCatalogRequest(request: CatalogRequest): CatalogRequest {
  const details: ApiErrorDetail[] = [];
  const invalid = (field: string, message: string) => details.push({ field, code: 'INVALID_VALUE', message });
  const q = request.q.trim();
  const category = normalizeCategoryName(request.category);
  if ([...q].length > CATALOG_LIMITS.q) invalid('q', 'Название слишком длинное.');
  if ([...category].length > CATALOG_LIMITS.category) invalid('category', 'Категория слишком длинная.');
  for (const [field, value, max] of [
    ['page', request.page, CATALOG_LIMITS.page], ['pageSize', request.pageSize, CATALOG_LIMITS.pageSize],
    ['maxMinutes', request.maxMinutes, CATALOG_LIMITS.maxMinutes],
  ] as const) {
    if (field === 'maxMinutes' && value === null) continue;
    if (value === null || !Number.isSafeInteger(value) || value < 1 || value > max) {
      invalid(field, `Укажите целое число от 1 до ${max}.`);
    }
  }
  if (request.mode !== 'all' && request.mode !== 'any') invalid('mode', 'Неизвестный режим продуктов.');
  if (!['default', 'fastest', 'newest'].includes(request.sort)) invalid('sort', 'Неизвестная сортировка.');
  for (const field of ['include', 'exclude'] as const) {
    if (request[field].length > CATALOG_LIMITS.products) invalid(field, 'Выбрано слишком много продуктов.');
    for (const value of request[field]) {
      if (!PRODUCT_ID_PATTERN.test(value)) invalid(field, 'Ожидается UUID продукта, не название.');
    }
  }
  if (details.length) throw new CatalogParameterError(details);
  return { ...request, q, category, ...normalizeProductSelection(
    request.include.map((id) => id.toLowerCase()), request.exclude.map((id) => id.toLowerCase()),
  ) };
}

function checkQuerySize(params: URLSearchParams): void {
  if (new TextEncoder().encode(params.toString()).length > CATALOG_LIMITS.queryBytes) {
    throw new CatalogParameterError([{ field: 'query', code: 'QUERY_TOO_LONG', message: 'Слишком длинный запрос.' }]);
  }
}

/** API query string → типизированный запрос. Старые названия разрешаются только UI-адаптером. */
export function readCatalogApiParams(params: URLSearchParams): CatalogRequest {
  checkQuerySize(params);
  const details: ApiErrorDetail[] = [];
  const allowed: ReadonlySet<string> = new Set(CATALOG_API_PARAMS);
  for (const field of new Set(params.keys())) {
    if (!allowed.has(field)) {
      details.push({ field, code: 'UNKNOWN_PARAMETER', message: 'Неизвестный параметр API.' });
    } else if (field !== 'include' && field !== 'exclude' && params.getAll(field).length > 1) {
      details.push({ field, code: 'DUPLICATE_PARAMETER', message: 'Параметр допускается только один раз.' });
    }
  }
  function number(field: string, fallback: number | null): number | null {
    const value = params.get(field);
    if (value === null) return fallback;
    if (!/^\d+$/.test(value)) {
      details.push({ field, code: 'INVALID_NUMBER', message: 'Укажите положительное целое число десятичными цифрами.' });
      return fallback;
    }
    return Number(value);
  }
  const maxMinutes = number('maxMinutes', null);
  const page = number('page', 1)!;
  const pageSize = number('pageSize', DEFAULT_PAGE_SIZE)!;
  const mode = params.get('mode') ?? 'all';
  const sort = params.get('sort') ?? 'default';
  if (mode !== 'all' && mode !== 'any') details.push({ field: 'mode', code: 'INVALID_VALUE', message: 'Неизвестный режим продуктов.' });
  if (sort !== 'default' && sort !== 'fastest' && sort !== 'newest') {
    details.push({ field: 'sort', code: 'INVALID_VALUE', message: 'Неизвестная сортировка.' });
  }
  if (details.length) throw new CatalogParameterError(details);
  return normalizeCatalogRequest({
    q: params.get('q') ?? '', category: params.get('category') ?? '', maxMinutes, page, pageSize,
    include: params.getAll('include'), exclude: params.getAll('exclude'),
    mode: mode === 'any' ? 'any' : 'all', sort: sort === 'fastest' || sort === 'newest' ? sort : 'default',
  });
}

/** Типизированный запрос → API query string, без UI-маркера версии и посторонних параметров. */
export function toCatalogApiParams(input: CatalogRequest): URLSearchParams {
  const request = normalizeCatalogRequest(input);
  const params = new URLSearchParams();
  if (request.q) params.set('q', request.q);
  if (request.maxMinutes !== null) params.set('maxMinutes', String(request.maxMinutes));
  if (request.category) params.set('category', request.category);
  request.include.forEach((id) => params.append('include', id));
  request.exclude.forEach((id) => params.append('exclude', id));
  params.set('mode', request.mode);
  params.set('sort', request.sort);
  params.set('page', String(request.page));
  params.set('pageSize', String(request.pageSize));
  checkQuerySize(params);
  return params;
}
