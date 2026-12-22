import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig(({ mode }) => {
  if (mode === 'popup') {
    return {
      root: resolve(import.meta.dirname, 'src/popup'),
      base: './',
      build: {
        target: 'es2022',
        outDir: resolve(import.meta.dirname, 'dist'),
        emptyOutDir: false,
        rollupOptions: {
          input: resolve(import.meta.dirname, 'src/popup/popup.html'),
        },
      },
    };
  }

  return {
    build: {
      target: 'es2022',
      lib: {
        entry: 'src/adapter/content-script.ts',
        name: 'SafePaste',
        formats: ['iife'],
        fileName: () => 'content-script.js',
      },
    },
  };
});
