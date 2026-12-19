import { useEffect, useMemo, useState } from 'react';
import type { CatalogRequest, CatalogResponse } from '../domain/catalog';
import { toCatalogApiParams } from '../features/recipes/catalog-api-query';
import { catalogApi, CatalogApiError } from './catalogApi';
import type { CatalogApi } from './catalogApi';

type CatalogState =
  | { status: 'idle' | 'loading'; response: null; error: null }
  | { status: 'ready'; response: CatalogResponse; error: null }
  | { status: 'error'; response: null; error: CatalogApiError };
const loading: CatalogState = { status: 'loading', response: null, error: null };

/** Будущее подключение каталога. Не заменяет общий локальный useRecipes. null блокирует запрос. */
export function useCatalogRecipes(request: CatalogRequest | null, api: CatalogApi = catalogApi) {
  const key = request === null ? null : toCatalogApiParams(request).toString();
  // Зависимость от содержимого параметров, а не от нового объекта на каждом рендере.
  const stableRequest = useMemo(() => request, [key]);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; attempt: number; api: CatalogApi; state: CatalogState } | null>(null);

  useEffect(() => {
    if (key === null || stableRequest === null) return;
    const controller = new AbortController();
    let active = true;
    setResult({ key, attempt, api, state: loading });
    void api.getRecipes(stableRequest, controller.signal).then((response) => {
      if (active) setResult({ key, attempt, api, state: { status: 'ready', response, error: null } });
    }).catch((error: unknown) => {
      if (!active) return;
      setResult({ key, attempt, api, state: {
        status: 'error', response: null,
        error: error instanceof CatalogApiError ? error
          : new CatalogApiError('NETWORK_ERROR', 'Не удалось загрузить каталог. Попробуйте ещё раз.'),
      } });
    });
    return () => { active = false; controller.abort(); };
  }, [key, stableRequest, attempt, api]);

  const state: CatalogState = key === null ? { status: 'idle', response: null, error: null }
    : result?.key === key && result.attempt === attempt && result.api === api ? result.state : loading;
  return { ...state, retry: () => setAttempt((value) => value + 1) };
}
