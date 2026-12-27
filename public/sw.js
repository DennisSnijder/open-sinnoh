/* global self, caches, fetch, URL, Response */
// App-shell service worker (production builds). The build's file list and a hash of their contents are written
// into BUILD at build time (vite.config.ts `precache`); the install caches all of it, so the app starts offline
// after one visit. Game data lives in IndexedDB, not here. The demo (BUILD.demo: its folder and files; null in
// production, which has none) is cached apart, the first time it is played: the request for its file list fetches the rest.
//
// A new version installs and then WAITS: it never takes over a running session (no skipWaiting on its own). The
// page offers "Restart to update" and sends 'skip-waiting'; closing every window also lets it activate. Until
// then a session keeps being served from its own build's cache, so a deploy cannot take its chunks away.
const BUILD = /*__BUILD__*/ null;
if (!BUILD) throw new Error('sw.js was not built: its BUILD is the placeholder');

const PREFIX = 'opensinnoh-build-';
const CACHE = PREFIX + BUILD.id;
const FILES = new Set(BUILD.urls.map((u) => new URL(u, self.location.origin).pathname));
const DEMO_PREFIX = 'opensinnoh-demo-';
/** The demo's cache, named by its folder (a hash of its files): a new demo is a new cache. */
const DEMO_CACHE = BUILD.demo && DEMO_PREFIX + BUILD.demo.root.split('/')[2];

/** Every demo file not cached yet. */
async function cacheDemo() {
  const c = await caches.open(DEMO_CACHE);
  const have = new Set((await c.keys()).map((r) => new URL(r.url).pathname));
  await c.addAll(BUILD.demo.urls.filter((u) => !have.has(u)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(BUILD.urls)));
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') void self.skipWaiting();
  // What this build needs of the player: the page says before the restart when the ROM is imported again (update-roms.ts).
  if (event.data === 'importers') event.ports[0].postMessage(BUILD.importers);
});

self.addEventListener('activate', (event) => {
  // Older builds' caches go once this one runs (any demo but this build's too); the earlier network-first cache too.
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== DEMO_CACHE && (k.startsWith(PREFIX) || k.startsWith(DEMO_PREFIX) || k.startsWith('lantern-nds-shell-'))).map((k) => caches.delete(k)))));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  // The page itself: the cached shell, whatever the query (`?replay`, `?continue`, ...). A file of the build opened as a page
  // (the licences, linked from Options) is that file.
  if (req.mode === 'navigate') {
    event.respondWith(caches.open(CACHE).then((c) => c.match(FILES.has(url.pathname) ? url.pathname : '/', { ignoreSearch: true })).then((hit) => hit ?? fetch(req)));
    return;
  }
  // The demo's files, cache first (their folder is a hash of them); playing it caches all of them, for offline play.
  if (BUILD.demo && url.pathname.startsWith(BUILD.demo.root)) {
    if (url.pathname === BUILD.demo.root + 'files.json') event.waitUntil(cacheDemo());
    event.respondWith(caches.open(DEMO_CACHE).then((c) => c.match(req.url, { ignoreSearch: true }).then((hit) => hit ?? fetch(req))));
    return;
  }
  // The build's own files, cache first (their names carry their content hash).
  if (FILES.has(url.pathname)) event.respondWith(caches.open(CACHE).then((c) => c.match(req.url, { ignoreSearch: true })).then((hit) => hit ?? fetch(req).catch(() => Response.error())));
});
