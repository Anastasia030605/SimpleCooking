import { useCallback, useEffect, useState } from 'react';
import { ApiRequestError, apiRequest } from './apiRequest';

interface Resource<T> {
  key: string;
  status: 'idle' | 'loading' | 'ready' | 'error' | 'not-found';
  data: T | null;
  error: string | null;
}

/** Changing accounts discards a previous user's private data immediately. */
export function useApiResource<T>(url: string | null, scope = '') {
  const [revision, setRevision] = useState(0);
  const key = `${scope}:${url}:${revision}`;
  const [result, setResult] = useState<Resource<T>>({ key: '', status: 'idle', data: null, error: null });
  const retry = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    setResult({ key, status: 'loading', data: null, error: null });
    apiRequest<T>(url, { signal: controller.signal }).then(data => {
      if (!controller.signal.aborted) setResult({ key, status: 'ready', data, error: null });
    }).catch((error: unknown) => {
      if (!controller.signal.aborted) setResult({ key,
        status: error instanceof ApiRequestError && error.status === 404 ? 'not-found' : 'error', data: null,
        error: error instanceof Error ? error.message : 'Не удалось загрузить данные. Попробуйте ещё раз.',
      });
    });
    return () => controller.abort();
  }, [url, key]);
  if (!url || result.key !== key) return { status: url ? 'loading' as const : 'idle' as const, data: null, error: null, retry };
  return { ...result, retry };
}
