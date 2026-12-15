/* ==========================================================
   自然療癒之森 — 離線快取 Service Worker (sw.js)
   Network-first 策略：有網路永遠取最新版，離線時自動回退本機快取
   ========================================================== */

const CACHE_NAME = 'natural-healing-sanctuary-v3';
const CORE_ASSETS = [
  './',
  './index.html',
  './privacy.html',
  './styles.css',
  './data.js',
  './audio.js',
  './ritual.js',
  './google_export.js',
  './native_bridge.js',
  './app.js',
  './manifest.json'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(CORE_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(event.request)
      .then((resp) => {
        if (resp && resp.status === 200) {
          const copy = resp.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return resp;
      })
      .catch(() => caches.match(event.request))
  );
});
