/* Service Worker — Smart Expense Tracker */

const CACHE_NAME = 'expense-tracker-v1';

const APP_SHELL = [
  '/expense-tracker/',
  '/expense-tracker/index.html',
  '/expense-tracker/style.css',
  '/expense-tracker/app.js',
  '/expense-tracker/manifest.json',
  '/expense-tracker/icons/icon-192.png',
  '/expense-tracker/icons/icon-512.png',
];

// Pre-cache app shell on install
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL))
  );
  self.skipWaiting();
});

// Clean old caches on activate
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== CACHE_NAME)
          .map((k) => caches.delete(k))
      )
    )
  );
  self.clients.claim();
});

// Fetch strategy: cache-first for app shell, network-first for external
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);

  // For same-origin requests (our app files): cache-first
  if (url.origin === self.location.origin) {
    e.respondWith(
      caches.match(e.request).then((cached) => {
        if (cached) return cached;
        return fetch(e.request).then((response) => {
          // Cache new same-origin resources dynamically
          if (response.ok) {
            const clone = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(e.request, clone));
          }
          return response;
        });
      }).catch(() => {
        // Offline fallback for navigation requests
        if (e.request.mode === 'navigate') {
          return caches.match('/expense-tracker/index.html');
        }
      })
    );
    return;
  }

  // For external requests (fonts, Tailwind CDN): network-first with cache fallback
  e.respondWith(
    fetch(e.request)
      .then((response) => {
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(e.request, clone));
        }
        return response;
      })
      .catch(() => caches.match(e.request))
  );
});
