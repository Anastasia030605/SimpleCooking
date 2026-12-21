import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate, useNavigationType } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { CatalogApiError, createCatalogApi } from '../data/catalogApi';
import type { CatalogApi } from '../data/catalogApi';
import type { CatalogRequest, CatalogResponse, ProductsResponse } from '../domain/catalog';
import { RECIPES_STORAGE_KEY } from '../data/recipeStore';
import { seedRecipes } from '../data/seedRecipes';
import { getRecipeCatalogHref } from '../features/recipes/catalog-query';
import { ServerCatalogPage } from './ServerCatalogPage';

const tomato = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const cucumber = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const salt = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const products: ProductsResponse = { items: [
  { id: tomato, name: 'Помидор', aliases: ['Томаты', 'Помидоры'] },
  { id: cucumber, name: 'Огурец', aliases: [] },
  { id: salt, name: 'Соль', aliases: [] },
 ] };
const card = { id: 'server-salad', title: 'Серверный салат', category: 'Салаты',
  prepTimeMinutes: 5, cookTimeMinutes: 15, baseServings: 2, createdAt: '2026-01-01T00:00:00.000Z' };
const response: CatalogResponse = { items: [card], total: 1, page: 1, pageSize: 12,
  meta: { categories: [{ value: 'салаты', label: 'Салаты' }, { value: 'супы', label: 'Супы' }] } };
function makeApi() {
  return {
    getProducts: vi.fn<CatalogApi['getProducts']>().mockResolvedValue(products),
    getRecipes: vi.fn<CatalogApi['getRecipes']>().mockImplementation(async (query) => ({
      ...response, page: query.page, pageSize: query.pageSize, items: query.page === 1 ? [card] : [],
    })),
  };
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}
function History() {
  const location = useLocation(); const navigate = useNavigate(); const action = useNavigationType();
  return <>
    <button onClick={() => navigate(-1)}>Назад в истории</button>
    <button onClick={() => navigate(1)}>Вперёд в истории</button>
    <output data-testid="server-location">{JSON.stringify({ search: location.search, pathname: location.pathname, action })}</output>
  </>;
}
// Проверяет контракт ссылки, не подменяет отсутствующее серверное чтение деталей.
function ReturnLinkFixture() {
  return <Link to={getRecipeCatalogHref(useLocation().search)}>Вернуться в каталог</Link>;
}
function mount(api: CatalogApi, entries = ['/recipes']) {
  return render(<MemoryRouter initialEntries={entries} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <Routes>
      <Route path="/recipes" element={<ServerCatalogPage api={api} />} />
      <Route path="/recipes/:id" element={<ReturnLinkFixture />} />
      <Route path="/prior" element={<p>Предыдущая страница</p>} />
    </Routes><History />
  </MemoryRouter>);
}
function location(): { pathname: string; search: string; action: string } {
  return JSON.parse(screen.getByTestId('server-location').textContent!);
}
const params = () => new URLSearchParams(location().search);
const lastRequest = (api: ReturnType<typeof makeApi>): CatalogRequest => api.getRecipes.mock.calls.at(-1)![0];
const ready = () => screen.findByText('Найдено: 1');

