import { defineConfig } from 'vitest/config';
import { offline } from './tools/offline';
import { pages } from './tools/pages';

export default defineConfig({
  // GitHub Pages serves the project at /evir/.
  base: '/evir/',
  // The list of files for offline use has to include the copies.
  plugins: [pages(), offline()],
  assetsInclude: ['**/*.heic'], // A test photo.
  // Without this Vitest hands tests an empty string for stylesheets, even with ?raw.
  test: { css: true },
});
