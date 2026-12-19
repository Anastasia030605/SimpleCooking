import { CATALOG_LIMITS, PRODUCT_ID_PATTERN } from '../domain/catalog';
import type { ApiErrorDetail, CatalogRequest, CatalogResponse, ProductsResponse, RecipeCardDto } from '../domain/catalog';
import { normalizeCatalogRequest, toCatalogApiParams } from '../features/recipes/catalog-api-query';

export class CatalogApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number | null = null,
    public readonly details: ApiErrorDetail[] = [],
  ) {
    super(message);
    this.name = 'CatalogApiError';
  }
}

function object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function text(value: unknown): value is string { return typeof value === 'string' && value.trim().length > 0; }
function integer(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min;
}
function uniqueIds(items: { id: string }[]): boolean { return new Set(items.map(({ id }) => id)).size === items.length; }
function isCard(value: unknown): value is RecipeCardDto {
  return object(value) && text(value.id) && text(value.title) && text(value.category)
    && integer(value.prepTimeMinutes, 0) && integer(value.cookTimeMinutes, 0)
    && integer(value.prepTimeMinutes + value.cookTimeMinutes, 1)
    && integer(value.baseServings, 1) && text(value.createdAt) && Number.isFinite(Date.parse(value.createdAt))
    && (value.description === undefined || typeof value.description === 'string')
    && (value.image === undefined || (object(value.image) && text(value.image.url) && text(value.image.alt)));
}
function isCatalog(value: unknown): value is CatalogResponse {
  if (!object(value) || !Array.isArray(value.items) || !value.items.every(isCard) || !uniqueIds(value.items)
    || !integer(value.total, 0) || !integer(value.page, 1) || value.page > CATALOG_LIMITS.page
    || !integer(value.pageSize, 1) || value.pageSize > CATALOG_LIMITS.pageSize
    || !object(value.meta) || !Array.isArray(value.meta.categories)) return false;
  const expectedItems = Math.min(value.pageSize, Math.max(0, value.total - (value.page - 1) * value.pageSize));
  return value.items.length === expectedItems
    && value.meta.categories.every((category) => object(category) && text(category.value) && text(category.label))
    && new Set(value.meta.categories.map((category) => category.value)).size === value.meta.categories.length;
}
function isProducts(value: unknown): value is ProductsResponse {
  if (!object(value) || !Array.isArray(value.items)) return false;
  return value.items.every((product) => object(product) && text(product.id) && PRODUCT_ID_PATTERN.test(product.id)
    && text(product.name) && Array.isArray(product.aliases) && product.aliases.every(text))
    && new Set(value.items.map((product) => product.id.toLowerCase())).size === value.items.length;
}
function errorDetails(value: unknown): value is ApiErrorDetail[] {
  return Array.isArray(value) && value.every((detail) => object(detail)
    && text(detail.field) && text(detail.code) && text(detail.message)
    && (detail.value === undefined || typeof detail.value === 'string'));
}

export interface CatalogApi {
  getRecipes(request: CatalogRequest, signal?: AbortSignal): Promise<CatalogResponse>;
  getProducts(signal?: AbortSignal): Promise<ProductsResponse>;
}

/** Изолированный read-клиент. Ни чтения, ни записи localStorage здесь нет. */
export function createCatalogApi(fetcher: typeof fetch = (...args) => fetch(...args)): CatalogApi {
  async function get<T>(url: string, validate: (value: unknown) => value is T, signal?: AbortSignal): Promise<T> {
    let response: Response;
    try {
      response = await fetcher(url, { method: 'GET', headers: { Accept: 'application/json' }, signal });
    } catch (error) {
      if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error;
      throw new CatalogApiError('NETWORK_ERROR', 'Не удалось связаться с сервером. Попробуйте ещё раз.');
    }
    let body: unknown;
    try { body = await response.json(); } catch (error) {
      if (signal?.aborted || (error instanceof Error && error.name === 'AbortError')) throw error;
      throw new CatalogApiError(response.ok ? 'INVALID_RESPONSE' : 'HTTP_ERROR',
        'Сервер вернул некорректный ответ. Попробуйте ещё раз.', response.status);
    }
    if (!response.ok) {
      if (object(body) && object(body.error) && text(body.error.code) && text(body.error.message)
        && errorDetails(body.error.details)) {
        throw new CatalogApiError(body.error.code, body.error.message, response.status, body.error.details);
      }
      throw new CatalogApiError('HTTP_ERROR', 'Не удалось загрузить данные. Попробуйте ещё раз.', response.status);
    }
    if (response.headers.get('content-type')?.split(';')[0].trim().toLowerCase() !== 'application/json' || !validate(body)) {
      throw new CatalogApiError('INVALID_RESPONSE', 'Ответ сервера не соответствует формату каталога.', response.status);
    }
    return body;
  }
  return {
    async getRecipes(input, signal) {
      const request = normalizeCatalogRequest(input);
      const response = await get(`/api/recipes?${toCatalogApiParams(input)}`, isCatalog, signal);
      if (response.page !== request.page || response.pageSize !== request.pageSize) {
        throw new CatalogApiError('INVALID_RESPONSE', 'Сервер вернул другую страницу каталога.', 200);
      }
      return response;
    },
    getProducts: (signal) => get('/api/products', isProducts, signal),
  };
}

export const catalogApi = createCatalogApi();
