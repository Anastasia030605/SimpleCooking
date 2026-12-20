import type { Product, Recipe } from '../../src/domain/recipe';

/** Фиксированные демонстрационные данные, не база, не localStorage и не пользовательские публикации. */
export interface CatalogFixtures { products: Product[]; recipes: Recipe[] }
export const PRODUCT_IDS = {
  tomato: '11111111-1111-4111-8111-111111111111',
  cucumber: '22222222-2222-4222-8222-222222222222',
  salt: '33333333-3333-4333-8333-333333333333',
  pepper: '44444444-4444-4444-8444-444444444444',
  milk: '55555555-5555-4555-8555-555555555555',
  unused: '66666666-6666-4666-8666-666666666666',
} as const;

export function createCatalogFixtures(): CatalogFixtures {
  function recipe(id: string, title: string, category: string, prep: number, cook: number,
    createdAt: string, ingredients: [keyof typeof PRODUCT_IDS, string][], status: Recipe['status'] = 'published'): Recipe {
    return { id, title, category, prepTimeMinutes: prep, cookTimeMinutes: cook, createdAt,
      status, baseServings: 2, authorId: id === 'salad-c' ? 'demo-author-2' : 'demo-author-1',
      ingredients: ingredients.map(([product, name], index) => ({ id: `${id}-${index}`,
        productId: PRODUCT_IDS[product], name, amount: product === 'salt' ? null : 1,
        unit: product === 'salt' ? '' : 'шт.', ...(product === 'salt' ? { note: 'по вкусу' } : {}),
      })), steps: [{ id: `${id}-step`, text: 'Подготовьте ингредиенты и смешайте.' }] };
  }
  const legacy = recipe('legacy', 'Локальная запись без статуса', 'Локальные', 0, 1, '2026-01-05T00:00:00.000Z', [['salt', 'Соль']]);
  delete legacy.status;
  return {
    products: [
      { id: PRODUCT_IDS.tomato, name: 'Помидор', aliases: ['Помидоры', 'Томат', 'Томаты'] },
      { id: PRODUCT_IDS.cucumber, name: 'Огурец', aliases: ['Огурцы'] },
      { id: PRODUCT_IDS.salt, name: 'Соль', aliases: [] },
      { id: PRODUCT_IDS.pepper, name: 'Сладкий перец', aliases: ['Болгарский перец'] },
      { id: PRODUCT_IDS.milk, name: 'Молоко', aliases: [] },
      { id: PRODUCT_IDS.unused, name: 'Тыква', aliases: [] },
    ],
    // Обратный порядок одинаковых ключей намеренный: порядок при равенстве определяется ID.
    recipes: [
      recipe('salad-c', 'Салат с огурцом', 'Салаты', 5, 15, '2026-01-03T00:00:00.000Z', [['cucumber', 'Огурец'], ['pepper', 'Перец']]),
      recipe('salad-b', 'Салат с помидорами', ' салаты ', 15, 5, '2026-01-03T00:00:00.000Z',
        [['tomato', 'Помидоры'], ['pepper', 'Перец'], ['tomato', 'Томат для украшения']]),
      recipe('salad-a', 'Салат с томатами', 'Салаты', 5, 5, '2026-01-01T00:00:00.000Z', [['tomato', 'Томаты'], ['cucumber', 'Огурец'], ['salt', 'Соль']]),
      recipe('pasta', 'Паста', 'Основные блюда', 10, 20, '2026-01-02T00:00:00.000Z', [['tomato', 'Помидор'], ['milk', 'Молоко']]),
      recipe('literal', 'Салат 10%_ +', 'Салаты', 1, 0, '2026-01-04T00:00:00.000Z', [['salt', 'Соль']]),
      recipe('draft', 'Черновик', 'Секретные', 0, 1, '2026-01-06T00:00:00.000Z', [['milk', 'Молоко']], 'draft'),
      legacy,
    ],
  };
}
