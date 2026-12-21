import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ProductsResponse } from '../domain/catalog';
import { CatalogApiError } from './catalogApi';
import type { CatalogApi } from './catalogApi';
import { useCatalogProducts } from './useCatalogProducts';

function makeApi() {
  return { getRecipes: vi.fn<CatalogApi['getRecipes']>(), getProducts: vi.fn<CatalogApi['getProducts']>() };
}
describe('Полный серверный справочник продуктов', () => {
  it('повторяет загрузку после ошибки и отменяет запрос при размонтировании', async () => {
    const api = makeApi();
    api.getProducts.mockRejectedValueOnce(new CatalogApiError('SERVICE_UNAVAILABLE', 'Недоступно', 503))
      .mockResolvedValueOnce({ items: [] });
    const { result, unmount } = renderHook(() => useCatalogProducts(api));
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.products).toBeUndefined();
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.products).toEqual([]);
    const signal = api.getProducts.mock.calls[1][0];
    unmount(); expect(signal?.aborted).toBe(true);
  });

  it('игнорирует поздний ответ предыдущего источника', async () => {
    const old = makeApi(); const latest = makeApi();
    let resolve!: (value: ProductsResponse) => void;
    old.getProducts.mockReturnValue(new Promise((done) => { resolve = done; }));
    latest.getProducts.mockResolvedValue({ items: [] });
    const { result, rerender } = renderHook(({ api }) => useCatalogProducts(api), { initialProps: { api: old } });
    const signal = old.getProducts.mock.calls[0][0];
    rerender({ api: latest });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(signal?.aborted).toBe(true);
    await act(async () => resolve({ items: [{ id: 'old', name: 'Старый продукт', aliases: [] }] }));
    expect(result.current.products).toEqual([]);
  });
});
