import { resolve } from 'node:path';
import { defineConfig } from 'vite';

// GitHub Pages では https://<user>.github.io/<repo>/ の下に置かれるため、相対パスでビルドする
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        manual: resolve(import.meta.dirname, 'manual.html'),
      },
    },
  },
});
