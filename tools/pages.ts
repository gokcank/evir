/// <reference types="node" />
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { messages } from '../src/i18n';
import { OLD_PAGES, PAGES } from '../src/pages';

/** GitHub Pages needs a file at every address, so each one gets a copy of the page with its own title. */
const COPIES = [...Object.values(PAGES).filter(Boolean), ...Object.keys(OLD_PAGES)];

function swap(html: string, pattern: RegExp, text: string): string {
  if (!pattern.test(html)) throw new Error(`index.html has nothing like ${pattern}`);
  return html.replace(pattern, (_, before: string, after: string) => before + text + after);
}

export function pages(): Plugin {
  return {
    name: 'evir-pages',
    apply: 'build',
    writeBundle({ dir }) {
      const html = readFileSync(join(dir!, 'index.html'), 'utf8');
      const titled = swap(html, /(<title>)[^<]*(<\/title>)/, messages.tr.titleTools);
      const copy = swap(titled, /(<meta name="description" content=")[^"]*(")/, messages.tr.photoToolsHint);
      for (const folder of COPIES) {
        mkdirSync(join(dir!, folder), { recursive: true });
        writeFileSync(join(dir!, folder, 'index.html'), copy);
      }
    },
  };
}
