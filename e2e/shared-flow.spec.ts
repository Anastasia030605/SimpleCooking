import sharp from 'sharp';
import { test, expect } from '@playwright/test';
import type { Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createTestDatabase } from '../server/db/testing';

let db: Awaited<ReturnType<typeof createTestDatabase>>;
let server: ChildProcess;
let origin: string;
const tomato = '11111111-1111-4111-8111-111111111111';
const salt = '33333333-3333-4333-8333-333333333333';
const password = 'Test-only-long-password-2026';

test.beforeAll(async () => {
  db = await createTestDatabase();
  await db.pool.query('INSERT INTO products(id,name) VALUES($1,$2),($3,$4)', [tomato, 'Помидор', salt, 'Соль']);
  await db.pool.query('INSERT INTO product_aliases(product_id,alias) VALUES($1,$2)', [tomato, 'Томаты']);
  const listener = createServer();
  await new Promise<void>(done => listener.listen(0, '127.0.0.1', done));
  const address = listener.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP address');
  const port = address.port;
  await new Promise<void>(done => listener.close(() => done()));
  origin = `http://127.0.0.1:${port}`;
  const schema = (await db.pool.query('SELECT current_schema() AS name')).rows[0].name as string;
  const databaseUrl = new URL(process.env.TEST_DATABASE_URL!);
  databaseUrl.searchParams.set('options', `-c search_path=${schema}`);
  // Exercise the ordinary compiled server process, including its pool/config/static setup.
  server = spawn(process.execPath, ['dist-server/main.js'], {
    env: { ...process.env, DATABASE_URL: databaseUrl.href, DATABASE_SSL: process.env.TEST_DATABASE_SSL ?? 'disable',
      NODE_ENV: 'test', APP_ORIGIN: origin, CATALOG_HOST: '127.0.0.1', CATALOG_PORT: String(port), TRUST_PROXY: '' },
    stdio: 'ignore',
  });
  await expect.poll(async () => {
    if (server.exitCode !== null) throw new Error('Compiled server failed to start. Run npm run build first.');
    try { return (await fetch(`${origin}/api/products`)).status; } catch { return 0; }
  }, { timeout: 10000 }).toBe(200);
});
test.afterAll(async () => {
  if (server && server.exitCode === null) {
    await new Promise<void>(done => {
      const timer = setTimeout(() => server.kill('SIGKILL'), 7000);
      server.once('exit', () => { clearTimeout(timer); done(); });
      server.kill('SIGTERM');
    });
  }
  await db?.close();
});
async function register(page: Page, name: string, email: string) {
  await page.goto(`${origin}/register`);
  await page.getByLabel('Имя *', { exact: true }).fill(name);
  await page.getByLabel('Электронная почта *', { exact: true }).fill(email);
  await page.getByLabel('Пароль *', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Создать аккаунт', exact: true }).click();
  await expect(page).toHaveURL(`${origin}/profile`);
}
async function login(page: Page, email: string) {
  await page.goto(`${origin}/login`);
  await page.getByLabel('Электронная почта *', { exact: true }).fill(email);
  await page.getByLabel('Пароль *', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Войти', exact: true }).click();
  await expect(page).toHaveURL(`${origin}/profile`);
}

test('registration → publication → another browser search → servings → favorite → reload → edit/delete', async ({ browser, page: author }) => {
  test.setTimeout(120000);
  const readerContext = await browser.newContext();
  const reader = await readerContext.newPage();
  const freshContext = await browser.newContext();
  const fresh = await freshContext.newPage();
  try {
    await register(author, 'Автор', 'author@example.test');
    await author.goto(`${origin}/recipes/new`);
    await author.getByLabel('Название *', { exact: true }).fill('Салат для сквозной проверки');
    const buffer = await sharp({create:{width:1800,height:900,channels:3,background:'red'}}).png().toBuffer();
    await author.getByLabel('Загрузить фотографию').setInputFiles({name:'salad.png',mimeType:'image/png',buffer});
    const caption = author.getByLabel('Описание фотографии *', {exact:true});
    await expect(caption).toHaveValue(/.+/, {timeout:20000});
    await caption.fill('Красные помидоры в салатнице');
    await expect(author.getByAltText('Красные помидоры в салатнице')).toBeVisible();
    await author.getByLabel('Категория *', { exact: true }).fill('Салаты');
    await author.getByLabel('Подготовка, минут *', { exact: true }).fill('5');
    await author.getByLabel('Приготовление, минут *', { exact: true }).fill('10');
    await author.getByLabel('Продукт *', { exact: true }).selectOption(tomato);
    await author.getByLabel('Количество *', { exact: true }).fill('200');
    await author.getByLabel('Единица измерения *', { exact: true }).fill('г');
    await author.getByRole('button', { name: 'Добавить ингредиент', exact: true }).click();
    await author.getByLabel('Продукт *', { exact: true }).nth(1).selectOption(salt);
    await author.getByLabel('По вкусу — без числового количества', { exact: true }).nth(1).check();
    await author.getByLabel('Что нужно сделать *', { exact: true }).fill('Нарежьте помидоры и посолите.');
    await author.getByRole('button', { name: 'Опубликовать рецепт', exact: true }).click();
    await expect(author.getByRole('heading', { name: 'Салат для сквозной проверки', exact: true })).toBeVisible();
    const recipeUrl = author.url();
    await author.reload();
    await expect(author.getByRole('heading', { name: 'Салат для сквозной проверки', exact: true })).toBeVisible();

    await reader.goto(`${origin}/recipes`);
    await reader.getByLabel('Максимальное время, минут', { exact: true }).fill('15');
    await reader.getByLabel('Найти ингредиент', { exact: true }).fill('Томаты');
    await reader.getByRole('button', { name: 'Содержит: Помидор', exact: true }).click();
    await expect(reader.getByText('Найдено: 1', { exact: true })).toBeVisible();
    const filterUrl = reader.url();
    await reader.getByRole('link', { name: /Салат для сквозной проверки/ }).click();
    await expect(reader.getByAltText('Красные помидоры в салатнице')).toHaveJSProperty('naturalWidth',1600);
    await expect(reader.getByText('200 г', { exact: true })).toBeVisible();
    await reader.getByRole('button', { name: 'Увеличить порции', exact: true }).click();
    await expect(reader.getByText('300 г', { exact: true })).toBeVisible();
    await expect(reader.locator('[aria-live="polite"]')).toContainText('Порций: 3. Количество ингредиентов пересчитано.');
    await expect(reader.getByText('по вкусу', { exact: true })).toBeVisible();
    await reader.getByRole('link', { name: /Вернуться в каталог/ }).click();
    await expect(reader).toHaveURL(filterUrl);
    await reader.reload();
    await expect(reader.getByText('Найдено: 1', { exact: true })).toBeVisible();

    await register(reader, 'Читатель', 'reader@example.test');
    await reader.goto(recipeUrl);
    await reader.getByRole('button', { name: 'Добавить в избранное', exact: true }).click();
    await expect(reader.getByRole('button', { name: 'Удалить из избранного', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await reader.reload();
    await expect(reader.getByRole('button', { name: 'Удалить из избранного', exact: true })).toBeVisible();
    await login(fresh, 'reader@example.test');
    await fresh.goto(`${origin}/favorites`);
    await expect(fresh.getByRole('link', { name: /Салат для сквозной проверки/ })).toBeVisible();
    await fresh.goto(`${origin}/profile`);
    await expect(fresh.getByRole('link', { name: /Салат для сквозной проверки/ })).toHaveCount(0);
    const ownId = new URL(recipeUrl).pathname.split('/').pop()!;
    const forbidden = await reader.request.delete(`${origin}/api/recipes/${ownId}`, { headers: { 'Content-Type': 'application/json' } });
    expect(forbidden.status()).toBe(403);

    await author.goto(`${origin}/recipes/${ownId}/edit`);
    await author.getByLabel('Название *', { exact: true }).fill('Обновлённый салат');
    await author.getByRole('button', { name: 'Сохранить изменения', exact: true }).click();
    await expect(author.getByRole('heading', { name: 'Обновлённый салат', exact: true })).toBeVisible();
    await reader.goto(recipeUrl);
    await expect(reader.getByRole('heading', { name: 'Обновлённый салат', exact: true })).toBeVisible();
    await author.getByRole('button', { name: 'Удалить рецепт', exact: true }).click();
    await author.getByRole('dialog').getByRole('button', { name: 'Удалить', exact: true }).click();
    await expect(author).toHaveURL(`${origin}/profile`);
    await reader.goto(recipeUrl);
    await expect(reader.getByRole('heading', { name: 'Рецепт не найден', exact: true })).toBeVisible();
    await fresh.goto(`${origin}/favorites`);
    await expect(fresh.getByRole('link', { name: /Обновлённый салат/ })).toHaveCount(0);
    await reader.goto(filterUrl);
    await expect(reader.getByRole('heading', { name: 'Рецепты не найдены', exact: true })).toBeVisible();
  } finally { await readerContext.close(); await freshContext.close(); }
});

test('keyboard, accessible names/live regions, 320px and 200% text; old local data preserved', async ({ page }, testInfo) => {
  await page.goto(`${origin}/recipes`);
  await page.evaluate(() => localStorage.setItem('simpleCooking.recipes.v1', 'legacy-data-must-remain'));
  await page.reload();
  await expect(page.getByText(/серверн/i).first()).toBeVisible();
  await page.evaluate(() => { document.body.tabIndex = -1; document.body.focus(); document.body.removeAttribute('tabindex'); });
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Перейти к содержимому' })).toBeFocused();
  expect(await page.getByRole('link', { name: 'Перейти к содержимому' }).evaluate(element => getComputedStyle(element).outlineStyle)).not.toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();
  await page.setViewportSize({ width: 320, height: 900 });
  await page.getByText('Настройки отображения', { exact: true }).click();
  await page.getByRole('radio', { name: 'Очень крупный', exact: true }).check();
  expect(await page.locator('html').evaluate(element => getComputedStyle(element).fontSize)).toBe('32px');
  await page.screenshot({ path: testInfo.outputPath('catalog-320px-200percent.png'), fullPage: true });
  for (const route of ['/recipes', '/register', '/login', '/recipes/missing', '/favorites', '/profile']) {
    await page.goto(`${origin}${route}`);
    await expect(page.getByRole('main')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const accessibility = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze();
    expect(accessibility.violations).toEqual([]);
  }
  expect(await page.evaluate(() => localStorage.getItem('simpleCooking.recipes.v1'))).toBe('legacy-data-must-remain');
});

test('authenticated recipe form, detail and personal pages remain accessible at 320px and 200%', async ({ page }, testInfo) => {
  await register(page, 'Проверка доступности', 'accessibility@example.test');
  const response = await page.request.post(`${origin}/api/recipes`, { data: {
    title: 'Помидоры с солью', category: 'Салаты', description: 'Простой рецепт для проверки доступности.',
    status: 'published', prepTimeMinutes: 5, cookTimeMinutes: 1, baseServings: 2,
    ingredients: [{ productId: tomato, name: 'Помидор', amount: 200, unit: 'г' },
      { productId: salt, name: 'Соль', amount: null, unit: '', note: 'по вкусу' }],
    steps: [{ text: 'Нарежьте помидоры, добавьте соль и перемешайте.' }],
  } });
  expect(response.status()).toBe(201);
  const { recipe } = await response.json();
  await page.request.put(`${origin}/api/account/favorites/${recipe.id}`, { headers: { 'Content-Type': 'application/json' } });
  await page.setViewportSize({ width: 320, height: 900 });
  await page.evaluate(() => localStorage.setItem('simpleCooking.display.v1', JSON.stringify({ textSize: 'extraLarge', highContrast: false })));
  const cases = [
    ['/recipes/new', 'Новый рецепт'], ['/profile', 'Мои рецепты'],
    [`/recipes/${recipe.id}`, 'Помидоры с солью'], [`/recipes/${recipe.id}/edit`, 'Редактировать рецепт'],
    ['/favorites', 'Сохранённые рецепты'],
  ];
  for (const [route, heading] of cases) {
    await page.goto(`${origin}${route}`);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect(page.getByText(/^Загружаем/)).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
    if (route === '/recipes/new') await page.screenshot({ path: testInfo.outputPath('form-320px-200percent.png'), fullPage: true });
    if (route === `/recipes/${recipe.id}`) {
      await expect(page.getByRole('button', { name: 'Увеличить порции' })).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath('recipe-320px-200percent.png'), fullPage: true });
    }
  }
});
