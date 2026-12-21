import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '../../components/Button';
import { Input } from '../../components/Input';
import { Select } from '../../components/Select';
import { RecipeCard } from '../../components/RecipeCard';
import type { CategoryOption, RecipeCardDto } from '../../domain/catalog';
import { IngredientPicker } from './IngredientPicker';
import type { CatalogQuery } from './catalog-query';
import type { IngredientOption, RecipeSort } from './recipe-filters';
import type { useCatalogInputs } from './useCatalogInputs';

interface CatalogViewProps {
  query: CatalogQuery;
  updateQuery: (patch: Partial<CatalogQuery>, replace?: boolean) => void;
  inputs: ReturnType<typeof useCatalogInputs>;
  hasQuery: boolean;
  categoryOptions: CategoryOption[];
  ingredientOptions: IngredientOption[];
  productsStatus: 'hidden' | 'loading' | 'ready' | 'error';
  productsError?: string;
  retryProducts?: () => void;
  status: 'loading' | 'ready' | 'error' | 'blocked';
  recipes: RecipeCardDto[];
  total: number;
  error?: string | null;
  retry: () => void;
  catalogSearch: string;
  filtersDisabled?: boolean;
  filterNotice?: ReactNode;
  resultNotice?: ReactNode;
  notice?: ReactNode;
  showCreateLink?: boolean;
  searchLimit?: number;
  minutesLimit?: number;
  pagination?: ReactNode;
}

/** Общая разметка существующего каталога; получение данных остаётся в отдельных контроллерах. */
export function CatalogView({ query, updateQuery, inputs, hasQuery, categoryOptions, ingredientOptions,
  productsStatus, productsError, retryProducts, status, recipes, total, error, retry, catalogSearch,
  filtersDisabled = false, filterNotice, resultNotice, notice, showCreateLink = true, searchLimit, minutesLimit, pagination }: CatalogViewProps) {
  const { search, category, sort, ingredients } = query;
  const { maxMinutes, minutesError, ingredientSearch, setIngredientSearch, changeMaxMinutes, resetFilters } = inputs;
  const hasFilters = hasQuery || maxMinutes !== '' || ingredientSearch !== '';
  function toggleIngredient(group: 'included' | 'excluded', value: string): void {
    const opposite = group === 'included' ? 'excluded' : 'included';
    const selected = ingredients[group];
    updateQuery({ ingredients: { ...ingredients,
      [opposite]: ingredients[opposite].filter((id) => id !== value),
      [group]: selected.includes(value) ? selected.filter((id) => id !== value) : [...selected, value],
    } });
  }
  return (
    <div className="catalog-page">
      <section className="page-intro" aria-labelledby="catalog-title">
        <p className="eyebrow">Найдите идею</p>
        <h1 id="catalog-title">Что приготовим сегодня?</h1>
        <p>Выбирайте рецепт по типу блюда, названию, ингредиентам и времени, которое есть на готовку.</p>
      </section>
      {notice}
      <div className="catalog-layout">
        <aside className="filter-panel" aria-labelledby="filters-title">
          <h2 id="filters-title" tabIndex={-1}>Фильтры</h2>
          {filterNotice}
          <Input label="Название блюда" name="search" type="search" placeholder="Например, паста"
            value={search} disabled={filtersDisabled} maxLength={searchLimit}
            onChange={(event) => updateQuery({ search: event.target.value }, true)} />
          <Select label="Тип блюда" name="category" value={category} disabled={filtersDisabled}
            onChange={(event) => updateQuery({ category: event.target.value })}
            options={[{ value: '', label: 'Все типы' }, ...categoryOptions]} />
          <Input label="Максимальное время, минут" name="maxMinutes" type="number" min="1" max={minutesLimit}
            step="1" inputMode="numeric" placeholder="Например, 30" value={maxMinutes}
            disabled={filtersDisabled} onChange={(event) => changeMaxMinutes(event.target.value)} error={minutesError} />
          <p className="filter-panel__hint">Учитываем подготовку и приготовление.</p>
          {productsStatus === 'loading' && <p role="status">Загружаем продукты…</p>}
          {productsStatus === 'error' && <div role="alert" className="message-panel">
            <h3>Не удалось загрузить продукты</h3><p>{productsError}</p>
            <Button type="button" onClick={retryProducts}>Повторить загрузку продуктов</Button>
          </div>}
          {productsStatus === 'ready' && !filtersDisabled && (
            <IngredientPicker options={ingredientOptions} filters={ingredients} search={ingredientSearch}
              onSearchChange={setIngredientSearch} onToggle={toggleIngredient}
              onModeChange={(mode) => updateQuery({ ingredients: { ...ingredients, mode } })} />
          )}
          <Button type="button" variant="secondary" onClick={resetFilters} disabled={!hasFilters}>Сбросить фильтры</Button>
        </aside>
        <section className="catalog-results" aria-labelledby="results-title" aria-busy={status === 'loading'}>
          <div className="catalog-results__heading">
            <h2 id="results-title" tabIndex={-1}>Рецепты</h2>
            <p className="result-count" role="status" aria-atomic="true">{status === 'ready' && !minutesError ? `Найдено: ${total}` : ''}</p>
          </div>
          <Select className="catalog-results__sort" label="Сортировка" name="sort" value={sort} disabled={filtersDisabled}
            onChange={(event) => updateQuery({ sort: event.target.value as RecipeSort })}
            options={[
              { value: 'default', label: 'По умолчанию' }, { value: 'fastest', label: 'Сначала быстрые' },
              { value: 'newest', label: 'Сначала новые' },
            ]} />
          {status === 'loading' && !minutesError && <p role="status">Загружаем рецепты…</p>}
          {status === 'error' && !minutesError && <div className="message-panel" role="alert">
            <h3>Не удалось открыть каталог</h3><p>{error}</p>
            <Button type="button" onClick={retry}>Повторить</Button>
          </div>}
          {minutesError && <div className="message-panel" role="status"><p>Исправьте время приготовления, чтобы увидеть результаты.</p></div>}
          {!minutesError && resultNotice}
          {status === 'ready' && !minutesError && recipes.length === 0 && <div className="message-panel" role="status">
            <h3>Рецепты не найдены</h3>
            <p>Попробуйте выбрать другой тип блюда, изменить название, увеличить время или изменить выбранные ингредиенты.</p>
            <Button type="button" variant="secondary" onClick={resetFilters}>Показать все рецепты</Button>
          </div>}
          {status === 'ready' && !minutesError && recipes.length > 0 && <div className="recipe-grid">
            {recipes.map((recipe) => <RecipeCard key={recipe.id} recipe={recipe} catalogSearch={catalogSearch} />)}
          </div>}
          {!minutesError && pagination}
        </section>
      </div>
      {showCreateLink && <div className="catalog-footer">
        <p>Есть свой проверенный рецепт?</p><Link className="button button--primary" to="/recipes/new">Добавить рецепт</Link>
      </div>}
    </div>
  );
}
