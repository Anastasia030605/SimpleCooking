import { CATALOG_LIMITS, DEFAULT_PAGE_SIZE, PRODUCT_ID_PATTERN, normalizeProductSelection } from '../../domain/catalog';
import type { ApiErrorDetail, CatalogRequest } from '../../domain/catalog';
import type { Product } from '../../domain/recipe';
import { normalizeCategoryName, normalizeIngredientName } from './recipe-filters';
import { parseMaxMinutes } from './catalog-query';

const API_PARAMS = ['q', 'maxMinutes', 'category', 'include', 'exclude', 'mode', 'sort', 'page', 'pageSize'];
const UI_PARAMS = [...API_PARAMS, 'catalogVersion'];

export class CatalogParameterError extends Error {
  constructor(public readonly details: ApiErrorDetail[]) {
    super('Проверьте параметры поиска.');
    this.name = 'CatalogParameterError';
  }
}

/** Строгая граница API; неизвестные ID проверяет сервер, формат — также клиент. */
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
  if (new TextEncoder().encode(params.toString()).length > CATALOG_LIMITS.queryBytes) {
    throw new CatalogParameterError([{ field: 'query', code: 'QUERY_TOO_LONG', message: 'Слишком длинный запрос.' }]);
  }
  return params;
}

export interface CatalogUrlIssue {
  field: string;
  value: string;
  reason: 'unknown-product' | 'ambiguous-product' | 'invalid-product-id' | 'unsupported-version'
    | 'products-required' | 'duplicate-parameter' | 'invalid-parameter';
  candidates?: Product[];
}
export type CatalogUrlResult =
  | { status: 'ready'; request: CatalogRequest; migrated: boolean }
  | { status: 'blocked'; issues: CatalogUrlIssue[] };

function readPage(value: string | null, fallback: number, max: number): number {
  if (!value || !/^\d+$/.test(value)) return fallback;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 && number <= max ? number : fallback;
}

/** Не подключён к локальному экрану: результат ready предназначен только для серверного API. */
export function readCatalogApiUrl(params: URLSearchParams, products?: readonly Product[]): CatalogUrlResult {
  const issues: CatalogUrlIssue[] = [];
  for (const field of UI_PARAMS.filter((key) => key !== 'include' && key !== 'exclude')) {
    if (params.getAll(field).length > 1) issues.push({ field, value: params.getAll(field).join(', '), reason: 'duplicate-parameter' });
  }
  const version = params.get('catalogVersion');
  if (version !== null && version !== '2') issues.push({ field: 'catalogVersion', value: version, reason: 'unsupported-version' });
  if (issues.length) return { status: 'blocked', issues };
  const hasProducts = params.has('include') || params.has('exclude');
  if (hasProducts && products === undefined) {
    return { status: 'blocked', issues: [{ field: 'products', value: '', reason: 'products-required' }] };
  }
  function resolve(field: 'include' | 'exclude'): string[] {
    return params.getAll(field).flatMap((value) => {
      if (!normalizeIngredientName(value)) {
        issues.push({ field, value, reason: 'unknown-product' });
        return [];
      }
      if (version === '2' && !PRODUCT_ID_PATTERN.test(value)) {
        issues.push({ field, value, reason: 'invalid-product-id' });
        return [];
      }
      const candidates = (products ?? []).filter((product) => version === '2'
        ? product.id.toLowerCase() === value.toLowerCase()
        : [product.name, ...product.aliases].some((name) => normalizeIngredientName(name) === normalizeIngredientName(value)));
      const unique = [...new Map(candidates.map((product) => [product.id.toLowerCase(), product])).values()];
      if (unique.length !== 1) {
        issues.push({ field, value, reason: unique.length ? 'ambiguous-product' : 'unknown-product', candidates: unique });
        return [];
      }
      return [unique[0].id.toLowerCase()];
    });
  }
  const include = resolve('include');
  const exclude = resolve('exclude');
  if (issues.length) return { status: 'blocked', issues };
  const minutes = parseMaxMinutes(params.get('maxMinutes') ?? '');
  const sort = params.get('sort');
  try {
    const request = normalizeCatalogRequest({
      q: params.get('q') ?? '', category: params.get('category') ?? '',
      maxMinutes: minutes !== null && minutes <= CATALOG_LIMITS.maxMinutes ? minutes : null,
      include, exclude, mode: params.get('mode') === 'any' ? 'any' : 'all',
      sort: sort === 'newest' || sort === 'fastest' ? sort : 'default',
      page: readPage(params.get('page'), 1, CATALOG_LIMITS.page),
      pageSize: readPage(params.get('pageSize'), DEFAULT_PAGE_SIZE, CATALOG_LIMITS.pageSize),
    });
    return { status: 'ready', request, migrated: hasProducts && version === null };
  } catch (error) {
    if (!(error instanceof CatalogParameterError)) throw error;
    return { status: 'blocked', issues: error.details.map(({ field }) => ({
      field, value: params.get(field) ?? '', reason: 'invalid-parameter',
    })) };
  }
}

/** Сохраняет посторонние параметры адреса, но не отправляет их в API. */
export function writeCatalogApiUrl(request: CatalogRequest, current = new URLSearchParams()): URLSearchParams {
  const encoded = toCatalogApiParams(request);
  const params = new URLSearchParams(current);
  UI_PARAMS.forEach((key) => params.delete(key));
  encoded.forEach((value, key) => {
    if ((key === 'mode' && value === 'all') || (key === 'sort' && value === 'default')
      || (key === 'page' && value === '1') || (key === 'pageSize' && value === String(DEFAULT_PAGE_SIZE))) return;
    params.append(key, value);
  });
  if (encoded.has('include') || encoded.has('exclude')) params.set('catalogVersion', '2');
  return params;
}

export function updateCatalogRequest(current: CatalogRequest, patch: Partial<CatalogRequest>): CatalogRequest {
  const resetPage = Object.keys(patch).some((key) => key !== 'page'
    && JSON.stringify(current[key as keyof CatalogRequest]) !== JSON.stringify(patch[key as keyof CatalogRequest]));
  return normalizeCatalogRequest({ ...current, ...patch, ...(resetPage ? { page: 1 } : {}) });
}
