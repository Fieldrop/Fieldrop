/* Centre Pro — mise en cache pour marcher sans réseau */
const CACHE = 'centre-pro-1.1.1';
const FICHIERS = ['./', 'index.html', 'core.js', 'config.js', 'lib/firebase-sync.js', 'modele.js', 'manifest.webmanifest', 'icone-192.png', 'icone-512.png',
  'lib/jszip.js', 'lib/pdf-lib.js', 'lib/pdf.js', 'lib/pdf.worker.js'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FICHIERS)).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
