import { Link, useLocation } from 'react-router-dom';
import { Button } from '../components/Button';
import { RecipeCard } from '../components/RecipeCard';
import { useApiResource } from '../data/useApiResource';
import type { RecipeCardDto } from '../domain/catalog';
import type { Recipe } from '../domain/recipe';
import { AccountGate } from '../features/auth/AccountGate';
import { useAuth } from '../features/auth/AuthProvider';
import { ServerRecipeActions } from '../features/recipes/ServerRecipeActions';

function AccountRecipes({ own }: { own: boolean }) {
  const auth = useAuth();
  const location = useLocation();
  const resource = useApiResource<{ items: (Recipe | RecipeCardDto)[] }>(
    `/api/account/${own ? 'recipes' : 'favorites'}`, auth.user?.id,
  );
  const deletedTitle: unknown = location.state?.deletedRecipeTitle;
  return <div className={own ? 'my-recipes-page' : 'favorites-page'}>
    {own && typeof deletedTitle === 'string' && <p className="form-notice" role="status">Рецепт «{deletedTitle}» удалён.</p>}
    <header className="page-intro">
      <p className="eyebrow">{auth.user?.name}</p>
      <h1>{own ? 'Мои рецепты' : 'Сохранённые рецепты'}</h1>
      <p>{own ? 'Ваши публикации доступны всем, черновики — только вам.' : 'Избранное сохраняется в аккаунте и доступно на всех устройствах.'}</p>
    </header>
    {own && <p><Link className="button button--primary" to="/recipes/new">Создать рецепт</Link></p>}
    {resource.status === 'loading' && <p role="status">{own ? 'Загружаем ваши рецепты…' : 'Загружаем избранное…'}</p>}
    {resource.error && <div className="message-panel"><p role="alert">{resource.error}</p><Button onClick={resource.retry}>Повторить</Button></div>}
    {resource.status === 'ready' && (resource.data?.items.length ? <div className="recipe-grid">
      {resource.data.items.map(recipe => <div key={recipe.id}>
        <RecipeCard recipe={recipe} />
        {own && 'authorId' in recipe && <>
          {recipe.status === 'draft' && <p className="form-notice">Черновик</p>}
          <ServerRecipeActions recipe={recipe} showFavorite={false} onDeleted={resource.retry} />
        </>}
      </div>)}
    </div> : <div className="message-panel">
      <h2>{own ? 'У вас пока нет рецептов' : 'В избранном пока нет рецептов'}</h2>
      <p>{own ? 'Создайте первый рецепт и поделитесь им в каталоге.' : 'Откройте рецепт в каталоге и нажмите «Добавить в избранное».'}</p>
      {!own && <Link className="button button--primary" to="/recipes">Перейти в каталог</Link>}
    </div>)}
  </div>;
}
export function ServerFavoritesPage() { return <AccountGate><AccountRecipes own={false} /></AccountGate>; }
export function ServerMyRecipesPage() { return <AccountGate><AccountRecipes own /></AccountGate>; }
