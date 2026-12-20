import type { CatalogRequest, CatalogResponse, ProductsResponse } from '../../src/domain/catalog';

export interface CatalogReadContext { signal?: AbortSignal }

/** Адаптер общей БД. Ни HTTP-слой, ни React не загружают все рецепты для фильтрации. */
export interface CatalogRepository {
  /**
   * В одном согласованном чтении: проверить все ID, выбрать только published,
   * применить все условия, отсортировать, посчитать total ДО пагинации и взять страницу.
   * meta.categories — категории ВСЕГО опубликованного каталога, не текущей выдачи.
   * Запросы параметризованы; сортировка только по фиксированным выражениям.
   */
  searchPublished(request: CatalogRequest, context: CatalogReadContext): Promise<CatalogResponse>;
  /** Полный публичный справочник, не продукты из отфильтрованных рецептов. */
  getProducts(context: CatalogReadContext): Promise<ProductsResponse>;
}

export class UnknownProductsError extends Error {
  constructor(public readonly ids: readonly string[]) {
    super('Неизвестные продукты.');
    this.name = 'UnknownProductsError';
  }
}

export class CatalogUnavailableError extends Error {
  constructor() {
    super('Источник каталога недоступен.');
    this.name = 'CatalogUnavailableError';
  }
}
