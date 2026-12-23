import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApplicationHarness, recipeInput } from '../testing/application';

describe('server favorites and own recipes', () => {
  let app: Awaited<ReturnType<typeof createApplicationHarness>>;
  beforeEach(async () => { app = await createApplicationHarness(); });
  afterEach(async () => { await app?.close(); });
  const publish = async (cookie: string, status = 'published') => (await (await app.request('/api/recipes', 'POST', { ...recipeInput(), status }, cookie)).json()).recipe;
  const favorites = async (cookie?: string) => (await app.request('/api/account/favorites', 'GET', undefined, cookie)).json();

  it('keeps favorite entries unique and available after login in another browser', async () => {
    const owner = await app.register();
    const reader = await app.register('reader@example.test');
    const recipe = await publish(owner.cookie);
    const endpoint = `/api/account/favorites/${recipe.id}`;
    const responses = await Promise.all([app.request(endpoint,'PUT',undefined,reader.cookie), app.request(endpoint,'PUT',undefined,reader.cookie)]);
    expect(responses.map((response) => response.status)).toEqual([204,204]);
    expect((await favorites(reader.cookie)).items.map((item: {id: string}) => item.id)).toEqual([recipe.id]);
    expect((await app.db.pool.query('SELECT count(*)::int AS count FROM favorites')).rows[0].count).toBe(1);
    const login = await app.request('/api/auth/login','POST',{email:'reader@example.test',password:'a-strong-password-123'});
    const otherBrowser = login.headers.get('set-cookie')!.split(';')[0];
    expect((await favorites(otherBrowser)).items.map((item: {id: string}) => item.id)).toEqual([recipe.id]);
    expect((await favorites(owner.cookie)).items).toEqual([]);
    expect((await app.request(endpoint,'DELETE',undefined,otherBrowser)).status).toBe(204);
    expect((await favorites(reader.cookie)).items).toEqual([]);
  });

  it('returns only the current user recipes and drafts and ignores a forged account identifier', async () => {
    const owner = await app.register();
    const other = await app.register('other@example.test');
    const publicRecipe = await publish(owner.cookie);
    const draft = await publish(owner.cookie,'draft');
    const others = await publish(other.cookie,'draft');
    const owned = await app.request(`/api/account/recipes?userId=${other.user.id}`,'GET',undefined,owner.cookie);
    expect((await owned.json()).items.map((item: {id: string}) => item.id).sort()).toEqual([publicRecipe.id,draft.id].sort());
    const otherOwned = await app.request('/api/account/recipes','GET',undefined,other.cookie);
    expect((await otherOwned.json()).items.map((item: {id: string}) => item.id)).toEqual([others.id]);
    const publicFavorites = await favorites(owner.cookie);
    expect(publicFavorites.items).toEqual([]);
  });

  it('excludes hidden and deleted recipes and does not allow favoriting drafts', async () => {
    const owner = await app.register();
    const reader = await app.register('reader@example.test');
    const recipe = await publish(owner.cookie);
    await app.request(`/api/account/favorites/${recipe.id}`,'PUT',undefined,reader.cookie);
    await app.request(`/api/recipes/${recipe.id}`,'PUT',{...recipeInput(),status:'draft'},owner.cookie);
    expect((await favorites(reader.cookie)).items).toEqual([]);
    expect((await app.request(`/api/account/favorites/${recipe.id}`,'PUT',undefined,reader.cookie)).status).toBe(404);
    expect((await app.request(`/api/account/favorites/${recipe.id}`,'PUT',undefined,owner.cookie)).status).toBe(404);
    await app.request(`/api/recipes/${recipe.id}`,'PUT',recipeInput(),owner.cookie);
    expect((await favorites(reader.cookie)).items).toHaveLength(1);
    await app.request(`/api/recipes/${recipe.id}`,'DELETE',undefined,owner.cookie);
    expect((await favorites(reader.cookie)).items).toEqual([]);
    expect((await app.request(`/api/account/favorites/${recipe.id}`,'PUT',undefined,reader.cookie)).status).toBe(404);
    expect((await (await app.request('/api/account/recipes','GET',undefined,owner.cookie)).json()).items).toEqual([]);
  });

  it('denies guest personal APIs and never deletes another user favorite', async () => {
    const owner = await app.register();
    const reader = await app.register('reader@example.test');
    const recipe = await publish(owner.cookie);
    for (const path of ['/api/account/recipes','/api/account/favorites']) expect((await app.request(path)).status).toBe(401);
    for (const method of ['PUT','DELETE']) expect((await app.request(`/api/account/favorites/${recipe.id}`,method)).status).toBe(401);
    await app.request(`/api/account/favorites/${recipe.id}`,'PUT',undefined,reader.cookie);
    await app.request(`/api/account/favorites/${recipe.id}`,'DELETE',undefined,owner.cookie);
    expect((await favorites(reader.cookie)).items).toHaveLength(1);
  });
});
