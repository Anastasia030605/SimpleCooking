import { uploadPhoto, servePhoto } from './photos';
import { isIP } from 'node:net';
import { createAccountService } from './account/service';
import { createRecipeService } from './recipes/service';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Pool } from 'pg';
import { createAuth } from './auth/service';
import { CatalogHttpError } from './catalog/service';
import { checkMutation, json, method, readJson } from './http-body';

export interface ApplicationOptions { origin: string; secureCookies?: boolean; trustedProxyLoopback?: boolean }
export type ApplicationHandler = (request: IncomingMessage, response: ServerResponse, url: URL) => Promise<boolean>;

export function createApplication(pool: Pool | undefined, options: ApplicationOptions): ApplicationHandler {
  const origin = new URL(options.origin);
  if (!['http:', 'https:'].includes(origin.protocol) || origin.origin !== options.origin) throw new Error('APP_ORIGIN must be an origin.');
  const account = createAccountService(pool);
  const recipes = createRecipeService(pool);
  const auth = createAuth(pool, options.secureCookies ?? false);
  const attempts = new Map<string, { count: number; expires: number }>();
  function limit(request: IncomingMessage) {
    const now = Date.now();
    for (const [key, value] of attempts) if (value.expires <= now) attempts.delete(key);
    const remote = request.socket.remoteAddress ?? 'unknown';
    const loopback = remote === '::1' || remote.startsWith('127.') || remote.startsWith('::ffff:127.');
    const supplied = request.headers['x-real-ip'];
    const key = options.trustedProxyLoopback && loopback && typeof supplied === 'string' && isIP(supplied)
      ? supplied : remote;
    const entry = attempts.get(key) ?? { count: 0, expires: now + 15 * 60_000 };
    entry.count++;
    if (attempts.size >= 5000 && !attempts.has(key)) throw new CatalogHttpError(429, 'TOO_MANY_REQUESTS', 'Попробуйте позже.');
    attempts.set(key, entry);
    if (entry.count > 30) throw new CatalogHttpError(429, 'TOO_MANY_REQUESTS', 'Слишком много попыток. Попробуйте позже.');
  }
  return async (request, response, url) => {
    const path = url.pathname;
    if (path === '/api/photos') {
      method(request,response,['POST']);
      checkMutation(request,options.origin);
      const user = await auth.requireUser(request);
      limit(request);
      json(response,201,await uploadPhoto(pool,user,await readJson(request, 11 * 1024 * 1024)));
      return true;
    }
    if (path.startsWith('/api/photos/')) {
      method(request,response,['GET','HEAD']);
      await servePhoto(pool,path,response,await auth.current(request));
      return true;
    }
    if (path === '/api/auth/me') {
      method(request, response, ['GET', 'HEAD']);
      json(response, 200, { user: await auth.current(request) }); return true;
    }
    if (['/api/auth/register', '/api/auth/login', '/api/auth/logout'].includes(path)) {
      method(request, response, ['POST']); checkMutation(request, options.origin);
      if (path === '/api/auth/logout') {
        await auth.logout(request, response); json(response, 204); return true;
      }
      limit(request);
      const body = await readJson(request);
      const user = path === '/api/auth/register'
        ? await auth.register(request, response, body) : await auth.login(request, response, body);
      json(response, path === '/api/auth/register' ? 201 : 200, { user }); return true;
    }
    if (path === '/api/recipes' && request.method === 'POST') {
      checkMutation(request, options.origin);
      const user = await auth.requireUser(request);
      const recipe = await recipes.create(await readJson(request), user);
      response.setHeader('Location', `/api/recipes/${recipe.id}`);
      json(response, 201, { recipe }); return true;
    }
    const recipeMatch = /^\/api\/recipes\/([^/]+)$/.exec(path);
    if (recipeMatch) {
      method(request, response, ['GET', 'HEAD', 'PUT', 'DELETE']);
      let id: string;
      try { id = decodeURIComponent(recipeMatch[1]); }
      catch { throw new CatalogHttpError(400, 'INVALID_ID', 'Некорректный адрес рецепта.'); }
      if (request.method === 'GET' || request.method === 'HEAD') {
        json(response, 200, { recipe: await recipes.get(id, await auth.current(request)) }); return true;
      }
      checkMutation(request, options.origin);
      const user = await auth.requireUser(request);
      if (request.method === 'DELETE') { await recipes.remove(id, user); json(response, 204); return true; }
      json(response, 200, { recipe: await recipes.update(id, await readJson(request), user) }); return true;
    }
    if (path === '/api/account/recipes' || path === '/api/account/favorites') {
      method(request, response, ['GET', 'HEAD']);
      const user = await auth.requireUser(request);
      json(response, 200, path === '/api/account/recipes' ? await account.own(user) : await account.favorites(user)); return true;
    }
    const favoriteMatch = /^\/api\/account\/favorites\/([^/]+)$/.exec(path);
    if (favoriteMatch) {
      method(request, response, ['PUT', 'DELETE']); checkMutation(request, options.origin);
      const user = await auth.requireUser(request);
      let id: string;
      try { id = decodeURIComponent(favoriteMatch[1]); }
      catch { throw new CatalogHttpError(400, 'INVALID_ID', 'Некорректный адрес рецепта.'); }
      if (request.method === 'PUT') await account.addFavorite(id,user);
      else await account.removeFavorite(id,user);
      json(response, 204); return true;
    }
    return false;
  };
}
