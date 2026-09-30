/**
 * service-worker.js
 * Auditoría: Reparación crítica del modo Offline (A3).
 * - Permite cachear firebase-config.js y el SDK de gstatic.
 * - Resuelve el problema de cache.addAll() que cancelaba la instalación si faltaba un archivo.
 */

const CACHE_NAME = 'aguila-inventario-v2';
const APP_SHELL = [
  '/',
  '/index.html',
  '/styles.css',
  '/app.js',
  '/app-loader.js',
  '/firebase-config.js',
  '/manifest.json'
];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(async cache => {
      // Instalación tolerante a fallos (no usa addAll todo-o-nada)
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

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);

  // Excluir peticiones de datos dinámicos a Firebase RTDB, Auth y APIs externas
  if (
    url.hostname.includes('firebaseio.com') || 
    url.hostname.includes('googleapis.com') ||
    url.hostname.includes('sslip.io')
  ) {
    return; 
  }

  event.respondWith(
    caches.match(event.request).then(cachedResponse => {
      if (cachedResponse) return cachedResponse;

      return fetch(event.request).then(networkResponse => {
        // Cachear dinámicamente archivos locales y el SDK de Firebase (gstatic)
        if (event.request.method === 'GET' && 
           (url.origin === location.origin || url.hostname.includes('gstatic.com'))) {
          const responseClone = networkResponse.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(event.request, responseClone));
        }
        return networkResponse;
      }).catch(() => {
        // Fallback genérico offline si se navega a HTML
        if (event.request.headers.get('accept').includes('text/html')) {
          return caches.match('/index.html');
        }
      });
    })
  );
});
