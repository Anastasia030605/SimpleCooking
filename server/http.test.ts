import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { CATALOG_LIMITS } from '../src/domain/catalog';
import { createCatalogApi } from '../src/data/catalogApi';
import { readCatalogApiParams } from '../src/domain/catalog-query';
import { createProductionCatalogRepository } from './catalog/production-repository';
import { createCatalogFixtures, PRODUCT_IDS as P } from './demo/data';
import { createFixtureCatalogRepository } from './demo/repository';
import { listenForTest } from './testing/http-server';

describe('HTTP-интеграция каталога с демонстрационным адаптером', () => {
  let app: Awaited<ReturnType<typeof listenForTest>>;
  const repository = createFixtureCatalogRepository(createCatalogFixtures());
  const searchPublished = vi.fn(repository.searchPublished);
  const getProducts = vi.fn(repository.getProducts);
  beforeAll(async () => { app = await listenForTest({ repository: { searchPublished, getProducts } }); });
  afterAll(async () => { await app?.close(); });

  it('клиент первого этапа читает настоящий HTTP-ответ и полный справочник', async () => {
    const fetcher: typeof fetch = (input, init) => fetch(typeof input === 'string' ? new URL(input, app.url) : input, init);
    const client = createCatalogApi(fetcher);
    const result = await client.getRecipes(readCatalogApiParams(new URLSearchParams([
      ['q', 'САЛАТ'], ['category', ' САЛАТЫ '], ['maxMinutes', '20'], ['include', P.pepper], ['exclude', P.tomato],
    ])));
    expect(result.items.map(({ id }) => id)).toEqual(['salad-c']);
    expect(result.total).toBe(1);
    expect((await client.getProducts()).items).toHaveLength(6);
  });

  it('возвращает JSON, закрывает кеширование и сохраняет структуру карточки', async () => {
    const response = await fetch(`${app.url}/api/recipes`);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('application/json');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    const body = await response.json();
    expect(body.total).toBe(5);
    expect(body.items.some((item: { id: string }) => item.id === 'draft')).toBe(false);
    expect(body.items[0]).not.toHaveProperty('authorId');
  });

  it('в режиме any исключение побеждает пересечение после разбора HTTP query', async () => {
    const params = new URLSearchParams([
      ['include', P.salt], ['include', P.cucumber], ['exclude', P.salt], ['mode', 'any'],
    ]);
    const body = await (await fetch(`${app.url}/api/recipes?${params}`)).json();
    expect(body.items.map(({ id }: { id: string }) => id)).toEqual(['salad-c']);
  });

  it.each([
    ['page=0', 'page'], ['maxMinutes=1e2', 'maxMinutes'], ['sort=wrong', 'sort'], ['mode=', 'mode'],
    ['page=1&page=2', 'page'], ['unknown=1', 'unknown'], ['include=Томаты', 'include'],
    ['exclude=', 'exclude'], ['pageSize=101', 'pageSize'], ['catalogVersion=2', 'catalogVersion'],
  ])('отклоняет запрос %s до обращения к источнику', async (query, field) => {
    const calls = searchPublished.mock.calls.length;
    const response = await fetch(`${app.url}/api/recipes?${query}`);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'INVALID_QUERY',
      details: expect.arrayContaining([expect.objectContaining({ field })]) } });
    expect(searchPublished.mock.calls.length).toBe(calls);
  });

  it('возвращает понятную ошибку неизвестного ID, включая исключённый продукт', async () => {
    const missing = '99999999-9999-4999-8999-999999999999';
    const response = await fetch(`${app.url}/api/recipes?exclude=${missing}`);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: 'UNKNOWN_PRODUCT', details: [
      { field: 'exclude', value: missing, code: 'UNKNOWN_PRODUCT' },
    ] } });
  });

  it('возвращает 414 для длинной исходной query string, даже если декодированное значение короткое', async () => {
    const query = `q=${'%20'.repeat(Math.ceil(CATALOG_LIMITS.queryBytes / 3))}`;
    const response = await fetch(`${app.url}/api/recipes?${query}`);
    expect(response.status).toBe(414);
    expect(await response.json()).toMatchObject({ error: { code: 'QUERY_TOO_LONG' } });
  });

  it('пустая страница за концом списка сохраняет полный total', async () => {
    const response = await fetch(`${app.url}/api/recipes?include=${P.tomato}&pageSize=1&page=4`);
    expect(await response.json()).toMatchObject({ items: [], total: 3, page: 4, pageSize: 1 });
  });

  it('не превращает параметры справочника в незаметную фильтрацию продуктов', async () => {
    const calls = getProducts.mock.calls.length;
    const response = await fetch(`${app.url}/api/products?q=томат`);
    expect(response.status).toBe(400);
    expect(getProducts.mock.calls.length).toBe(calls);
  });

  it('отдаёт HEAD без тела, отклоняет запись и неизвестные маршруты', async () => {
    const head = await fetch(`${app.url}/api/recipes`, { method: 'HEAD' });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    const post = await fetch(`${app.url}/api/recipes`, { method: 'POST' });
    expect(post.status).toBe(405);
    expect(post.headers.get('allow')).toBe('GET, HEAD');
    expect(await post.json()).toMatchObject({ error: { code: 'METHOD_NOT_ALLOWED' } });
    const missing = await fetch(`${app.url}/api/recipes/salad-a`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({ error: { code: 'NOT_FOUND' } });
  });
});

