const CACHE_NAME =
  'krikbuzz-offline-shell-v1';

const OFFLINE_ASSETS = [
  '/offline.html',
  '/offline-scorecard.js',
  '/offline-scorecard.css',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(
        CACHE_NAME
      );

      await cache.addAll(OFFLINE_ASSETS);

      await self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();

      await Promise.all(
        names
          .filter(
            (name) =>
              name.startsWith(
                'krikbuzz-offline-shell-'
              ) &&
              name !== CACHE_NAME
          )
          .map((name) => caches.delete(name))
      );

      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);

  if (
    request.method !== 'GET' ||
    url.origin !== self.location.origin
  ) {
    return;
  }

  // Never cache tokens, user data, chat,
  // predictions or API responses.
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname === '/ws'
  ) {
    return;
  }

  if (
    request.mode === 'navigate' &&
    (
      url.pathname === '/' ||
      url.pathname === '/offline.html'
    )
  ) {
    event.respondWith(
      (async () => {
        try {
          const response = await fetch(request);

          if (response.status < 500) {
            return response;
          }
        } catch {
          // Network unavailable.
        }

        const cache = await caches.open(
          CACHE_NAME
        );

        return (
          await cache.match('/offline.html')
        ) || Response.error();
      })()
    );

    return;
  }

  if (OFFLINE_ASSETS.includes(url.pathname)) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(
          CACHE_NAME
        );

        return (
          await cache.match(url.pathname)
        ) || fetch(request);
      })()
    );
  }
});
