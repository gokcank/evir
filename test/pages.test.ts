import { describe, expect, it } from 'vitest';
import html from '../index.html?raw';
import { pageAt, PAGES } from '../src/pages';

describe('pageAt', () => {
  it('finds the tool that belongs to an address', () => {
    expect(pageAt('/evir/', '/evir/')).toBe('home');
    expect(pageAt('/evir/foto/', '/evir/')).toBe('tools');
    expect(pageAt('/evir/donustur/', '/evir/')).toBe('convert');
    expect(pageAt('/evir/donustur', '/evir/')).toBe('convert');
    expect(pageAt('/foto/', '/')).toBe('tools');
  });

  it('falls back to the home page', () => {
    for (const path of ['/evir/index.html', '/evir/fotolar/', '/evir/foto/x', '/evir']) expect(pageAt(path, '/evir/'), path).toBe('home');
  });
});

describe('index.html', () => {
  it('knows every tool before first paint and links to it', () => {
    for (const [page, path] of Object.entries(PAGES)) {
      expect(html).toMatch(new RegExp(`data-view="[^"]*\\b${page}\\b`));
      expect(html).toContain(`href="%BASE_URL%${path}"`);
      if (path) expect(html).toContain(`dataset.page = '${page}'`);
    }
  });
});
