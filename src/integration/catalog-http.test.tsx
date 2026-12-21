import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCatalogApi } from '../data/catalogApi';
import type { CatalogApi } from '../data/catalogApi';
import { RECIPES_STORAGE_KEY } from '../data/recipeStore';
import { ServerCatalogPage } from '../pages/ServerCatalogPage';
import { CatalogUnavailableError } from '../../server/catalog/repository';
import type { CatalogRepository } from '../../server/catalog/repository';
import { createCatalogFixtures, PRODUCT_IDS as P } from '../../server/demo/data';
import { createFixtureCatalogRepository } from '../../server/demo/repository';
import { listenForTest } from '../../server/testing/http-server';

// Настоящие TCP/HTTP, обработчики, API-клиент и React. Источник — существующие fixtures,
// НЕ публикация через write API и НЕ интеграция с БД участника 3.
let app: Awaited<ReturnType<typeof listenForTest>> | undefined;
let requests: URL[] = [];
async function start(repository = createFixtureCatalogRepository(createCatalogFixtures())) {
  app = await listenForTest({ repository });
  const origin = app.url;
  requests = [];
  return createCatalogApi((input, init) => {
    if (typeof input !== 'string') throw new Error('В тесте ожидается относительный URL API');
    const url = new URL(input, origin);
    requests.push(url);
    return fetch(url.href, init);
  });
}
function LocationProbe() {
  const { pathname, search } = useLocation();
  return <output data-testid="http-location">{JSON.stringify({ pathname, search })}</output>;
}
function mount(api: CatalogApi, href?: string) {
  if (href !== undefined) window.history.replaceState(null, '', href);
  return render(<BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes>
      <Route path="/recipes" element={<ServerCatalogPage api={api} />} />
      {/* Только проверка адреса перехода: серверной страницы рецепта в проекте пока нет. */}
      <Route path="/recipes/:id" element={null} />
    </Routes>
    <LocationProbe />
  </BrowserRouter>);
}
function current(): { pathname: string; search: string } {
  return JSON.parse(screen.getByTestId('http-location').textContent!);
}
const params = () => new URLSearchParams(current().search);
const recipeRequests = () => requests.filter(({ pathname }) => pathname === '/api/recipes');
async function historyGo(delta: number) {
  await act(async () => {
    const changed = new Promise<void>((resolve) => window.addEventListener('popstate', () => resolve(), { once: true }));
    window.history.go(delta);
    await changed;
  });
}
afterEach(async () => {
  cleanup();
  await app?.close();
  app = undefined;
  vi.restoreAllMocks();
});

