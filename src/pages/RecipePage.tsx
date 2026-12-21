import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { Button } from '../components/Button';
import { deleteRecipe } from '../data/recipeStore';
import { useFavorites } from '../data/useFavorites';
import { useRecipes } from '../data/useRecipes';
import type { Ingredient, Recipe } from '../domain/recipe';
import { formatMinutes, getTotalTimeMinutes, TEST_USER } from '../domain/recipe';
import { DeleteRecipeDialog } from '../features/recipes/DeleteRecipeDialog';
import { getRecipeCatalogHref } from '../features/recipes/catalog-query';

function formatIngredientAmount(ingredient: Ingredient, currentServings: number, baseServings: number): string {
  if (ingredient.amount === null) return ingredient.note ?? 'по вкусу';

  const newAmount = ingredient.amount * currentServings / baseServings;
  const amount = newAmount > 0 && newAmount < 0.1
    ? '< 0.1'
    : String(Math.round(newAmount * 100) / 100);
  return `${amount} ${ingredient.unit}`.trim();
}

function RecipeDetails({ recipe }: { recipe: Recipe }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [currentServings, setCurrentServings] = useState(recipe.baseServings);
  const [announcement, setAnnouncement] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [isDeleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const favorites = useFavorites();
  const selected = favorites.favoriteIds.includes(recipe.id);

  function changeServings(servings: number): void {
    const nextServings = Math.max(1, servings);
    setCurrentServings(nextServings);
    setAnnouncement(`Порций: ${nextServings}. Количество ингредиентов пересчитано.`);
  }

  function toggleRecipeFavorite(): void {
    const added = favorites.toggle(recipe.id);
    if (added !== null) {
      setAnnouncement(added ? 'Рецепт добавлен в избранное.' : 'Рецепт удалён из избранного.');
    }
  }

  function handleDelete(): void {
    setDeleteError('');
    try {
      deleteRecipe(recipe.id, TEST_USER.id);
    } catch {
      setDeleteError('Не удалось удалить рецепт. Обновите страницу и попробуйте ещё раз.');
      return;
    }
    navigate('/profile', { replace: true, state: { deletedRecipeTitle: recipe.title } });
  }

  return (
    <article className="recipe-page">
      {location.state?.published && <p className="form-notice" role="status">Рецепт опубликован в каталоге этого браузера.</p>}
      <Link className="back-link" to={getRecipeCatalogHref(location.search)}>← Вернуться в каталог</Link>
      <header className="page-intro recipe-page__intro">
        <p className="eyebrow">{recipe.category}</p>
        <div className="recipe-page__title-row">
          <h1>{recipe.title}</h1>
          <Button
            type="button"
            variant="secondary"
            className="recipe-page__favorite"
            aria-label={selected ? 'Удалить из избранного' : 'Добавить в избранное'}
            title={selected ? 'Удалить из избранного' : 'Добавить в избранное'}
            aria-pressed={selected}
            disabled={favorites.status !== 'ready'}
            onClick={toggleRecipeFavorite}
          >
            <svg viewBox="0 0 24 24" fill={selected ? 'currentColor' : 'none'} stroke="currentColor"
              strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78Z" />
            </svg>
          </Button>
        </div>
        {recipe.description && <p>{recipe.description}</p>}
      </header>

      {recipe.image && <img className="recipe-page__image" src={recipe.image.url} alt={recipe.image.alt} />}

      <dl className="recipe-page__meta">
        <div><dt>Подготовка</dt><dd>{formatMinutes(recipe.prepTimeMinutes)}</dd></div>
        <div><dt>Приготовление</dt><dd>{formatMinutes(recipe.cookTimeMinutes)}</dd></div>
        <div><dt>Общее время</dt><dd>{formatMinutes(getTotalTimeMinutes(recipe))}</dd></div>
      </dl>

      <div className="recipe-page__actions">
        <Link className="back-link" to="/favorites">Открыть избранное</Link>
        {recipe.authorId === TEST_USER.id && (
          <Button
            type="button"
            variant="secondary"
            aria-haspopup="dialog"
            onClick={() => { setDeleteError(''); setDeleteDialogOpen(true); }}
          >Удалить рецепт</Button>
        )}
      </div>
      {isDeleteDialogOpen && (
        <DeleteRecipeDialog
          recipeTitle={recipe.title}
          error={deleteError}
          onConfirm={handleDelete}
          onCancel={() => setDeleteDialogOpen(false)}
        />
      )}
      {favorites.error && (
        <div className="message-panel">
          <p>{favorites.error}</p>
          <Button type="button" variant="secondary" onClick={favorites.retry}>Повторить чтение избранного</Button>
        </div>
      )}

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
      <p className="visually-hidden" aria-live="polite" aria-atomic="true">{favorites.error ?? announcement}</p>
    </article>
  );
}

export function RecipePage() {
  const { id } = useParams<{ id: string }>();
  const location = useLocation();
  const { status, recipes, error, retry } = useRecipes();

  if (status === 'loading') return <p role="status">Загружаем рецепт…</p>;
  if (status === 'error') {
    return (
      <section className="message-panel">
        <h1>Не удалось открыть рецепт</h1>
        <p role="alert">{error}</p>
        <Button type="button" onClick={retry}>Повторить</Button>
        <Link className="back-link" to={getRecipeCatalogHref(location.search)}>← Вернуться в каталог</Link>
      </section>
    );
  }

  const recipe = recipes.find((item) => item.id === id);
  if (!recipe) {
    return (
      <section className="placeholder-page">
        <h1>Рецепт не найден</h1>
        <p>Возможно, рецепт больше не доступен.</p>
        <Link className="back-link" to={getRecipeCatalogHref(location.search)}>← Вернуться в каталог</Link>
      </section>
    );
  }

  return <RecipeDetails key={recipe.id} recipe={recipe} />;
}
