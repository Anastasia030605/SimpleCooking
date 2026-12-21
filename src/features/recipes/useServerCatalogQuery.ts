import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { Product } from '../../domain/recipe';
import type { CatalogRequest } from '../../domain/catalog';
import { CATALOG_API_PARAMS, readCatalogApiParams } from '../../domain/catalog-query';
import { readCatalogQuery } from './catalog-query';
import type { CatalogQuery } from './catalog-query';
import { readCatalogApiUrl, updateCatalogRequest, writeCatalogApiUrl } from './catalog-api-query';
import type { CatalogUrlIssue } from './catalog-api-query';

export function useServerCatalogQuery(products?: readonly Product[]) {
  const [params, setParams] = useSearchParams();
  const [migrated, setMigrated] = useState(false);
  const source = params.toString();
  const resolution = useMemo(() => readCatalogApiUrl(params, products), [params, products]);
  const request = resolution.status === 'ready' ? resolution.request : null;
  const canonical = request ? writeCatalogApiUrl({ ...request, q: params.get('q') ?? '' }, params).toString() : null;
  const wasMigrated = resolution.status === 'ready' && resolution.migrated;

  useEffect(() => {
    if (canonical === null || canonical === source) return;
    if (wasMigrated) setMigrated(true);
    // Не затираем URL, если пользователь уже изменил условия или перешёл по истории.
    setParams((current) => current.toString() === source ? new URLSearchParams(canonical) : current, { replace: true });
  }, [canonical, source, wasMigrated, setParams]);

  const query: CatalogQuery = request ? {
    search: params.get('q') ?? '', maxMinutes: request.maxMinutes, category: request.category, sort: request.sort,
    ingredients: { included: request.include, excluded: request.exclude, mode: request.mode },
  } : readCatalogQuery(params);

  function updateQuery(patch: Partial<CatalogQuery>, replace = false): void {
    setMigrated(false);
    setParams((current) => {
      const ready = readCatalogApiUrl(current, products);
      if (ready.status !== 'ready') return current;
      const update: Partial<CatalogRequest> = {
        ...(patch.search === undefined ? {} : { q: patch.search }),
        ...(patch.maxMinutes === undefined ? {} : { maxMinutes: patch.maxMinutes }),
        ...(patch.category === undefined ? {} : { category: patch.category }),
        ...(patch.sort === undefined ? {} : { sort: patch.sort }),
        ...(patch.ingredients === undefined ? {} : { include: patch.ingredients.included,
          exclude: patch.ingredients.excluded, mode: patch.ingredients.mode }),
      };
      const next = updateCatalogRequest(ready.request, update);
      return writeCatalogApiUrl({ ...next, q: patch.search ?? current.get('q') ?? '' }, current);
    }, { replace });
  }

  function resetQuery(): void {
    setMigrated(false);
    setParams((current) => writeCatalogApiUrl(readCatalogApiParams(new URLSearchParams()), current));
  }

  const setPage = useCallback((page: number, replace = false): void => {
    setParams((current) => {
      // Автокоррекция старого ответа не должна менять уже выбранные пользователем условия.
      if (current.toString() !== source) return current;
      const ready = readCatalogApiUrl(current, products);
      if (ready.status !== 'ready') return current;
      return writeCatalogApiUrl({ ...updateCatalogRequest(ready.request, { page }), q: current.get('q') ?? '' }, current);
    }, { replace });
  }, [products, source, setParams]);

  function removeIssue(issue: CatalogUrlIssue): void {
    if (issue.reason === 'unsupported-version' || issue.reason === 'products-required') return;
    setMigrated(false);
    setParams((current) => {
      const next = new URLSearchParams(current);
      if (issue.field === 'include' || issue.field === 'exclude') {
        const values = next.getAll(issue.field).filter((value) => value !== issue.value);
        next.delete(issue.field);
        values.forEach((value) => next.append(issue.field, value));
      } else next.delete(issue.field);
      next.delete('page');
      return next;
    });
    requestAnimationFrame(() => document.getElementById('filters-title')?.focus());
  }
  return { query, request, resolution, updateQuery, resetQuery, setPage, removeIssue, migrated,
    hasQuery: [...CATALOG_API_PARAMS, 'catalogVersion'].some((key) => params.has(key)) };
}
