// Offline support. Map tiles are never cached here; the only other origin handled is a separate data site, and only for its
// timetable / network / status / delays files.
// - data files (data/*.json, or those files on the data site): network first, so a fresh timetable wins; the last copy is used when offline.
// - everything else (page, scripts, styles): cached copy first, refreshed in the background.
const CACHE = 'shinkansen-v1';
const MAX_ENTRIES = 80; // hashed files of old deploys are never asked for again: the oldest are dropped past this

/** Keeps the cache from growing for ever: the oldest entries (the cache lists them in the order they were added) go first. */
async function trim(cache) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_ENTRIES))) await cache.delete(k);
}

/** A page is kept once whatever the query string (?utm=..., #hash-less shares): the same page, not one copy per link. */
const keyOf = (req) => (req.mode === 'navigate' ? req.url.split('?')[0] : req);

const DAILY = /\/(timetable|pre-timetable|network|pre-network|status|delays)\.json$/;
const isData = (url) => (url.origin === self.location.origin ? /\/data\/[^/]+\.json$/ : DAILY).test(url.pathname);

async function networkFirst(req) {
  const cache = await caches.open(CACHE);
  try {
    const res = await fetch(req);
    if (res && res.ok) await cache.put(req, res.clone());
    else if (res && res.status >= 500) {
      const hit = await cache.match(req);
      if (hit) return hit;
    }
    return res;
  } catch (err) {
    const hit = await cache.match(req);
    if (hit) return hit;
    throw err;
  }
}

/** `event.waitUntil` keeps the worker alive until the refreshed copy is stored, even after the cached answer was sent. */
async function staleWhileRevalidate(event, req) {
  const cache = await caches.open(CACHE);
  const key = keyOf(req);
  const hit = await cache.match(key);
  const refresh = fetch(req)
    .then((res) => {
      if (res && res.ok) return cache.put(key, res.clone()).then(() => trim(cache)).then(() => res);
      return res;
    })
    .catch(() => undefined);
  event.waitUntil(refresh);
  return hit ?? (await refresh) ?? Response.error();
}

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin && !isData(url)) return;
  event.respondWith(isData(url) ? networkFirst(req) : staleWhileRevalidate(event, req));
});
