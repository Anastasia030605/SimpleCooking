import { randomUUID } from 'node:crypto';
import type { Recipe } from '../../src/domain/recipe';
import { PRODUCT_ID_PATTERN } from '../../src/domain/catalog';
import type { ApiErrorDetail } from '../../src/domain/catalog';
import { CatalogHttpError } from '../catalog/service';
import { object } from '../http-body';

export type RecipeInput = Omit<Recipe, 'id' | 'authorId' | 'createdAt'> & { status: 'draft' | 'published' };
export function validateRecipeInput(body: unknown): RecipeInput {
  const data = object(body);
  const errors: ApiErrorDetail[] = [];
  function error(field: string, message: string) { errors.push({ field, code: 'INVALID_VALUE', message }); }
  function text(value: unknown, field: string, max: number, required = true): string {
    if (value === undefined && !required) return '';
    if (typeof value !== 'string' || value.includes('\0') || value.trim().length > max || (required && !value.trim())) {
      error(field, `Укажите текст${required ? '' : ' при необходимости'} длиной до ${max} символов.`); return '';
    }
    return value.trim();
  }
  function integer(value: unknown, field: string, min: number, max: number): number {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) {
      error(field, `Укажите целое число от ${min} до ${max}.`); return min;
    }
    return value;
  }
  const title = text(data.title, 'title', 200);
  const category = text(data.category, 'category', 100);
  const description = text(data.description, 'description', 10000, false);
  const prepTimeMinutes = integer(data.prepTimeMinutes, 'prepTimeMinutes', 0, 1000000);
  const cookTimeMinutes = integer(data.cookTimeMinutes, 'cookTimeMinutes', 0, 1000000);
  if (prepTimeMinutes + cookTimeMinutes <= 0) error('cookTimeMinutes', 'Общее время должно быть больше нуля.');
  const baseServings = integer(data.baseServings, 'baseServings', 1, 10000);
  if (data.status !== 'published' && data.status !== 'draft') error('status', 'Укажите статус публикации.');
  let image: Recipe['image'];
  if (data.image !== undefined) {
    const value = object(data.image);
    const url = text(value.url, 'image.url', 2048);
    const alt = text(value.alt, 'image.alt', 1000);
    try { if (!/^\/api\/photos\/[a-f0-9-]{36}$/.test(url) && !['https:', 'http:'].includes(new URL(url).protocol)) throw new Error(); }
    catch { error('image.url', 'Введите полный http:// или https:// адрес изображения.'); }
    image = { url, alt };
  }
  const ingredients = Array.isArray(data.ingredients) ? data.ingredients : [];
  if (!ingredients.length || ingredients.length > 100) error('ingredients', 'Добавьте от 1 до 100 ингредиентов.');
  const parsedIngredients = ingredients.slice(0, 100).map((value: unknown, index: number) => {
    const ingredient = object(value);
    const field = `ingredients.${index}`;
    const productId = text(ingredient.productId, `${field}.productId`, 36);
    if (!PRODUCT_ID_PATTERN.test(productId)) error(`${field}.productId`, 'Выберите продукт из справочника.');
    const name = text(ingredient.name, `${field}.name`, 200);
    const amount = ingredient.amount;
    if (amount !== null && (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount > 1e9)) {
      error(`${field}.amount`, 'Укажите количество больше нуля или null для «по вкусу».');
    }
    const unit = text(ingredient.unit, `${field}.unit`, 50, amount !== null);
    const note = text(ingredient.note, `${field}.note`, 1000, false);
    return { id: randomUUID(), productId: productId.toLowerCase(), name,
      amount: typeof amount === 'number' ? amount : null, unit,
      ...(note ? { note } : amount === null ? { note: 'по вкусу' } : {}) };
  });
  const steps = Array.isArray(data.steps) ? data.steps : [];
  if (!steps.length || steps.length > 100) error('steps', 'Добавьте от 1 до 100 шагов.');
  const parsedSteps = steps.slice(0, 100).map((value: unknown, index: number) => ({
    id: randomUUID(), text: text(object(value).text, `steps.${index}.text`, 10000),
  }));
  if (errors.length) throw new CatalogHttpError(400, 'INVALID_DATA', 'Проверьте заполненные поля.', errors);
  return { title, category, ...(description ? { description } : {}), prepTimeMinutes, cookTimeMinutes, baseServings,
    status: data.status as 'draft' | 'published', ingredients: parsedIngredients, steps: parsedSteps, ...(image ? { image } : {}) };
}
