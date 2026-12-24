/// <reference types="node" />
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/** Writes the service worker with the list of files that make up this build. */
export function offline(): Plugin {
  return {
    name: 'evir-offline',
    apply: 'build',
    writeBundle({ dir }) {
      const out = dir!;
      const files = readdirSync(out, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile() && entry.name !== 'sw.js')
        .map((entry) => join(entry.parentPath, entry.name).slice(out.length + 1).replaceAll('\\', '/'))
        // Vietnamese letters are not used in either language.
        .filter((path) => !path.includes('-vietnamese-'))
        .sort();
      const engines = files.filter((path) => path.endsWith('.wasm'));
      const site = files.filter((path) => !engines.includes(path));
      const source = readFileSync(new URL('../src/sw.js', import.meta.url), 'utf8');
      const hash = createHash('sha256').update(source);
      for (const path of site) hash.update(path).update(readFileSync(join(out, path)));
      const values: Record<string, string> = {
        __VERSION__: hash.digest('hex').slice(0, 12),
        // Pages are asked for by their folder, not by their file name.
        __SITE__: JSON.stringify(site.map((path) => (path === 'index.html' ? './' : path.replace(/\/index\.html$/, '/')))),
        __ENGINES__: JSON.stringify(engines),
      };
      writeFileSync(join(out, 'sw.js'), source.replace(/__(?:VERSION|SITE|ENGINES)__/g, (name) => values[name]!));
    },
  };
}
