import { describe, expect, it } from 'vitest';
import { getCatalogHref, getRecipeCatalogHref, getRecipeHref, readCatalogQuery, writeCatalogQuery } from './catalog-query';

describe('Параметры каталога в URL', () => {
  it('читает все условия, нормализует названия и исключает повторы и двойной выбор', () => {
    const params = new URLSearchParams([
      ['q', 'Суп & салат'], ['maxMinutes', '30'], ['category', '  ОСНОВНЫЕ   блюда '],
      ['include', 'Сладкий   перец'], ['include', 'сладкий перец'], ['include', ' Соль '],
      ['include', ''], ['exclude', 'соль'], ['exclude', ' СОЛЬ '], ['mode', 'any'], ['sort', 'fastest'],
    ]);
    expect(readCatalogQuery(params)).toEqual({
      search: 'Суп & салат', maxMinutes: 30, category: 'основные блюда', sort: 'fastest',
      ingredients: { included: ['сладкий перец'], excluded: ['соль'], mode: 'any' },
    });
  });

  it.each(['', 'abc', '0', '-1', '1.5', 'Infinity', '9007199254740992'])('безопасно читает неверное время «%s»', (value) => {
    const query = readCatalogQuery(new URLSearchParams({ maxMinutes: value, mode: 'bad', sort: 'bad' }));
    expect(query.maxMinutes).toBeNull();
    expect(query.ingredients.mode).toBe('all');
    expect(query.sort).toBe('default');
  });

  it('сохраняет кириллицу и специальные символы при повторном открытии ссылки', () => {
    const query = readCatalogQuery(new URLSearchParams());
    query.search = 'Суп + салат & "сыр"';
    query.category = 'первые блюда';
    query.maxMinutes = 40;
    query.sort = 'newest';
    query.ingredients = { included: ['сыр, мягкий', 'яйцо & молоко'], excluded: ['соль'], mode: 'any' };
    const encoded = writeCatalogQuery(query).toString();
    expect(readCatalogQuery(new URLSearchParams(encoded))).toEqual(query);
  });

  it('убирает стандартные значения и известные параметры при сбросе, сохраняя посторонние', () => {
    const defaults = readCatalogQuery(new URLSearchParams());
    const original = new URLSearchParams('q=old&maxMinutes=20&category=soup&include=egg&exclude=salt&mode=any&sort=newest&source=demo');
    expect(writeCatalogQuery(defaults, original).toString()).toBe('source=demo');
    expect(writeCatalogQuery(defaults).toString()).toBe('');
    expect(original.get('q')).toBe('old');
  });

  it('возвращает только в каталог, с сохранённым поиском или без него', () => {
    expect(getCatalogHref('?q=salad&sort=newest')).toBe('/recipes?q=salad&sort=newest');
    expect(getCatalogHref(undefined)).toBe('/recipes');
    expect(getCatalogHref('https://example.com')).toBe('/recipes');
  });

  it('передаёт условия в ссылке на рецепт без потери символов и повторяющихся параметров', () => {
    const search = `?${new URLSearchParams([
      ['q', 'Суп + сыр & 10% #1'], ['include', 'сыр, мягкий'], ['include', 'молоко'],
      ['exclude', 'соль'], ['mode', 'any'], ['category', 'супы'], ['sort', 'fastest'], ['maxMinutes', '30'],
    ])}`;
    const href = getRecipeHref('суп / сыр?', search);
    const url = new URL(href, 'https://example.com');
    expect(url.pathname).toBe(`/recipes/${encodeURIComponent('суп / сыр?')}`);
    expect(url.hash).toBe('');
    expect(url.searchParams.get('catalog')).toBe(search);
    expect(getRecipeCatalogHref(url.search)).toBe(`/recipes${search}`);
  });

  it('оставляет обычные ссылки короткими, если нет условий каталога', () => {
    expect(getRecipeHref('pasta')).toBe('/recipes/pasta');
    expect(getRecipeHref('pasta', '')).toBe('/recipes/pasta');
    expect(getRecipeHref('pasta', '?')).toBe('/recipes/pasta');
    expect(getRecipeCatalogHref('')).toBe('/recipes');
  });

  it.each(['https://example.com', '//example.com', '/favorites', 'javascript:alert(1)'])(
    'игнорирует посторонний адрес возврата %s', (target) => {
      expect(getRecipeCatalogHref(`?${new URLSearchParams({ catalog: target })}`)).toBe('/recipes');
    },
  );

  it('не падает при повреждённом кодировании параметра возврата', () => {
    expect(getRecipeCatalogHref('?catalog=%E0%A4%A')).toBe('/recipes');
  });
});
