import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { CatalogRequest } from '../../src/domain/catalog';
import { normalizeCatalogRequest } from '../../src/domain/catalog-query';
import type { CatalogRepository } from '../catalog/repository';
import { UnknownProductsError } from '../catalog/repository';
import { createCatalogFixtures, PRODUCT_IDS as P } from '../demo/data';
import type { CatalogFixtures } from '../demo/data';

export interface RepositoryHarness { repository: CatalogRepository; close: () => Promise<void> }
const defaults: CatalogRequest = {
  q: '', category: '', maxMinutes: null, include: [], exclude: [], mode: 'all', sort: 'default', page: 1, pageSize: 12,
};

/** Переиспользовать с фабрикой, записывающей fixtures в изолированную тестовую БД участника 3. */
export function catalogRepositoryContract(name: string,
  create: (fixtures: CatalogFixtures) => Promise<RepositoryHarness> | RepositoryHarness): void {
  describe(name, () => {
    let harness: RepositoryHarness | undefined;
    beforeEach(async () => { harness = await create(createCatalogFixtures()); });
    afterEach(async () => { await harness?.close(); harness = undefined; });
    const search = (patch: Partial<CatalogRequest> = {}) => harness!.repository.searchPublished(normalizeCatalogRequest({ ...defaults, ...patch }), {});
    const ids = async (patch: Partial<CatalogRequest> = {}) => (await search(patch)).items.map(({ id }) => id);

    it('показывает опубликованные рецепты всех авторов, скрывает черновики и записи без статуса', async () => {
      const result = await search();
      expect(result.total).toBe(5);
      expect(await ids()).toEqual(['literal', 'salad-b', 'salad-c', 'pasta', 'salad-a']);
      expect(await ids({ q: 'черновик' })).toEqual([]);
      expect(await ids({ q: 'локальная' })).toEqual([]);
    });

    it('ищет название без учёта регистра кириллицы и обрезает пробелы запроса', async () => {
      expect(await ids({ q: '  САЛАТ ' })).toEqual(['literal', 'salad-b', 'salad-c', 'salad-a']);
    });

    it.each(['%', '_', '+', '10%_'])('считает %s буквальным текстом, а не шаблоном БД', async (q) => {
      expect(await ids({ q })).toEqual(['literal']);
    });

    it('не интерпретирует SQL-подобный ввод как условие', async () => {
      expect(await ids({ q: "' OR 1=1 --" })).toEqual([]);
      expect(await ids({ category: "салаты' OR 1=1 --" })).toEqual([]);
    });

    it('включает границу общего времени, учитывая и подготовку, и приготовление', async () => {
      expect(await ids({ maxMinutes: 20 })).toEqual(['literal', 'salad-b', 'salad-c', 'salad-a']);
      expect(await ids({ maxMinutes: 19 })).toEqual(['literal', 'salad-a']);
      expect(await ids({ maxMinutes: 10 })).toEqual(['literal', 'salad-a']);
      expect(await ids({ maxMinutes: 9 })).toEqual(['literal']);
    });

    it('применяет all и any по ID, не по названию строки ингредиента', async () => {
      expect(await ids({ include: [P.tomato, P.cucumber], mode: 'all' })).toEqual(['salad-a']);
      expect(await ids({ include: [P.tomato, P.cucumber], mode: 'any' })).toEqual(['salad-b', 'salad-c', 'pasta', 'salad-a']);
      expect(await ids({ include: [P.tomato] })).toEqual(['salad-b', 'pasta', 'salad-a']);
    });

    it.each(['all', 'any'] as const)('пустой include не ограничивает результат: %s', async (mode) => {
      expect((await search({ mode })).total).toBe(5);
    });

    it.each(['all', 'any'] as const)('исключает любой запрещённый продукт, включая «по вкусу»: %s', async (mode) => {
      expect(await ids({ exclude: [P.salt, P.milk], mode })).toEqual(['salad-b', 'salad-c']);
      expect(await ids({ include: [P.salt, P.cucumber], exclude: [P.salt], mode })).toEqual(['salad-c']);
      expect(await ids({ include: [P.salt], exclude: [P.salt], mode })).toEqual(['salad-b', 'salad-c', 'pasta']);
    });

    it('совмещает название, время, категорию и оба списка продуктов', async () => {
      expect(await ids({ q: 'САЛАТ', maxMinutes: 20, category: ' САЛАТЫ ', include: [P.pepper], exclude: [P.tomato] }))
        .toEqual(['salad-c']);
      expect(await ids({ q: 'САЛАТ', maxMinutes: 19, category: 'салаты', include: [P.pepper], exclude: [P.tomato] }))
        .toEqual([]);
    });

    it('возвращает пустую выдачу с total=0 и полными публичными категориями', async () => {
      const full = await search();
      const empty = await search({ category: 'несуществующая' });
      expect(empty).toMatchObject({ items: [], total: 0, page: 1, pageSize: 12 });
      expect(empty.meta).toEqual(full.meta);
      expect(full.meta.categories.map(({ value }) => value)).toEqual(['основные блюда', 'салаты']);
    });

    it('сортирует по времени и новизне со стабильным ID при равенстве', async () => {
      expect(await ids({ sort: 'fastest' })).toEqual(['literal', 'salad-a', 'salad-b', 'salad-c', 'pasta']);
      expect(await ids({ sort: 'newest' })).toEqual(['literal', 'salad-b', 'salad-c', 'pasta', 'salad-a']);
      expect(await ids({ sort: 'default' })).toEqual(await ids({ sort: 'newest' }));
    });

    it('фильтрует до пагинации и считает total по всей выборке, не по JOIN ингредиентов', async () => {
      const first = await search({ include: [P.tomato], pageSize: 1, page: 1 });
      const second = await search({ include: [P.tomato], pageSize: 1, page: 2 });
      const third = await search({ include: [P.tomato], pageSize: 1, page: 3 });
      const beyond = await search({ include: [P.tomato], pageSize: 1, page: 4 });
      expect([first, second, third, beyond].map(({ total }) => total)).toEqual([3, 3, 3, 3]);
      expect([...first.items, ...second.items, ...third.items].map(({ id }) => id)).toEqual(['salad-b', 'pasta', 'salad-a']);
      expect(beyond.items).toEqual([]);
      expect(beyond.page).toBe(4);
      expect(first.meta).toEqual(beyond.meta);
    });

    it('проверяет неизвестные ID даже при пустом результате и пересечении списков', async () => {
      const missing = '99999999-9999-4999-8999-999999999999';
      await expect(search({ q: 'ничего', include: [missing] })).rejects.toBeInstanceOf(UnknownProductsError);
      await expect(search({ include: [missing], exclude: [missing] })).rejects.toMatchObject({ ids: [missing] });
      expect((await search({ include: [P.unused] })).total).toBe(0);
    });

    it('отдаёт полный справочник продуктов, включая синонимы и продукты без рецептов', async () => {
      const result = await harness!.repository.getProducts({});
      expect(result.items).toHaveLength(6);
      expect(result.items.find(({ id }) => id === P.tomato)?.aliases).toContain('Томаты');
      expect(result.items.some(({ id }) => id === P.unused)).toBe(true);
      expect(new Set(result.items.map(({ id }) => id)).size).toBe(6);
    });

    it('не выдаёт закрытые поля рецепта в карточке', async () => {
      for (const card of (await search()).items) {
        expect(card).not.toHaveProperty('authorId');
        expect(card).not.toHaveProperty('ingredients');
        expect(card).not.toHaveProperty('steps');
      }
    });
  });
}
