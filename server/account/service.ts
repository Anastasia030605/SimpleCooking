import type { Pool } from 'pg';
import type { User } from '../../src/domain/recipe';
import { cardColumns, mapCard } from '../catalog/production-repository';
import { fullColumns, mapRecipe, inDatabase, notFound } from '../recipes/service';

export function createAccountService(pool: Pool | undefined) {
  return {
    own: (user: User) => inDatabase(pool, async (client) => {
      const result = await client.query(`SELECT ${fullColumns} FROM recipes r
        WHERE r.author_id=$1 AND r.deleted_at IS NULL ORDER BY r.created_at DESC,r.id`, [user.id]);
      return { items: result.rows.map(mapRecipe) };
    }),
    favorites: (user: User) => inDatabase(pool, async (client) => {
      const result = await client.query(`SELECT ${cardColumns} FROM favorites f JOIN recipes r ON r.id=f.recipe_id
        WHERE f.user_id=$1 AND r.status='published' AND r.deleted_at IS NULL ORDER BY f.created_at DESC,r.id`, [user.id]);
      return { items: result.rows.map(mapCard) };
    }),
    addFavorite: (id: string, user: User) => inDatabase(pool, async (client) => {
      const result = await client.query("SELECT id FROM recipes WHERE id=$1 AND status='published' AND deleted_at IS NULL FOR SHARE", [id]);
      if (!result.rows.length) throw notFound();
      await client.query('INSERT INTO favorites(user_id,recipe_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [user.id,id]);
    }),
    removeFavorite: (id: string, user: User) => inDatabase(pool, async (client) => {
      await client.query('DELETE FROM favorites WHERE user_id=$1 AND recipe_id=$2', [user.id,id]);
    }),
  };
}