describe('Серверный React-каталог (основной маршрут пока не переключён)', () => {
  it('показывает загрузку, затем серверные карточки, не читая и не подмешивая localStorage', async () => {
    localStorage.setItem(RECIPES_STORAGE_KEY, JSON.stringify([{ ...seedRecipes[0], title: 'Только локальный рецепт' }]));
    const readStorage = vi.spyOn(Storage.prototype, 'getItem');
    const api = makeApi(); const pending = deferred<CatalogResponse>();
    api.getRecipes.mockReturnValue(pending.promise);
    try {
      mount(api);
      expect(screen.getByText('Загружаем рецепты…')).toBeInTheDocument();
      expect(screen.getByRole('region', { name: 'Рецепты' })).toHaveAttribute('aria-busy', 'true');
      await act(async () => pending.resolve(response));
      await ready();
      expect(screen.getByRole('link', { name: /Серверный салат/ })).toBeInTheDocument();
      expect(screen.queryByText('Только локальный рецепт')).not.toBeInTheDocument();
      expect(readStorage).not.toHaveBeenCalled();
      expect(screen.queryByRole('link', { name: 'Добавить рецепт' })).not.toBeInTheDocument();
    } finally { readStorage.mockRestore(); }
  });

  it('показывает серверный total и не фильтрует или сортирует полученную страницу повторно', async () => {
    const api = makeApi();
    api.getRecipes.mockResolvedValue({ ...response, total: 42, pageSize: 1 });
    mount(api, ['/recipes?q=другое&maxMinutes=1&category=супы&pageSize=1&sort=fastest']);
    expect(await screen.findByText('Найдено: 42')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Серверный салат/ })).toBeInTheDocument();
    expect(lastRequest(api)).toMatchObject({ q: 'другое', maxMinutes: 1, category: 'супы', pageSize: 1, sort: 'fastest' });
    expect(screen.getByRole('option', { name: 'Салаты' })).toBeInTheDocument();
  });

  it('совмещает фильтры, сохраняет ID и отдельный поиск продуктов, сбрасывает страницу', async () => {
    const api = makeApi(); const user = userEvent.setup();
    mount(api, ['/recipes?page=4&source=shared']);
    await screen.findByRole('button', { name: 'Содержит: Помидор' });
    await user.click(screen.getByRole('button', { name: 'Содержит: Помидор' }));
    await user.click(screen.getByRole('button', { name: 'Содержит: Огурец' }));
    await user.click(screen.getByRole('button', { name: 'Не содержит: Соль' }));
    await user.click(screen.getByRole('radio', { name: 'Хотя бы один' }));
    await user.type(screen.getByLabelText('Название блюда'), 'салат с сыром');
    expect(screen.getByLabelText('Название блюда')).toHaveValue('салат с сыром');
    await user.type(screen.getByLabelText('Максимальное время, минут'), '20');
    await user.selectOptions(screen.getByLabelText('Тип блюда'), 'салаты');
    await user.selectOptions(screen.getByLabelText('Сортировка'), 'newest');
    await waitFor(() => expect(lastRequest(api)).toMatchObject({ q: 'салат с сыром', maxMinutes: 20, category: 'салаты',
      include: [tomato, cucumber], exclude: [salt], mode: 'any', sort: 'newest', page: 1 }));
    expect(params().getAll('include')).toEqual([tomato, cucumber]);
    expect(params().get('catalogVersion')).toBe('2');
    const saved = location().search;
    const calls = api.getRecipes.mock.calls.length;
    await user.type(screen.getByLabelText('Найти ингредиент'), 'ничего');
    expect(location().search).toBe(saved);
    expect(api.getRecipes).toHaveBeenCalledTimes(calls);
    expect(api.getProducts).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Снять условие «Не содержит»: Соль' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
    await waitFor(() => expect(lastRequest(api)).toMatchObject({ q: '', maxMinutes: null, include: [], exclude: [], mode: 'all', sort: 'default', page: 1 }));
    expect(location().search).toBe('?source=shared');
    expect(screen.getByLabelText('Найти ингредиент')).toHaveValue('');
  });

  it('ждёт полный справочник перед миграцией старой ссылки, сообщает о миграции и использует replace', async () => {
    const api = makeApi(); const pending = deferred<ProductsResponse>(); api.getProducts.mockReturnValue(pending.promise);
    mount(api, ['/recipes?include=Томаты&exclude=Соль&source=old']);
    expect(screen.getByText('Загружаем продукты…')).toBeInTheDocument();
    expect(api.getRecipes).not.toHaveBeenCalled();
    await act(async () => pending.resolve(products));
    await ready();
    expect(lastRequest(api)).toMatchObject({ include: [tomato], exclude: [salt] });
    expect(params().get('catalogVersion')).toBe('2');
    expect(params().get('source')).toBe('old');
    expect(location().action).toBe('REPLACE');
    expect(screen.getByText('Ссылка обновлена: продукты сопоставлены со справочником.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Снять условие «Содержит»: Помидор' })).toBeInTheDocument();
  });

  it('не теряет неизвестное исключение: блокирует выдачу до явного удаления условия', async () => {
    const api = makeApi(); const user = userEvent.setup();
    mount(api, ['/recipes?include=Томаты&exclude=Неизвестный&source=old']);
    await screen.findByRole('heading', { name: 'Проверьте условия ссылки' });
    expect(api.getRecipes).not.toHaveBeenCalled();
    expect(params().get('exclude')).toBe('Неизвестный');
    expect(screen.getByLabelText('Название блюда')).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Удалить условие «Не содержит: Неизвестный»' }));
    await ready();
    expect(lastRequest(api)).toMatchObject({ include: [tomato], exclude: [] });
    expect(params().get('source')).toBe('old');
    expect(params().has('exclude')).toBe(false);
  });

  it('не выбирает другой продукт при неоднозначном названии, позволяет сбросить условия', async () => {
    const api = makeApi(); const user = userEvent.setup();
    api.getProducts.mockResolvedValue({ items: [...products.items,
      { id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', name: 'Другая запись', aliases: ['Томаты'] }] });
    mount(api, ['/recipes?include=Томаты']);
    await screen.findByText(/Название соответствует нескольким продуктам/);
    expect(api.getRecipes).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
    await ready();
    expect(lastRequest(api).include).toEqual([]);
  });

  it('не переосмысливает неподдерживаемую версию ссылки как старые названия', async () => {
    const api = makeApi(); const user = userEvent.setup();
    mount(api, [`/recipes?catalogVersion=9&include=${tomato}`]);
    await screen.findByText(/Эта версия ссылки не поддерживается/);
    expect(api.getRecipes).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: /Удалить условие/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
    await ready();
    expect(params().has('catalogVersion')).toBe(false);
  });

  it('показывает отдельную ошибку справочника и повторяет загрузку без ослабления фильтров', async () => {
    const api = makeApi(); const user = userEvent.setup();
    api.getProducts.mockRejectedValueOnce(new CatalogApiError('SERVICE_UNAVAILABLE', 'Продукты временно недоступны.', 503));
    mount(api, ['/recipes?exclude=Соль']);
    await screen.findByText('Продукты временно недоступны.');
    expect(api.getRecipes).not.toHaveBeenCalled();
    expect(params().get('exclude')).toBe('Соль');
    await user.click(screen.getByRole('button', { name: 'Повторить загрузку продуктов' }));
    await ready();
    expect(lastRequest(api).exclude).toEqual([salt]);
    expect(api.getProducts).toHaveBeenCalledTimes(2);
  });

  it('показывает ошибку выдачи с повтором текущего запроса, а не пустое состояние', async () => {
    const api = makeApi(); const user = userEvent.setup();
    api.getRecipes.mockRejectedValueOnce(new CatalogApiError('INTERNAL_ERROR', 'Сервер временно недоступен.', 500));
    mount(api, ['/recipes?q=суп&maxMinutes=30']);
    await screen.findByText('Сервер временно недоступен.');
    expect(screen.queryByText('Рецепты не найдены')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    await ready();
    expect(lastRequest(api)).toMatchObject({ q: 'суп', maxMinutes: 30 });
  });

  it('обновляет справочник при UNKNOWN_PRODUCT и не снимает исчезнувшее исключение автоматически', async () => {
    const api = makeApi(); const user = userEvent.setup();
    api.getProducts.mockResolvedValueOnce(products).mockResolvedValue({ items: products.items.filter(({ id }) => id !== salt) });
    api.getRecipes.mockRejectedValue(new CatalogApiError('UNKNOWN_PRODUCT', 'Проверьте выбранные продукты.', 400));
    mount(api, [`/recipes?catalogVersion=2&exclude=${salt}`]);
    await screen.findByText('Проверьте выбранные продукты.');
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    await screen.findByText(/Продукт отсутствует в справочнике/);
    expect(params().get('exclude')).toBe(salt);
    expect(api.getRecipes).toHaveBeenCalledTimes(1);
  });

  it('отображает пустой ответ, сохраняет полный список категорий и сбрасывает условия', async () => {
    const api = makeApi(); const user = userEvent.setup();
    api.getRecipes.mockResolvedValue({ ...response, items: [], total: 0 });
    mount(api, ['/recipes?q=несуществующий']);
    expect(await screen.findByText('Найдено: 0')).toBeInTheDocument();
    expect(screen.getByText('Рецепты не найдены')).toBeInTheDocument();
    expect(within(screen.getByLabelText('Тип блюда')).getAllByRole('option')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Показать все рецепты' }));
    await waitFor(() => expect(lastRequest(api).q).toBe(''));
    expect(screen.getByLabelText('Название блюда')).toHaveValue('');
  });

  it.each(['success', 'error'])('старый %s не заменяет новые карточки и число результатов', async (outcome) => {
    const api = makeApi(); const old = deferred<CatalogResponse>(); const user = userEvent.setup();
    api.getRecipes.mockReturnValueOnce(old.promise).mockResolvedValue({ ...response, items: [{ ...card, id: 'new', title: 'Новый ответ' }] });
    mount(api);
    await screen.findByRole('button', { name: 'Содержит: Помидор' });
    const signal = api.getRecipes.mock.calls[0][1];
    await user.type(screen.getByLabelText('Название блюда'), 'новый');
    await screen.findByRole('link', { name: /Новый ответ/ });
    expect(signal?.aborted).toBe(true);
    await act(async () => outcome === 'success' ? old.resolve(response) : old.reject(new Error('Старая ошибка')));
    expect(screen.getByRole('link', { name: /Новый ответ/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Серверный салат/ })).not.toBeInTheDocument();
    expect(screen.queryByText('Старая ошибка')).not.toBeInTheDocument();
    expect(screen.getByText('Найдено: 1')).toBeInTheDocument();
  });

  it('не отправляет ошибочное время и возобновляет запрос после исправления', async () => {
    const api = makeApi(); const user = userEvent.setup(); mount(api); await ready();
    await user.type(screen.getByLabelText('Максимальное время, минут'), '0');
    expect(screen.getByLabelText('Максимальное время, минут')).toHaveAttribute('aria-invalid', 'true');
    expect(params().has('maxMinutes')).toBe(false);
    expect(screen.queryByText('Найдено: 1')).not.toBeInTheDocument();
    expect(api.getRecipes.mock.calls.every(([query]) => query.maxMinutes !== 0)).toBe(true);
    await user.clear(screen.getByLabelText('Максимальное время, минут'));
    await user.type(screen.getByLabelText('Максимальное время, минут'), '20');
    await waitFor(() => expect(lastRequest(api).maxMinutes).toBe(20));
  });

  it('восстанавливает ID и условия из адреса, передаёт их в карточку и принимает возврат', async () => {
    const api = makeApi(); const user = userEvent.setup();
    const search = new URLSearchParams({ q: 'салат', category: 'салаты', include: tomato, exclude: salt,
      catalogVersion: '2', maxMinutes: '20', mode: 'any', sort: 'newest', pageSize: '24' });
    const view = mount(api, [`/recipes?${search}`]); await ready();
    const url = location().search;
    const href = screen.getByRole('link', { name: /Серверный салат/ }).getAttribute('href')!;
    expect(new URL(href, 'https://example.test').searchParams.get('catalog')).toBe(url);
    view.unmount();
    mount(api, [href]);
    await user.click(screen.getByRole('link', { name: 'Вернуться в каталог' }));
    await ready();
    expect(location().search).toBe(url);
    expect(screen.getByLabelText('Название блюда')).toHaveValue('салат');
    expect(screen.getByLabelText('Максимальное время, минут')).toHaveValue(20);
    expect(screen.getByRole('radio', { name: 'Хотя бы один' })).toBeChecked();
    expect(screen.getByRole('button', { name: 'Не содержит: Соль' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('сохраняет push для дискретных выборов и replace для ввода, восстанавливает назад/вперёд', async () => {
    const api = makeApi(); const user = userEvent.setup(); mount(api, ['/prior', '/recipes']); await ready();
    await user.selectOptions(screen.getByLabelText('Тип блюда'), 'салаты');
    expect(location().action).toBe('PUSH');
    await user.type(screen.getByLabelText('Название блюда'), 'суп с сыром');
    expect(location().action).toBe('REPLACE');
    await user.selectOptions(screen.getByLabelText('Сортировка'), 'newest');
    expect(location().action).toBe('PUSH');
    await user.click(screen.getByRole('button', { name: 'Назад в истории' }));
    expect(screen.getByLabelText('Сортировка')).toHaveValue('default');
    expect(screen.getByLabelText('Название блюда')).toHaveValue('суп с сыром');
    await user.click(screen.getByRole('button', { name: 'Назад в истории' }));
    expect(screen.getByLabelText('Название блюда')).toHaveValue('');
    expect(screen.getByLabelText('Тип блюда')).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Вперёд в истории' }));
    expect(screen.getByLabelText('Тип блюда')).toHaveValue('салаты');
    expect(screen.getByLabelText('Название блюда')).toHaveValue('суп с сыром');
  });
});

describe('Постраничная серверная выдача', () => {
  it('отклоняет ответ с повторными ID, показывает ошибку и повторяет запрос без дублирующихся карточек', async () => {
    let items = [card, card];
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input) => new Response(JSON.stringify(
      String(input).startsWith('/api/products') ? products : { ...response, total: 2, pageSize: 2, items },
    ), { headers: { 'Content-Type': 'application/json' } }));
    const user = userEvent.setup(); mount(createCatalogApi(fetcher), ['/recipes?pageSize=2']);
    await screen.findByText('Ответ сервера не соответствует формату каталога.');
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    items = [card, { ...card, id: 'another', title: 'Другой рецепт' }];
    await user.click(screen.getByRole('button', { name: 'Повторить' }));
    await screen.findByText('Найдено: 2');
    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getAllByRole('link', { name: /Серверный салат/ })).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Рецепты' })).toHaveFocus();
  });

  function pagedApi() {
    const api = makeApi();
    api.getRecipes.mockImplementation(async (query) => ({ ...response, total: 3,
      page: query.page, pageSize: query.pageSize,
      items: Array.from({ length: 3 }, (_, index) => ({ ...card, id: `page-card-${index + 1}`, title: `Рецепт ${index + 1}` }))
        .slice((query.page - 1) * query.pageSize, query.page * query.pageSize),
    }));
    return api;
  }
  const next = () => screen.getByRole('button', { name: 'Следующая страница' });
  const previous = () => screen.getByRole('button', { name: 'Предыдущая страница' });

  it('заменяет карточки, показывает границы и диапазон; переход доступен с клавиатуры', async () => {
    const api = pagedApi(); const user = userEvent.setup(); mount(api, ['/recipes?pageSize=1']);
    await screen.findByText('Рецепт 1');
    expect(previous()).toBeDisabled(); expect(next()).toBeEnabled();
    const count = screen.getByText('Найдено: 3');
    expect(count).toHaveAttribute('role', 'status'); expect(count).toHaveAttribute('aria-atomic', 'true');
    screen.getByRole('link', { name: /Рецепт 1/ }).focus();
    await user.tab(); expect(next()).toHaveFocus();
    await user.keyboard('{Enter}');
    await screen.findByText('Рецепт 2');
    expect(screen.getByRole('heading', { name: 'Рецепты' })).toHaveFocus();
    expect(screen.queryByText('Рецепт 1')).not.toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('Страница 2 из 3 · Рецепты 2–2 из 3')).toHaveAttribute('role', 'status');
    await user.click(next()); await screen.findByText('Рецепт 3');
    expect(next()).toBeDisabled(); expect(previous()).toBeEnabled();
    await user.click(previous()); await screen.findByText('Рецепт 2');
    expect(api.getProducts).toHaveBeenCalledTimes(1);
  });

  it('сохраняет условия и размер страницы, восстанавливает историю, перезагрузку и возврат с карточки', async () => {
    const api = pagedApi(); const user = userEvent.setup();
    const query = new URLSearchParams({ q: 'салат с сыром', category: 'салаты', maxMinutes: '30',
      include: tomato, exclude: salt, mode: 'any', sort: 'newest', catalogVersion: '2', pageSize: '1', source: 'shared' });
    const view = mount(api, [`/recipes?${query}`]); await screen.findByText('Рецепт 1');
    await user.click(next()); await screen.findByText('Рецепт 2');
    expect(location().action).toBe('PUSH');
    query.forEach((value, key) => expect(params().get(key)).toBe(value));
    expect(params().get('page')).toBe('2');
    const saved = location().search;
    await user.click(screen.getByRole('button', { name: 'Назад в истории' })); await screen.findByText('Рецепт 1');
    await user.click(screen.getByRole('button', { name: 'Вперёд в истории' })); await screen.findByText('Рецепт 2');
    view.unmount(); mount(api, [`/recipes${saved}`]); await screen.findByText('Рецепт 2');
    await user.click(screen.getByRole('link', { name: /Рецепт 2/ }));
    await user.click(screen.getByRole('link', { name: 'Вернуться в каталог' })); await screen.findByText('Рецепт 2');
    expect(location().search).toBe(saved);
    expect(lastRequest(api)).toMatchObject({ page: 2, pageSize: 1, include: [tomato], exclude: [salt], mode: 'any', sort: 'newest' });
  });

  it.each(['название', 'время', 'категория', 'сортировка', 'включение', 'исключение', 'режим'])('сбрасывает страницу при изменении: %s', async (field) => {
    const api = pagedApi(); const user = userEvent.setup(); mount(api, [`/recipes?page=2&pageSize=1&catalogVersion=2&include=${tomato}`]);
    await screen.findByText('Рецепт 2');
    await screen.findByRole('button', { name: 'Содержит: Помидор' });
    if (field === 'название') await user.type(screen.getByLabelText('Название блюда'), 'суп');
    if (field === 'время') await user.type(screen.getByLabelText('Максимальное время, минут'), '30');
    if (field === 'категория') await user.selectOptions(screen.getByLabelText('Тип блюда'), 'супы');
    if (field === 'сортировка') await user.selectOptions(screen.getByLabelText('Сортировка'), 'newest');
    if (field === 'включение') await user.click(screen.getByRole('button', { name: 'Содержит: Помидор' }));
    if (field === 'исключение') await user.click(screen.getByRole('button', { name: 'Не содержит: Соль' }));
    if (field === 'режим') await user.click(screen.getByRole('radio', { name: 'Хотя бы один' }));
    await screen.findByText('Рецепт 1');
    expect(params().has('page')).toBe(false); expect(params().get('pageSize')).toBe('1');
    expect(lastRequest(api).page).toBe(1);
  });

  it('корректирует страницу за концом выдачи через replace, сохраняя остальные условия', async () => {
    const api = pagedApi(); const user = userEvent.setup();
    mount(api, ['/prior', '/recipes?page=9&pageSize=1&maxMinutes=30&source=shared']);
    await screen.findByText('Рецепт 3');
    expect(api.getRecipes.mock.calls.map(([query]) => query.page)).toEqual([9, 3]);
    expect(location().action).toBe('REPLACE');
    expect(params().get('maxMinutes')).toBe('30'); expect(params().get('source')).toBe('shared');
    expect(screen.queryByText('Рецепты не найдены')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Назад в истории' }));
    expect(screen.getByText('Предыдущая страница')).toBeInTheDocument();
  });

  it('при полном удалении выдачи переходит на первую страницу и показывает ноль без цикла запросов', async () => {
    const api = makeApi();
    api.getRecipes.mockImplementation(async (query) => ({ ...response, page: query.page, pageSize: query.pageSize, total: 0, items: [] }));
    mount(api, ['/recipes?page=8&pageSize=1']);
    await screen.findByText('Найдено: 0');
    expect(screen.getByText('Рецепты не найдены')).toBeInTheDocument();
    expect(api.getRecipes.mock.calls.map(([query]) => query.page)).toEqual([8, 1]);
    expect(params().has('page')).toBe(false);
    expect(previous()).toBeDisabled(); expect(next()).toBeDisabled();
  });

  it('обновляет изменённую карточку с тем же ID, затем корректирует страницу после удаления', async () => {
    const api = pagedApi(); const user = userEvent.setup(); mount(api, ['/recipes?page=3&pageSize=1']);
    await screen.findByText('Рецепт 3');
    const refresh = deferred<CatalogResponse>(); api.getRecipes.mockReturnValueOnce(refresh.promise);
    await user.click(screen.getByRole('button', { name: 'Обновить выдачу' }));
    expect(screen.queryByText('Рецепт 3')).not.toBeInTheDocument();
    expect(next()).toBeDisabled(); expect(previous()).toBeDisabled();
    expect(screen.getByRole('region', { name: 'Рецепты' })).toHaveAttribute('aria-busy', 'true');
    await act(async () => refresh.resolve({ ...response, total: 3, page: 3, pageSize: 1,
      items: [{ ...card, id: 'page-card-3', title: 'Изменённый рецепт', cookTimeMinutes: 45 }] }));
    await screen.findByText('Изменённый рецепт');
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByText('50 мин')).toBeInTheDocument();
    api.getRecipes.mockImplementation(async (query) => ({ ...response, page: query.page, pageSize: query.pageSize,
      items: query.page === 1 ? [card] : [], total: 1 }));
    await user.click(screen.getByRole('button', { name: 'Обновить выдачу' }));
    await ready();
    expect(params().has('page')).toBe(false);
    expect(screen.queryByText('Изменённый рецепт')).not.toBeInTheDocument();
    expect(screen.getAllByRole('article')).toHaveLength(1);
    expect(screen.getByRole('heading', { name: 'Рецепты' })).toHaveFocus();
  });

  it('повторяет ошибку текущей страницы, не возвращаясь к первой', async () => {
    const api = pagedApi(); const user = userEvent.setup(); mount(api, ['/recipes?pageSize=1']);
    await screen.findByText('Рецепт 1');
    api.getRecipes.mockRejectedValueOnce(new CatalogApiError('NETWORK_ERROR', 'Сеть недоступна'));
    await user.click(next()); await screen.findByText('Сеть недоступна');
    expect(params().get('page')).toBe('2'); expect(screen.queryByText('Рецепт 1')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Повторить' })); await screen.findByText('Рецепт 2');
    expect(lastRequest(api).page).toBe(2);
  });

  it('поздний пустой ответ предыдущей страницы не корректирует новый URL', async () => {
    const api = pagedApi(); const user = userEvent.setup(); mount(api, ['/recipes?pageSize=1']);
    await screen.findByText('Рецепт 1');
    const pending = deferred<CatalogResponse>(); api.getRecipes.mockReturnValueOnce(pending.promise);
    await user.click(next());
    await user.type(screen.getByLabelText('Название блюда'), 'новый'); await screen.findByText('Рецепт 1');
    const calls = api.getRecipes.mock.calls.length;
    await act(async () => pending.resolve({ ...response, page: 2, pageSize: 1, total: 0, items: [] }));
    expect(params().get('q')).toBe('новый'); expect(params().has('page')).toBe(false);
    expect(screen.getByText('Найдено: 3')).toBeInTheDocument();
    expect(api.getRecipes).toHaveBeenCalledTimes(calls);
  });
});
