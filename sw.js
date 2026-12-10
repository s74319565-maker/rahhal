// Service worker: the app shell works offline; prices always come from the network.
const VERSION = 'sayro-2.0.0';
const SHELL = [
  './', 'index.html', 'privacy.html', 'manifest.webmanifest', 'styles/app.css',
  'icons/icon.svg', 'icons/mark.svg', 'images/hero-900.jpg', 'images/hero.jpg', 'icons/icon-192.png', 'icons/apple-touch-icon.png',
  'src/main.js', 'src/config.js', 'src/state.js',
  'src/core/html.js', 'src/core/brand.js', 'src/core/morph.js', 'src/core/router.js', 'src/core/random.js', 'src/core/format.js', 'src/core/icons.js', 'src/core/store.js',
  'src/data/index.js', 'src/data/api.js', 'src/data/mock.js',
  'src/views/common.js', 'src/views/home.js', 'src/views/flights.js', 'src/views/hotels.js', 'src/views/account.js', 'src/views/sheets.js', 'src/views/art.js',
  'shared/airports.js', 'shared/airlines.js', 'shared/query.js', 'shared/time.js', 'shared/model.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return; // API, map tiles: network only
  if (req.mode === 'navigate') {
    e.respondWith(fetch(req).catch(() => caches.match('index.html')));
    return;
  }
  // Stale-while-revalidate for the shell's own files.
  e.respondWith(caches.open(VERSION).then(async (cache) => {
    const hit = await cache.match(req);
    const fresh = fetch(req).then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    }).catch(() => hit);
    return hit || fresh;
  }));
});
