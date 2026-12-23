import type { Recipe } from '../../domain/recipe';
import type { RecipeInput } from '../../data/recipeApi';
import { emptyRecipe, parseAmount } from './recipe-form';
import type { RecipeFormValues } from './recipe-form';

export type ServerFormValues = Omit<RecipeFormValues, 'ingredients'> & {
  ingredients: (RecipeFormValues['ingredients'][number] & { productId: string; note: string })[];
};
export function serverFormValues(recipe?: Recipe): ServerFormValues {
  if (!recipe) {
    const blank = emptyRecipe();
    return { ...blank, ingredients: blank.ingredients.map(item => ({ ...item, productId: '', note: '' })) };
  }
  return {
    title: recipe.title, category: recipe.category, description: recipe.description ?? '',
    prepTimeMinutes: String(recipe.prepTimeMinutes), cookTimeMinutes: String(recipe.cookTimeMinutes),
    baseServings: String(recipe.baseServings), imageUrl: recipe.image?.url ?? '', imageAlt: recipe.image?.alt ?? '',
    ingredients: recipe.ingredients.map(item => ({ id: item.id, productId: item.productId ?? '', name: item.name,
      amount: item.amount === null ? '' : String(item.amount), unit: item.unit, toTaste: item.amount === null, note: item.note ?? '',
    })), steps: recipe.steps.map(step => ({ ...step })),
  };
}
export function toRecipeInput(values: ServerFormValues, status: 'draft' | 'published'): RecipeInput {
  return {
    title: values.title.trim(), category: values.category.trim(), description: values.description.trim() || undefined,
    status, prepTimeMinutes: Number(values.prepTimeMinutes), cookTimeMinutes: Number(values.cookTimeMinutes),
    baseServings: Number(values.baseServings),
    image: values.imageUrl.trim() ? { url: values.imageUrl.trim(), alt: values.imageAlt.trim() } : undefined,
    ingredients: values.ingredients.map(item => ({ id: item.id, productId: item.productId, name: item.name,
      amount: item.toTaste ? null : parseAmount(item.amount), unit: item.toTaste ? '' : item.unit.trim(),
      note: item.note.trim() || (item.toTaste ? 'по вкусу' : undefined),
    })), steps: values.steps.map(step => ({ ...step, text: step.text.trim() })),
  };
}
