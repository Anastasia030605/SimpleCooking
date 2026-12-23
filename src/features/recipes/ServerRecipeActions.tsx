import { useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Button } from '../../components/Button';
import { apiRequest } from '../../data/apiRequest';
import { recipeApi } from '../../data/recipeApi';
import { useApiResource } from '../../data/useApiResource';
import type { RecipeCardDto } from '../../domain/catalog';
import type { Recipe } from '../../domain/recipe';
import { useAuth } from '../auth/AuthProvider';
import { DeleteRecipeDialog } from './DeleteRecipeDialog';

function FavoriteControl({ recipeId, userId }: { recipeId: string; userId: string }) {
  const favorites = useApiResource<{ items: RecipeCardDto[] }>('/api/account/favorites', userId);
  const [selected, setSelected] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const inFlight = useRef(false);
  const isSelected = selected ?? favorites.data?.items.some(item => item.id === recipeId) ?? false;
  async function toggle() {
    if (inFlight.current || favorites.status !== 'ready') return;
    inFlight.current = true; setBusy(true); setError('');
    try {
      await apiRequest<void>(`/api/account/favorites/${encodeURIComponent(recipeId)}`, { method: isSelected ? 'DELETE' : 'PUT' });
      setSelected(!isSelected);
      setAnnouncement(isSelected ? 'Рецепт удалён из избранного.' : 'Рецепт добавлен в избранное.');
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось изменить избранное.'); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <>
    <Button variant="secondary" aria-pressed={isSelected} disabled={busy || favorites.status !== 'ready'} onClick={toggle}>
      {busy ? 'Сохранение…' : isSelected ? 'Удалить из избранного' : 'Добавить в избранное'}
    </Button>
    {favorites.status === 'loading' && <p role="status">Проверяем избранное…</p>}
    {favorites.error && <div><p role="alert">{favorites.error}</p><Button variant="secondary" onClick={favorites.retry}>Повторить чтение избранного</Button></div>}
    {error && <p role="alert">{error}</p>}
    <p className="visually-hidden" role="status">{announcement}</p>
  </>;
}

export function ServerRecipeActions({ recipe, showFavorite = true, onDeleted }: {
  recipe: Recipe; showFavorite?: boolean; onDeleted?: () => void;
}) {
  const auth = useAuth();
  const navigate = useNavigate();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  async function remove() {
    if (inFlight.current) return;
    inFlight.current = true; setBusy(true); setError('');
    try {
      await recipeApi.delete(recipe.id);
      setDialogOpen(false);
      if (onDeleted) onDeleted();
      else navigate('/profile', { replace: true, state: { deletedRecipeTitle: recipe.title } });
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Не удалось удалить рецепт.'); }
    finally { inFlight.current = false; setBusy(false); }
  }
  return <div className="recipe-page__actions">
    {showFavorite && recipe.status === 'published' && (auth.user
      ? <FavoriteControl key={`${auth.user.id}:${recipe.id}`} recipeId={recipe.id} userId={auth.user.id} />
      : auth.status === 'ready' ? <Link className="back-link" to="/login">Войти, чтобы добавить в избранное</Link> : null)}
    {auth.user?.id === recipe.authorId && <>
      <Link className="button button--secondary" to={`/recipes/${encodeURIComponent(recipe.id)}/edit`}>Редактировать рецепт</Link>
      <Button variant="secondary" aria-haspopup="dialog" onClick={() => { setError(''); setDialogOpen(true); }}>Удалить рецепт</Button>
    </>}
    {dialogOpen && <DeleteRecipeDialog recipeTitle={recipe.title} error={error} pending={busy}
      onConfirm={remove} onCancel={() => { if (!inFlight.current) setDialogOpen(false); }} />}
  </div>;
}
