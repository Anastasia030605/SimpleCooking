import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RECIPES_STORAGE_KEY } from '../data/recipeStore';
import { seedRecipes } from '../data/seedRecipes';
import { CatalogPage } from './CatalogPage';
import { LocalPrototypeApp as App } from '../testing/LocalPrototypeApp';

function recipe(id: string, title: string, names: string[], total: number) {
  return { ...seedRecipes[0], id, title, prepTimeMinutes: 5, cookTimeMinutes: total - 5,
    ingredients: names.map((name, index) => ({ id: `${id}-${index}`, name, amount: 1, unit: 'шт.' })) };
}
const recipes = [
  recipe('tomato', 'Салат с томатами', ['Томаты', 'Огурец', 'Соль'], 10),
  recipe('pepper', 'Салат с перцем', ['Огурец', 'Сладкий перец'], 20),
  recipe('pasta', 'Паста с помидорами', ['Помидоры', 'Сладкий перец'], 30),
].map((item, index) => ({ ...item, category: index === 2 ? 'Основные блюда' : 'Салаты',
  createdAt: ['2026-11-01T12:00:00Z', '2026-11-05T12:00:00Z', '2026-11-03T12:00:00Z'][index] }));
beforeEach(() => { localStorage.setItem(RECIPES_STORAGE_KEY, JSON.stringify(recipes)); });
async function renderCatalog() {
  render(<MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}><CatalogPage /></MemoryRouter>);
  await screen.findByRole('group', { name: 'Ингредиенты' });
}
function action(product: string | RegExp, condition = 'Содержит') {
  return within(screen.getByRole('group', { name: product })).getByRole('button', { name: new RegExp(`^${condition}:`) });
}
function expectResults(titles: string[]) {
  const results = within(screen.getByRole('region', { name: 'Рецепты' }));
  expect(results.getByText(`Найдено: ${titles.length}`)).toBeInTheDocument();
  expect(results.queryAllByRole('heading', { level: 2 }).map((heading) => heading.textContent)).toEqual(['Рецепты', ...titles]);
}
function expectReset() {
  expectResults(recipes.map((item) => item.title));
  expect(screen.getByLabelText('Название блюда')).toHaveValue('');
  expect(screen.getByLabelText('Максимальное время, минут')).toHaveValue(null);
  expect(screen.getByLabelText('Найти ингредиент')).toHaveValue('');
  expect(screen.getByLabelText('Тип блюда')).toHaveValue('');
  expect(screen.getByLabelText('Сортировка')).toHaveValue('default');
  expect(screen.queryByRole('radio', { name: 'Все выбранные' })).not.toBeInTheDocument();
  expect(screen.queryAllByRole('button', { pressed: true })).toHaveLength(0);
  expect(screen.queryByRole('group', { name: 'Содержит' })).not.toBeInTheDocument();
  expect(screen.queryByRole('group', { name: 'Не содержит' })).not.toBeInTheDocument();
}

