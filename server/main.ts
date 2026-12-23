import { fileURLToPath } from 'node:url';
import { createDatabasePool } from './db/pool';
import { createApplication } from './application';
import { createCatalogServer } from './http';
import { readServerConfig } from './config';
import { createProductionCatalogRepository } from './catalog/production-repository';
import { createCatalogFixtures } from './demo/data';
import { createFixtureCatalogRepository } from './demo/repository';

try {
  const config = readServerConfig({ CATALOG_HOST: process.env.CATALOG_HOST,
    CATALOG_PORT: process.env.CATALOG_PORT, NODE_ENV: process.env.NODE_ENV }, process.argv.slice(2));
  let database: ReturnType<typeof createDatabasePool> | undefined;
  if (!config.demo) { try { database = createDatabasePool(); } catch { /* API reports a safe 503 when configuration is absent. */ } }
  const origin = process.env.APP_ORIGIN ?? `http://localhost:${config.port}`;
  if (process.env.NODE_ENV === 'production' && (!process.env.APP_ORIGIN || new URL(origin).protocol !== 'https:')) {
    throw new Error('Production requires an HTTPS APP_ORIGIN.');
  }
  const trustedProxyLoopback = process.env.TRUST_PROXY === 'loopback';
  if (process.env.TRUST_PROXY && !trustedProxyLoopback) throw new Error('Invalid TRUST_PROXY.');
  const repository = config.demo ? createFixtureCatalogRepository(createCatalogFixtures()) : createProductionCatalogRepository(database);
  const server = createCatalogServer({ repository,
    clientDirectory: fileURLToPath(new URL('../dist', import.meta.url)),
    application: config.demo ? undefined : createApplication(database, { origin, secureCookies: process.env.NODE_ENV === 'production', trustedProxyLoopback }),
    onInternalError: () => console.error('Ошибка чтения каталога (INTERNAL_ERROR).'),
  });
  server.on('error', () => { console.error('Не удалось запустить сервер каталога. Проверьте адрес и порт.'); process.exitCode = 1; });
  server.listen(config.port, config.host, () => {
    console.log(`Catalog API: http://${config.host}:${config.port}`);
    console.log(config.demo ? 'DEMO: фиксированные примеры, общей БД нет. Запись отключена.'
      : 'Каталог использует общую PostgreSQL; при недоступности БД API вернёт 503.');
  });
  const shutdown = () => {
    const force = setTimeout(() => server.closeAllConnections(), 5000);
    force.unref();
    server.close(() => {
      clearTimeout(force);
      if ('close' in repository && typeof repository.close === 'function') void repository.close();
      void database?.end();
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch {
  console.error('Некорректная конфигурация сервера: проверьте APP_ORIGIN, CATALOG_PORT и режим запуска; --demo запрещён в production.');
  process.exitCode = 1;
}
