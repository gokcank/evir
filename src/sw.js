/**
 * Keeps the site usable without a connection. The build (tools/offline.ts) fills in the names below.
 * The site itself is stored on the first visit; the large engines only once they have been used.
 */
const VERSION = '__VERSION__';
const SITE = __SITE__;
const ENGINES = __ENGINES__;

// Other projects share this address, so only caches with this prefix are ever touched.
const SITE_CACHE = `evir-site-${VERSION}`;
const ENGINE_CACHE = 'evir-engines';
const absolute = (path) => new URL(path, self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(SITE_CACHE);
    // Names under assets/ change with their content; the others could come from an outdated browser cache.
    await cache.addAll(SITE.map((path) => new Request(absolute(path), path.startsWith('assets/') ? {} : { cache: 'reload' })));
  })());
  // A new version waits until every open page is closed, so a page never mixes files of two versions.
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const name of await caches.keys()) {
      if (name.startsWith('evir-site-') && name !== SITE_CACHE) await caches.delete(name);
    }
    const engines = await caches.open(ENGINE_CACHE);
    const current = ENGINES.map(absolute);
    for (const request of await engines.keys()) if (!current.includes(request.url)) await engines.delete(request);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  url.search = '';
  url.hash = '';
  if (request.method !== 'GET') return;
  if (SITE.map(absolute).includes(url.href)) {
    event.respondWith((async () => (await (await caches.open(SITE_CACHE)).match(url.href)) ?? fetch(request))());
  } else if (ENGINES.map(absolute).includes(url.href)) {
    event.respondWith((async () => {
      const cache = await caches.open(ENGINE_CACHE);
      const stored = await cache.match(url.href);
      if (stored) return stored;
      const response = await fetch(request);
      // A full disk must not stop the conversion.
      if (response.ok) event.waitUntil(cache.put(url.href, response.clone()).catch(() => undefined));
      return response;
    })());
  }
});
