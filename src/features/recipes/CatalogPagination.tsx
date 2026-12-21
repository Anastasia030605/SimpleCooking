import { Button } from '../../components/Button';
import { CATALOG_LIMITS } from '../../domain/catalog';

interface CatalogPaginationProps {
  page: number;
  pageSize: number;
  total?: number;
  onPage: (page: number) => void;
  onRefresh: () => void;
}

/** Не накапливает страницы: каждый переход читает актуальную выдачу целиком. */
export function CatalogPagination({ page, pageSize, total, onPage, onRefresh }: CatalogPaginationProps) {
  const ready = total !== undefined;
  const pages = ready ? Math.max(1, Math.ceil(total / pageSize)) : 1;
  function act(action: () => void): void {
    // Контрол может стать disabled после перехода. Оставляем фокус на начале выдачи.
    document.getElementById('results-title')?.focus();
    action();
  }
  return <nav className="catalog-pagination" aria-label="Страницы рецептов">
    <p className="catalog-pagination__summary" role="status" aria-atomic="true">
      {ready && <>Страница {page} из {pages}{total > 0 && <> · Рецепты {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} из {total}</>}</>}
    </p>
    <div className="catalog-pagination__actions">
      <Button type="button" variant="secondary" disabled={!ready || page <= 1}
        onClick={() => act(() => onPage(page - 1))}>Предыдущая страница</Button>
      <Button type="button" variant="secondary" disabled={!ready || page >= pages || page >= CATALOG_LIMITS.page}
        onClick={() => act(() => onPage(page + 1))}>Следующая страница</Button>
      <Button type="button" variant="secondary" disabled={!ready} onClick={() => act(onRefresh)}>Обновить выдачу</Button>
    </div>
    {ready && page >= CATALOG_LIMITS.page && pages > page && <p>Достигнут предел страниц. Уточните фильтры.</p>}
  </nav>;
}
