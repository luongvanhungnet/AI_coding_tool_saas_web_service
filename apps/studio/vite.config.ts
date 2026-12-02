import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@templateforge/core': path.resolve(__dirname, '../../packages/core/src/index.ts'),
      '@templateforge/templates': path.resolve(__dirname, '../../packages/templates/src/index.ts'),
      '@templateforge/generator': path.resolve(__dirname, '../../packages/generator/src/index.ts'),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (
            normalized.includes('/node_modules/react/') ||
            normalized.includes('/node_modules/react-dom/') ||
            normalized.includes('/node_modules/scheduler/')
          ) {
            return 'react-vendor';
          }
          if (normalized.includes('/node_modules/@dnd-kit/')) {
            return 'dnd-vendor';
          }
          if (
            normalized.includes('/node_modules/jszip/') ||
            normalized.includes('/node_modules/pako/') ||
            normalized.includes('/node_modules/lie/') ||
            normalized.includes('/node_modules/setimmediate/') ||
            normalized.includes('/node_modules/readable-stream/')
          ) {
            return 'zip-vendor';
          }
          if (
            normalized.includes('/node_modules/zod/') ||
            normalized.includes('/node_modules/@tanstack/') ||
            normalized.includes('/node_modules/zustand/') ||
            normalized.includes('/node_modules/idb/')
          ) {
            return 'data-vendor';
          }
          if (normalized.includes('/node_modules/lucide-react/')) {
            return 'icons-vendor';
          }
          if (
            normalized.includes('/packages/generator/src/emitters/') &&
            !normalized.includes('/packages/generator/src/emitters/openApiEmitter')
          ) {
            return 'generator-emitters';
          }
          if (normalized.includes('/packages/generator/')) {
            return 'generator-core';
          }
          if (normalized.includes('/packages/templates/')) {
            return 'templates-lib';
          }
          if (normalized.includes('/packages/core/')) {
            return 'core-lib';
          }
          if (
            normalized.includes('/apps/studio/src/') &&
            !normalized.includes('/apps/studio/src/main.tsx') &&
            !normalized.includes('/apps/studio/src/components/StoreManagementPanel') &&
            !normalized.includes('/apps/studio/src/components/PublishPanel') &&
            !normalized.includes('/apps/studio/src/components/AiAssistantPanel') &&
            !normalized.includes('/apps/studio/src/components/ProjectAuditPanel') &&
            !normalized.includes('/apps/studio/src/components/CommandEditor')
          ) {
            return 'studio-app';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4310',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4173,
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:4310',
        changeOrigin: true,
      },
    },
  },
});
