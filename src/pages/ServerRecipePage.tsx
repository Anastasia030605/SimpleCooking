import { useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { Button } from '../components/Button';
import { useApiResource } from '../data/useApiResource';
import { useAuth } from '../features/auth/AuthProvider';
import type { Ingredient, Recipe } from '../domain/recipe';
import { formatMinutes, getTotalTimeMinutes } from '../domain/recipe';
import { getRecipeCatalogHref } from '../features/recipes/catalog-query';

function formatIngredientAmount(ingredient: Ingredient, currentServings: number, baseServings: number): string {
  if (ingredient.amount === null) return ingredient.note ?? 'по вкусу';

  const newAmount = ingredient.amount * currentServings / baseServings;
  const amount = newAmount > 0 && newAmount < 0.1
    ? '< 0.1'
    : String(Math.round(newAmount * 100) / 100);
  return `${amount} ${ingredient.unit}`.trim();
}

function RecipeDetails({ recipe, actions }: { recipe: Recipe; actions?: ReactNode }) {
  const location = useLocation();
  const [currentServings, setCurrentServings] = useState(recipe.baseServings);
  const [announcement, setAnnouncement] = useState('');

  function changeServings(servings: number): void {
    const nextServings = Math.max(1, servings);
    setCurrentServings(nextServings);
    setAnnouncement(`Порций: ${nextServings}. Количество ингредиентов пересчитано.`);
  }


  return (
    <article className="recipe-page">
      {location.state?.saved && <p className="form-notice" role="status">Рецепт сохранён на сервере.</p>}
      {recipe.status === 'draft' && <p className="form-notice">Черновик — виден только вам.</p>}
      <Link className="back-link" to={getRecipeCatalogHref(location.search)}>← Вернуться в каталог</Link>
      <header className="page-intro recipe-page__intro">
        <p className="eyebrow">{recipe.category}</p>
        <div className="recipe-page__title-row">
          <h1>{recipe.title}</h1>

        </div>
        {recipe.description && <p>{recipe.description}</p>}
      </header>

      {recipe.image && <img className="recipe-page__image" src={recipe.image.url} alt={recipe.image.alt} />}

      <dl className="recipe-page__meta">
        <div><dt>Подготовка</dt><dd>{formatMinutes(recipe.prepTimeMinutes)}</dd></div>
        <div><dt>Приготовление</dt><dd>{formatMinutes(recipe.cookTimeMinutes)}</dd></div>
        <div><dt>Общее время</dt><dd>{formatMinutes(getTotalTimeMinutes(recipe))}</dd></div>
      </dl>

      {actions}

      <div className="recipe-page__content">
        <section className="recipe-page__section" aria-labelledby="ingredients-title">
          <h2 id="ingredients-title">Ингредиенты</h2>
          <div className="recipe-page__servings" role="group" aria-label="Количество порций">
            <Button
              type="button"
              variant="secondary"
              aria-label="Уменьшить порции"
              disabled={currentServings <= 1}
              onClick={() => changeServings(currentServings - 1)}
            >−</Button>
            <span className="recipe-page__servings-count">Порций: {currentServings}</span>
            <Button
              type="button"
              variant="secondary"
              aria-label="Увеличить порции"
              onClick={() => changeServings(currentServings + 1)}
            >+</Button>
          </div>
          <ul className="recipe-page__ingredients">
            {recipe.ingredients.map((ingredient) => (
              <li className="recipe-page__ingredient" key={ingredient.id}>
                <span>
                  {ingredient.name}
                  {ingredient.amount !== null && ingredient.note && (
                    <span className="recipe-page__ingredient-note">{ingredient.note}</span>
                  )}
                </span>
                <span className="recipe-page__amount">
                  {formatIngredientAmount(ingredient, currentServings, recipe.baseServings)}
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section className="recipe-page__section" aria-labelledby="steps-title">
          <h2 id="steps-title">Приготовление</h2>
          <ol className="recipe-page__steps">
            {recipe.steps.map((step) => <li className="recipe-page__step" key={step.id}>{step.text}</li>)}
          </ol>
        </section>
      </div>
      <p className="visually-hidden" aria-live="polite" aria-atomic="true">{announcement}</p>
    </article>
  );
}

export function ServerRecipePage({ renderActions }: { renderActions?: (recipe: Recipe) => ReactNode }) {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const auth = useAuth();
  const resource = useApiResource<{ recipe: Recipe }>(id ? `/api/recipes/${encodeURIComponent(id)}` : null, auth.user?.id);
  if (resource.status === 'loading') return <p role="status">Загружаем рецепт…</p>;
  if (resource.status === 'error') return <section className="message-panel">
    <h1>Не удалось открыть рецепт</h1><p role="alert">{resource.error}</p>
    <Button onClick={resource.retry}>Повторить</Button>{' '}
    <Link className="back-link" to={getRecipeCatalogHref(location.search)}>← Вернуться в каталог</Link>
  </section>;
  if (resource.status === 'not-found' || !resource.data) return <section className="placeholder-page">
    <h1>Рецепт не найден</h1><p>Возможно, рецепт больше не доступен.</p>
    <Link className="back-link" to={getRecipeCatalogHref(location.search)}>← Вернуться в каталог</Link>
  </section>;
  const recipe = resource.data.recipe;
  return <RecipeDetails key={recipe.id} recipe={recipe} actions={renderActions?.(recipe)} />;
}
