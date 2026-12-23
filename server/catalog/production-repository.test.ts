import { afterEach, describe, expect, it } from 'vitest';
import { createProductionCatalogRepository } from './production-repository';
import { catalogRepositoryContract } from '../testing/repository-contract';
import { createTestDatabase } from '../db/testing';
import { loadCatalogFixtures } from '../db/fixtures';
import { listenForTest } from '../testing/http-server';
import { createCatalogFixtures } from '../demo/data';

describe('database integration', () => {
catalogRepositoryContract('PostgreSQL shared repository contract', async (fixtures) => {
  const db = await createTestDatabase();
  await loadCatalogFixtures(db.pool, fixtures);
  return { repository: createProductionCatalogRepository(db.pool), close: db.close };
});

describe('production database HTTP', () => {
  const cleanup: (() => Promise<void>)[] = [];
  afterEach(async () => { for (const close of cleanup.reverse()) await close(); cleanup.length = 0; });
  it('serves the real database through the ordinary HTTP adapter', async () => {
    const db = await createTestDatabase(); cleanup.push(db.close);
    await loadCatalogFixtures(db.pool, createCatalogFixtures());
    const app = await listenForTest({ repository: createProductionCatalogRepository(db.pool) }); cleanup.push(app.close);
    const result = await fetch(`${app.url}/api/recipes?q=${encodeURIComponent('САЛАТ')}&maxMinutes=19`);
    expect(result.status).toBe(200);
    expect((await result.json()).items.map((r: {id: string}) => r.id)).toEqual(['literal', 'salad-a']);
    const products = await (await fetch(`${app.url}/api/products`)).json();
    expect(products.items.find((p: {name: string}) => p.name === 'Помидор').aliases).toContain('Томаты');
  });
});

});
