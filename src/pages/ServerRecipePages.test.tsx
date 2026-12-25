import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ServerRecipePage } from './ServerRecipePage';
import { ServerRecipeFormPage } from '../features/recipes/ServerRecipeFormPage';
import type { Recipe } from '../domain/recipe';

const productId = '10000000-0000-4000-8000-000000000001';
vi.mock('../features/auth/AuthProvider', () => ({ useAuth: () => ({ user: { id: 'alice', name: 'Алиса' }, status: 'ready' }) }));
vi.mock('../data/useCatalogProducts', () => ({ useCatalogProducts: () => ({
  status: 'ready', products: [{ id: '10000000-0000-4000-8000-000000000001', name: 'Молоко', aliases: [] }], error: null,
}) }));
const recipe: Recipe = { id: 'recipe-1', title: 'Каша', authorId: 'alice', status: 'published', category: 'Завтраки',
  prepTimeMinutes: 5, cookTimeMinutes: 10, baseServings: 2, createdAt: '2026-01-01T00:00:00Z',
  ingredients: [{ id: 'row-1', productId, name: 'Молоко', amount: 100, unit: 'мл' },
    { id: 'row-2', productId, name: 'Соль', amount: null, unit: '', note: 'по вкусу' }], steps: [{ id: 'step-1', text: 'Сварить.' }],
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
afterEach(() => vi.unstubAllGlobals());

function renderPage(path = '/recipes/recipe-1?catalog=%3Fq%3Dкаша%26page%3D2') {
  return render(<MemoryRouter initialEntries={[path]}><Routes><Route path="/recipes/:id" element={<ServerRecipePage />} /></Routes></MemoryRouter>);
}
describe('server recipe pages', () => {
  it('loads one recipe, scales quantities and preserves catalog return conditions', async () => {
    const fetcher = vi.fn().mockResolvedValue(json({ recipe })); vi.stubGlobal('fetch', fetcher);
    const user = userEvent.setup(); renderPage();
    expect(await screen.findByRole('heading', { name: 'Каша' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Увеличить порции' }));
    expect(screen.getByText('150 мл')).toBeInTheDocument();
    expect(screen.getByText('по вкусу')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Вернуться в каталог/ })).toHaveAttribute('href', '/recipes?q=каша&page=2');
    expect(fetcher.mock.calls[0][0]).toBe('/api/recipes/recipe-1');
  });
  it('offers retry for a server error, and shows 404 without stale recipe content', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(json({ error: { message: 'Источник временно недоступен.' } }, 503))
      .mockResolvedValueOnce(json({ error: { message: 'Рецепт не найден.' } }, 404)));
    const user = userEvent.setup(); renderPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Источник временно недоступен');
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    expect(await screen.findByRole('heading', { name: 'Рецепт не найден' })).toBeInTheDocument();
    expect(screen.queryByText('Каша')).not.toBeInTheDocument();
  });
  it('publishes stable product IDs without a client author and keeps entered data on failure', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(json({ error: { message: 'Не удалось сохранить.' } }, 503))
      .mockResolvedValueOnce(json({ recipe }, 201));
    vi.stubGlobal('fetch', fetcher); const user = userEvent.setup();
    function Destination() { return <p>{useLocation().pathname}</p>; }
    render(<MemoryRouter initialEntries={['/recipes/new']}><Routes>
      <Route path="/recipes/new" element={<ServerRecipeFormPage />} />
      <Route path="/recipes/:id" element={<Destination />} />
    </Routes></MemoryRouter>);
    await user.type(screen.getByLabelText('Название *'), 'Каша');
    await user.type(screen.getByLabelText('Категория *'), 'Завтраки');
    await user.type(screen.getByLabelText('Приготовление, минут *'), '10');
    await user.selectOptions(screen.getByLabelText('Продукт *'), productId);
    await user.type(screen.getByLabelText('Количество *'), '100');
    await user.type(screen.getByLabelText('Единица измерения *'), 'мл');
    await user.type(screen.getByLabelText('Что нужно сделать *'), 'Сварить.');
    await user.click(screen.getByRole('button', { name: 'Опубликовать рецепт' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Введённые данные остались в форме');
    expect(screen.getByLabelText('Название *')).toHaveValue('Каша');
    const body = JSON.parse(fetcher.mock.calls[0][1].body);
    expect(body).toMatchObject({ status: 'published', ingredients: [{ productId, name: 'Молоко', amount: 100 }] });
    expect(body.ingredients[0].id).not.toBe(productId);
    expect(body.authorId).toBeUndefined();
    await user.click(screen.getByRole('button', { name: 'Опубликовать рецепт' }));
    await waitFor(() => expect(screen.getByText('/recipes/recipe-1')).toBeInTheDocument());
  });
});

it('previews the upload, lets the author edit its caption and remove the image', async () => {
  const user = userEvent.setup();
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json({url:'/api/photos/'+productId,alt:'Каша с ягодами',tone:'светлые'},201)));
  render(<MemoryRouter><ServerRecipeFormPage /></MemoryRouter>);
  await user.upload(screen.getByLabelText('Загрузить фотографию'),new File(['test'],'photo.png',{type:'image/png'}));
  const alt = await screen.findByDisplayValue('Каша с ягодами');
  await user.type(alt,' и мёдом');
  expect(screen.getByRole('img',{name:'Каша с ягодами и мёдом'})).toBeInTheDocument();
  await user.click(screen.getByRole('button',{name:'Убрать фотографию'}));
  expect(screen.queryByRole('img')).toBeNull();
  expect(screen.getByLabelText(/Ссылка на фотографию/)).toHaveValue('');
});
