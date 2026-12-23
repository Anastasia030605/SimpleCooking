import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServerFavoritesPage } from './ServerAccountPages';
import { ServerRecipeActions } from '../features/recipes/ServerRecipeActions';
import type { Recipe } from '../domain/recipe';

const auth = vi.hoisted(() => ({ user: { id: 'alice', name: 'Алиса' } as { id: string; name: string } | null, status: 'ready' }));
vi.mock('../features/auth/AuthProvider', () => ({ useAuth: () => auth }));
const recipe: Recipe = { id: 'recipe-1', title: 'Каша', authorId: 'alice', status: 'published', category: 'Завтраки',
  prepTimeMinutes: 5, cookTimeMinutes: 10, baseServings: 2, createdAt: '2026-01-01T00:00:00Z', ingredients: [], steps: [],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => { vi.unstubAllGlobals(); auth.user = { id: 'alice', name: 'Алиса' }; });

describe('server account pages and mutations', () => {
  it('does not claim a favorite was added after a rejected request', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ items: [] }))
      .mockResolvedValueOnce(json({ error: { message: 'Не удалось сохранить избранное.' } }, 503)));
    const user = userEvent.setup();
    render(<MemoryRouter><ServerRecipeActions recipe={{ ...recipe, authorId: 'another' }} /></MemoryRouter>);
    const add = screen.getByRole('button', { name: 'Добавить в избранное' });
    await waitFor(() => expect(add).toBeEnabled()); await user.click(add);
    expect(await screen.findByRole('alert')).toHaveTextContent('Не удалось сохранить избранное');
    expect(add).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('button', { name: 'Удалить рецепт' })).not.toBeInTheDocument();
  });
  it('keeps deletion dialog open on failure and sends no duplicate while pending', async () => {
    let finish!: (response: Response) => void;
    const fetcher = vi.fn().mockImplementation(() => new Promise<Response>(resolve => { finish = resolve; }));
    vi.stubGlobal('fetch', fetcher);
    const onDeleted = vi.fn(); const user = userEvent.setup();
    render(<MemoryRouter><ServerRecipeActions recipe={recipe} showFavorite={false} onDeleted={onDeleted} /></MemoryRouter>);
    await user.click(screen.getByRole('button', { name: 'Удалить рецепт' }));
    const confirm = screen.getByRole('button', { name: 'Удалить' });
    fireEvent.click(confirm); fireEvent.click(confirm);
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Удаление…' })).toBeDisabled();
    finish(json({ error: { message: 'Удаление не выполнено.' } }, 503));
    expect(await screen.findByRole('alert')).toHaveTextContent('Удаление не выполнено');
    expect(screen.getByRole('dialog')).toBeInTheDocument(); expect(onDeleted).not.toHaveBeenCalled();
  });
  it('clears private results immediately on account change and gates a guest', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ items: [recipe] })).mockImplementation(() => new Promise(() => {})));
    const view = render(<MemoryRouter><ServerFavoritesPage /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Каша' })).toBeInTheDocument();
    auth.user = { id: 'bob', name: 'Боб' };
    view.rerender(<MemoryRouter><ServerFavoritesPage /></MemoryRouter>);
    expect(screen.queryByRole('heading', { name: 'Каша' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Загружаем избранное');
    auth.user = null; view.rerender(<MemoryRouter><ServerFavoritesPage /></MemoryRouter>);
    expect(screen.getByRole('heading', { name: 'Войдите в аккаунт' })).toBeInTheDocument();
  });
});
