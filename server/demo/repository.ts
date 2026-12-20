import { getTotalTimeMinutes } from '../../src/domain/recipe';
import { normalizeCategoryName } from '../../src/domain/catalog';
import { normalizeCatalogRequest } from '../../src/domain/catalog-query';
import type { CatalogRepository } from '../catalog/repository';
import { UnknownProductsError } from '../catalog/repository';
import { toRecipeCard } from '../catalog/service';
import type { CatalogFixtures } from './data';

const compareIds = (a: string, b: string) => a < b ? -1 : a > b ? 1 : 0;

/**
 * Только демонстрация и эталон контрактных тестов. Не production-адаптер.
 * В настоящем адаптере эти операции должны выполняться запросами к ОБЩЕЙ БД,
 * без загрузки всей таблицы в память и без фильтрации уже выбранной страницы.
 */
export function createFixtureCatalogRepository(fixtures: CatalogFixtures): CatalogRepository {
  const snapshot = structuredClone(fixtures);
  return {
    async searchPublished(input, { signal }) {
      signal?.throwIfAborted();
      const query = normalizeCatalogRequest(input);
      const productIds = new Set(snapshot.products.map(({ id }) => id.toLowerCase()));
      const unknown = [...new Set([...query.include, ...query.exclude])].filter((id) => !productIds.has(id));
      if (unknown.length) throw new UnknownProductsError(unknown);
      const published = snapshot.recipes.filter((recipe) => recipe.status === 'published');
      const categories = new Map<string, string>();
      for (const recipe of [...published].sort((a, b) => compareIds(a.id, b.id))) {
        const value = normalizeCategoryName(recipe.category);
        if (!categories.has(value)) categories.set(value, recipe.category.trim().replace(/\s+/g, ' '));
      }
      const title = query.q.toLocaleLowerCase('ru');
      const filtered = published.filter((recipe) => {
        if (title && !recipe.title.toLocaleLowerCase('ru').includes(title)) return false;
        if (query.category && normalizeCategoryName(recipe.category) !== query.category) return false;
        if (query.maxMinutes !== null && getTotalTimeMinutes(recipe) > query.maxMinutes) return false;
        const ids = new Set(recipe.ingredients.flatMap(({ productId }) => productId ? [productId.toLowerCase()] : []));
        if (query.exclude.some((id) => ids.has(id))) return false;
        return query.include.length === 0 || (query.mode === 'all'
          ? query.include.every((id) => ids.has(id)) : query.include.some((id) => ids.has(id)));
      });
      filtered.sort((a, b) => (query.sort === 'fastest'
        ? getTotalTimeMinutes(a) - getTotalTimeMinutes(b)
        : Date.parse(b.createdAt) - Date.parse(a.createdAt)) || compareIds(a.id, b.id));
      const offset = (query.page - 1) * query.pageSize;
      return {
        items: filtered.slice(offset, offset + query.pageSize).map(toRecipeCard),
        total: filtered.length, page: query.page, pageSize: query.pageSize,
        meta: { categories: [...categories].map(([value, label]) => ({ value, label }))
          .sort((a, b) => a.label.localeCompare(b.label, 'ru') || compareIds(a.value, b.value)) },
      };
    },
    async getProducts({ signal }) {
      signal?.throwIfAborted();
      return { items: structuredClone(snapshot.products)
        .sort((a, b) => a.name.localeCompare(b.name, 'ru') || compareIds(a.id, b.id)) };
    },
  };
}
