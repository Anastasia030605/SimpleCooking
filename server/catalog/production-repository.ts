import type { Pool, PoolClient } from 'pg';
import type { CatalogRepository } from './repository';
import { CatalogUnavailableError, UnknownProductsError } from './repository';
import { normalizeCatalogRequest } from '../../src/domain/catalog-query';
import type { RecipeCardDto } from '../../src/domain/catalog';
import { createDatabasePool } from '../db/pool';

export const cardColumns = `r.id, r.title, r.category, r.description,
  r.prep_time_minutes AS "prepTimeMinutes", r.cook_time_minutes AS "cookTimeMinutes",
  r.base_servings AS "baseServings", r.created_at AS "createdAt", r.image_url, r.image_alt`;

export function mapCard(row: Record<string, unknown>): RecipeCardDto {
  return {
    id: String(row.id), title: String(row.title), category: String(row.category),
    prepTimeMinutes: Number(row.prepTimeMinutes), cookTimeMinutes: Number(row.cookTimeMinutes),
    baseServings: Number(row.baseServings), createdAt: new Date(row.createdAt as string | Date).toISOString(),
    ...(row.description == null ? {} : { description: String(row.description) }),
    ...(row.image_url == null ? {} : { image: { url: String(row.image_url), alt: String(row.image_alt ?? '') } }),
  };
}

/** Every public read uses the shared database. No in-memory recipe filtering. */
export function createProductionCatalogRepository(database?: Pool | null): CatalogRepository & { close(): Promise<void> } {
  let pool = database ?? undefined;
  // null explicitly disables the database (isolated tests); undefined uses application configuration.
  if (database === undefined) {
    try { pool = createDatabasePool(); } catch { /* Missing configuration yields the existing safe 503 contract. */ }
  }
  async function read<T>(operation: (client: PoolClient) => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    if (!pool) throw new CatalogUnavailableError();
    let client: PoolClient | undefined;
    try {
      client = await pool.connect();
      await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
      signal?.throwIfAborted();
      const result = await operation(client);
      signal?.throwIfAborted();
      await client.query('COMMIT');
      return result;
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => undefined);
      if (signal?.aborted) throw signal.reason;
      if (error instanceof UnknownProductsError) throw error;
      throw new CatalogUnavailableError();
    } finally { client?.release(); }
  }
  return {
    close: async () => { if (!database) await pool?.end(); },
    async getProducts({ signal }) {
      return read(async (client) => {
        const result = await client.query(`SELECT p.id, p.name,
          COALESCE(array_agg(a.alias ORDER BY a.alias) FILTER (WHERE a.alias IS NOT NULL), '{}') AS aliases
          FROM products p LEFT JOIN product_aliases a ON a.product_id = p.id
          GROUP BY p.id ORDER BY p.name, p.id`);
        return { items: result.rows };
      }, signal);
    },
    async searchPublished(input, { signal }) {
      const q = normalizeCatalogRequest(input);
      return read(async (client) => {
        const selected = [...new Set([...q.include, ...q.exclude])];
        if (selected.length) {
          const known = await client.query('SELECT id FROM products WHERE id = ANY($1::uuid[])', [selected]);
          const ids = new Set(known.rows.map((row) => row.id as string));
          const missing = selected.filter((id) => !ids.has(id));
          if (missing.length) throw new UnknownProductsError(missing);
        }
        const values: unknown[] = [];
        const bind = (value: unknown) => { values.push(value); return `$${values.length}`; };
        const clauses = ["r.status = 'published'", 'r.deleted_at IS NULL'];
        if (q.q) clauses.push(`strpos(lower(r.title), lower(${bind(q.q)}::text)) > 0`);
        if (q.category) clauses.push(`lower(regexp_replace(trim(r.category), '\\s+', ' ', 'g')) = ${bind(q.category)}`);
        if (q.maxMinutes !== null) clauses.push(`r.prep_time_minutes + r.cook_time_minutes <= ${bind(q.maxMinutes)}`);
        if (q.include.length) {
          const list = bind(q.include);
          clauses.push(q.mode === 'any'
            ? `EXISTS (SELECT 1 FROM recipe_ingredients i WHERE i.recipe_id = r.id AND i.product_id = ANY(${list}::uuid[]))`
            : `NOT EXISTS (SELECT 1 FROM unnest(${list}::uuid[]) wanted(id) WHERE NOT EXISTS
              (SELECT 1 FROM recipe_ingredients i WHERE i.recipe_id = r.id AND i.product_id = wanted.id))`);
        }
        if (q.exclude.length) clauses.push(`NOT EXISTS (SELECT 1 FROM recipe_ingredients i
          WHERE i.recipe_id = r.id AND i.product_id = ANY(${bind(q.exclude)}::uuid[]))`);
        const where = clauses.join(' AND ');
        const count = await client.query(`SELECT count(*)::int AS total FROM recipes r WHERE ${where}`, values);
        const order = q.sort === 'fastest' ? 'r.prep_time_minutes + r.cook_time_minutes ASC' : 'r.created_at DESC';
        const limit = bind(q.pageSize);
        const offset = bind((q.page - 1) * q.pageSize);
        const page = await client.query(`SELECT ${cardColumns} FROM recipes r WHERE ${where}
          ORDER BY ${order}, r.id COLLATE "C" ASC LIMIT ${limit} OFFSET ${offset}`, values);
        const categories = await client.query(`SELECT DISTINCT ON (value) value, label FROM
          (SELECT lower(regexp_replace(trim(category), '\\s+', ' ', 'g')) AS value,
            regexp_replace(trim(category), '\\s+', ' ', 'g') AS label, id
           FROM recipes WHERE status = 'published' AND deleted_at IS NULL) c
          ORDER BY value, id COLLATE "C"`);
        return { items: page.rows.map(mapCard), total: count.rows[0].total,
          page: q.page, pageSize: q.pageSize, meta: { categories: categories.rows
            .sort((a, b) => a.label.localeCompare(b.label, 'ru') || a.value.localeCompare(b.value)) } };
      }, signal);
    },
  };
}
