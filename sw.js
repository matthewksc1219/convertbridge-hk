/* 萬轉通 ConvertBridge HK — Service Worker（app shell 預快取，引擎按需快取；唔係 100% 離線） */
const VERSION = 'cb-v1.0.0';
const ENGINE_CACHE = 'cb-engines-v1';
const SHELL = [
  './', './index.html', './styles.css', './pure.js', './i18n.js',
  './converters.js', './app.js', './manifest.webmanifest', './icon.svg',
  './icons/icon-192.png', './icons/icon-512.png'
];
self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(VERSION).then(cache => Promise.allSettled(
      SHELL.map(u => cache.add(u))))
  );
});
self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(
      keys.filter(k => k !== VERSION && k !== ENGINE_CACHE).map(k => caches.delete(k))
    )).then(() => self.clients.claim())
  );
});
self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});
self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  const isEngine = url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'tessdata.projectnaptha.com';
  const isVendor = url.origin === self.location.origin && url.pathname.includes('/vendor/');
  if (isEngine || isVendor) {
    // 引擎：cache-first（下載一次之後離線可用）
    event.respondWith(
      caches.open(ENGINE_CACHE).then(cache => cache.match(req).then(hit => hit || fetch(req).then(resp => {
        if (resp.ok) {
          const copy = resp.clone();
          cache.put(req, copy);
        }
        return resp;
      })))
    );
    return;
  }
  if (url.origin !== self.location.origin) return;
  // app shell：network-first，離線用快取
  event.respondWith(
    fetch(req).then(resp => {
      if (resp.ok) {
        const copy = resp.clone();
        caches.open(VERSION).then(cache => cache.put(req, copy));
      }
      return resp;
    }).catch(() => caches.match(req).then(hit => hit || caches.match('./index.html')))
  );
});
