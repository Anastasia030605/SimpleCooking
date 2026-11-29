import { useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { hasCatalogParams, readCatalogQuery, writeCatalogQuery } from './catalog-query';
import type { CatalogQuery } from './catalog-query';

export function useCatalogQuery() {
  const [params, setParams] = useSearchParams();
  const query = useMemo(() => readCatalogQuery(params), [params]);

  function updateQuery(patch: Partial<CatalogQuery>, replace = false): void {
    setParams((current) => writeCatalogQuery({ ...readCatalogQuery(current), ...patch }, current), { replace });
  }

  function resetQuery(): void {
    setParams((current) => writeCatalogQuery(readCatalogQuery(new URLSearchParams()), current));
  }

  return { query, updateQuery, resetQuery, hasQuery: hasCatalogParams(params) };
}
