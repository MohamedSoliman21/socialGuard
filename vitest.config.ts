import { defineConfig } from 'vitest/config';
import path from 'path';

export default defineConfig({
  test: {
    environment: 'node',
    globals: true,
    testTimeout: 30000,
    hookTimeout: 30000,
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    pool: 'forks',
    maxWorkers: 1,
    fileParallelism: false,
  },
  resolve: {
    alias: {
      '@socialguard/shared': path.resolve(__dirname, './packages/shared/src/index.ts'),
      '@socialguard/security': path.resolve(__dirname, './packages/security/src/index.ts'),
      '@socialguard/db': path.resolve(__dirname, './packages/db/src/index.ts'),
      '@socialguard/api': path.resolve(__dirname, './apps/api/src/index.ts'),
      '@socialguard/mcp-server': path.resolve(__dirname, './apps/mcp-server/src/index.ts'),
      '@': path.resolve(__dirname, './apps/web/src'),
    },
  },
});
