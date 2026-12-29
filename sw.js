// Versioned offline app shell. Music remains in IndexedDB, never in Cache Storage.
const VERSION = 'offline-aero-v5:' + self.registration.scope;
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css', 'css/app.css?v=5',
  'js/app.js', 'js/app.js?v=5', 'js/convert.js', 'js/db.js', 'js/icons.js',
  'js/import-page.js', 'js/importer.js', 'js/library.js', 'js/mp3-worker.js',
  'js/now-playing.js', 'js/player.js', 'js/tags.js', 'js/tracks.js', 'js/ui.js', 'js/views.js',
  'vendor/lame.js', 'vendor/inter-latin.woff2', 'vendor/inter-latin-ext.woff2',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/maskable-512.png',
];
self.addEventListener('install', event => {
  event.waitUntil(caches.open(VERSION)
    .then(cache => cache.addAll(FILES.map(path => new Request(new URL(path, self.registration.scope), {cache:'reload'}))))
    .then(() => self.skipWaiting()));
});
self.addEventListener('activate', event => {
  // Scope-specific caches prevent accidental deletion of unrelated apps' caches.
  // Keep legacy cache names untouched: other projects on this origin might use them.
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(key => key !== VERSION && /^offline-aero-v\d+:/.test(key) && key.endsWith(':'+self.registration.scope)).map(key => caches.delete(key))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || !url.href.startsWith(self.registration.scope)) return;
  // The recovery page and script always fetch fresh. They are only needed online.
  if (['update.html','js/recovery.js','sw.js'].some(path => url.pathname === new URL(path,self.registration.scope).pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(VERSION);
    const hit = await cache.match(request, {ignoreSearch: true});
    if (hit) return hit;
    // Navigations to the app's entry point use the same version as the cached scripts.
    if (request.mode === 'navigate' && [new URL('./',self.registration.scope).pathname,new URL('index.html',self.registration.scope).pathname].includes(url.pathname)) {
      const entry = await cache.match(new URL('index.html',self.registration.scope));
      if (entry) return entry;
    }
    return fetch(request);
  })());
});
