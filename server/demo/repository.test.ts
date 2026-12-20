import { describe, expect, it } from 'vitest';
import { catalogRepositoryContract } from '../testing/repository-contract';
import { createCatalogFixtures, PRODUCT_IDS } from './data';
import { createFixtureCatalogRepository } from './repository';

catalogRepositoryContract('Контракт каталога: демонстрационный адаптер (НЕ тест БД)', (fixtures) => ({
  repository: createFixtureCatalogRepository(fixtures), close: async () => {},
}));

describe('Изоляция демоданных', () => {
  it('не меняется от редактирования входных фикстур и результата справочника', async () => {
    const fixtures = createCatalogFixtures();
    const repository = createFixtureCatalogRepository(fixtures);
    fixtures.products.length = 0;
    const first = await repository.getProducts({});
    first.items[0].aliases.push('изменение');
    first.items.length = 0;
    const second = await repository.getProducts({});
    expect(second.items).toHaveLength(6);
    expect(second.items.find(({ id }) => id === PRODUCT_IDS.tomato)?.aliases).not.toContain('изменение');
  });

  it('учитывает заранее отменённый запрос', async () => {
    const controller = new AbortController(); controller.abort();
    await expect(createFixtureCatalogRepository(createCatalogFixtures()).getProducts({ signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' });
  });
});
