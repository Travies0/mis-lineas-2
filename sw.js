// Guarda la app en el teléfono para que abra aunque no haya conexión.
// Al publicar una versión nueva, cambia VERSION para que los teléfonos la descarguen.
const VERSION = 'mis-lineas-2-v13';
const SHELL = [
  './',
  'index.html',
  'laboratorio-voces.html',
  'manifest.webmanifest',
  'css/styles.css',
  'js/app.js',
  'js/util.js',
  'js/db.js',
  'js/parser.js',
  'js/matcher.js',
  'js/voices.js',
  'js/audio.js',
  'js/supertonic.js',
  'js/vendor/supertonic-helper.js',
  'js/sessions.js',
  'js/importer.js',
  'js/share.js',
  'js/vendor/pako.min.js',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/maskable-512.png',
  'icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('mis-lineas-2-') && k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const sameOrigin = url.origin === self.location.origin;
  const library = url.hostname === 'cdnjs.cloudflare.com';
  if (!sameOrigin && !library) return;
  if (sameOrigin && !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  // Primero la red (para recibir mejoras); si no hay conexión, lo guardado.
  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((hit) => hit || (req.mode === 'navigate' ? caches.match('index.html') : undefined))));
});
