import { defineConfig } from 'vitest/config';

export default defineConfig({
  // GitHub Pages serves the project at /evir/.
  base: '/evir/',
  // Without this Vitest hands tests an empty string for stylesheets, even with ?raw.
  assetsInclude: ['**/*.heic'], // A test photo.
  test: { css: true },
});
