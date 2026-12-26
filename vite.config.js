import { defineConfig } from 'vite';

export default defineConfig({
  // Relative addresses, so that the site works under any path, as in GitHub Pages.
  base: './',
  oxc: { jsx: { runtime: 'automatic', importSource: 'preact' } },
});
