/* Fieldrop (ex-Centre Pro) — fonctionnement hors ligne et mises à jour.
   La page (index.html) est demandée au réseau en premier : une nouvelle version arrive dès qu'il y a du réseau.
   Quand une nouvelle version s'installe, la page ouverte se recharge seule (ou affiche « Recharger » si une saisie est en cours).
   Les autres fichiers portent le numéro de version (?v=…) : ils sont gardés en cache et remplacés à chaque version. */
const VERSION = '1.7.0';
const CACHE = 'fieldrop-' + VERSION;
const v = f => f + '?v=' + VERSION;
const FICHIERS = ['./', 'manifest.webmanifest', 'icone-192.png', 'icone-512.png',
  v('core.js'), v('config.js'), v('modele.js'), v('inventaire.js'), v('lots.js'), v('app.js'), v('lib/jszip.js'), v('lib/pdf-lib.js'), v('lib/pdf.js'), v('lib/pdf.worker.js'), v('lib/firebase-sync.js'), v('lib/leaflet.js'), v('lib/leaflet.css')];

self.addEventListener('install', e => e.waitUntil((async () => {
  const c = await caches.open(CACHE);
  // cache: 'reload' : on ignore le cache du navigateur pour ne jamais mettre en réserve une ancienne version
  // la page est demandée avec ?_=heure pour ne pas mettre en cache une ancienne version encore servie par le CDN
  await Promise.all(FICHIERS.map(async f => { const r = await fetch(new Request(f === './' ? './?_=' + Date.now() : f, { cache: 'reload' })); if (r.ok) await c.put(f, r); }));
  await self.skipWaiting();
})()));

self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

// La page demande la version du service worker pour savoir si elle est à jour
self.addEventListener('message', e => { if (e.data === 'version' && e.source) e.source.postMessage({ type: 'version', version: VERSION }); });

const delai = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('délai')), ms))]);

self.addEventListener('fetch', e => {
  const req = e.request; const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== location.origin) return; // Firebase et le reste : pas touchés
  const page = req.mode === 'navigate' || url.pathname.endsWith('/') || url.pathname.endsWith('/index.html');
  if (page) {
    e.respondWith((async () => {
      try {
        // ?_=heure : contourne aussi le cache du CDN de GitHub Pages (10 min), sinon une nouvelle version peut mettre ce temps à arriver
        const r = await delai(fetch(new Request(req.url.split('?')[0] + '?_=' + Date.now(), { cache: 'no-store' })), 4000);
        if (r.ok) { const c = await caches.open(CACHE); c.put('./', r.clone()); return r; }
        // 404 ou erreur serveur (ex. ancienne adresse fermée) : on garde la version en cache pour ne pas perdre l'accès aux données
        return (await caches.match('./')) || r;
      } catch (err) { return (await caches.match('./')) || (await caches.match('index.html')) || Response.error(); }
    })());
    return;
  }
  e.respondWith((async () => {
    const hit = await caches.match(req);
    if (hit) return hit;
    const r = await fetch(req);
    if (r.ok && url.search.includes('v=')) { const c = await caches.open(CACHE); c.put(req, r.clone()); }
    return r;
  })());
});
