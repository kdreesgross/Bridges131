// Offline support: keeps the app files on the phone so it opens without signal.
// Updates you upload show up the second time the app is opened.
var VERSION = 'bridges131-v1';
var FILES = [
  './', './index.html', './styles.css', './plan.js', './app.js', './manifest.webmanifest',
  './vendor/react.production.min.js', './vendor/react-dom.production.min.js', './vendor/htm.umd.js',
  './icons/icon-192.png', './icons/icon-512.png', './icons/apple-touch-icon.png'
];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(VERSION).then(function (c) { return c.addAll(FILES); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== VERSION; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  if (e.request.method !== 'GET') return;
  var url = new URL(e.request.url);
  var isFont = url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
  if (url.origin !== location.origin && !isFont) return;
  // Show the saved copy right away, and fetch a fresh one in the background
  // so the next launch has any update you uploaded.
  var key = url.origin === location.origin ? new Request(url.origin + url.pathname) : e.request;
  e.respondWith(caches.open(VERSION).then(function (cache) {
    return cache.match(key).then(function (hit) {
      var fresh = fetch(e.request).then(function (res) {
        if (res && (res.ok || res.type === 'opaque')) cache.put(key, res.clone());
        return res;
      }).catch(function () { return hit; });
      if (hit) { e.waitUntil(fresh); return hit; }
      return fresh;
    });
  }));
});
