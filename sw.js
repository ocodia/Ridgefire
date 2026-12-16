const root = new URL('./', self.location.href);
const key = 'ridgefire-webgpu-v58-' + root.pathname;
const assets = ['./','./index.html','./style.css?v=58','./game.mjs?v=58','./motion-input.mjs?v=58','./gpu-scene.mjs?v=58','./gpu-scene.wgsl?v=58','./atmosphere.mjs?v=58','./sky.mjs?v=58','./rain.mjs?v=58','./physics.mjs?v=58','./water.mjs?v=58','./terrain.mjs?v=58','./sloshbox/solver.mjs?v=58','./sloshbox/units.mjs?v=58','./sloshbox/burst.mjs?v=58','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png'].map(p => new URL(p,root).href);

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
