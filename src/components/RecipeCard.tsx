import { Link } from 'react-router-dom';
import type { RecipeCardDto } from '../domain/catalog';
import { formatMinutes, getTotalTimeMinutes } from '../domain/recipe';
import { getRecipeHref } from '../features/recipes/catalog-query';

interface RecipeCardProps {
  recipe: RecipeCardDto;
  catalogSearch?: string;
}

export function RecipeCard({ recipe, catalogSearch }: RecipeCardProps) {
  return (
    <article className="recipe-card">
      <Link className="recipe-card__link" to={getRecipeHref(recipe.id, catalogSearch)}>
        <div className="recipe-card__media">
          {recipe.image ? (
            <img className="recipe-card__image" src={recipe.image.url} alt={recipe.image.alt} />
          ) : (
            <span className="recipe-card__illustration" aria-hidden="true">✦</span>
          )}
        </div>
        <div className="recipe-card__body">
          <span className="recipe-card__category">{recipe.category}</span>
          <h2 className="recipe-card__title">{recipe.title}</h2>
          {recipe.description && <p className="recipe-card__description">{recipe.description}</p>}
          <p className="recipe-card__meta">
            <span>{formatMinutes(getTotalTimeMinutes(recipe))}</span>
            <span aria-hidden="true">·</span>
            <span>{recipe.baseServings} порц.</span>
          </p>
        </div>
      </Link>
    </article>
  );
}
