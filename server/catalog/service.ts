import type { ApiErrorDetail, CatalogResponse, ProductsResponse, RecipeCardDto } from '../../src/domain/catalog';
import { readCatalogApiParams } from '../../src/domain/catalog-query';
import type { CatalogReadContext, CatalogRepository } from './repository';
import { UnknownProductsError } from './repository';

export class CatalogHttpError extends Error {
  constructor(public readonly status: number, public readonly code: string, message: string,
    public readonly details: ApiErrorDetail[] = []) {
    super(message);
    this.name = 'CatalogHttpError';
  }
}

/** Белый список полей ответа: внутренние поля адаптера не уходят в публичный каталог. */
export function toRecipeCard(recipe: RecipeCardDto): RecipeCardDto {
  return {
    id: recipe.id, title: recipe.title, category: recipe.category,
    prepTimeMinutes: recipe.prepTimeMinutes, cookTimeMinutes: recipe.cookTimeMinutes,
    baseServings: recipe.baseServings, createdAt: recipe.createdAt,
    ...(recipe.description === undefined ? {} : { description: recipe.description }),
    ...(recipe.image === undefined ? {} : { image: { url: recipe.image.url, alt: recipe.image.alt } }),
  };
}

export async function searchCatalog(repository: CatalogRepository, params: URLSearchParams,
  context: CatalogReadContext): Promise<CatalogResponse> {
  const request = readCatalogApiParams(params);
  try {
    const result = await repository.searchPublished(request, context);
    return {
      items: result.items.map(toRecipeCard), total: result.total, page: result.page, pageSize: result.pageSize,
      meta: { categories: result.meta.categories.map(({ value, label }) => ({ value, label })) },
    };
  } catch (error) {
    if (!(error instanceof UnknownProductsError)) throw error;
    const ids = new Set(error.ids.map((id) => id.toLowerCase()));
    const details = (['include', 'exclude'] as const).flatMap((field) => request[field]
      .filter((id) => ids.has(id)).map((value) => ({
        field, value, code: 'UNKNOWN_PRODUCT', message: 'Продукт отсутствует в справочнике. Выберите его заново.',
      })));
    throw new CatalogHttpError(400, 'UNKNOWN_PRODUCT', 'Проверьте выбранные продукты.', details);
  }
}

export async function listProducts(repository: CatalogRepository, params: URLSearchParams,
  context: CatalogReadContext): Promise<ProductsResponse> {
  if (params.size) throw new CatalogHttpError(400, 'INVALID_QUERY', 'У справочника продуктов нет параметров поиска.',
    [...new Set(params.keys())].map((field) => ({ field, code: 'UNKNOWN_PARAMETER', message: 'Неизвестный параметр API.' })));
  const result = await repository.getProducts(context);
  return { items: result.items.map(({ id, name, aliases }) => ({ id, name, aliases: [...aliases] })) };
}
