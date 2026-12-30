// VERSION est remplacé à chaque mise en ligne : l'application se met donc à jour toute seule.
const C = 'basecamp-VERSION', F = ['./', 'cloud.js', 'supabase.js', 'manifest.webmanifest', 'fonts/manrope.woff2', 'fonts/sora.woff2', 'icons/192.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(C).then(c => c.addAll(F.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('basecamp-') && x !== C).map(x => caches.delete(x)))).then(() => self.clients.claim())));
// Réseau d'abord, copie locale si le réseau est absent ou trop lent. Supabase n'est jamais mis en cache.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const k = e.request.mode === 'navigate' ? './' : e.request;
  e.respondWith((async () => {
    const c = await caches.open(C), net = fetch(u.href, { cache: 'no-cache' }).then(r => { if (r.ok) c.put(k, r.clone()); return r; });
    net.catch(() => {});
    const slow = new Promise(r => setTimeout(r, 4000)).then(() => c.match(k)).then(r => r || net);
    try { return await Promise.race([net, slow]); } catch { return (await c.match(k)) || Response.error(); }
  })());
});
