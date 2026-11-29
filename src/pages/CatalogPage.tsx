import { useMemo, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button } from '../components/Button';
import { Input } from '../components/Input';
import { RecipeCard } from '../components/RecipeCard';
import { Select } from '../components/Select';
import { useRecipes } from '../data/useRecipes';
import { IngredientPicker } from '../features/recipes/IngredientPicker';
import { filterRecipes, getCategoryOptions, getIngredientOptions, sortRecipes } from '../features/recipes/recipe-filters';
import type { RecipeSort } from '../features/recipes/recipe-filters';
import { parseMaxMinutes } from '../features/recipes/catalog-query';
import { useCatalogQuery } from '../features/recipes/useCatalogQuery';

export function CatalogPage() {
  const { status, recipes, error, retry } = useRecipes();
  const location = useLocation();
  const { query, updateQuery, resetQuery, hasQuery } = useCatalogQuery();
  const { search, maxMinutes: minutes, ingredients, category, sort } = query;
  const [ingredientSearch, setIngredientSearch] = useState('');
  // Неверный ввод остаётся в поле; в ссылку попадают только применённые условия.
  // При переходе по истории поле снова отражает URL, а не незавершённый ввод.
  const [minutesDraft, setMinutesDraft] = useState<{ key: string; value: string } | null>(null);
  if (minutesDraft && minutesDraft.key !== location.key) setMinutesDraft(null);
  const maxMinutes = minutesDraft?.key === location.key ? minutesDraft.value : String(minutes ?? '');
  const minutesError = maxMinutes !== '' && parseMaxMinutes(maxMinutes) === null
    ? 'Введите целое число больше нуля.'
    : undefined;

  const categoryOptions = useMemo(() => getCategoryOptions(recipes, category), [recipes, category]);
  const ingredientOptions = useMemo(
    () => getIngredientOptions(recipes, [...ingredients.included, ...ingredients.excluded]),
    [recipes, ingredients.included, ingredients.excluded],
  );
  const visibleRecipes = useMemo(
    () => sortRecipes(filterRecipes(recipes, query), sort),
    [recipes, query, sort],
  );
  const hasFilters = hasQuery || maxMinutes !== '' || ingredientSearch !== '';

  function toggleIngredient(group: 'included' | 'excluded', value: string): void {
    const opposite = group === 'included' ? 'excluded' : 'included';
    const selected = ingredients[group];
    updateQuery({ ingredients: { ...ingredients,
      [opposite]: ingredients[opposite].filter((name) => name !== value),
      [group]: selected.includes(value) ? selected.filter((name) => name !== value) : [...selected, value],
    } });
  }

  function changeMaxMinutes(value: string): void {
    const nextMinutes = parseMaxMinutes(value);
    if (value !== '' && nextMinutes === null) {
      setMinutesDraft({ key: location.key, value });
      return;
    }
    setMinutesDraft(null);
    updateQuery({ maxMinutes: nextMinutes }, true);
  }

  function resetFilters(): void {
    setMinutesDraft(null);
    setIngredientSearch('');
    resetQuery();
  }

  return (
    <div className="catalog-page">
      <section className="page-intro" aria-labelledby="catalog-title">
        <p className="eyebrow">Найдите идею</p>
        <h1 id="catalog-title">Что приготовим сегодня?</h1>
        <p>Выбирайте рецепт по типу блюда, названию, ингредиентам и времени, которое есть на готовку.</p>
      </section>

      <div className="catalog-layout">
        <aside className="filter-panel" aria-labelledby="filters-title">
          <h2 id="filters-title">Фильтры</h2>
          <Input
            label="Название блюда"
            name="search"
            type="search"
            placeholder="Например, паста"
            value={search}
            onChange={(event) => updateQuery({ search: event.target.value }, true)}
          />
          <Select label="Тип блюда" name="category" value={category}
            onChange={(event) => updateQuery({ category: event.target.value })}
            options={[{ value: '', label: 'Все типы' }, ...categoryOptions]} />
          <Input
            label="Максимальное время, минут"
            name="maxMinutes"
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            placeholder="Например, 30"
            value={maxMinutes}
            onChange={(event) => changeMaxMinutes(event.target.value)}
            error={minutesError}
          />
          <p className="filter-panel__hint">Учитываем подготовку и приготовление.</p>
          {status === 'ready' && (
            <IngredientPicker options={ingredientOptions} filters={ingredients} search={ingredientSearch}
              onSearchChange={setIngredientSearch} onToggle={toggleIngredient}
              onModeChange={(mode) => updateQuery({ ingredients: { ...ingredients, mode } })} />
          )}
          <Button
            type="button"
            variant="secondary"
            onClick={resetFilters}
            disabled={!hasFilters}
          >
            Сбросить фильтры
          </Button>
        </aside>

        <section className="catalog-results" aria-labelledby="results-title">
          <div className="catalog-results__heading">
            <h2 id="results-title">Рецепты</h2>
            {status === 'ready' && !minutesError && (
              <p className="result-count" role="status">
                Найдено: {visibleRecipes.length}
              </p>
            )}
          </div>
          <Select className="catalog-results__sort" label="Сортировка" name="sort" value={sort}
            onChange={(event) => updateQuery({ sort: event.target.value as RecipeSort })}
            options={[
              { value: 'default', label: 'По умолчанию' },
              { value: 'fastest', label: 'Сначала быстрые' },
              { value: 'newest', label: 'Сначала новые' },
            ]} />

          {status === 'loading' && <p role="status">Загружаем рецепты…</p>}

          {status === 'error' && (
            <div className="message-panel" role="alert">
              <h3>Не удалось открыть каталог</h3>
              <p>{error}</p>
              <Button type="button" onClick={retry}>Повторить</Button>
            </div>
          )}

          {status === 'ready' && minutesError && (
            <div className="message-panel" role="status">
              <p>Исправьте время приготовления, чтобы увидеть результаты.</p>
            </div>
          )}

          {status === 'ready' && !minutesError && visibleRecipes.length === 0 && (
            <div className="message-panel" role="status">
              <h3>Рецепты не найдены</h3>
              <p>Попробуйте выбрать другой тип блюда, изменить название, увеличить время или изменить выбранные ингредиенты.</p>
              <Button type="button" variant="secondary" onClick={resetFilters}>
                Показать все рецепты
              </Button>
            </div>
          )}

          {status === 'ready' && !minutesError && visibleRecipes.length > 0 && (
            <div className="recipe-grid">
              {visibleRecipes.map((recipe) => <RecipeCard key={recipe.id} recipe={recipe} catalogSearch={location.search} />)}
            </div>
          )}
        </section>
      </div>

      <div className="catalog-footer">
        <p>Есть свой проверенный рецепт?</p>
        <Link className="button button--primary" to="/recipes/new">Добавить рецепт</Link>
      </div>
    </div>
  );
}
