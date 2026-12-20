import { defineConfig, mergeConfig } from 'vitest/config';
import viteConfig from './vite.config';

export default mergeConfig(viteConfig, defineConfig({
  test: {
    clearMocks: true,
    projects: [
      { extends: true, test: { name: 'client', environment: 'jsdom',
        include: ['src/**/*.test.{ts,tsx}'], setupFiles: ['./src/setupTests.ts'] } },
      { extends: true, test: { name: 'server', environment: 'node',
        include: ['server/**/*.test.ts'], setupFiles: [] } },
    ],
  },
}));
