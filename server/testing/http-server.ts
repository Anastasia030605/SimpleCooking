import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { createCatalogServer } from '../http';

export async function listenForTest(options: Parameters<typeof createCatalogServer>[0]) {
  const server = createCatalogServer(options);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    server,
    close: () => new Promise<void>((resolve, reject) => {
      server.closeAllConnections();
      server.close((error) => error ? reject(error) : resolve());
    }),
  };
}
