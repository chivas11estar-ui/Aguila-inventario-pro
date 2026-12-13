// ============================================================
// Águila Inventario Pro - service-worker.js
// - Red primero para la app, con respaldo en caché.
// - Una carga lenta NO se aborta: se sirve la caché si existe y la descarga
//   termina en segundo plano para actualizar la caché.
// - Solo se guardan respuestas correctas (nunca errores 404/500).
// - Caché primero únicamente para SDK/fuentes/librerías externas.
// ============================================================

const CACHE_NAME = 'aguila-inventario-v13'; // Idempotencia RTDB, candados multipestaña, paridad Datos/Hoy y reconciliación local
const SDK_CACHE = 'aguila-sdk-v1';
const NETWORK_WAIT_MS = 4000;

const APP_SHELL = [
  '/',
  '/index.html',
  '/styles.css',
  '/custom-styles.css',
  '/app.js',
  '/app-loader.js',
  '/firebase-config.js',
  '/auth.js',
  '/inventory-core.js',
  '/inventory-ui.js',
  '/refill-safe.js',
  '/refills-today.js',
  '/analytics-refill-dropdown.js',
  '/security-utils.js',
  '/system.js',
  '/manifest.json'
];

// Recursos externos que casi nunca cambian (se sirven de caché si ya existen)
const CDN_HOSTS = ['www.gstatic.com', 'fonts.gstatic.com', 'cdn.jsdelivr.net'];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      for (const asset of APP_SHELL) {
        try {
          await cache.add(new Request(asset, { cache: 'reload' }));
        } catch (e) {
          console.warn('[SW] No se pudo pre-cachear:', asset);
        }
      }
    })
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(k => k !== CACHE_NAME && k !== SDK_CACHE).map(k => caches.delete(k))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

async function matchCache(request) {
  const exact = await caches.match(request);
  if (exact) return exact;
  // Sin conexión: mejor una versión anterior (otro ?v=) que nada
  return caches.match(request, { ignoreSearch: true });
}

async function offlineFallback(request) {
  const accept = request.headers.get('accept') || '';
  if (request.mode === 'navigate' || accept.includes('text/html')) {
    const shell = (await caches.match('/index.html')) || (await caches.match('/'));
    if (shell) return shell;
  }
  return new Response('', { status: 503, statusText: 'Sin conexión' });
}

function networkFirst(event) {
  const request = event.request;

  const fromNetwork = fetch(request).then(response => {
    // Solo se guardan respuestas correctas del propio sitio
    if (response && response.ok && response.type === 'basic') {
      const copy = response.clone();
      event.waitUntil(
        caches.open(CACHE_NAME).then(c => c.put(request, copy)).catch(() => {})
      );
    }
    return response;
  });

  // La descarga sigue aunque tarde más del límite, para actualizar la caché
  event.waitUntil(fromNetwork.catch(() => {}));

  const limite = new Promise(resolve => setTimeout(() => resolve(null), NETWORK_WAIT_MS));

  return Promise.race([fromNetwork.catch(() => null), limite]).then(async response => {
    if (response) return response;
    const cached = await matchCache(request);
    if (cached) return cached;
    try {
      return await fromNetwork; // no hay caché: se espera a la red
    } catch (e) {
      return offlineFallback(request);
    }
  });
}

async function cacheFirst(request) {
  const cached = await caches.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response && (response.ok || response.type === 'opaque')) {
    const copy = response.clone();
    caches.open(SDK_CACHE).then(c => c.put(request, copy)).catch(() => {});
  }
  return response;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  if (url.origin === self.location.origin) {
    if (url.pathname.startsWith('/.netlify/')) return; // funciones: sin intervenir
    event.respondWith(networkFirst(event));
    return;
  }

  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(cacheFirst(request));
  }
  // Todo lo demás (Realtime Database, Auth, APIs, telemetría) no se intercepta.
});
