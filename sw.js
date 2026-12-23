// Cache aplikasi agar tetap bisa dibuka tanpa sinyal, dan cache tile peta yang pernah dilihat.
const APP = 'impactgeo-app-v3-3', TILES = 'impactgeo-tiles-v1', MAX_TILES = 4000
const FILES = ['./', './index.html', './css/app.css', './js/store.js', './js/geo.js', './js/exif.js', './js/map.js', './js/export.js', './js/stamp.js', './js/pdfmap.js', './js/layers.js', './js/survey.js', './js/app.js',
  './lib/proj4.js', './lib/fflate.js', './lib/pdf-lib.min.js', './lib/pdfjs/pdf.min.mjs', './lib/pdfjs/pdf.worker.min.mjs',
  './img/logo.png', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png']
const TILE_HOSTS = ['tile.openstreetmap.org', 'tile.openstreetmap.fr', 'server.arcgisonline.com']
self.addEventListener('install', e => { e.waitUntil(caches.open(APP).then(c => c.addAll(FILES))); self.skipWaiting() })
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n !== APP && n !== TILES).map(n => caches.delete(n)))))
  self.clients.claim()
})
async function trim () { const c = await caches.open(TILES), keys = await c.keys(); for (let i = 0; i < keys.length - MAX_TILES; i++) await c.delete(keys[i]) }
self.addEventListener('fetch', e => {
  const req = e.request; if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (TILE_HOSTS.some(h => url.hostname.endsWith(h))) {
    // tile: cache dulu, jaringan sebagai cadangan
    e.respondWith(caches.open(TILES).then(async c => {
      const hit = await c.match(req); if (hit && !(req.mode === 'cors' && hit.type === 'opaque')) return hit
      const r = await fetch(req); if (r.ok || r.type === 'opaque') { c.put(req, r.clone()); if (Math.random() < 0.02) trim() }
      return r
    }))
    return
  }
  if (url.origin !== location.origin) return
  // file aplikasi: jaringan dulu agar pembaruan cepat masuk, cache saat offline
  e.respondWith(fetch(req).then(r => { if (r.ok) { const cp = r.clone(); caches.open(APP).then(c => c.put(req, cp)) } return r })
    .catch(() => caches.match(req).then(r => r || caches.match('./index.html'))))
})
