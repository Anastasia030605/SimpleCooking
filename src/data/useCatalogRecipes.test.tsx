import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CatalogRequest, CatalogResponse } from '../domain/catalog';
import { CatalogApiError } from './catalogApi';
import type { CatalogApi } from './catalogApi';
import { useCatalogRecipes } from './useCatalogRecipes';

const request: CatalogRequest = {
  q: '', maxMinutes: null, category: '', include: [], exclude: [], mode: 'all', sort: 'default', page: 1, pageSize: 12,
};
const response: CatalogResponse = { items: [], total: 0, page: 1, pageSize: 12, meta: { categories: [] } };
function deferred() {
  let resolve!: (value: CatalogResponse) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<CatalogResponse>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}
function makeApi() {
  return { getRecipes: vi.fn<CatalogApi['getRecipes']>(), getProducts: vi.fn<CatalogApi['getProducts']>() };
}

describe('Отдельное серверное состояние каталога', () => {
  it('не запрашивает выдачу до разрешения URL и начинает загрузку после ready', async () => {
    const api = makeApi(); api.getRecipes.mockResolvedValue(response);
    const { result, rerender } = renderHook(({ query }: { query: CatalogRequest | null }) => useCatalogRecipes(query, api), {
      initialProps: { query: null as CatalogRequest | null },
    });
    expect(result.current.status).toBe('idle');
    expect(api.getRecipes).not.toHaveBeenCalled();
    rerender({ query: request });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.response).toEqual(response);
  });

  it.each(['success', 'error'])('отменяет предыдущий запрос и игнорирует его поздний %s даже при игнорировании AbortSignal транспортом', async (outcome) => {
    const old = deferred(); const latest = deferred(); const api = makeApi();
    api.getRecipes.mockReturnValueOnce(old.promise).mockReturnValueOnce(latest.promise);
    const { result, rerender } = renderHook(({ query }) => useCatalogRecipes(query, api), { initialProps: { query: request } });
    const oldSignal = api.getRecipes.mock.calls[0][1];
    rerender({ query: { ...request, q: 'салат' } });
    expect(oldSignal?.aborted).toBe(true);
    expect(result.current.status).toBe('loading');
    const fresh = { ...response, meta: { categories: [{ value: 'салаты', label: 'Салаты' }] } };
    await act(async () => { latest.resolve(fresh); });
    expect(result.current.response).toBe(fresh);
    await act(async () => {
      if (outcome === 'success') old.resolve(response);
      else old.reject(new CatalogApiError('INTERNAL_ERROR', 'Старая ошибка', 500));
    });
    expect(result.current.status).toBe('ready');
    expect(result.current.response).toBe(fresh);
    expect(result.current.error).toBeNull();
  });

  it('скрывает старую выдачу при изменении условий и повторяет текущие параметры после ошибки', async () => {
    const api = makeApi();
    api.getRecipes.mockResolvedValueOnce(response)
      .mockRejectedValueOnce(new CatalogApiError('SERVICE_UNAVAILABLE', 'Попробуйте ещё раз.', 503))
      .mockResolvedValueOnce(response);
    const { result, rerender } = renderHook(({ query }) => useCatalogRecipes(query, api), { initialProps: { query: request } });
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const current = { ...request, q: 'суп', maxMinutes: 30 };
    rerender({ query: current });
    expect(result.current.response).toBeNull();
    await waitFor(() => expect(result.current.status).toBe('error'));
    act(() => result.current.retry());
    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(api.getRecipes.mock.calls[2][0]).toEqual(current);
  });

  it('не запрашивает повторно тот же набор условий и отменяет запрос при размонтировании', async () => {
    const pending = deferred(); const api = makeApi(); api.getRecipes.mockReturnValue(pending.promise);
    const { rerender, unmount } = renderHook(({ query }) => useCatalogRecipes(query, api), { initialProps: { query: request } });
    rerender({ query: { ...request } });
    expect(api.getRecipes).toHaveBeenCalledTimes(1);
    const signal = api.getRecipes.mock.calls[0][1];
    unmount();
    expect(signal?.aborted).toBe(true);
    await act(async () => { pending.resolve(response); });
  });
});
