/** Every screen has its own address below the site's base; index.html reads the same names before first paint. */
export const PAGES = { home: '', photo: 'foto/', edit: 'foto/duzenle/', done: 'foto/hazir/' } as const;
export type Page = keyof typeof PAGES;

/** What can be done with a photo, in the order of the tabs. */
export const JOBS = ['crop', 'fix', 'hide', 'convert', 'meta'] as const;
export type Job = (typeof JOBS)[number];

/** These were tools of their own once. People may have kept the addresses, so each one leads to its job. */
export const OLD_PAGES: Record<string, Job> = { 'kirp/': 'crop', 'donustur/': 'convert', 'meta/': 'meta' };

/** Asked for late, because the build reads the addresses above where there is no such thing. */
const base = () => import.meta.env.BASE_URL;
const root = () => document.documentElement;

const below = (path: string, base: string) => path.slice(base.length).replace(/\/?$/, '/');

export const oldJobAt = (path: string, base: string): Job | null => OLD_PAGES[below(path, base)] ?? null;

export function pageAt(path: string, base: string): Page {
  if (oldJobAt(path, base)) return 'photo';
  const rest = below(path, base);
  return (Object.keys(PAGES) as Page[]).find((page) => PAGES[page] === rest) ?? 'home';
}

export const currentPage = () => root().dataset.page as Page;

function show(page: Page): void {
  if (page === currentPage()) return;
  for (const dialog of document.querySelectorAll('dialog')) dialog.close();
  root().dataset.page = page;
  scrollTo(0, 0);
  // Tells screen readers where they are now. A screen can have two headings, of which one is hidden.
  const headings = document.querySelectorAll<HTMLElement>(`[data-view~="${page}"] h1`);
  [...headings].find((heading) => heading.offsetParent)?.focus({ preventScroll: true });
}

/** Moves between the screens without loading the page again, so chosen photos stay where they are. */
export function initPages(onChange: () => void): {
  open: (page: Page, instead?: boolean) => void;
  /** The job that an old address asked for. */
  job: Job | null;
} {
  const job = oldJobAt(location.pathname, base());
  if (job) history.replaceState(history.state, '', base() + PAGES.photo + location.search);
  root().dataset.page = pageAt(location.pathname, base());

  /** `instead` takes the place of a page that has nothing to show. */
  function open(page: Page, instead = false): void {
    if (page === currentPage()) return;
    if (instead) history.replaceState(history.state, '', base() + PAGES[page]);
    else history.pushState({ from: currentPage() }, '', base() + PAGES[page]);
    show(page);
    onChange();
  }

  window.addEventListener('popstate', () => {
    show(pageAt(location.pathname, base()));
    onChange();
  });

  for (const link of document.querySelectorAll<HTMLAnchorElement>('a[data-page-link]')) {
    link.addEventListener('click', (event) => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      const page = link.dataset.pageLink as Page;
      // The arrow at the top leads up, and to where people came from when that was a page above. Going back for that keeps
      // the phone's own back button from returning to the screen that was just left.
      const from = (history.state as { from?: Page } | null)?.from;
      if (link.matches('.back, [data-up]') && (from === page || from === 'home')) history.back();
      else open(page);
    });
  }
  return { open, job };
}
