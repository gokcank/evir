import { describe, expect, it } from 'vitest';
import html from '../index.html?raw';
import { JOBS, oldJobAt, OLD_PAGES, pageAt, PAGES } from '../src/pages';

describe('pageAt', () => {
  it('finds the screen that belongs to an address', () => {
    expect(pageAt('/evir/', '/evir/')).toBe('home');
    expect(pageAt('/evir/foto/', '/evir/')).toBe('photo');
    expect(pageAt('/evir/foto', '/evir/')).toBe('photo');
    expect(pageAt('/evir/foto/duzenle/', '/evir/')).toBe('edit');
    expect(pageAt('/foto/', '/')).toBe('photo');
  });

  it('leads the old tools to their job', () => {
    for (const [path, job] of [['donustur/', 'convert'], ['donustur', 'convert'], ['meta/', 'meta'], ['kirp/', 'crop']]) {
      expect([pageAt(`/evir/${path}`, '/evir/'), oldJobAt(`/evir/${path}`, '/evir/')], path).toEqual(['photo', job]);
    }
    expect(oldJobAt('/evir/foto/', '/evir/')).toBeNull();
  });

  it('falls back to the home page', () => {
    for (const path of ['/evir/index.html', '/evir/fotolar/', '/evir/foto/x', '/evir']) expect(pageAt(path, '/evir/'), path).toBe('home');
  });
});

describe('index.html', () => {
  it('knows every screen before first paint and links to it', () => {
    for (const [page, path] of Object.entries(PAGES)) {
      expect(html).toMatch(new RegExp(`data-view="[^"]*\\b${page}\\b`));
      if (page !== 'done') expect(html).toContain(`href="%BASE_URL%${path}"`); // Only leads somewhere once photos are finished.
      if (path) expect(html).toContain(`dataset.page = '${page}'`);
    }
  });

  it('shows the same page as pageAt before first paint', () => {
    const script = html.split('<script>')[1]!.split('</script>')[0]!;
    for (const path of [...Object.values(PAGES), ...Object.keys(OLD_PAGES)]) {
      const root = { dataset: { page: 'home' } };
      new Function('document', 'location', 'localStorage', 'matchMedia', script)(
        { documentElement: root }, { pathname: `/evir/${path}` }, { getItem: () => null }, () => ({ matches: false }),
      );
      expect(root.dataset.page, path).toBe(pageAt(`/evir/${path}`, '/evir/'));
    }
  });

  it('offers every job from the start and as a tab', () => {
    for (const job of JOBS) for (const name of ['data-first', 'data-tab']) expect(html).toContain(`${name}="${job}"`);
  });
});
