import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { catalogApi } from '../data/catalogApi';
import type { CatalogApi } from '../data/catalogApi';
import { useCatalogProducts } from '../data/useCatalogProducts';
import { useCatalogRecipes } from '../data/useCatalogRecipes';
import { CATALOG_LIMITS } from '../domain/catalog';
import type { CategoryOption } from '../domain/catalog';
import { CatalogView } from '../features/recipes/CatalogView';
import { CatalogUrlIssues } from '../features/recipes/CatalogUrlIssues';
import { CatalogPagination } from '../features/recipes/CatalogPagination';
import { getProductOptions } from '../features/recipes/recipe-filters';
import { useCatalogInputs } from '../features/recipes/useCatalogInputs';
import { useServerCatalogQuery } from '../features/recipes/useServerCatalogQuery';

/** Подключать к /recipes одновременно с серверным чтением страницы рецепта. App пока остаётся локальным. */
export function ServerCatalogPage({ api = catalogApi }: { api?: CatalogApi }) {
  const location = useLocation();
  const products = useCatalogProducts(api);
  const url = useServerCatalogQuery(products.products);
  const inputs = useCatalogInputs(url.query.maxMinutes,
    (maxMinutes) => url.updateQuery({ maxMinutes }, true), url.resetQuery, CATALOG_LIMITS.maxMinutes);
  const catalog = useCatalogRecipes(inputs.minutesError ? null : url.request, api);
  const lastPage = catalog.status === 'ready'
    ? Math.max(1, Math.ceil(catalog.response.total / catalog.response.pageSize)) : null;
  const correctingPage = lastPage !== null && url.request !== null && url.request.page > lastPage;
  const setPage = url.setPage;
  useEffect(() => {
    // После удаления/снятия с публикации total может уменьшиться. Не показываем ложную пустую выдачу.
    if (correctingPage && lastPage !== null) setPage(lastPage, true);
  }, [correctingPage, lastPage, setPage]);
  // Храним только полный справочник категорий из последнего принятого ответа, не старые карточки.
  const [categories, setCategories] = useState<{ api: CatalogApi; items: CategoryOption[] }>({ api, items: [] });
  useEffect(() => {
    if (catalog.status === 'ready') setCategories({ api, items: catalog.response.meta.categories });
  }, [api, catalog.status, catalog.response]);
  const categoryOptions = useMemo(() => {
    const options = categories.api === api ? [...categories.items] : [];
    if (url.query.category && !options.some(({ value }) => value === url.query.category)) {
      options.push({ value: url.query.category, label: url.query.category });
    }
    return options;
  }, [api, categories, url.query.category]);
  const ingredientOptions = useMemo(() => getProductOptions(products.products ?? []), [products.products]);
  const issues = url.resolution.status === 'blocked'
    ? url.resolution.issues.filter(({ reason }) => reason !== 'products-required') : [];
  const blocked = url.resolution.status === 'blocked';
  function retry(): void {
    document.getElementById('results-title')?.focus();
    if (catalog.error?.code === 'UNKNOWN_PRODUCT') products.retry();
    catalog.retry();
  }
  return <CatalogView query={url.query} updateQuery={url.updateQuery} inputs={inputs} hasQuery={url.hasQuery}
    categoryOptions={categoryOptions} ingredientOptions={ingredientOptions}
    productsStatus={products.status} productsError={products.error?.message} retryProducts={products.retry}
    status={blocked || catalog.status === 'idle' ? 'blocked' : correctingPage ? 'loading' : catalog.status}
    recipes={catalog.response?.items ?? []} total={catalog.response?.total ?? 0}
    error={catalog.error?.message} retry={retry} catalogSearch={location.search}
    filtersDisabled={blocked} showCreateLink={false} searchLimit={CATALOG_LIMITS.q} minutesLimit={CATALOG_LIMITS.maxMinutes}
    pagination={url.request && <CatalogPagination page={url.request.page} pageSize={url.request.pageSize}
      total={catalog.status === 'ready' && !correctingPage ? catalog.response.total : undefined}
      onPage={setPage} onRefresh={catalog.retry} />}
    notice={url.migrated && <p className="form-notice" role="status">Ссылка обновлена: продукты сопоставлены со справочником.</p>}
    filterNotice={issues.length > 0 && <CatalogUrlIssues issues={issues} onRemove={url.removeIssue} />}
    resultNotice={blocked && <p role="status" className="message-panel">
      {issues.length > 0 ? 'Проверьте условия ссылки, чтобы увидеть результаты.'
        : products.status === 'error' ? 'Повторите загрузку продуктов, чтобы применить выбранные условия.'
          : 'Проверяем выбранные продукты…'}
    </p>} />;
}
