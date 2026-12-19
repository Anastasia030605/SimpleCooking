import { describe, expect, it, vi } from 'vitest';
import type { CatalogRequest, CatalogResponse } from '../domain/catalog';
import { createCatalogApi } from './catalogApi';
import { CatalogParameterError } from '../features/recipes/catalog-api-query';

const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const request: CatalogRequest = {
  q: '', maxMinutes: null, category: '', include: [], exclude: [], mode: 'all', sort: 'default', page: 1, pageSize: 12,
};
const response: CatalogResponse = {
  items: [{ id: 'salad', title: 'Салат', category: 'Салаты', prepTimeMinutes: 10, cookTimeMinutes: 0,
    baseServings: 2, createdAt: '2026-12-19T09:00:00.000Z' }],
  total: 1, page: 1, pageSize: 12,
  meta: { categories: [{ value: 'салаты', label: 'Салаты' }, { value: 'супы', label: 'Супы' }] },
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('Клиент серверного каталога', () => {
  it('передаёт условия, сигнал отмены и сохраняет серверные категории независимо от карточек', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json(response));
    const signal = new AbortController().signal;
    const result = await createCatalogApi(fetcher).getRecipes({ ...request, q: ' Салат & сыр ', include: [id] }, signal);
    const url = new URL(fetcher.mock.calls[0][0] as string, 'https://example.test');
    expect(url.pathname).toBe('/api/recipes');
    expect(url.searchParams.get('q')).toBe('Салат & сыр');
    expect(url.searchParams.getAll('include')).toEqual([id]);
    expect(fetcher.mock.calls[0][1]?.signal).toBe(signal);
    expect(result).toEqual(response);
    expect(result.meta.categories).toHaveLength(2);
  });

  it('читает полный справочник отдельным запросом без параметров выдачи', async () => {
    const products = { items: [{ id, name: 'Помидор', aliases: ['Томаты'] }] };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json(products));
    expect(await createCatalogApi(fetcher).getProducts()).toEqual(products);
    expect(fetcher.mock.calls[0][0]).toBe('/api/products');
  });

  it('не обращается к localStorage и не подмешивает локальные рецепты', async () => {
    localStorage.setItem('simpleCooking.recipes.v1', '{повреждённые локальные данные');
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ ...response, items: [], total: 0 }));
    expect((await createCatalogApi(fetcher).getRecipes(request)).items).toEqual([]);
  });

  it('сохраняет код, сообщение, HTTP-статус и детали ошибки сервера', async () => {
    const detail = { field: 'exclude', code: 'UNKNOWN_PRODUCT', message: 'Продукт отсутствует.', value: id };
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ error: {
      code: 'UNKNOWN_PRODUCT', message: 'Проверьте продукты.', details: [detail],
    } }, 400));
    await expect(createCatalogApi(fetcher).getRecipes(request)).rejects.toMatchObject({
      code: 'UNKNOWN_PRODUCT', status: 400, message: 'Проверьте продукты.', details: [detail],
    });
  });

  it('отклоняет некорректный запрос до сети', async () => {
    const fetcher = vi.fn<typeof fetch>();
    await expect(createCatalogApi(fetcher).getRecipes({ ...request, include: ['Томаты'] })).rejects.toBeInstanceOf(CatalogParameterError);
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    { ...response, total: '1' },
    { ...response, total: 0 },
    { ...response, total: 2, items: [response.items[0], response.items[0]] },
    { ...response, total: 1, items: [] },
    { ...response, meta: {} },
    { ...response, items: [{ ...response.items[0], prepTimeMinutes: -1 }] },
    { ...response, items: [{ ...response.items[0], createdAt: 'bad' }] },
    { ...response, items: [{ ...response.items[0], image: { url: 'https://example.test/image' } }] },
    { ...response, page: 2, total: 0, items: [] },
  ])('не выдаёт нарушенный контракт за успешную загрузку: %j', async (body) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json(body));
    await expect(createCatalogApi(fetcher).getRecipes(request)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it('принимает страницу за концом списка с действительным total', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json({ ...response, page: 2, items: [] }));
    expect(await createCatalogApi(fetcher).getRecipes({ ...request, page: 2 })).toMatchObject({ items: [], total: 1, page: 2 });
  });

  it.each([
    { items: [{ id, name: 'Томат' }] },
    { items: [{ id: 'Томат', name: 'Томат', aliases: [] }] },
    { items: [{ id, name: 'Томат', aliases: [] }, { id: id.toUpperCase(), name: 'Томаты', aliases: [] }] },
  ])('отклоняет повреждённый или неоднозначный по ID справочник', async (body) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(json(body));
    await expect(createCatalogApi(fetcher).getProducts()).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
  });

  it.each([200, 503])('обрабатывает HTML вместо JSON при HTTP %s', async (status) => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response('<html>proxy error</html>', { status }));
    await expect(createCatalogApi(fetcher).getRecipes(request)).rejects.toMatchObject({
      code: status === 200 ? 'INVALID_RESPONSE' : 'HTTP_ERROR', status,
    });
  });

  it('отличает отсутствие сети от отмены запроса', async () => {
    const fetcher = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(createCatalogApi(fetcher).getProducts()).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
    const controller = new AbortController(); controller.abort();
    const abort = new DOMException('Aborted', 'AbortError');
    fetcher.mockRejectedValueOnce(abort);
    await expect(createCatalogApi(fetcher).getProducts(controller.signal)).rejects.toBe(abort);
  });
});