describe('Локальный прототип: Фильтры ингредиентов в каталоге', () => {
  it('переключает «все» / «хотя бы один», исключает продукты и сохраняет полный список', async () => {
    const user = userEvent.setup(); await renderCatalog();
    await user.click(action('Томаты'));
    await user.click(action('Огурец'));
    expectResults(['Салат с томатами']);
    expect(within(screen.getByRole('list', { name: 'Продукты' })).getAllByRole('listitem')).toHaveLength(5);
    await user.click(screen.getByRole('radio', { name: 'Хотя бы один' }));
    expectResults(['Салат с томатами', 'Салат с перцем']);
    await user.click(action('Сладкий перец', 'Не содержит'));
    expectResults(['Салат с томатами']);
    expect(localStorage.getItem(RECIPES_STORAGE_KEY)).toBe(JSON.stringify(recipes));
  });

  it('переключает условие продукта без двойного выбора и снимает его повторным нажатием', async () => {
    const user = userEvent.setup(); await renderCatalog();
    const include = action('Томаты');
    const exclude = action('Томаты', 'Не содержит');
    expect(include).toHaveAttribute('aria-pressed', 'false');
    expect(exclude).toHaveAttribute('aria-pressed', 'false');
    await user.click(include);
    expect(include).toHaveAttribute('aria-pressed', 'true');
    expectResults(['Салат с томатами']);
    await user.click(exclude);
    expect(include).toHaveAttribute('aria-pressed', 'false');
    expect(exclude).toHaveAttribute('aria-pressed', 'true');
    expectResults(['Салат с перцем', 'Паста с помидорами']);
    expect(screen.queryByRole('button', { name: 'Снять условие «Содержит»: Томаты' })).not.toBeInTheDocument();
    await user.click(include);
    expect(exclude).toHaveAttribute('aria-pressed', 'false');
    await user.click(include);
    expectReset();
    await user.click(exclude);
    await user.click(exclude);
    expectReset();
  });

  it('ищет продукты без изменения выдачи и сохраняет выбранные условия вне результатов поиска', async () => {
    const user = userEvent.setup(); await renderCatalog();
    const search = screen.getByLabelText('Найти ингредиент');
    await user.type(search, ' СЛАДКИЙ   пе ');
    expect(action('Сладкий перец')).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Томаты' })).not.toBeInTheDocument();
    expectResults(recipes.map((item) => item.title));
    await user.click(action('Сладкий перец'));
    expectResults(['Салат с перцем', 'Паста с помидорами']);
    await user.clear(search);
    await user.type(search, 'том');
    await user.click(action('Томаты', 'Не содержит'));
    await user.clear(search);
    await user.type(search, 'несуществующий продукт');
    expect(screen.getByText('Ингредиенты не найдены. Измените или очистите поиск.')).toBeInTheDocument();
    expectResults(['Салат с перцем', 'Паста с помидорами']);
    expect(screen.getByRole('button', { name: 'Снять условие «Не содержит»: Томаты' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Снять условие «Содержит»: Сладкий перец' }));
    expect(search).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Очистить поиск ингредиентов' }));
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
    expect(action('Томаты', 'Не содержит')).toHaveAttribute('aria-pressed', 'true');
    expect(action('Сладкий перец')).toHaveAttribute('aria-pressed', 'false');
  });

  it('совмещает все фильтры и сбрасывает их вместе с поиском из пустой выдачи и панели', async () => {
    const user = userEvent.setup(); await renderCatalog();
    await user.click(action('Сладкий перец'));
    await user.click(action('Томаты', 'Не содержит'));
    await user.click(screen.getByRole('radio', { name: 'Хотя бы один' }));
    await user.type(screen.getByLabelText('Название блюда'), 'салат');
    await user.type(screen.getByLabelText('Максимальное время, минут'), '20');
    await user.type(screen.getByLabelText('Найти ингредиент'), 'огур');
    expectResults(['Салат с перцем']);
    await user.clear(screen.getByLabelText('Максимальное время, минут'));
    await user.type(screen.getByLabelText('Максимальное время, минут'), '19');
    expectResults([]);
    await user.click(screen.getByRole('button', { name: 'Показать все рецепты' }));
    expectReset();
    expect(screen.getByRole('button', { name: 'Сбросить фильтры' })).toBeDisabled();
    await user.click(action('Соль', 'Не содержит'));
    await user.type(screen.getByLabelText('Найти ингредиент'), 'соль');
    await user.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
    expectReset();
  });

  it('управляется пробелом, Enter и стрелками без потери фокуса', async () => {
    const user = userEvent.setup(); await renderCatalog();
    const button = action('Огурец'); button.focus();
    await user.keyboard(' ');
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button).toHaveFocus();
    expectResults(['Салат с томатами', 'Салат с перцем']);
    await user.keyboard('{Enter}');
    expect(button).toHaveAttribute('aria-pressed', 'false');
    await user.keyboard('{Enter}');
    screen.getByRole('radio', { name: 'Все выбранные' }).focus();
    await user.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: 'Хотя бы один' })).toBeChecked();
  });

  it('сохраняет проверку неверного времени вместе с выбранными ингредиентами', async () => {
    const user = userEvent.setup(); await renderCatalog();
    await user.click(action('Огурец'));
    await user.type(screen.getByLabelText('Максимальное время, минут'), '0');
    expect(screen.getByLabelText('Максимальное время, минут')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText(/^Найдено:/)).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText('Максимальное время, минут'));
    expectResults(['Салат с томатами', 'Салат с перцем']);
  });

  it('обновляет продукты из другой вкладки и позволяет снять исчезнувший продукт', async () => {
    const user = userEvent.setup(); await renderCatalog();
    await user.click(action('Томаты'));
    const changed = [recipes[1], recipe('new', 'Суп с тыквой', ['Тыква'], 15)];
    act(() => {
      localStorage.setItem(RECIPES_STORAGE_KEY, JSON.stringify(changed));
      window.dispatchEvent(new StorageEvent('storage', { key: RECIPES_STORAGE_KEY }));
    });
    expectResults([]);
    expect(action('Тыква')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Снять условие «Содержит»: томаты/i }));
    expect(screen.getByLabelText('Найти ингредиент')).toHaveFocus();
    expectResults(changed.map((item) => item.title));
    expect(screen.queryByRole('group', { name: /томаты/i })).not.toBeInTheDocument();
  });

  it('показывает пустой список, если в каталоге нет рецептов', async () => {
    localStorage.setItem(RECIPES_STORAGE_KEY, '[]'); await renderCatalog();
    expect(screen.getByText('В каталоге пока нет ингредиентов.')).toBeInTheDocument();
    expectResults([]);
  });

  it('группирует условия по смыслу, размещает режим только в «Содержит» и скрывает пустые группы', async () => {
    const user = userEvent.setup(); await renderCatalog();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    await user.click(action('Огурец', 'Не содержит'));
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    await user.click(action('Томаты'));
    const included = screen.getByRole('group', { name: 'Содержит' });
    const excluded = screen.getByRole('group', { name: 'Не содержит' });
    expect(included.compareDocumentPosition(excluded) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(included).getByRole('radio', { name: 'Все выбранные' })).toBeChecked();
    expect(within(excluded).queryByRole('radio')).not.toBeInTheDocument();
    const chip = within(included).getByRole('button', { name: 'Снять условие «Содержит»: Томаты' });
    expect(chip).toHaveTextContent(/^Томаты×$/);
    expect(within(excluded).getByRole('button', { name: 'Снять условие «Не содержит»: Огурец' })).toHaveTextContent(/^Огурец×$/);
    expect(action('Томаты')).toHaveTextContent(/^Содержит$/);
    expect(action('Огурец', 'Не содержит')).toHaveTextContent(/^Не содержит$/);
    await user.click(chip);
    expect(screen.queryByRole('group', { name: 'Содержит' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(excluded).toBeInTheDocument();
    expect(screen.getByLabelText('Найти ингредиент')).toHaveFocus();
  });
});

function HistoryControls() {
  const location = useLocation();
  const navigate = useNavigate();
  return <>
    <button onClick={() => navigate(-1)}>Назад в истории</button>
    <button onClick={() => navigate(1)}>Вперёд в истории</button>
    <output data-testid="location">{JSON.stringify(location)}</output>
  </>;
}

function currentLocation(): { pathname: string; search: string; state: unknown } {
  return JSON.parse(screen.getByTestId('location').textContent!);
}

function renderApplication(entries: (string | { pathname: string; search: string; state: unknown })[] = ['/recipes']) {
  return render(<MemoryRouter initialEntries={entries} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
    <App /><HistoryControls />
  </MemoryRouter>);
}

describe('Локальный прототип: Адрес, тип блюда и порядок рецептов', () => {
  it('на этапе контракта продолжает открывать старые ссылки локально без запросов к серверу', async () => {
    const fetcher = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('API ещё не подключён'));
    try {
      const params = new URLSearchParams({ q: 'салат', maxMinutes: '20', category: 'салаты',
        include: 'огурец', exclude: 'томаты', mode: 'all', sort: 'newest' });
      renderApplication([`/recipes?${params}`]);
      await screen.findByRole('group', { name: 'Ингредиенты' });
      expectResults(['Салат с перцем']);
      expect(new URLSearchParams(currentLocation().search).get('include')).toBe('огурец');
      expect(new URLSearchParams(currentLocation().search).has('catalogVersion')).toBe(false);
      expect(localStorage.getItem(RECIPES_STORAGE_KEY)).toBe(JSON.stringify(recipes));
      expect(fetcher).not.toHaveBeenCalled();
    } finally { fetcher.mockRestore(); }
  });
  it('сохраняет все применённые условия в URL и восстанавливает их после повторного открытия', async () => {
    const user = userEvent.setup();
    const view = renderApplication();
    await screen.findByRole('group', { name: 'Ингредиенты' });
    await user.type(screen.getByLabelText('Название блюда'), 'салат');
    await user.type(screen.getByLabelText('Максимальное время, минут'), '20');
    await user.selectOptions(screen.getByLabelText('Тип блюда'), 'салаты');
    await user.click(action('Огурец'));
    await user.click(action('Сладкий перец'));
    await user.click(action('Томаты', 'Не содержит'));
    await user.click(screen.getByRole('radio', { name: 'Хотя бы один' }));
    await user.selectOptions(screen.getByLabelText('Сортировка'), 'newest');
    expectResults(['Салат с перцем']);
    const { search } = currentLocation();
    const params = new URLSearchParams(search);
    expect(params.get('q')).toBe('салат');
    expect(params.get('maxMinutes')).toBe('20');
    expect(params.get('category')).toBe('салаты');
    expect(params.getAll('include')).toEqual(['огурец', 'сладкий перец']);
    expect(params.getAll('exclude')).toEqual(['томаты']);
    expect(params.get('mode')).toBe('any');
    expect(params.get('sort')).toBe('newest');
    await user.type(screen.getByLabelText('Найти ингредиент'), 'соль');
    expect(currentLocation().search).toBe(search);
    view.unmount();
    renderApplication([`/recipes${search}`]);
    await screen.findByRole('group', { name: 'Ингредиенты' });
    expectResults(['Салат с перцем']);
    expect(screen.getByLabelText('Название блюда')).toHaveValue('салат');
    expect(screen.getByLabelText('Максимальное время, минут')).toHaveValue(20);
    expect(screen.getByLabelText('Тип блюда')).toHaveValue('салаты');
    expect(screen.getByLabelText('Сортировка')).toHaveValue('newest');
    expect(screen.getByLabelText('Найти ингредиент')).toHaveValue('');
    expect(screen.getByRole('radio', { name: 'Хотя бы один' })).toBeChecked();
    expect(action('Томаты', 'Не содержит')).toHaveAttribute('aria-pressed', 'true');
    expect(localStorage.getItem(RECIPES_STORAGE_KEY)).toBe(JSON.stringify(recipes));
  });

  it('сортирует результат и сохраняет полный список категорий при отборе', async () => {
    localStorage.setItem(RECIPES_STORAGE_KEY, JSON.stringify([recipes[2], recipes[0], recipes[1]]));
    const user = userEvent.setup(); renderApplication();
    await screen.findByRole('group', { name: 'Ингредиенты' });
    expectResults(['Паста с помидорами', 'Салат с томатами', 'Салат с перцем']);
    await user.selectOptions(screen.getByLabelText('Сортировка'), 'fastest');
    expectResults(['Салат с томатами', 'Салат с перцем', 'Паста с помидорами']);
    await user.selectOptions(screen.getByLabelText('Сортировка'), 'newest');
    expectResults(['Салат с перцем', 'Паста с помидорами', 'Салат с томатами']);
    await user.selectOptions(screen.getByLabelText('Тип блюда'), 'салаты');
    await user.click(action('Огурец'));
    expectResults(['Салат с перцем', 'Салат с томатами']);
    expect(within(screen.getByLabelText('Тип блюда')).getAllByRole('option').map((option) => option.textContent))
      .toEqual(['Все типы', 'Основные блюда', 'Салаты']);
    await user.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
    expect(currentLocation().search).toBe('');
    expectResults(['Паста с помидорами', 'Салат с томатами', 'Салат с перцем']);
  });

  it('восстанавливает отдельные выборы через историю, не добавляя шаг для каждого символа', async () => {
    const user = userEvent.setup(); renderApplication(['/favorites', '/recipes']);
    await screen.findByRole('group', { name: 'Ингредиенты' });
    await user.selectOptions(screen.getByLabelText('Тип блюда'), 'салаты');
    await user.type(screen.getByLabelText('Название блюда'), 'салат');
    expect(screen.getByLabelText('Название блюда')).toHaveFocus();
    await user.selectOptions(screen.getByLabelText('Сортировка'), 'newest');
    await user.click(action('Огурец'));
    await user.click(screen.getByRole('button', { name: 'Назад в истории' }));
    expect(action('Огурец')).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByLabelText('Сортировка')).toHaveValue('newest');
    await user.click(screen.getByRole('button', { name: 'Назад в истории' }));
    expect(screen.getByLabelText('Сортировка')).toHaveValue('default');
    expect(screen.getByLabelText('Название блюда')).toHaveValue('салат');
    await user.click(screen.getByRole('button', { name: 'Назад в истории' }));
    expectReset();
    await user.click(screen.getByRole('button', { name: 'Назад в истории' }));
    expect(currentLocation().pathname).toBe('/favorites');
    await user.click(screen.getByRole('button', { name: 'Вперёд в истории' }));
    await screen.findByRole('group', { name: 'Ингредиенты' });
    expectReset();
    await user.click(screen.getByRole('button', { name: 'Вперёд в истории' }));
    expect(screen.getByLabelText('Тип блюда')).toHaveValue('салаты');
    expect(screen.getByLabelText('Название блюда')).toHaveValue('салат');
    expectResults(['Салат с томатами', 'Салат с перцем']);
  });

  it('возвращается из рецепта с прежними условиями через ссылку, шапку и историю', async () => {
    const user = userEvent.setup();
    const search = `?${new URLSearchParams({ category: 'салаты', include: 'огурец', sort: 'newest' })}`;
    const view = renderApplication([`/recipes${search}`]);
    await user.click(await screen.findByRole('link', { name: /Салат с перцем/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Салат с перцем' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Вернуться в каталог/ })).toHaveAttribute('href', `/recipes${search}`);
    await user.click(screen.getByRole('button', { name: 'Назад в истории' }));
    expectResults(['Салат с перцем', 'Салат с томатами']);
    await user.click(screen.getByRole('button', { name: 'Вперёд в истории' }));
    await screen.findByRole('heading', { level: 1, name: 'Салат с перцем' });
    // Повторное открытие только по URL, без состояния перехода.
    const entry = currentLocation(); view.unmount(); renderApplication([`${entry.pathname}${entry.search}`]);
    await user.click(await screen.findByRole('link', { name: /Вернуться в каталог/ }));
    expect(currentLocation().search).toBe(search);
    expectResults(['Салат с перцем', 'Салат с томатами']);
    await user.click(screen.getByRole('link', { name: /Салат с перцем/ }));
    await user.click(screen.getByRole('link', { name: 'Каталог' }));
    expect(currentLocation().search).toBe(search);
    expect(screen.getByLabelText('Тип блюда')).toHaveValue('салаты');
    expect(screen.getByLabelText('Сортировка')).toHaveValue('newest');
  });

  it('показывает неизвестную категорию из ссылки и очищает условия из пустой выдачи', async () => {
    const user = userEvent.setup();
    renderApplication([`/recipes?${new URLSearchParams({ category: 'Супы', maxMinutes: 'bad', sort: 'bad', mode: 'bad', source: 'demo' })}`]);
    await screen.findByRole('group', { name: 'Ингредиенты' });
    expectResults([]);
    expect(screen.getByLabelText('Тип блюда')).toHaveValue('супы');
    expect(screen.getByRole('option', { name: 'супы' })).toBeInTheDocument();
    expect(screen.getByLabelText('Максимальное время, минут')).toHaveValue(null);
    expect(screen.getByLabelText('Сортировка')).toHaveValue('default');
    await user.click(screen.getByRole('button', { name: 'Показать все рецепты' }));
    expectReset();
    expect(currentLocation().search).toBe('?source=demo');
  });

  it.each([/Вернуться в каталог/, /^Каталог$/, /SimpleCooking — каталог рецептов/])(
    'сохраняет условия при открытии карточки в новой вкладке и возврате через %s', async (backLink) => {
      const user = userEvent.setup();
      const search = `?${new URLSearchParams([
        ['q', 'салат'], ['maxMinutes', '20'], ['category', 'салаты'], ['sort', 'newest'],
        ['include', 'огурец'], ['include', 'сладкий перец'], ['exclude', 'томаты'], ['mode', 'any'],
      ])}`;
      const view = renderApplication([`/recipes${search}`]);
      const card = await screen.findByRole('link', { name: /Салат с перцем/ });
      const href = card.getAttribute('href')!;
      expect(new URL(href, 'https://example.com').searchParams.get('catalog')).toBe(search);
      view.unmount();
      // Новая вкладка получает только href, без состояния предыдущего перехода.
      renderApplication([href]);
      await screen.findByRole('heading', { name: 'Салат с перцем', level: 1 });
      expect(currentLocation().state).toBeNull();
      expect(screen.getByRole('link', { name: backLink })).toHaveAttribute('href', `/recipes${search}`);
      await user.click(screen.getByRole('link', { name: backLink }));
      expect(currentLocation().search).toBe(search);
      expectResults(['Салат с перцем']);
      expect(screen.getByLabelText('Название блюда')).toHaveValue('салат');
      expect(screen.getByLabelText('Максимальное время, минут')).toHaveValue(20);
      expect(screen.getByLabelText('Тип блюда')).toHaveValue('салаты');
      expect(screen.getByLabelText('Сортировка')).toHaveValue('newest');
      expect(screen.getByRole('radio', { name: 'Хотя бы один' })).toBeChecked();
      expect(action('Томаты', 'Не содержит')).toHaveAttribute('aria-pressed', 'true');
    },
  );

  it('обновляет типы блюд при изменениях в другой вкладке, сохраняя выбранную категорию', async () => {
    const user = userEvent.setup(); renderApplication(['/recipes?category=салаты']);
    await screen.findByRole('group', { name: 'Ингредиенты' });
    act(() => {
      localStorage.setItem(RECIPES_STORAGE_KEY, JSON.stringify([{ ...recipes[0], category: 'Завтраки' }]));
      window.dispatchEvent(new StorageEvent('storage', { key: RECIPES_STORAGE_KEY }));
    });
    expectResults([]);
    expect(screen.getByRole('option', { name: 'Завтраки' })).toBeInTheDocument();
    expect(screen.getByLabelText('Тип блюда')).toHaveValue('салаты');
    await user.selectOptions(screen.getByLabelText('Тип блюда'), 'завтраки');
    expectResults(['Салат с томатами']);
  });

  it('не записывает ошибочный ввод времени в ссылку и не возвращает его при переходе назад', async () => {
    const user = userEvent.setup(); renderApplication(['/recipes?maxMinutes=20']);
    await screen.findByRole('group', { name: 'Ингредиенты' });
    await user.clear(screen.getByLabelText('Максимальное время, минут'));
    await user.type(screen.getByLabelText('Максимальное время, минут'), '0');
    expect(screen.getByLabelText('Максимальное время, минут')).toHaveAttribute('aria-invalid', 'true');
    expect(currentLocation().search).toBe('');
    await user.selectOptions(screen.getByLabelText('Тип блюда'), 'салаты');
    await user.click(screen.getByRole('button', { name: 'Назад в истории' }));
    expect(screen.getByLabelText('Максимальное время, минут')).toHaveValue(null);
    expect(screen.getByLabelText('Максимальное время, минут')).not.toHaveAttribute('aria-invalid');
    expectReset();
  });

  it('позволяет убрать из адреса даже одни ошибочные параметры', async () => {
    const user = userEvent.setup(); renderApplication(['/recipes?maxMinutes=bad&sort=bad&mode=bad']);
    await screen.findByRole('group', { name: 'Ингредиенты' });
    expectReset();
    expect(screen.getByRole('button', { name: 'Сбросить фильтры' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Сбросить фильтры' }));
    expect(currentLocation().search).toBe('');
    expect(screen.getByRole('button', { name: 'Сбросить фильтры' })).toBeDisabled();
  });

  it.each(['pepper', 'missing'])('открывает рецепт %s по прямой ссылке с возвратом в обычный каталог', async (id) => {
    renderApplication([`/recipes/${id}`]);
    expect(await screen.findByRole('link', { name: /Вернуться в каталог/ })).toHaveAttribute('href', '/recipes');
  });

  it.each(['missing', 'storage-error'])('сохраняет адрес возврата при состоянии %s', async (state) => {
    if (state === 'storage-error') localStorage.setItem(RECIPES_STORAGE_KEY, '{');
    const search = `?${new URLSearchParams({ category: 'салаты', sort: 'newest' })}`;
    renderApplication([`/recipes/missing?${new URLSearchParams({ catalog: search })}`]);
    expect(await screen.findByRole('link', { name: /Вернуться в каталог/ })).toHaveAttribute('href', `/recipes${search}`);
    expect(screen.getByRole('link', { name: 'Каталог' })).toHaveAttribute('href', `/recipes${search}`);
  });
});
