// Service worker: the app shell works offline; prices always come from the network.
// The build (scripts/build.mjs) replaces this value on every deploy so clients refresh their cache.
const VERSION = 'sayro-dev';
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
    // Offline: serve the cached copy of the requested page itself (e.g. privacy.html), else the app shell.
    // Match by URL (not by the navigation Request): Safari does not match navigation requests against cached GETs.
    e.respondWith(fetch(req).catch(async () => {
      const page = url.pathname.split('/').pop() || 'index.html';
      return (await caches.match(url.origin + url.pathname, { ignoreSearch: true, ignoreVary: true }))
        || (await caches.match(page, { ignoreSearch: true, ignoreVary: true }))
        || caches.match('index.html');
    }));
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

// Price-drop notifications (ISS-007). The payload is decrypted by the browser; we only display it.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch { d = {}; }
  const title = typeof d.title === 'string' ? d.title.slice(0, 120) : 'سَيرو';
  const url = typeof d.url === 'string' && d.url.startsWith('#/') ? d.url : '#/alerts';
  e.waitUntil(self.registration.showNotification(title, {
    body: typeof d.body === 'string' ? d.body.slice(0, 240) : '',
    icon: 'icons/icon-192.png', badge: 'icons/icon-192.png', lang: 'ar', dir: 'rtl',
    tag: typeof d.tag === 'string' ? d.tag.slice(0, 64) : 'sayro', data: { url },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL('./' + (e.notification.data && e.notification.data.url || '#/alerts'), self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) if (c.url.startsWith(self.registration.scope)) { c.navigate(target); return c.focus(); }
    return self.clients.openWindow(target);
  }));
});
