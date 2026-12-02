import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@templateforge/core': path.resolve(__dirname, 'packages/core/src/index.ts'),
      '@templateforge/templates': path.resolve(__dirname, 'packages/templates/src/index.ts'),
      '@templateforge/generator': path.resolve(__dirname, 'packages/generator/src/index.ts'),
    },
  },
  test: {
    include: [
      'packages/*/tests/**/*.test.ts',
      'packages/*/tests/**/*.test.tsx',
      'apps/*/tests/**/*.test.ts',
      'apps/*/tests/**/*.test.tsx',
      'tests/legacy-server.test.ts',
    ],
    environment: 'node',
    testTimeout: 120000,
  },
});
