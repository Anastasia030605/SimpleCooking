import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { Recipe, User } from '../../src/domain/recipe';
import { cardColumns, mapCard } from '../catalog/production-repository';
import { CatalogHttpError } from '../catalog/service';
import { CatalogUnavailableError } from '../catalog/repository';
import { validateRecipeInput } from './validation';
import type { RecipeInput } from './validation';

export const fullColumns = `${cardColumns}, r.author_id AS "authorId", r.status,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id', i.id, 'productId', i.product_id, 'name', i.name,
    'amount', i.amount, 'unit', i.unit, 'note', i.note) ORDER BY i.position)
    FROM recipe_ingredients i WHERE i.recipe_id=r.id), '[]'::jsonb) AS ingredients,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'text', s.text) ORDER BY s.position)
    FROM recipe_steps s WHERE s.recipe_id=r.id), '[]'::jsonb) AS steps`;

export function mapRecipe(row: Record<string, unknown>): Recipe {
  return { ...mapCard(row), authorId: String(row.authorId), status: row.status as Recipe['status'],
    ingredients: (row.ingredients as Record<string, unknown>[]).map((item) => ({
      id: String(item.id), productId: String(item.productId), name: String(item.name),
      amount: item.amount === null ? null : Number(item.amount), unit: String(item.unit),
      ...(item.note === null ? {} : { note: String(item.note) }),
    })), steps: row.steps as Recipe['steps'] };
}

export const notFound = () => new CatalogHttpError(404, 'NOT_FOUND', 'Рецепт не найден.');

export async function inDatabase<T>(pool: Pool | undefined, operation: (client: PoolClient) => Promise<T>): Promise<T> {
  if (!pool) throw new CatalogUnavailableError();
  let client: PoolClient | undefined;
  try {
    client = await pool.connect();
    await client.query('BEGIN');
    const value = await operation(client);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    if (client) await client.query('ROLLBACK').catch(() => undefined);
    if (error instanceof CatalogHttpError) throw error;
    throw new CatalogUnavailableError();
  } finally { client?.release(); }
}

async function getRecipe(client: PoolClient, id: string, user?: User | null): Promise<Recipe> {
  const result = await client.query(`SELECT ${fullColumns} FROM recipes r
    WHERE r.id=$1 AND r.deleted_at IS NULL AND (r.status='published' OR r.author_id=$2)`, [id, user?.id ?? null]);
  if (!result.rows.length) throw notFound();
  return mapRecipe(result.rows[0]);
}

async function requireOwner(client: PoolClient, id: string, user: User) {
  const found = await client.query('SELECT author_id,status FROM recipes WHERE id=$1 AND deleted_at IS NULL FOR UPDATE', [id]);
  if (!found.rows.length) throw notFound();
  if (found.rows[0].author_id !== user.id) {
    if (found.rows[0].status !== 'published') throw notFound();
    throw new CatalogHttpError(403, 'FORBIDDEN', 'Изменять рецепт может только его автор.');
  }
}

async function writeParts(client: PoolClient, id: string, data: RecipeInput) {
  if (data.image?.url.startsWith('/api/photos/')) {
    const linked = await client.query(`UPDATE recipe_photos p SET recipe_id=r.id FROM recipes r
      WHERE r.id=$1 AND p.url=$2 AND p.owner_id=r.author_id AND (p.recipe_id IS NULL OR p.recipe_id=r.id)`, [id,data.image.url]);
    if (!linked.rowCount) throw new CatalogHttpError(400,'INVALID_PHOTO','Выберите фотографию заново.');
  }
  await client.query('DELETE FROM recipe_photos WHERE recipe_id=$1 AND url IS DISTINCT FROM $2',[id,data.image?.url ?? null]);
  const ids = [...new Set(data.ingredients.map((item) => item.productId!))];
  const products = await client.query('SELECT id FROM products WHERE id=ANY($1::uuid[])', [ids]);
  const known = new Set(products.rows.map((row) => row.id));
  const details = data.ingredients.flatMap((item, index) => known.has(item.productId) ? [] : [{
    field: `ingredients.${index}.productId`, code: 'UNKNOWN_PRODUCT', message: 'Выберите продукт из справочника.',
  }]);
  if (details.length) throw new CatalogHttpError(400, 'UNKNOWN_PRODUCT', 'Проверьте выбранные продукты.', details);
  await client.query('DELETE FROM recipe_ingredients WHERE recipe_id=$1', [id]);
  await client.query('DELETE FROM recipe_steps WHERE recipe_id=$1', [id]);
  for (const [position, ingredient] of data.ingredients.entries()) {
    await client.query(`INSERT INTO recipe_ingredients(id,recipe_id,product_id,name,amount,unit,note,position)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [ingredient.id, id, ingredient.productId, ingredient.name,
      ingredient.amount, ingredient.unit, ingredient.note ?? null, position]);
  }
  for (const [position, step] of data.steps.entries()) {
    await client.query('INSERT INTO recipe_steps(id,recipe_id,text,position) VALUES ($1,$2,$3,$4)', [step.id,id,step.text,position]);
  }
}

export function createRecipeService(pool: Pool | undefined) {
  return {
    get: (id: string, user?: User | null) => inDatabase(pool, (client) => getRecipe(client, id, user)),
    async create(body: unknown, user: User) {
      const data = validateRecipeInput(body);
      return inDatabase(pool, async (client) => {
        const id = randomUUID();
        await client.query(`INSERT INTO recipes(id,author_id,status,title,category,description,prep_time_minutes,
          cook_time_minutes,base_servings,image_url,image_alt) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [id,user.id,data.status,data.title,data.category,data.description ?? null,data.prepTimeMinutes,
          data.cookTimeMinutes,data.baseServings,data.image?.url ?? null,data.image?.alt ?? null]);
        await writeParts(client,id,data);
        return getRecipe(client,id,user);
      });
    },
    async update(id: string, body: unknown, user: User) {
      const data = validateRecipeInput(body);
      return inDatabase(pool, async (client) => {
        await requireOwner(client,id,user);
        await client.query(`UPDATE recipes SET status=$2,title=$3,category=$4,description=$5,prep_time_minutes=$6,
          cook_time_minutes=$7,base_servings=$8,image_url=$9,image_alt=$10,updated_at=now() WHERE id=$1`,
        [id,data.status,data.title,data.category,data.description ?? null,data.prepTimeMinutes,
          data.cookTimeMinutes,data.baseServings,data.image?.url ?? null,data.image?.alt ?? null]);
        await writeParts(client,id,data);
        return getRecipe(client,id,user);
      });
    },
    remove: (id: string, user: User) => inDatabase(pool, async (client) => {
      await requireOwner(client,id,user);
      await client.query('DELETE FROM recipe_photos WHERE recipe_id=$1',[id]);
      await client.query('UPDATE recipes SET deleted_at=now(),updated_at=now() WHERE id=$1', [id]);
    }),
  };
}
