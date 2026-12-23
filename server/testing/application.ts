import { createTestDatabase } from '../db/testing';
import { loadCatalogFixtures } from '../db/fixtures';
import { createCatalogFixtures, PRODUCT_IDS } from '../demo/data';
import { createProductionCatalogRepository } from '../catalog/production-repository';
import { createApplication } from '../application';
import { listenForTest } from './http-server';

export const recipeInput = () => ({
  title: 'Салат из помидоров', category: 'Салаты', description: 'Простой салат', status: 'published',
  prepTimeMinutes: 5, cookTimeMinutes: 10, baseServings: 2,
  image: { url: 'https://example.test/salad.jpg', alt: 'Помидоры в салатнице' },
  ingredients: [
    { id: 'client-row-tomato', productId: PRODUCT_IDS.tomato, name: 'Томаты', amount: 2, unit: 'шт.' },
    { id: 'client-row-salt', productId: PRODUCT_IDS.salt, name: 'Соль', amount: null, unit: '', note: 'по вкусу' },
  ], steps: [{ id: 'client-step', text: 'Нарежьте и смешайте.' }],
});

export async function createApplicationHarness() {
  const db = await createTestDatabase();
  await loadCatalogFixtures(db.pool, { products: createCatalogFixtures().products, recipes: [] });
  const app = await listenForTest({ repository: createProductionCatalogRepository(db.pool),
    application: createApplication(db.pool, { origin: 'https://cooking.example' }) });
  const request = (path: string, method = 'GET', body?: unknown, cookie?: string) => fetch(`${app.url}${path}`, {
    method, headers: { ...(method === 'GET' || method === 'HEAD' ? {} : { 'Content-Type': 'application/json', Origin: 'https://cooking.example' }),
      ...(cookie ? { Cookie: cookie } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const register = async (email = 'chef@example.test') => {
    const response = await request('/api/auth/register','POST', { name: email.split('@')[0], email, password: 'a-strong-password-123' });
    if (response.status !== 201) throw new Error('Test registration failed.');
    return { cookie: response.headers.get('set-cookie')!.split(';')[0], user: (await response.json()).user as {id: string; name: string} };
  };
  return { ...app, db, request, register, async close() { await app.close(); await db.close(); } };
}
