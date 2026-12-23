import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { databaseConfig } from './pool';
import { createTestDatabase } from './testing';
import { migrate } from './migrate';
import { initialProducts, seedProducts } from './products';
import { loadCatalogFixtures } from './fixtures';
import { createCatalogFixtures, PRODUCT_IDS } from '../demo/data';

describe('database configuration', () => {
  it('requires explicit configuration and verifies TLS for remote hosts', () => {
    expect(() => databaseConfig({})).toThrow('DATABASE_URL');
    expect(() => databaseConfig({ DATABASE_URL: 'invalid' })).toThrow('Invalid');
    expect(() => databaseConfig({ DATABASE_URL: 'postgresql://remote/db?sslmode=no-verify' })).toThrow('TLS');
    expect(databaseConfig({ DATABASE_URL: 'postgresql://db.example.test/app' }).ssl).toEqual({ rejectUnauthorized: true });
    expect(databaseConfig({ DATABASE_URL: 'postgresql://127.0.0.1/app' }).ssl).toBe(false);
  });
});

describe('shared PostgreSQL schema', () => {
  let database: Awaited<ReturnType<typeof createTestDatabase>>;
  beforeEach(async () => { database = await createTestDatabase(); });
  afterEach(async () => { await database?.close(); });

  it('migrates from empty schema and can repeat without changing data', async () => {
    await loadCatalogFixtures(database.pool, createCatalogFixtures());
    await migrate(database.pool);
    expect((await database.pool.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n).toBe(1);
    expect((await database.pool.query('SELECT count(*)::int AS n FROM recipes')).rows[0].n).toBe(7);
    expect((await database.pool.query("SELECT status FROM recipes WHERE id='legacy'")).rows[0].status).toBe('draft');
  });

  it('preserves product identity independently from ingredient row and alias', async () => {
    await loadCatalogFixtures(database.pool, createCatalogFixtures());
    const result = await database.pool.query('SELECT id,product_id,amount FROM recipe_ingredients WHERE recipe_id=$1 ORDER BY position', ['salad-b']);
    expect(result.rows[0].id).not.toBe(result.rows[2].id);
    expect(result.rows[0].product_id).toBe(PRODUCT_IDS.tomato);
    expect(result.rows[2].product_id).toBe(PRODUCT_IDS.tomato);
    expect((await database.pool.query("SELECT amount FROM recipe_ingredients WHERE id='salad-a-2'")).rows[0].amount).toBeNull();
    await expect(database.pool.query("UPDATE recipe_ingredients SET product_id = '99999999-9999-4999-8999-999999999999' WHERE id='salad-a-0'")).rejects.toMatchObject({ code: '23503' });
  });

  it('enforces authors, numeric bounds, publication status and unique favorites', async () => {
    await loadCatalogFixtures(database.pool, createCatalogFixtures());
    for (const sql of ["UPDATE recipes SET base_servings=0 WHERE id='salad-a'", "UPDATE recipes SET prep_time_minutes=0,cook_time_minutes=0 WHERE id='salad-a'", "UPDATE recipes SET status='hidden' WHERE id='salad-a'",
      "UPDATE recipes SET cook_time_minutes=-1 WHERE id='salad-a'", "UPDATE recipe_ingredients SET amount=-1 WHERE id='salad-a-0'"]) {
      await expect(database.pool.query(sql)).rejects.toMatchObject({ code: '23514' });
    }
    await expect(database.pool.query("UPDATE recipes SET author_id='missing' WHERE id='salad-a'")).rejects.toMatchObject({ code: '23503' });
    await database.pool.query("INSERT INTO favorites(user_id,recipe_id) VALUES('demo-author-1','salad-a')");
    await expect(database.pool.query("INSERT INTO favorites(user_id,recipe_id) VALUES('demo-author-1','salad-a')")).rejects.toMatchObject({ code: '23505' });
    await database.pool.query("DELETE FROM recipes WHERE id='salad-a'");
    expect((await database.pool.query("SELECT * FROM recipe_ingredients WHERE recipe_id='salad-a'")).rowCount).toBe(0);
    expect((await database.pool.query("SELECT * FROM recipe_steps WHERE recipe_id='salad-a'")).rowCount).toBe(0);
    expect((await database.pool.query("SELECT * FROM favorites WHERE recipe_id='salad-a'")).rowCount).toBe(0);
  });

  it('seeds a stable product dictionary repeatedly without duplicates', async () => {
    await seedProducts(database.pool);
    await seedProducts(database.pool);
    expect((await database.pool.query('SELECT count(*)::int AS n FROM products')).rows[0].n).toBe(initialProducts.length);
    expect((await database.pool.query('SELECT alias FROM product_aliases WHERE product_id=$1', [PRODUCT_IDS.tomato])).rows).toContainEqual({ alias: 'Томаты' });
  });

  it('isolates simultaneous harnesses without touching another schema', async () => {
    await loadCatalogFixtures(database.pool, createCatalogFixtures());
    const other = await createTestDatabase();
    try { expect((await other.pool.query('SELECT count(*)::int AS n FROM recipes')).rows[0].n).toBe(0); }
    finally { await other.close(); }
    expect((await database.pool.query('SELECT count(*)::int AS n FROM recipes')).rows[0].n).toBe(7);
  });
});
