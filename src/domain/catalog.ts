import type { Ingredient, Product, Recipe } from './recipe';

/** Проекции общей модели для предлагаемого API, не отдельные сущности хранения. */
export type RecipeCardDto = Pick<Recipe,
  'id' | 'title' | 'category' | 'description' | 'prepTimeMinutes' | 'cookTimeMinutes'
  | 'baseServings' | 'image' | 'createdAt'>;
export type PublishedRecipeDto = Recipe & {
  status: 'published';
  ingredients: (Ingredient & { productId: Product['id'] })[];
};
export type CatalogSort = 'default' | 'fastest' | 'newest';
export type IngredientMode = 'all' | 'any';

export interface CatalogRequest {
  q: string;
  maxMinutes: number | null;
  category: string;
  include: Product['id'][];
  exclude: Product['id'][];
  mode: IngredientMode;
  sort: CatalogSort;
  page: number;
  pageSize: number;
}

export interface CategoryOption { value: string; label: string }
export interface CatalogResponse {
  items: RecipeCardDto[];
  total: number;
  page: number;
  pageSize: number;
  /** Полный список по опубликованному каталогу, независимо от фильтров и страницы. */
  meta: { categories: CategoryOption[] };
}
/** Только полный справочник; частичная страница продуктов этому контракту не соответствует. */
export interface ProductsResponse { items: Product[] }
export interface ApiErrorDetail { field: string; code: string; message: string; value?: string }
export interface ApiErrorResponse {
  error: { code: string; message: string; details: ApiErrorDetail[] };
}

export const CATALOG_LIMITS = {
  q: 200, category: 100, products: 100, maxMinutes: 1_000_000,
  page: 1_000_000, pageSize: 100, queryBytes: 16 * 1024,
} as const;
export const DEFAULT_PAGE_SIZE = 12;
export const PRODUCT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Одинаковое сравнение категорий в локальном UI и будущем серверном обработчике. */
export function normalizeCategoryName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');
}

/** Вызывается после разрешения названий/синонимов в ID, иначе пересечение можно пропустить. */
export function normalizeProductSelection(include: readonly string[], exclude: readonly string[]) {
  const excluded = [...new Set(exclude)];
  const excludedSet = new Set(excluded);
  return { include: [...new Set(include)].filter((id) => !excludedSet.has(id)), exclude: excluded };
}
