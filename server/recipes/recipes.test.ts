import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApplicationHarness, recipeInput } from '../testing/application';
import { PRODUCT_IDS } from '../demo/data';

describe('recipe HTTP read/write on shared PostgreSQL', () => {
  let app: Awaited<ReturnType<typeof createApplicationHarness>>;
  beforeEach(async () => { app = await createApplicationHarness(); });
  afterEach(async () => { await app?.close(); });
  const create = (cookie: string, body: unknown = recipeInput()) => app.request('/api/recipes', 'POST', body, cookie);

  it('converts uploads, protects drafts and removes replaced photos', async () => {
    const {cookie} = await app.register();
    const sharp = (await import('sharp')).default;
    const file = (await sharp({create:{width:1700,height:100,channels:3,background:'red'}}).png().toBuffer()).toString('base64');
    expect((await app.request('/api/photos','POST',{file})).status).toBe(401);
    expect((await app.request('/api/photos','POST',{file:'YmFk'},cookie)).status).toBe(400);
    const {url} = await (await app.request('/api/photos','POST',{file},cookie)).json();
    expect((await app.request(url)).status).toBe(404);
    const image = await app.request(url,'GET',undefined,cookie);
    expect(await sharp(Buffer.from(await image.arrayBuffer())).metadata()).toMatchObject({format:'webp',width:1600});
    const body = {...recipeInput(), image:{url,alt:'Красная тарелка'}};
    const other = await app.register('second@example.test');
    expect((await create(other.cookie,body)).status).toBe(400);
    const {recipe} = await (await create(cookie,{...body,status:'draft'})).json();
    expect((await app.request(url)).status).toBe(404);
    const path = '/api/recipes/'+recipe.id;
    expect((await app.request(path,'PUT',body,cookie)).status).toBe(200);
    expect((await app.request(url)).status).toBe(200);
    await app.request(path,'PUT',recipeInput(),cookie);
    expect((await app.request(url)).status).toBe(404);
  });

  it('publishes via API, derives author from session, and serves search and details to a different browser', async () => {
    const { cookie, user } = await app.register();
    const response = await create(cookie, { ...recipeInput(), authorId: 'spoofed-author' });
    expect(response.status).toBe(201);
    const { recipe } = await response.json();
    expect(recipe.authorId).toBe(user.id);
    expect(recipe.ingredients[0].productId).toBe(PRODUCT_IDS.tomato);
    expect(recipe.ingredients[0].id).not.toBe(PRODUCT_IDS.tomato);
    expect(recipe.ingredients[0].id).not.toBe('client-row-tomato');
    expect(recipe.ingredients[1]).toMatchObject({ amount: null, note: 'по вкусу' });
    expect(recipe.image.alt).toBe('Помидоры в салатнице');
    expect(response.headers.get('location')).toBe(`/api/recipes/${recipe.id}`);
    const catalog = await app.request(`/api/recipes?q=${encodeURIComponent('САЛАТ')}&maxMinutes=15&include=${PRODUCT_IDS.tomato}`);
    expect((await catalog.json()).items.map((item: {id: string}) => item.id)).toEqual([recipe.id]);
    expect(await (await app.request(`/api/recipes/${recipe.id}`)).json()).toEqual({ recipe });
    expect((await app.request(`/api/recipes/${recipe.id}`, 'HEAD')).status).toBe(200);
  });

  it('requires a session for create, update and delete and forbids another author', async () => {
    expect((await create('')).status).toBe(401);
    const owner = await app.register();
    const other = await app.register('other@example.test');
    const { recipe } = await (await create(owner.cookie)).json();
    for (const method of ['PUT','DELETE']) {
      expect((await app.request(`/api/recipes/${recipe.id}`, method, method === 'PUT' ? recipeInput() : undefined)).status).toBe(401);
      expect((await app.request(`/api/recipes/${recipe.id}`, method, method === 'PUT' ? recipeInput() : undefined, other.cookie)).status).toBe(403);
    }
    expect((await app.request(`/api/recipes/${recipe.id}`)).status).toBe(200);
  });

  it('keeps drafts private via both catalog and direct link, then hides deleted recipes', async () => {
    const owner = await app.register();
    const other = await app.register('other@example.test');
    const { recipe } = await (await create(owner.cookie, { ...recipeInput(), status: 'draft' })).json();
    expect((await (await app.request('/api/recipes')).json()).total).toBe(0);
    expect((await app.request(`/api/recipes/${recipe.id}`)).status).toBe(404);
    expect((await app.request(`/api/recipes/${recipe.id}`, 'GET', undefined, other.cookie)).status).toBe(404);
    expect((await app.request(`/api/recipes/${recipe.id}`, 'GET', undefined, owner.cookie)).status).toBe(200);
    const published = await app.request(`/api/recipes/${recipe.id}`, 'PUT', recipeInput(), owner.cookie);
    expect(published.status).toBe(200);
    expect((await (await app.request('/api/recipes')).json()).total).toBe(1);
    expect((await app.request(`/api/recipes/${recipe.id}`, 'DELETE', undefined, owner.cookie)).status).toBe(204);
    expect((await (await app.request('/api/recipes')).json()).total).toBe(0);
    expect((await app.request(`/api/recipes/${recipe.id}`)).status).toBe(404);
    expect((await app.request(`/api/recipes/${recipe.id}`, 'GET', undefined, owner.cookie)).status).toBe(404);
  });

  it('validates required fields, types, products and accessible images on the server', async () => {
    const { cookie } = await app.register();
    const invalid = [
      { title: '' }, { title: 'bad\0title' }, { category: '' }, { status: undefined }, { prepTimeMinutes: -1 }, { cookTimeMinutes: 1.5 },
      { prepTimeMinutes: 0, cookTimeMinutes: 0 }, { cookTimeMinutes: 1000001 }, { baseServings: 0 },
      { steps: [] }, { ingredients: [] }, { steps: [{text:''}] },
      { image: {url:'javascript:alert(1)',alt:'image'} }, {image:{url:'https://example.test/a.jpg',alt:''}},
      { ingredients: [{...recipeInput().ingredients[0], amount: 0}] },
      { ingredients: [{...recipeInput().ingredients[0], amount: '2'}] },
      { ingredients: [{...recipeInput().ingredients[0], productId: undefined}] },
      { ingredients: [{...recipeInput().ingredients[0], productId: '99999999-9999-4999-8999-999999999999'}] },
    ];
    for (const patch of invalid) {
      const response = await create(cookie, { ...recipeInput(), ...patch });
      expect(response.status, JSON.stringify(patch)).toBe(400);
    }
    expect((await (await app.request('/api/recipes')).json()).total).toBe(0);
  });

  it('updates atomically and rolls back an invalid ingredient without destroying the previous recipe', async () => {
    const { cookie } = await app.register();
    const { recipe } = await (await create(cookie)).json();
    const changed = await app.request(`/api/recipes/${recipe.id}`, 'PUT', { ...recipeInput(), title: 'Новый салат', baseServings: 4 }, cookie);
    expect(changed.status).toBe(200);
    const saved = (await changed.json()).recipe;
    expect(saved).toMatchObject({ title: 'Новый салат', baseServings: 4, id: recipe.id, authorId: recipe.authorId, createdAt: recipe.createdAt });
    const invalid = await app.request(`/api/recipes/${recipe.id}`, 'PUT', { ...recipeInput(), title: 'Не сохранить',
      ingredients: [{ ...recipeInput().ingredients[0], productId: '99999999-9999-4999-8999-999999999999' }] }, cookie);
    expect(invalid.status).toBe(400);
    expect((await (await app.request(`/api/recipes/${recipe.id}`)).json()).recipe).toEqual(saved);
  });

  it('returns 413 for a large body and a safe 503 for database failure', async () => {
    const { cookie } = await app.register();
    const large = await create(cookie, { ...recipeInput(), description: 'a'.repeat(270000) });
    expect(large.status).toBe(413);
    await app.db.pool.query('DROP TABLE recipe_steps');
    const missingStorage = await create(cookie);
    expect(missingStorage.status).toBe(503);
    expect(await missingStorage.text()).not.toContain('recipe_steps');
    expect((await (await app.request('/api/recipes')).json()).total).toBe(0);
  });
});
