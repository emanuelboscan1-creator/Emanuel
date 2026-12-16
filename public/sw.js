/* Service worker de Dojo Kemono: arranque rápido y uso sin conexión.
   - Navegación: red primero (sin caché HTTP), con respaldo en el shell guardado.
   - Archivos con hash y recursos propios: caché primero, actualizando en segundo plano.
   - Peticiones a Supabase u otros dominios: siempre a la red (datos siempre frescos). */
const CACHE = 'dojo-kemono-v10';
const SHELL = ['/', '/index.html', '/manifest.webmanifest', '/icon-192.png', '/logo-dojo.png'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE);
      await cache.addAll(SHELL).catch(() => undefined);
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

// La app puede pedirle al service worker nuevo que tome el control ya mismo.
self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') void self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // La lista de confirmados se pide siempre al servidor: nada de caché.
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      (async () => {
        try {
          // `no-store` evita que el navegador devuelva un index.html viejo.
          const response = await fetch(request, { cache: 'no-store' });
          if (response && response.ok) {
            const cache = await caches.open(CACHE);
            void cache.put('/', response.clone());
          }
          return response;
        } catch {
          const cache = await caches.open(CACHE);
          return (await cache.match('/')) || (await cache.match('/index.html')) || Response.error();
        }
      })(),
    );
    return;
  }

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE);
      const cached = await cache.match(request);
      const network = fetch(request)
        .then((response) => {
          if (response && response.ok) void cache.put(request, response.clone());
          return response;
        })
        .catch(() => null);
      return cached || (await network) || Response.error();
    })(),
  );
});
