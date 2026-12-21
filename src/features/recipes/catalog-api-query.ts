import { CATALOG_LIMITS, DEFAULT_PAGE_SIZE, PRODUCT_ID_PATTERN } from '../../domain/catalog';
import type { CatalogRequest } from '../../domain/catalog';
import type { Product } from '../../domain/recipe';
import { CATALOG_API_PARAMS, CatalogParameterError, normalizeCatalogRequest, toCatalogApiParams } from '../../domain/catalog-query';
import { normalizeIngredientName } from './recipe-filters';
import { parseMaxMinutes } from './catalog-query';
export { CatalogParameterError, normalizeCatalogRequest, toCatalogApiParams } from '../../domain/catalog-query';

const UI_PARAMS = [...CATALOG_API_PARAMS, 'catalogVersion'];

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

/** Результат ready предназначен для ServerCatalogPage, не локального фильтра названий. */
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
  // Во время ввода сохраняем пробелы, иначе невозможно набрать второе слово.
  // В API q по-прежнему отправляется с обрезанными краями.
  if (request.q) params.set('q', request.q);
  return params;
}

export function updateCatalogRequest(current: CatalogRequest, patch: Partial<CatalogRequest>): CatalogRequest {
  const resetPage = Object.keys(patch).some((key) => key !== 'page'
    && JSON.stringify(current[key as keyof CatalogRequest]) !== JSON.stringify(patch[key as keyof CatalogRequest]));
  return normalizeCatalogRequest({ ...current, ...patch, ...(resetPage ? { page: 1 } : {}) });
}
