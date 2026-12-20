import { describe, expect, it } from 'vitest';
import { CATALOG_LIMITS } from './catalog';
import type { CatalogRequest } from './catalog';
import { CatalogParameterError, readCatalogApiParams, toCatalogApiParams } from './catalog-query';

const tomato = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const cucumber = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const salt = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const defaults: CatalogRequest = {
  q: '', category: '', maxMinutes: null, include: [], exclude: [], mode: 'all', sort: 'default', page: 1, pageSize: 12,
};

function expectInvalid(params: URLSearchParams, field: string, code?: string) {
  expect(() => readCatalogApiParams(params)).toThrow(CatalogParameterError);
  try { readCatalogApiParams(params); } catch (error) {
    expect((error as CatalogParameterError).details).toEqual(expect.arrayContaining([
      expect.objectContaining({ field, ...(code ? { code } : {}) }),
    ]));
  }
}

describe('Общий транспортный контракт каталога', () => {
  it('применяет документированные значения по умолчанию', () => {
    expect(readCatalogApiParams(new URLSearchParams())).toEqual(defaults);
    expect(readCatalogApiParams(new URLSearchParams({ q: '   ', category: '  ' }))).toEqual(defaults);
  });

  it('восстанавливает все параметры из сериализованного запроса без потери спецсимволов', () => {
    const request: CatalogRequest = {
      q: 'Сыр + молоко & 10%_#?', maxMinutes: 45, category: 'основные блюда',
      include: [tomato, cucumber], exclude: [salt], mode: 'any', sort: 'fastest', page: 4, pageSize: 25,
    };
    const encoded = toCatalogApiParams(request).toString();
    expect(readCatalogApiParams(new URLSearchParams(encoded))).toEqual(request);
    expect(new URLSearchParams(encoded).getAll('include')).toEqual([tomato, cucumber]);
  });

  it('нормализует названия, UUID и пересечения, не изменяя исходный URL', () => {
    const params = new URLSearchParams([
      ['q', ' САЛАТ '], ['category', '  ОСНОВНЫЕ   блюда '], ['include', tomato.toUpperCase()],
      ['include', cucumber], ['include', cucumber], ['exclude', tomato], ['exclude', tomato],
      ['maxMinutes', '00020'], ['page', '02'], ['pageSize', '010'],
    ]);
    const original = params.toString();
    expect(readCatalogApiParams(params)).toEqual({ ...defaults, q: 'САЛАТ', category: 'основные блюда',
      include: [cucumber], exclude: [tomato], maxMinutes: 20, page: 2, pageSize: 10 });
    expect(params.toString()).toBe(original);
  });

  it.each(['maxMinutes', 'page', 'pageSize'])('строго проверяет десятичные целые в %s', (field) => {
    for (const value of ['', ' ', '-1', '+1', '1.5', '1.0', '1e2', '0x10', 'Infinity', 'NaN']) {
      expectInvalid(new URLSearchParams({ [field]: value }), field, 'INVALID_NUMBER');
    }
    for (const value of ['0', '9007199254740992']) {
      expectInvalid(new URLSearchParams({ [field]: value }), field, 'INVALID_VALUE');
    }
  });

  it('принимает верхние границы и отклоняет превышения', () => {
    const params = new URLSearchParams({ maxMinutes: '1000000', page: '1000000', pageSize: '100' });
    expect(readCatalogApiParams(params)).toMatchObject({ maxMinutes: 1_000_000, page: 1_000_000, pageSize: 100 });
    for (const field of ['maxMinutes', 'page', 'pageSize'] as const) {
      expectInvalid(new URLSearchParams({ [field]: String(CATALOG_LIMITS[field] + 1) }), field);
    }
  });

  it.each(['q', 'category', 'maxMinutes', 'mode', 'sort', 'page', 'pageSize'])(
    'отклоняет повтор одиночного параметра %s, даже если значения одинаковы', (field) => {
      expectInvalid(new URLSearchParams([[field, '1'], [field, '1']]), field, 'DUPLICATE_PARAMETER');
    },
  );

  it.each(['catalogVersion', 'source', 'unknown'])('не принимает UI или посторонний параметр %s как API', (field) => {
    expectInvalid(new URLSearchParams({ [field]: '2' }), field, 'UNKNOWN_PARAMETER');
  });

  it.each(['mode', 'sort'])('не заменяет неверный API-параметр %s стандартным значением', (field) => {
    for (const value of ['', 'unknown']) expectInvalid(new URLSearchParams({ [field]: value }), field, 'INVALID_VALUE');
  });

  it.each(['include', 'exclude'])('проверяет формат и количество %s до дедупликации', (field) => {
    for (const value of ['', 'Томаты', `${tomato},${cucumber}`]) {
      expectInvalid(new URLSearchParams({ [field]: value }), field);
    }
    expectInvalid(new URLSearchParams(Array.from({ length: 101 }, () => [field, tomato])), field);
    const params = new URLSearchParams(Array.from({ length: 100 }, () => [field, tomato]));
    expect(readCatalogApiParams(params)[field as 'include' | 'exclude']).toEqual([tomato]);
  });

  it('ограничивает длину текста Unicode по символам, а не UTF-16 кодовым единицам', () => {
    expect(readCatalogApiParams(new URLSearchParams({ q: '🥗'.repeat(200) })).q).toBe('🥗'.repeat(200));
    expectInvalid(new URLSearchParams({ q: '🥗'.repeat(201) }), 'q');
    expectInvalid(new URLSearchParams({ category: 'я'.repeat(101) }), 'category');
  });

  it('отклоняет чрезмерную query string до дальнейшего разбора', () => {
    expectInvalid(new URLSearchParams({ q: 'x'.repeat(CATALOG_LIMITS.queryBytes) }), 'query', 'QUERY_TOO_LONG');
  });
});
