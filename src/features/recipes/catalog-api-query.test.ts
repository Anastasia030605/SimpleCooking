import { describe, expect, it } from 'vitest';
import type { CatalogRequest } from '../../domain/catalog';
import type { Product } from '../../domain/recipe';
import { readCatalogApiParams } from '../../domain/catalog-query';
import { getRecipeCatalogHref, getRecipeHref } from './catalog-query';
import { CatalogParameterError, readCatalogApiUrl, toCatalogApiParams, updateCatalogRequest, writeCatalogApiUrl } from './catalog-api-query';

const tomato = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const cucumber = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const missing = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const products: Product[] = [
  { id: tomato, name: 'Помидор', aliases: ['Помидоры', 'Томаты'] },
  { id: cucumber, name: 'Огурец', aliases: ['Огурцы'] },
];
const defaults: CatalogRequest = {
  q: '', maxMinutes: null, category: '', include: [], exclude: [], mode: 'all', sort: 'default', page: 1, pageSize: 12,
};

describe('URL серверного каталога', () => {
  it('сохраняет незавершённое слово и пробел в UI, обрезая края только для API', () => {
    const request = { ...defaults, q: 'суп ' };
    const params = writeCatalogApiUrl(request);
    expect(params.get('q')).toBe('суп ');
    expect(toCatalogApiParams(request).get('q')).toBe('суп');
    expect(readCatalogApiUrl(params)).toMatchObject({ status: 'ready', request: { q: 'суп' } });
  });
  it('проводит старую ссылку через API-контракт и сохраняет канонический URL при возврате из рецепта', () => {
    const original = new URLSearchParams([
      ['q', 'Суп + сыр & 10%'], ['include', 'Томаты'], ['exclude', 'Огурцы'], ['maxMinutes', '30'],
      ['category', 'Супы'], ['mode', 'any'], ['sort', 'newest'], ['page', '2'], ['pageSize', '24'], ['source', 'shared'],
    ]);
    const migrated = readCatalogApiUrl(original, products);
    expect(migrated.status).toBe('ready');
    if (migrated.status !== 'ready') throw new Error('Ссылка должна однозначно разрешаться.');
    const fromApi = readCatalogApiParams(toCatalogApiParams(migrated.request));
    const canonical = writeCatalogApiUrl(fromApi, original);
    expect(canonical.getAll('include')).toEqual([tomato]);
    expect(canonical.getAll('exclude')).toEqual([cucumber]);
    expect(canonical.get('catalogVersion')).toBe('2');
    expect(canonical.get('source')).toBe('shared');
    const card = new URL(getRecipeHref('суп / сыр', `?${canonical}`), 'https://example.test');
    expect(getRecipeCatalogHref(card.search)).toBe(`/recipes?${canonical}`);
    expect(readCatalogApiUrl(canonical, products)).toEqual({ status: 'ready', request: fromApi, migrated: false });
  });
  it('сохраняет параметры, повторяющиеся ID, кириллицу и страницу при круговом преобразовании', () => {
    const request = { ...defaults, q: 'Суп + сыр & 10% #1', category: 'первые блюда', maxMinutes: 45,
      include: [tomato, cucumber], sort: 'fastest' as const, mode: 'any' as const, page: 3, pageSize: 20 };
    const url = writeCatalogApiUrl(request, new URLSearchParams('source=demo'));
    expect(url.get('catalogVersion')).toBe('2');
    expect(url.get('source')).toBe('demo');
    expect(url.getAll('include')).toEqual([tomato, cucumber]);
    expect(readCatalogApiUrl(new URLSearchParams(url.toString()), products)).toEqual({ status: 'ready', request, migrated: false });
    const api = toCatalogApiParams(request);
    expect(api.get('page')).toBe('3');
    expect(api.get('pageSize')).toBe('20');
    expect(api.get('catalogVersion')).toBeNull();
    expect(api.get('source')).toBeNull();
  });

  it('разрешает синонимы в один ID, убирает повторы и отдаёт приоритет исключению после разрешения', () => {
    const url = new URLSearchParams([
      ['include', ' ТОМАТЫ '], ['include', 'Помидоры'], ['include', ' ОГУРЦЫ '],
      ['exclude', 'Помидор'], ['mode', 'any'], ['q', ' Салат '],
    ]);
    const result = readCatalogApiUrl(url, products);
    expect(result).toEqual({ status: 'ready', migrated: true,
      request: { ...defaults, q: 'Салат', include: [cucumber], exclude: [tomato], mode: 'any' } });
    expect(url.getAll('include')).toEqual([' ТОМАТЫ ', 'Помидоры', ' ОГУРЦЫ ']);
  });

  it('не угадывает ID без маркера версии, даже когда старое название выглядит как UUID', () => {
    expect(readCatalogApiUrl(new URLSearchParams({ include: tomato }), products)).toMatchObject({ status: 'blocked' });
    const namedLikeId = [...products, { id: missing, name: tomato, aliases: [] }];
    expect(readCatalogApiUrl(new URLSearchParams({ include: tomato }), namedLikeId)).toMatchObject({
      status: 'ready', request: { include: [missing] }, migrated: true,
    });
    expect(readCatalogApiUrl(new URLSearchParams({ include: tomato, catalogVersion: '2' }), namedLikeId)).toMatchObject({
      status: 'ready', request: { include: [tomato] }, migrated: false,
    });
  });

  it('не пропускает неизвестное исключение и не отдаёт частично разрешённый запрос', () => {
    const result = readCatalogApiUrl(new URLSearchParams({ include: 'Огурец', exclude: 'Неизвестный' }), products);
    expect(result).toMatchObject({ status: 'blocked', issues: [{ field: 'exclude', value: 'Неизвестный', reason: 'unknown-product' }] });
    expect(result).not.toHaveProperty('request');
  });

  it('возвращает кандидатов при совпадении названия и синонима разных продуктов', () => {
    const ambiguous = [...products, { id: missing, name: 'Другой продукт', aliases: ['Помидор'] }];
    const result = readCatalogApiUrl(new URLSearchParams({ include: 'помидор' }), ambiguous);
    expect(result).toMatchObject({ status: 'blocked', issues: [{ reason: 'ambiguous-product', candidates: [products[0], ambiguous[2]] }] });
  });

  it('ждёт полный справочник, но не требует его для запроса без продуктов', () => {
    expect(readCatalogApiUrl(new URLSearchParams({ include: tomato, catalogVersion: '2' }))).toMatchObject({
      status: 'blocked', issues: [{ reason: 'products-required' }],
    });
    expect(readCatalogApiUrl(new URLSearchParams())).toEqual({ status: 'ready', request: defaults, migrated: false });
  });

  it.each([
    ['include=', 'unknown-product'],
    ['catalogVersion=3', 'unsupported-version'],
    ['catalogVersion=2&include=Помидор', 'invalid-product-id'],
    [`catalogVersion=2&exclude=${missing}`, 'unknown-product'],
    ['q=a&q=b', 'duplicate-parameter'],
    ['catalogVersion=2&catalogVersion=2', 'duplicate-parameter'],
  ])('блокирует небезопасное преобразование %s', (search, reason) => {
    expect(readCatalogApiUrl(new URLSearchParams(search), products)).toMatchObject({ status: 'blocked', issues: [{ reason }] });
  });

  it('нормализует регистр ID, дубли и пересечения, включая пустой include после исключения', () => {
    const params = toCatalogApiParams({ ...defaults, include: [tomato.toUpperCase(), tomato], exclude: [tomato] });
    expect(params.getAll('include')).toEqual([]);
    expect(params.getAll('exclude')).toEqual([tomato]);
    expect(readCatalogApiUrl(new URLSearchParams({ catalogVersion: '2', include: cucumber.toUpperCase() }), products))
      .toMatchObject({ status: 'ready', request: { include: [cucumber] } });
  });

  it('сбрасывает неверные числовые параметры UI и сохраняет старые безопасные значения режима и сортировки', () => {
    expect(readCatalogApiUrl(new URLSearchParams('maxMinutes=bad&mode=no&sort=no&page=-2&pageSize=500')))
      .toEqual({ status: 'ready', request: defaults, migrated: false });
  });

  it('при сбросе удаляет параметры каталога вместе с версией и страницей, сохраняя посторонние', () => {
    const old = new URLSearchParams(`source=demo&catalogVersion=2&include=${tomato}&page=4&pageSize=20&q=суп`);
    expect(writeCatalogApiUrl(defaults, old).toString()).toBe('source=demo');
    expect(old.get('page')).toBe('4');
  });

  it('сбрасывает страницу при изменении фильтра, сортировки или размера, но не при листании', () => {
    const current = { ...defaults, page: 5 };
    for (const patch of [{ q: 'суп' }, { include: [tomato] }, { exclude: [cucumber] }, { category: 'Супы' },
      { mode: 'any' as const }, { maxMinutes: 20 }, { sort: 'fastest' as const }, { pageSize: 20 }]) {
      expect(updateCatalogRequest(current, patch).page).toBe(1);
    }
    expect(updateCatalogRequest(current, { page: 6 }).page).toBe(6);
    expect(updateCatalogRequest(current, { q: '' }).page).toBe(5);
    expect(current.page).toBe(5);
  });

  it.each([
    { page: 0 }, { page: Infinity }, { pageSize: 101 }, { pageSize: 1.5 }, { maxMinutes: -1 },
    { include: ['Помидор'] }, { exclude: [''] }, { include: Array(101).fill(tomato) }, { q: 'я'.repeat(201) },
  ])('отклоняет некорректный прямой запрос API %j', (patch) => {
    expect(() => toCatalogApiParams({ ...defaults, ...patch })).toThrow(CatalogParameterError);
  });
});
