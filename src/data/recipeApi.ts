import type { Recipe } from '../domain/recipe';
import { apiRequest } from './apiRequest';

export type RecipeInput = Omit<Recipe, 'id' | 'authorId' | 'createdAt'> & {
  status: 'draft' | 'published';
  ingredients: (Recipe['ingredients'][number] & { productId: string })[];
};
export const recipeApi = {
  get: (id: string, signal?: AbortSignal) => apiRequest<{ recipe: Recipe }>(`/api/recipes/${encodeURIComponent(id)}`, { signal }),
  save: (input: RecipeInput, id?: string) => apiRequest<{ recipe: Recipe }>(id ? `/api/recipes/${encodeURIComponent(id)}` : '/api/recipes', {
    method: id ? 'PUT' : 'POST', body: JSON.stringify(input),
  }),
  delete: (id: string) => apiRequest<void>(`/api/recipes/${encodeURIComponent(id)}`, { method: 'DELETE' }),
};
