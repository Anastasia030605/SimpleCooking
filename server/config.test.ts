import { describe, expect, it } from 'vitest';
import { readServerConfig } from './config';

describe('Запуск сервера', () => {
  it('по умолчанию слушает loopback без демонстрационных данных', () => {
    expect(readServerConfig({}, [])).toEqual({ host: '127.0.0.1', port: 3001, demo: false });
  });
  it('включает демоданные только явным флагом и запрещает их в production', () => {
    expect(readServerConfig({}, ['--demo']).demo).toBe(true);
    expect(() => readServerConfig({ NODE_ENV: 'production' }, ['--demo'])).toThrow('production');
  });
  it.each(['', '0', '-1', '65536', '3001.5', '3e3', 'abc'])('отклоняет некорректный порт %s', (CATALOG_PORT) => {
    expect(() => readServerConfig({ CATALOG_PORT }, [])).toThrow('CATALOG_PORT');
  });
  it('читает заданный порт и отклоняет неизвестные аргументы', () => {
    expect(readServerConfig({ CATALOG_PORT: '3002' }, []).port).toBe(3002);
    expect(() => readServerConfig({}, ['--unknown'])).toThrow();
  });
});
