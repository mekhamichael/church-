const CACHE_PREFIX = 'sunday-school-shell-';
const CACHE_NAME = `${CACHE_PREFIX}v1`;
const SHELL = ['/', '/manifest.webmanifest', '/pwa-icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys().then((keys) => Promise.all(keys
    .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
    .map((key) => caches.delete(key)))));
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then((response) => {
      if (!response.ok) return response;
      return caches.open(CACHE_NAME).then((cache) => cache.put('/', response.clone())).then(() => response);
    }).catch(async () => (await caches.match('/')) || Response.error()));
    return;
  }

  event.respondWith(fetch(request).then((response) => {
    if (!response.ok) return response;
    return caches.open(CACHE_NAME).then((cache) => cache.put(request, response.clone())).then(() => response);
  }).catch(async () => (await caches.match(request)) || Response.error()));
});
