import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';
import { RECIPES_STORAGE_KEY } from '../data/recipeStore';
import { FAVORITES_STORAGE_KEY } from '../data/favoriteStore';
import type { Recipe } from '../domain/recipe';

const product = { id: '10000000-0000-4000-8000-000000000001', name: 'Молоко', aliases: [] };
const recipe: Recipe = { id: 'server-recipe', title: 'Серверная каша', authorId: 'alice', status: 'published', category: 'Завтраки',
  prepTimeMinutes: 5, cookTimeMinutes: 10, baseServings: 2, createdAt: '2026-01-01T00:00:00Z',
  ingredients: [{ id: 'row-1', productId: product.id, name: product.name, amount: 100, unit: 'мл' }], steps: [{ id: 'step-1', text: 'Сварить.' }],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => vi.unstubAllGlobals());

describe('shared API application routes', () => {
  it('uses the server catalog and detail route, preserves return filters and leaves old storage intact', async () => {
    const storedRecipes = JSON.stringify([{ ...recipe, id: 'local-recipe', title: 'Только локальная каша' }]);
    localStorage.setItem(RECIPES_STORAGE_KEY, storedRecipes);
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['local-recipe']));
    vi.stubGlobal('fetch', vi.fn(async (path: string) => {
      if (path === '/api/auth/me') return json({ user: null });
      if (path === '/api/products') return json({ items: [product] });
      if (path.startsWith('/api/recipes?')) return json({ items: [recipe], page: 1, pageSize: 12, total: 1,
        meta: { categories: [{ value: 'завтраки', label: 'Завтраки' }] } });
      if (path === '/api/recipes/server-recipe') return json({ recipe });
      return json({ error: { message: 'Unexpected route' } }, 404);
    }));
    const user = userEvent.setup();
    render(<MemoryRouter initialEntries={['/recipes?maxMinutes=20']}><App /></MemoryRouter>);
    const card = await screen.findByRole('heading', { name: recipe.title });
    expect(screen.queryByText('Только локальная каша')).not.toBeInTheDocument();
    expect(screen.getByText(/Рецепты и избранное из прежней версии остались/)).toBeInTheDocument();
    await user.click(card);
    expect(await screen.findByRole('heading', { level: 1, name: recipe.title })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Вернуться в каталог/ })).toHaveAttribute('href', '/recipes?maxMinutes=20');
    expect(screen.getByRole('link', { name: /Войти, чтобы добавить в избранное/ })).toBeInTheDocument();
    expect(localStorage.getItem(RECIPES_STORAGE_KEY)).toBe(storedRecipes);
    expect(localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(JSON.stringify(['local-recipe']));
  });

  it('gates private main routes without loading a guest’s local favorites', async () => {
    const fetcher = vi.fn().mockResolvedValue(json({ user: null })); vi.stubGlobal('fetch', fetcher);
    localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify(['local-recipe']));
    render(<MemoryRouter initialEntries={['/favorites']}><App /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Войдите в аккаунт' })).toBeInTheDocument();
    await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(1));
    expect(fetcher.mock.calls[0][0]).toBe('/api/auth/me');
    expect(localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(JSON.stringify(['local-recipe']));
  });
});
