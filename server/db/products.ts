import type { Product } from '../../src/domain/recipe';
import type { DatabasePool } from './pool';

/** Stable reference IDs are independent of labels and ingredient row IDs. */
export const initialProducts: Product[] = [
  { id: '11111111-1111-4111-8111-111111111111', name: 'Помидор', aliases: ['Помидоры', 'Томат', 'Томаты'] },
  { id: '22222222-2222-4222-8222-222222222222', name: 'Огурец', aliases: ['Огурцы'] },
  { id: '33333333-3333-4333-8333-333333333333', name: 'Соль', aliases: [] },
  { id: '44444444-4444-4444-8444-444444444444', name: 'Сладкий перец', aliases: ['Болгарский перец'] },
  { id: '55555555-5555-4555-8555-555555555555', name: 'Молоко', aliases: [] },
  { id: '66666666-6666-4666-8666-666666666666', name: 'Тыква', aliases: [] },
  { id: '70000000-0000-4000-8000-000000000001', name: 'Картофель', aliases: ['Картошка'] },
  { id: '70000000-0000-4000-8000-000000000002', name: 'Морковь', aliases: ['Морковка'] },
  { id: '70000000-0000-4000-8000-000000000003', name: 'Репчатый лук', aliases: ['Лук'] },
  { id: '70000000-0000-4000-8000-000000000004', name: 'Чеснок', aliases: [] },
  { id: '70000000-0000-4000-8000-000000000005', name: 'Куриное яйцо', aliases: ['Яйцо', 'Яйца'] },
  { id: '70000000-0000-4000-8000-000000000006', name: 'Пшеничная мука', aliases: ['Мука'] },
  { id: '70000000-0000-4000-8000-000000000007', name: 'Сахар', aliases: [] },
  { id: '70000000-0000-4000-8000-000000000008', name: 'Сливочное масло', aliases: [] },
  { id: '70000000-0000-4000-8000-000000000009', name: 'Растительное масло', aliases: ['Подсолнечное масло'] },
  { id: '70000000-0000-4000-8000-000000000010', name: 'Рис', aliases: [] },
  { id: '70000000-0000-4000-8000-000000000011', name: 'Гречка', aliases: ['Гречневая крупа'] },
  { id: '70000000-0000-4000-8000-000000000012', name: 'Макароны', aliases: ['Паста', 'Спагетти'] },
  { id: '70000000-0000-4000-8000-000000000013', name: 'Курица', aliases: ['Куриное мясо'] },
  { id: '70000000-0000-4000-8000-000000000014', name: 'Говядина', aliases: [] },
  { id: '70000000-0000-4000-8000-000000000015', name: 'Сметана', aliases: [] },
  { id: '70000000-0000-4000-8000-000000000016', name: 'Сыр', aliases: [] },
  { id: '70000000-0000-4000-8000-000000000017', name: 'Чёрный перец', aliases: ['Черный перец'] },
  { id: '70000000-0000-4000-8000-000000000018', name: 'Вода', aliases: [] },
];

/** Explicit, repeatable bootstrap; never overwrites customized reference entries. */
export async function seedProducts(pool: DatabasePool): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    for (const product of initialProducts) {
      await client.query('INSERT INTO products(id,name) VALUES($1,$2) ON CONFLICT DO NOTHING', [product.id, product.name]);
      const existing = await client.query('SELECT id FROM products WHERE id=$1', [product.id]);
      if (!existing.rowCount) continue;
      for (const alias of product.aliases) {
        await client.query('INSERT INTO product_aliases(product_id,alias) VALUES($1,$2) ON CONFLICT DO NOTHING', [product.id, alias]);
      }
    }
    await client.query('COMMIT');
  } catch (error) { await client.query('ROLLBACK'); throw error; } finally { client.release(); }
}
