/* Shelf service worker — offline app shell.
   Same-origin files: network-first (a deploy is live on the next load), cached copy when offline.
   Firebase SDK and Google Fonts: cache-first (their URLs are versioned), so Shelf opens offline.
   Everything else (Firestore, the metadata Worker, cover art) passes straight through. */
const CACHE = 'shelf-v2.1.2';
const CORE = ['/', '/index.html', '/styles.css', '/manifest.webmanifest',
  '/js/core.js', '/js/data.js', '/js/recommend.js', '/js/views.js', '/js/actions.js', '/js/imports.js', '/js/main.js',
  '/favicon-32.png', '/apple-touch-icon.png', '/icon-192.png', '/icon-512.png'];
const CDN = /^https:\/\/(www\.gstatic\.com\/firebasejs\/|fonts\.googleapis\.com\/|fonts\.gstatic\.com\/)/;

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  if (url.origin === location.origin) {
    e.respondWith(fetch(req).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return r;
    }).catch(() => caches.match(req).then(m => m || (req.mode === 'navigate' ? caches.match('/index.html') : Response.error()))));
    return;
  }

  if (CDN.test(req.url)) {
    e.respondWith(caches.match(req).then(m => m || fetch(req).then(r => {
      if (r.ok || r.type === 'opaque') { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return r;
    })));
  }
});
