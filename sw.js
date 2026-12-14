const root = new URL('./', self.location.href);
const key = 'ridgefire-webgpu-v1-' + root.pathname;
const assets = ['./','./index.html','./style.css','./game.mjs','./gpu-scene.mjs','./gpu-scene.wgsl','./atmosphere.mjs','./sky.mjs','./rain.mjs','./physics.mjs','./water.mjs','./sloshbox/solver.mjs','./sloshbox/units.mjs','./sloshbox/burst.mjs','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'].map(p => new URL(p,root).href);
self.addEventListener('install', e => e.waitUntil(caches.open(key).then(cache => cache.addAll(assets))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('ridgefire-waterline-') && k.endsWith('-' + root.pathname) && k !== key).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(root.href)) return;
  if (e.request.mode === 'navigate') {
    e.respondWith(fetch(e.request).catch(() => caches.open(key).then(cache => cache.match(root.href))));
  } else if (assets.includes(e.request.url)) {
    e.respondWith(caches.open(key).then(cache => cache.match(e.request).then(found => found || fetch(e.request))));
  }
});
