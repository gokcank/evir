/** Every tool has its own address below the site's base; index.html reads the same names before first paint. */
export const PAGES = { home: '', tools: 'foto/', convert: 'donustur/', meta: 'meta/', crop: 'kirp/' } as const;
export type Page = keyof typeof PAGES;

const BASE = import.meta.env.BASE_URL;
const root = () => document.documentElement;

export function pageAt(path: string, base: string): Page {
  const rest = path.slice(base.length).replace(/\/?$/, '/');
  return (Object.keys(PAGES) as Page[]).find((page) => PAGES[page] === rest) ?? 'home';
}

export const currentPage = () => root().dataset.page as Page;

function show(page: Page): void {
  if (page === currentPage()) return;
  for (const dialog of document.querySelectorAll('dialog')) dialog.close();
  root().dataset.page = page;
  scrollTo(0, 0);
  // Tells screen readers where they are now. A tool has two headings, of which one is hidden.
  const headings = document.querySelectorAll<HTMLElement>(`[data-view~="${page}"] h1`);
  [...headings].find((heading) => heading.offsetParent)?.focus({ preventScroll: true });
}

/** Moves between the tools without loading the page again, so chosen photos stay where they are. */
export function initPages(onChange: () => void): { open: (page: Page) => void } {
  root().dataset.page = pageAt(location.pathname, BASE);

  function open(page: Page): void {
    if (page === currentPage()) return;
    history.pushState({ from: currentPage() }, '', BASE + PAGES[page]);
    show(page);
    onChange();
  }

  window.addEventListener('popstate', () => {
    show(pageAt(location.pathname, BASE));
    onChange();
  });

  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[data-page-link]')) {
    link.addEventListener('click', (event) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const page = link.dataset.pageLink as Page;
      // The arrow at the top leads up, and to where people came from when that was a page above. Going back for that keeps
      // the phone's own back button from returning to the tool that was just left.
      const from = (history.state as { from?: Page } | null)?.from;
      if (link.matches('.back') && (from === page || from === 'home')) history.back();
      else open(page);
    });
  }
  return { open };
}
