const root = new URL('./', self.location.href);
const key = 'ridgefire-webgpu-v61-' + root.pathname;
const assets = ['./','./index.html','./style.css?v=61','./game.mjs?v=61','./camera.mjs?v=61','./motion-input.mjs?v=61','./gpu-scene.mjs?v=61','./gpu-scene.wgsl?v=61','./atmosphere.mjs?v=61','./sky.mjs?v=61','./rain.mjs?v=61','./physics.mjs?v=61','./water.mjs?v=61','./terrain.mjs?v=61','./sloshbox/solver.mjs?v=61','./sloshbox/units.mjs?v=61','./sloshbox/burst.mjs?v=61','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'].map(p => new URL(p,root).href);

self.addEventListener('install', e => e.waitUntil((async () => {
  const cache = await caches.open(key);
  await cache.addAll(assets.map(url => new Request(url, {cache:'reload'})));
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  const keys = await caches.keys();
  await Promise.all(keys.filter(k => /^ridgefire-(?:waterline|webgpu)-v\d+-/.test(k) && k.replace(/^ridgefire-(?:waterline|webgpu)-v\d+-/, '') === root.pathname && k !== key).map(k => caches.delete(k)));
  await self.clients.claim();
})()));

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(root.href)) return;
  const navigation = e.request.mode === 'navigate';
  if (!navigation && !assets.includes(e.request.url)) return;
  e.respondWith((async () => {
    try {
      // Fetch current files on a load. The installed files are only an offline fallback.
      return await fetch(e.request, {cache:'no-cache'});
    } catch (error) {
      const cache = await caches.open(key);
      const offline = await cache.match(navigation ? root.href : e.request);
      if (offline) return offline;
      throw error;
    }
  })());
});
