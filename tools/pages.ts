/// <reference types="node" />
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { messages } from '../src/i18n';

/** GitHub Pages needs a file at every address, so each tool gets a copy of the page with its own title. */
const COPIES = {
  foto: { title: messages.tr.titleTools, description: messages.tr.photoToolsHint },
  donustur: { title: messages.tr.titleConvert, description: messages.tr.convertLead },
  meta: { title: messages.tr.titleMeta, description: messages.tr.metaToolHint },
  kirp: { title: messages.tr.titleCrop, description: messages.tr.cropToolHint },
};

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
      for (const [folder, { title, description }] of Object.entries(COPIES)) {
        mkdirSync(join(dir!, folder), { recursive: true });
        const titled = swap(html, /(<title>)[^<]*(<\/title>)/, title);
        writeFileSync(join(dir!, folder, 'index.html'), swap(titled, /(<meta name="description" content=")[^"]*(")/, description));
      }
    },
  };
}
