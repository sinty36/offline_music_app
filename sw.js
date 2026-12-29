// Keeps the app itself available without internet. Songs are in IndexedDB.
// Change VERSION whenever any file changes, so devices pick up the update.
const VERSION = 'offline-v4';
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/convert.js', 'js/db.js', 'js/icons.js', 'js/import-page.js', 'js/importer.js',
  'js/library.js', 'js/mp3-worker.js', 'js/now-playing.js', 'js/player.js', 'js/tags.js',
  'js/tracks.js', 'js/ui.js', 'js/views.js',
  'vendor/lame.js', 'vendor/inter-latin.woff2', 'vendor/inter-latin-ext.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/maskable-512.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION)
    .then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  // Only our own old caches: other apps may share this github.io address.
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('offline-') && k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const { request } = e;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const hit = await cache.match(request, { ignoreSearch: true });
    if (hit) return hit;
    try {
      return await fetch(request);
    } catch (err) {
      if (request.mode === 'navigate') return cache.match('index.html');
      throw err;
    }
  }));
});
