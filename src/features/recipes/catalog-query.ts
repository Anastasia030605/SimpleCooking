import { normalizeCategoryName, normalizeIngredientName } from './recipe-filters';
import type { RecipeFilters, RecipeSort } from './recipe-filters';
import { normalizeProductSelection } from '../../domain/catalog';

export interface CatalogQuery extends RecipeFilters {
  sort: RecipeSort;
}

const CATALOG_PARAMS = ['q', 'maxMinutes', 'category', 'include', 'exclude', 'mode', 'sort'];

export function hasCatalogParams(params: URLSearchParams): boolean {
  return CATALOG_PARAMS.some((key) => params.has(key));
}

export function parseMaxMinutes(value: string): number | null {
  if (value.trim() === '') return null;
  const minutes = Number(value);
  return Number.isSafeInteger(minutes) && minutes > 0 ? minutes : null;
}

export function readCatalogQuery(params: URLSearchParams): CatalogQuery {
  const names = (key: string) => [...new Set(params.getAll(key).map(normalizeIngredientName).filter(Boolean))];
  const { include: included, exclude: excluded } = normalizeProductSelection(names('include'), names('exclude'));
  const sort = params.get('sort');
  return {
    search: params.get('q') ?? '',
    maxMinutes: parseMaxMinutes(params.get('maxMinutes') ?? ''),
    category: normalizeCategoryName(params.get('category') ?? ''),
    ingredients: {
      // Если ссылку отредактировали вручную, исключение имеет приоритет.
      included,
      excluded,
      mode: params.get('mode') === 'any' ? 'any' : 'all',
    },
    sort: sort === 'fastest' || sort === 'newest' ? sort : 'default',
  };
}

export function writeCatalogQuery(query: CatalogQuery, current = new URLSearchParams()): URLSearchParams {
  const params = new URLSearchParams(current);
  CATALOG_PARAMS.forEach((key) => params.delete(key));
  if (query.search) params.set('q', query.search);
  if (query.maxMinutes !== null) params.set('maxMinutes', String(query.maxMinutes));
  if (query.category) params.set('category', query.category);
  query.ingredients.included.forEach((name) => params.append('include', name));
  query.ingredients.excluded.forEach((name) => params.append('exclude', name));
  if (query.ingredients.mode !== 'all') params.set('mode', query.ingredients.mode);
  if (query.sort !== 'default') params.set('sort', query.sort);
  return params;
}

/** Принимаем только строку поиска: адрес возврата всегда остаётся внутри каталога. */
export function getCatalogHref(search: unknown): string {
  return `/recipes${typeof search === 'string' && search.startsWith('?') ? search : ''}`;
}

export function getRecipeHref(id: string, catalogSearch?: string): string {
  const path = `/recipes/${encodeURIComponent(id)}`;
  if (!catalogSearch?.startsWith('?') || catalogSearch.length === 1) return path;
  return `${path}?${new URLSearchParams({ catalog: catalogSearch })}`;
}

export function getRecipeCatalogHref(search: string): string {
  return getCatalogHref(new URLSearchParams(search).get('catalog'));
}
