// Sube el número de versión cada vez que cambies archivos de la app.
const V = 'archioxxo-v8';
const SHELL = [
  './', 'index.html', 'styles.css', 'app.js', 'firebase-config.js',
  'js/firebase.js', 'js/util.js', 'js/tema.js', 'js/imagenes.js',
  'js/anuncios.js', 'js/telefonos.js', 'js/preinventarios.js', 'js/lider.js',
  'js/bitacora.js', 'js/horario.js', 'js/cortes.js', 'js/sugerencias.js',
  'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => clients.claim())
  );
});
self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  // Solo archivos de la app y el SDK de Firebase; el tráfico de datos/login no se toca.
  if (u.origin !== location.origin && u.hostname !== 'www.gstatic.com') return;
  e.respondWith(
    caches.open(V).then(async c => {
      const hit = await c.match(r, { ignoreSearch: true });
      const net = fetch(r).then(res => { if (res.ok) c.put(r, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    })
  );
});
