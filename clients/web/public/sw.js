/* Claude Mastery web client: offline support.
 * - Content-hashed files (lessons/<id>.<hash>.js, search.<hash>.js) and vendor/icons: cache-first (immutable).
 * - Everything else (index.html, content.js, app.js, app.css, manifest): network-first, cached copy when offline.
 * Unreferenced old lesson versions are pruned whenever a fresh content.js is fetched.
 * The app requires a GrapesID session: an expired session makes navigations redirect to the sign-in page
 * (the redirect is passed through untouched); signing out deletes this cache. */
const CACHE = 'claude-mastery-v1';
const IMMUTABLE = /\/(lessons\/[^/]+\.[0-9a-f]{10}\.js|search\.[0-9a-f]{10}\.js|vendor\/.+|icons\/.+)$/;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  const url = new URL(req.url);
  // never touch API calls (session checks, sign-in/out) or the sign-in page
  if (req.method !== 'GET' || url.origin !== location.origin || /\/(api\/|login(\.html|\.js)?$)/.test(url.pathname)) return;
  event.respondWith(IMMUTABLE.test(new URL(req.url).pathname) ? cacheFirst(req) : networkFirst(req));
});

async function cacheFirst(req) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) await cache.put(req, res.clone());
  return res;
}

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) {
      await cache.put(req, res.clone());
      if (new URL(req.url).pathname.endsWith('/content.js')) prune(cache, await res.clone().text());
    }
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' && await cache.match('./'));
    if (hit) return hit;
    throw err;
  }
}

/** Drop cached lesson/search files that the current content.js no longer references. */
async function prune(cache, contentJs) {
  for (const req of await cache.keys()) {
    const m = new URL(req.url).pathname.match(/(lessons\/[^/]+\.[0-9a-f]{10}\.js|search\.[0-9a-f]{10}\.js)$/);
    if (m && !contentJs.includes(m[1])) await cache.delete(req);
  }
}
