import { useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { useRecipes } from '../data/useRecipes';
import { CatalogView } from '../features/recipes/CatalogView';
import { filterRecipes, getCategoryOptions, getIngredientOptions, sortRecipes } from '../features/recipes/recipe-filters';
import { useCatalogQuery } from '../features/recipes/useCatalogQuery';
import { useCatalogInputs } from '../features/recipes/useCatalogInputs';

/** Действующий локальный маршрут до совместного подключения каталога и страницы рецепта к API. */
export function CatalogPage() {
  const { status, recipes, error, retry } = useRecipes();
  const location = useLocation();
  const { query, updateQuery, resetQuery, hasQuery } = useCatalogQuery();
  const inputs = useCatalogInputs(query.maxMinutes, (maxMinutes) => updateQuery({ maxMinutes }, true), resetQuery);
  const categoryOptions = useMemo(() => getCategoryOptions(recipes, query.category), [recipes, query.category]);
  const ingredientOptions = useMemo(
    () => getIngredientOptions(recipes, [...query.ingredients.included, ...query.ingredients.excluded]),
    [recipes, query.ingredients.included, query.ingredients.excluded],
  );
  const visibleRecipes = useMemo(() => sortRecipes(filterRecipes(recipes, query), query.sort), [recipes, query]);
  return <CatalogView query={query} updateQuery={updateQuery} inputs={inputs} hasQuery={hasQuery}
    categoryOptions={categoryOptions} ingredientOptions={ingredientOptions}
    productsStatus={status === 'ready' ? 'ready' : 'hidden'} status={status}
    recipes={visibleRecipes} total={visibleRecipes.length} error={error} retry={retry} catalogSearch={location.search} />;
}
