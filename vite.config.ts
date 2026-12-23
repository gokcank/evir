import { defineConfig } from 'vitest/config';
import { offline } from './tools/offline';

export default defineConfig({
  // GitHub Pages serves the project at /evir/.
  base: '/evir/',
  plugins: [offline()],
  assetsInclude: ['**/*.heic'], // A test photo.
  // Without this Vitest hands tests an empty string for stylesheets, even with ?raw.
  test: { css: true },
});
