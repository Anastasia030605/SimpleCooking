import { useEffect, useState } from 'react';
import type { Product } from '../domain/recipe';
import { catalogApi, CatalogApiError } from './catalogApi';
import type { CatalogApi } from './catalogApi';

type ProductsState =
  | { status: 'loading'; products: undefined; error: null }
  | { status: 'ready'; products: Product[]; error: null }
  | { status: 'error'; products: undefined; error: CatalogApiError };
const loading: ProductsState = { status: 'loading', products: undefined, error: null };

/** Независимый полный справочник; не перезапрашивается при каждом изменении фильтров. */
export function useCatalogProducts(api: CatalogApi = catalogApi) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ api: CatalogApi; attempt: number; state: ProductsState } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    setResult({ api, attempt, state: loading });
    void api.getProducts(controller.signal).then(({ items }) => {
      if (active) setResult({ api, attempt, state: { status: 'ready', products: items, error: null } });
    }).catch((error: unknown) => {
      if (!active) return;
      setResult({ api, attempt, state: { status: 'error', products: undefined,
        error: error instanceof CatalogApiError ? error
          : new CatalogApiError('NETWORK_ERROR', 'Не удалось загрузить список продуктов. Попробуйте ещё раз.'),
      } });
    });
    return () => { active = false; controller.abort(); };
  }, [api, attempt]);
  const state = result?.api === api && result.attempt === attempt ? result.state : loading;
  return { ...state, retry: () => setAttempt((value) => value + 1) };
}
