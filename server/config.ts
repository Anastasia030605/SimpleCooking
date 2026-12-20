export interface CatalogServerEnvironment {
  CATALOG_HOST?: string;
  CATALOG_PORT?: string;
  NODE_ENV?: string;
}

export function readServerConfig(environment: CatalogServerEnvironment, args: readonly string[]) {
  if (args.some((arg) => arg !== '--demo')) throw new Error('Неизвестный аргумент запуска сервера.');
  const demo = args.includes('--demo');
  if (demo && environment.NODE_ENV === 'production') throw new Error('Демонстрационные данные запрещены в production.');
  const rawPort = environment.CATALOG_PORT ?? '3001';
  const port = Number(rawPort);
  if (!/^\d+$/.test(rawPort) || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('CATALOG_PORT должен быть целым числом от 1 до 65535.');
  }
  const host = environment.CATALOG_HOST?.trim() || '127.0.0.1';
  return { host, port, demo };
}
