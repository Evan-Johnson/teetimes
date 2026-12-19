const scope = new URL(self.registration.scope);
const prefix = 'tee-times:' + scope.pathname + ':';
const cacheName = prefix + 'v1';
const shell = [
  './',
  'index.html',
  'styles.css',
  'manifest.webmanifest',
  'js/app.js',
  'js/api.js',
  'js/store.js',
  'js/config.js',
  'js/push.js',
  'icons/180.png',
  'icons/192.png',
  'icons/512.png',
  'icons/fairway.svg',
].map((path) => new URL(path, scope).href);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(cacheName)
      .then((cache) => cache.addAll(shell))
      .then(() => self.skipWaiting()),
  );
});
self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys()) {
        if (key.startsWith(prefix) && key !== cacheName) await caches.delete(key);
      }
      await self.clients.claim();
    })(),
  );
});
self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  url.search = '';
  if (request.method !== 'GET' || !shell.includes(url.href)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(cacheName);
      try {
        const live = await fetch(request);
        if (!live.ok) return (await cache.match(url.href)) || live;
        await cache.put(url.href, live.clone()).catch(() => {});
        return live;
      } catch {
        return (await cache.match(url.href)) || Response.error();
      }
    })(),
  );
});
self.addEventListener('push', (event) => {
  let data;
  try {
    data = event.data.json();
  } catch {}
  event.waitUntil(
    self.registration.showNotification(data?.title || 'Tee Times', {
      body: data?.body || 'Check your trackers for updates.',
      icon: new URL('icons/192.png', scope).href,
      tag: data?.tag,
      data: { url: data?.url || './' },
    }),
  );
});
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      let url = scope;
      try {
        const target = new URL(event.notification.data?.url || './', scope);
        if (target.protocol === 'https:' || target.origin === scope.origin) url = target;
      } catch {}
      const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      const existing = windows.find((client) => client.url === url.href);
      return existing ? existing.focus() : self.clients.openWindow(url.href);
    })(),
  );
});
