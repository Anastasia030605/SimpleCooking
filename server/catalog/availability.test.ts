import { describe, expect, it } from 'vitest';
import { createTestDatabase } from '../db/testing';
import { createProductionCatalogRepository } from './production-repository';
import { listenForTest } from '../testing/http-server';

describe('database availability boundary', () => {
  it('returns safe 503 for recipes and products after the real PostgreSQL pool closes', async () => {
    const db = await createTestDatabase();
    const repository = createProductionCatalogRepository(db.pool);
    await db.close();
    const app = await listenForTest({ repository });
    try {
      for (const path of ['/api/recipes', '/api/products']) {
        const response = await fetch(`${app.url}${path}`);
        expect(response.status).toBe(503);
        expect(response.headers.get('retry-after')).toBe('5');
        expect(await response.json()).toEqual({ error: {
          code: 'SERVICE_UNAVAILABLE', message: 'Источник рецептов пока недоступен. Попробуйте позже.', details: [],
        } });
      }
    } finally { await app.close(); }
  });
});