describe('React → API-клиент → HTTP → демонстрационный CatalogRepository', () => {
  it('ищет опубликованный рецепт по времени и ID продуктов, проверяет адрес карточки и возврат', async () => {
    const api = await start(); const user = userEvent.setup();
    mount(api, '/recipes');
    await screen.findByText('Найдено: 5');
    expect(screen.queryByText('Черновик')).not.toBeInTheDocument();
    expect(screen.queryByText('Локальная запись без статуса')).not.toBeInTheDocument();
    // Полный справочник включает продукт без опубликованных рецептов.
    expect(await screen.findByRole('button', { name: 'Содержит: Тыква' })).toBeInTheDocument();
    await user.type(screen.getByLabelText('Название блюда'), 'САЛАТ');
    await user.type(screen.getByLabelText('Максимальное время, минут'), '20');
    await user.selectOptions(screen.getByLabelText('Тип блюда'), 'салаты');
    await user.type(screen.getByLabelText('Найти ингредиент'), 'Томаты');
    await user.click(screen.getByRole('button', { name: 'Содержит: Помидор' }));
    await user.clear(screen.getByLabelText('Найти ингредиент'));
    await user.click(screen.getByRole('button', { name: 'Содержит: Сладкий перец' }));
    await user.click(screen.getByRole('button', { name: 'Не содержит: Соль' }));
    await screen.findByText('Найдено: 1');
    const link = await screen.findByRole('link', { name: /Салат с помидорами/ });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('20 мин')).toBeInTheDocument(); // 15 подготовки + 5 приготовления
    const query = recipeRequests().at(-1)!.searchParams;
    expect(query.getAll('include')).toEqual([P.tomato, P.pepper]);
    expect(query.getAll('exclude')).toEqual([P.salt]);
    expect(query.get('maxMinutes')).toBe('20');
    expect(query.has('catalogVersion')).toBe(false);
    const saved = current().search;
    const target = new URL(link.getAttribute('href')!, window.location.href);
    expect(target.pathname).toBe('/recipes/salad-b');
    expect(target.searchParams.get('catalog')).toBe(saved);
    await user.click(link);
    expect(current().pathname).toBe('/recipes/salad-b');
    await historyGo(-1); await screen.findByText('Найдено: 1');
    expect(current().search).toBe(saved);
    expect(screen.getByRole('link', { name: /Салат с помидорами/ })).toBeInTheDocument();
  });

  it('восстанавливает страницу и условия из адреса, назад/вперёд и при новом монтировании без localStorage', async () => {
    const api = await start(); const user = userEvent.setup();
    localStorage.setItem(RECIPES_STORAGE_KEY, 'невалидный локальный каталог');
    const readStorage = vi.spyOn(Storage.prototype, 'getItem');
    const query = new URLSearchParams({ q: 'Салат', maxMinutes: '20', category: 'салаты',
      include: P.tomato, exclude: P.milk, mode: 'any', sort: 'fastest', pageSize: '1', catalogVersion: '2', source: 'shared' });
    const view = mount(api, `/recipes?${query}`);
    await screen.findByRole('link', { name: /Салат с томатами/ });
    expect(screen.getByText('Найдено: 2')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Следующая страница' }));
    await screen.findByRole('link', { name: /Салат с помидорами/ });
    expect(params().get('page')).toBe('2');
    query.forEach((value, key) => expect(params().get(key)).toBe(value));
    const saved = current().search;
    await historyGo(-1); await screen.findByRole('link', { name: /Салат с томатами/ });
    await historyGo(1); await screen.findByRole('link', { name: /Салат с помидорами/ });
    expect(current().search).toBe(saved);
    view.unmount();
    localStorage.clear();
    // Новый клиент и дерево React, только текущий адрес; это не browser.reload().
    mount(createCatalogApi((input, init) => fetch(new URL(String(input), app!.url).href, init)));
    await screen.findByRole('link', { name: /Салат с помидорами/ });
    expect(current().search).toBe(saved);
    expect(screen.getByLabelText('Максимальное время, минут')).toHaveValue(20);
    expect(screen.getByRole('radio', { name: 'Хотя бы один' })).toBeChecked();
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(readStorage).not.toHaveBeenCalled();
  });

  it('показывает настоящий HTTP 500 и повторяет текущую страницу с теми же условиями', async () => {
    const repository = createFixtureCatalogRepository(createCatalogFixtures());
    const searchPublished = vi.fn(repository.searchPublished).mockRejectedValueOnce(new Error('test internal failure'));
    const api = await start({ ...repository, searchPublished }); const user = userEvent.setup();
    mount(api, `/recipes?maxMinutes=20&include=${P.tomato}&catalogVersion=2&page=2&pageSize=1&sort=fastest`);
    await screen.findByRole('heading', { name: 'Не удалось открыть каталог' });
    expect(screen.getByText('Не удалось загрузить данные. Попробуйте ещё раз.')).toBeInTheDocument();
    expect(screen.queryByText(/test internal failure/)).not.toBeInTheDocument();
    expect(screen.queryByText('Рецепты не найдены')).not.toBeInTheDocument();
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    const failed = recipeRequests().at(-1)!.search;
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    await screen.findByRole('link', { name: /Салат с помидорами/ });
    expect(recipeRequests().map(({ search }) => search)).toEqual([failed, failed]);
    expect(screen.getByText('Найдено: 2')).toBeInTheDocument();
    expect(params().get('page')).toBe('2');
  });

  it('после HTTP 503 справочника сохраняет исключение и разрешает поиск только после повтора', async () => {
    const repository = createFixtureCatalogRepository(createCatalogFixtures());
    const getProducts = vi.fn(repository.getProducts).mockRejectedValueOnce(new CatalogUnavailableError());
    const api = await start({ ...repository, getProducts }); const user = userEvent.setup();
    mount(api, `/recipes?exclude=${P.tomato}&catalogVersion=2`);
    await screen.findByRole('heading', { name: 'Не удалось загрузить продукты' });
    expect(recipeRequests()).toHaveLength(0);
    expect(params().getAll('exclude')).toEqual([P.tomato]);
    await user.click(screen.getByRole('button', { name: 'Повторить загрузку продуктов' }));
    await screen.findByText('Найдено: 2');
    expect(recipeRequests().at(-1)!.searchParams.getAll('exclude')).toEqual([P.tomato]);
    expect(screen.queryByRole('link', { name: /Салат с помидорами/ })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Салат с огурцом/ })).toBeInTheDocument();
  });

  it('мигрирует старые названия по полному HTTP-справочнику до отправки запроса', async () => {
    const api = await start();
    mount(api, '/recipes?maxMinutes=20&include=Томаты&exclude=Соль');
    await screen.findByText('Найдено: 1');
    expect(params().getAll('include')).toEqual([P.tomato]);
    expect(params().getAll('exclude')).toEqual([P.salt]);
    expect(params().get('catalogVersion')).toBe('2');
    expect(screen.getByText('Ссылка обновлена: продукты сопоставлены со справочником.')).toBeInTheDocument();
    await waitFor(() => expect(recipeRequests()).toHaveLength(1));
    expect(recipeRequests()[0].searchParams.getAll('include')).toEqual([P.tomato]);
    expect(requests[0].pathname).toBe('/api/products');
  });

  it('исчезнувшее исключение после HTTP UNKNOWN_PRODUCT не снимается при обновлении справочника', async () => {
    const fixtures = createCatalogFixtures();
    let source: CatalogRepository = createFixtureCatalogRepository(fixtures);
    const api = await start({
      searchPublished: (...args) => source.searchPublished(...args),
      getProducts: (...args) => source.getProducts(...args),
    });
    const user = userEvent.setup();
    mount(api, `/recipes?exclude=${P.unused}&catalogVersion=2`);
    await screen.findByText('Найдено: 5');
    // Только смена fixture-адаптера: нет фиктивного эндпоинта удаления или второй БД.
    fixtures.products = fixtures.products.filter(({ id }) => id !== P.unused);
    source = createFixtureCatalogRepository(fixtures);
    await user.click(screen.getByRole('button', { name: 'Обновить выдачу' }));
    await screen.findByText('Проверьте выбранные продукты.');
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    await screen.findByRole('heading', { name: 'Проверьте условия ссылки' });
    expect(params().getAll('exclude')).toEqual([P.unused]);
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    expect(recipeRequests().every(({ searchParams }) => searchParams.getAll('exclude').includes(P.unused))).toBe(true);
    await user.click(screen.getByRole('button', { name: `Удалить условие «Не содержит: ${P.unused}»` }));
    await screen.findByText('Найдено: 5');
    expect(params().has('exclude')).toBe(false);
  });
});

// Должен быть заменён реальным сценарием после подключения общей БД, write API и страницы деталей.
// Не заменять публикацию прямым добавлением fixture и не подставлять локальную RecipePage.
it.todo('Общая БД: публикация через API участника 3 → поиск по времени/продуктам → серверная страница рецепта в другом браузере');
