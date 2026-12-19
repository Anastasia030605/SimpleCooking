import { getTotalTimeMinutes } from '../../domain/recipe';
import type { Product, Recipe } from '../../domain/recipe';
import { normalizeProductSelection } from '../../domain/catalog';
import type { CatalogSort, IngredientMode } from '../../domain/catalog';

export interface IngredientFilters {
  included: string[];
  excluded: string[];
  mode: IngredientMode;
}

export interface IngredientOption {
  value: string;
  label: string;
  aliases?: readonly string[];
}

export type RecipeSort = CatalogSort;

/** Для серверного каталога передаётся полный /api/products, не ингредиенты страницы. */
export function getProductOptions(products: readonly Product[]): IngredientOption[] {
  return products.map(({ id, name, aliases }) => ({ value: id, label: name, aliases }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ru') || a.value.localeCompare(b.value));
}

export interface RecipeFilters {
  search: string;
  maxMinutes: number | null;
  ingredients: IngredientFilters;
  category: string;
}

function cleanIngredientName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

export function normalizeIngredientName(name: string): string {
  return cleanIngredientName(name).toLocaleLowerCase('ru');
}

export function normalizeCategoryName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase('ru');
}

export function getCategoryOptions(recipes: readonly Recipe[], selectedCategory = ''): { value: string; label: string }[] {
  const options = new Map<string, string>();
  for (const name of [...recipes.map((recipe) => recipe.category), selectedCategory]) {
    const value = normalizeCategoryName(name);
    if (value && !options.has(value)) options.set(value, name.trim().replace(/\s+/g, ' '));
  }
  return Array.from(options, ([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ru'));
}

/** Ingredient.id относится к строке рецепта, поэтому сравниваем названия продуктов. */
export function getIngredientOptions(recipes: readonly Recipe[], selectedNames: readonly string[] = []): IngredientOption[] {
  const options = new Map<string, string>();
  for (const recipe of recipes) {
    for (const ingredient of recipe.ingredients) {
      const value = normalizeIngredientName(ingredient.name);
      if (value && !options.has(value)) options.set(value, cleanIngredientName(ingredient.name));
    }
  }
  // Выбранный продукт остаётся доступным для снятия даже после удаления его рецептов.
  for (const name of selectedNames) {
    const value = normalizeIngredientName(name);
    if (value && !options.has(value)) options.set(value, cleanIngredientName(name));
  }
  return Array.from(options, ([value, label]) => ({ value, label }))
    .sort((a, b) => a.label.localeCompare(b.label, 'ru'));
}

export function filterRecipes(recipes: readonly Recipe[], filters: RecipeFilters): Recipe[] {
  const query = filters.search.trim().toLocaleLowerCase('ru');
  const category = normalizeCategoryName(filters.category);
  const { include: included, exclude: excluded } = normalizeProductSelection(
    filters.ingredients.included.map(normalizeIngredientName),
    filters.ingredients.excluded.map(normalizeIngredientName),
  );

  return recipes.filter((recipe) => {
    if (query && !recipe.title.toLocaleLowerCase('ru').includes(query)) return false;
    if (category && normalizeCategoryName(recipe.category) !== category) return false;
    if (filters.maxMinutes !== null && getTotalTimeMinutes(recipe) > filters.maxMinutes) return false;
    const names = new Set(recipe.ingredients.map((ingredient) => normalizeIngredientName(ingredient.name)));
    if (excluded.some((name) => names.has(name))) return false;
    return included.length === 0 || (filters.ingredients.mode === 'all'
      ? included.every((name) => names.has(name))
      : included.some((name) => names.has(name)));
  });
}

export function sortRecipes(recipes: readonly Recipe[], sort: RecipeSort): Recipe[] {
  const result = [...recipes];
  if (sort === 'fastest') result.sort((a, b) => getTotalTimeMinutes(a) - getTotalTimeMinutes(b));
  if (sort === 'newest') {
    // Старые локальные записи без корректной даты идут после датированных рецептов.
    const timestamp = (recipe: Recipe) => {
      const value = Date.parse(recipe.createdAt);
      return Number.isNaN(value) ? -Infinity : value;
    };
    result.sort((a, b) => timestamp(b) - timestamp(a));
  }
  return result;
}
