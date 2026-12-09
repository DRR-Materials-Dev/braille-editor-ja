import { defineConfig } from 'vite';

// GitHub Pages では https://<user>.github.io/<repo>/ の下に置かれるため、相対パスでビルドする
export default defineConfig({
  base: './',
});