describe('Ошибки и границы серверного источника', () => {
  it('без общей БД возвращает 503, а не пустой успешный каталог или деморецепты', async () => {
    const app = await listenForTest({ repository: createProductionCatalogRepository(null) });
    try {
      for (const path of ['/api/recipes', '/api/products']) {
        const response = await fetch(`${app.url}${path}`);
        expect(response.status).toBe(503);
        expect(response.headers.get('retry-after')).toBe('5');
        expect(await response.json()).toMatchObject({ error: { code: 'SERVICE_UNAVAILABLE' } });
      }
    } finally { await app.close(); }
  });

  it('не раскрывает внутреннее исключение и может успешно обработать повтор', async () => {
    const repository = createFixtureCatalogRepository(createCatalogFixtures());
    const failOnce = vi.fn(repository.searchPublished).mockRejectedValueOnce(new Error('private database connection detail'));
    const onInternalError = vi.fn();
    const app = await listenForTest({ repository: { ...repository, searchPublished: failOnce }, onInternalError });
    try {
      const response = await fetch(`${app.url}/api/recipes`);
      expect(response.status).toBe(500);
      const text = await response.text();
      expect(text).not.toContain('private database');
      expect(JSON.parse(text).error.code).toBe('INTERNAL_ERROR');
      expect(onInternalError).toHaveBeenCalledWith({ code: 'INTERNAL_ERROR', path: '/api/recipes' });
      expect((await fetch(`${app.url}/api/recipes`)).status).toBe(200);
    } finally { await app.close(); }
  });

  it('не выдаёт лишние поля из адаптера в карточках и справочнике', async () => {
    const repository = createFixtureCatalogRepository(createCatalogFixtures());
    const app = await listenForTest({ repository: {
      async searchPublished(query, context) {
        const result = await repository.searchPublished(query, context);
        return { ...result, internal: 'private', items: result.items.map((item) => ({ ...item, internal: 'private' })) };
      },
      async getProducts(context) {
        const result = await repository.getProducts(context);
        return { items: result.items.map((item) => ({ ...item, internal: 'private' })) };
      },
    } });
    try {
      for (const path of ['/api/recipes', '/api/products']) {
        expect(await (await fetch(`${app.url}${path}`)).text()).not.toContain('private');
      }
    } finally { await app.close(); }
  });

  it('передаёт отмену в адаптер при отключении клиента', async () => {
    let observed: AbortSignal | undefined;
    const repository = createProductionCatalogRepository(null);
    const app = await listenForTest({ repository: { ...repository,
      async searchPublished(_query, { signal }) {
        observed = signal;
        return new Promise((_resolve, reject) => {
          signal!.addEventListener('abort', () => reject(signal!.reason), { once: true });
        });
      },
    } });
    try {
      const controller = new AbortController();
      const pending = fetch(`${app.url}/api/recipes`, { signal: controller.signal }).catch((error: unknown) => error);
      await vi.waitFor(() => expect(observed).toBeDefined());
      controller.abort();
      expect(await pending).toMatchObject({ name: 'AbortError' });
      await vi.waitFor(() => expect(observed!.aborted).toBe(true));
    } finally { await app.close(); }
  });
});
