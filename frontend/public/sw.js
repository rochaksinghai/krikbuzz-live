const CACHE_NAME =
  'krikbuzz-offline-shell-v3';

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


self.addEventListener('push', (event) => {
  event.waitUntil(
    (async () => {
      let payload;

      try {
        payload = event.data?.json();
      } catch {
        return;
      }

      if (
        payload?.type !== 'wicket' ||
        typeof payload.matchId !== 'string' ||
        !/^[A-Za-z0-9_-]{1,50}$/.test(payload.matchId) ||
        !Number.isSafeInteger(payload.seq) ||
        payload.seq < 1 ||
        typeof payload.body !== 'string' ||
        payload.body.length > 300
      ) {
        return;
      }

      await self.registration.showNotification(
        'WICKET! - Krikbuzz Live',

        {
          body: payload.body,

          icon: '/icons/icon-192.png',

          badge: '/icons/icon-192.png',

          tag:
            `wicket-${payload.matchId}-${payload.seq}`,

          data: {
            url: '/',
          },
        }
      );
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  event.waitUntil(
    (async () => {
      const clients = await self.clients.matchAll({
        type: 'window',

        includeUncontrolled: true,
      });

      const existing = clients.find((client) => {
        const url = new URL(client.url);

        return (
          url.origin === self.location.origin &&
          url.pathname === '/'
        );
      });

      if (existing) {
        await existing.focus();

        return;
      }

      await self.clients.openWindow('/');
    })()
  );
});
