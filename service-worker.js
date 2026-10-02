// ============================================================
// Águila Inventario Pro - service-worker.js
// ESTRATEGIA OPTIMIZADA: Network-First para App, Cache-First para SDKs
// ============================================================

const CACHE_NAME = 'aguila-inventario-v3.1-timeout'; // Subimos la versión para forzar actualización
const TIMEOUT_MS = 3000;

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
  '/security-utils.js',
  '/system.js',
  '/manifest.json'
];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      // Instalación tolerante a fallos (mantenida de tu código original)
      for (let asset of APP_SHELL) {
        try {
          await cache.add(asset);
        } catch (e) {
          console.warn(`[SW] No se pudo pre-cachear: ${asset}`);
        }
      }
    })
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))
    ))
  );
  self.clients.claim();
});

// Helper de timeout interno
function fetchWithTimeout(request, ms) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('SW Fetch timeout')), ms);
    fetch(request).then(response => {
      clearTimeout(timer);
      resolve(response);
    }).catch(reject);
  });
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // 1. Excluir peticiones de datos dinámicos a Firebase RTDB, Auth y APIs externas
  if (
    url.hostname.includes('firebaseio.com') || 
    url.hostname.includes('identitytoolkit') ||
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('sslip.io')
  ) {
    return; 
  }

  // 2. Cache-First EXCLUSIVO para SDKs (gstatic) porque nunca cambian
  if (url.hostname.includes('gstatic.com')) {
    event.respondWith(
      caches.match(event.request).then(cachedResponse => {
        if (cachedResponse) return cachedResponse;
        return fetch(event.request).then(networkResponse => {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseClone));
          return networkResponse;
        }).catch(err => {
           throw err;
        });
      })
    );
    return;
  }

  // 3. Network-First (Red Primero) para los archivos locales de tu App
  if (event.request.method === 'GET' && url.origin === location.origin) {
    event.respondWith(
      fetchWithTimeout(event.request, TIMEOUT_MS)
        .then(networkResponse => {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseClone));
          return networkResponse;
        })
        .catch(() => {
          // Si falla la red o se tarda más de 3 segundos, usa la caché
          return caches.match(event.request).then(cachedResponse => {
             if (cachedResponse) return cachedResponse;
             // Fallback genérico a index.html si es navegación
             if (event.request.headers.get('accept').includes('text/html')) {
               return caches.match('/index.html');
             }
          });
        })
    );
    return;
  }
});
