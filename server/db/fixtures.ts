import type { CatalogFixtures } from '../demo/data';
import type { DatabasePool } from './pool';

/** Test-only loader: writes the same Recipe/Product contract to the shared schema. */
export async function loadCatalogFixtures(pool: DatabasePool, fixtures: CatalogFixtures) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const product of fixtures.products) {
      await client.query('INSERT INTO products(id, name) VALUES ($1, $2)', [product.id, product.name]);
      for (const alias of product.aliases) {
        await client.query('INSERT INTO product_aliases(product_id, alias) VALUES ($1, $2)', [product.id, alias]);
      }
    }
    for (const recipe of fixtures.recipes) {
      await client.query(`INSERT INTO users(id, name, email, password_hash) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING`,
        [recipe.authorId, 'Test author', `${recipe.authorId}@example.test`, 'not-a-login-hash']);
      await client.query(`INSERT INTO recipes(id,author_id,status,title,category,description,prep_time_minutes,cook_time_minutes,
        base_servings,image_url,image_alt,created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [recipe.id, recipe.authorId, recipe.status ?? 'draft', recipe.title, recipe.category, recipe.description ?? null,
        recipe.prepTimeMinutes, recipe.cookTimeMinutes, recipe.baseServings, recipe.image?.url ?? null, recipe.image?.alt ?? null, recipe.createdAt]);
      for (const [position, ingredient] of recipe.ingredients.entries()) {
        await client.query(`INSERT INTO recipe_ingredients(id,recipe_id,product_id,name,amount,unit,note,position)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [ingredient.id, recipe.id, ingredient.productId, ingredient.name, ingredient.amount, ingredient.unit, ingredient.note ?? null, position]);
      }
      for (const [position, step] of recipe.steps.entries()) {
        await client.query('INSERT INTO recipe_steps(id,recipe_id,text,position) VALUES ($1,$2,$3,$4)', [step.id, recipe.id, step.text, position]);
      }
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}
