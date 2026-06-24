/* Roger service worker — offline app shell.
   Network-first for the app document (so deploys land immediately when online),
   cache-first for same-origin static assets, and cross-origin requests
   (Firebase, TMDB images, fonts, the metadata proxy) are left untouched. */
const CACHE = 'roger-v2';
const CORE = [
  '/', '/index.html', '/manifest.webmanifest',
  '/favicon-32.png', '/apple-touch-icon.png',
  '/icon-192.png', '/icon-512.png', '/roger-head.png',
];

self.addEventListener('install', e => {
  e.waitUntil(
    caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return; // Firebase / TMDB / fonts / proxy pass straight through

  // App document: network-first, fall back to last cached shell offline.
  if (req.mode === 'navigate' || url.pathname === '/' || url.pathname === '/index.html') {
    e.respondWith(
      fetch(req).then(r => {
        const copy = r.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
        return r;
      }).catch(() => caches.match(req).then(m => m || caches.match('/index.html')))
    );
    return;
  }

  // Other same-origin static assets: cache-first, then network (and cache it).
  e.respondWith(
    caches.match(req).then(m => m || fetch(req).then(r => {
      const copy = r.clone();
      caches.open(CACHE).then(c => c.put(req, copy));
      return r;
    }))
  );
});
