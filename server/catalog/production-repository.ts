import { CatalogUnavailableError } from './repository';
import type { CatalogRepository } from './repository';

/**
 * Единственная точка подключения общей БД участника 3.
 * Заменить возвращаемый адаптер после получения схемы и подключения.
 * Не подставлять localStorage, демонстрационные рецепты или отдельную БД каталога.
 */
export function createProductionCatalogRepository(): CatalogRepository {
  return {
    async searchPublished() { throw new CatalogUnavailableError(); },
    async getProducts() { throw new CatalogUnavailableError(); },
  };
}
