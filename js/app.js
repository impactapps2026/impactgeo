// ImpactGeo Studio 3.4 — peta dulu: GPS, tracking (juga saat layar mati), titik, foto geotag ber-EXIF,
// peta PDF/GeoPDF dengan ikat manual, proyek, ekspor GIS, cadangan.
'use strict'

// ================= Utilitas =================
const $ = id => document.getElementById(id)
const esc = s => String(s ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]))
let toastT
function toast (m, ms = 2800) { clearTimeout(toastT); const t = $('toast'); t.textContent = m; t.hidden = false; toastT = setTimeout(() => { t.hidden = true }, ms) }
function sheet (title, body, opts = {}) {
  const d = $('sheet'); d.className = opts.cls || ''
  d.innerHTML = '<div class=shead><h3>' + title + '</h3><button data-act="closeSheet" aria-label="Tutup">✕</button></div>' + body
  if (!d.open) d.showModal(); d.scrollTop = 0
  d.onclose = opts.onClose || null
}
function closeSheet () { if ($('sheet').open) $('sheet').close() }
function ask (title, text, okLabel, danger = false) {
  return new Promise(res => {
    sheet(title, '<p>' + text + '</p><button class="wide ' + (danger ? 'danger' : 'primary') + '" id=askOk>' + okLabel + '</button><button class=wide id=askNo>Batal</button>', { onClose: () => res(false) })
    $('askOk').onclick = () => { $('sheet').onclose = null; closeSheet(); res(true) }
    $('askNo').onclick = () => closeSheet()
  })
}
Object.assign(window, { $, toast, sheet, closeSheet })
const pad = n => String(n).padStart(2, '0')
const nowLabel = t => { const d = new Date(t); return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) }
const loadScript = src => new Promise((ok, no) => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = () => no(new Error('Gagal memuat ' + src)); document.head.append(s) })
let pdfLibP = null
const needPdfLib = () => window.PDFLib ? Promise.resolve() : (pdfLibP ||= loadScript('lib/pdf-lib.min.js'))

// ================= Status =================
const S = {
  set: Object.assign({ staff: '', coordFmt: 'dd', accLimit: 50, minDist: 3, big: false, stampOn: true, toGallery: true, camRatio: '4:3', autoBackup: true, autoPhotos: false, blockMock: true }, Prefs.get('set3', {})),
  projects: [], proj: null, tracks: [], photos: [], marks: [], docs: [],
  fix: null, gpsErr: null, compass: null, course: null,
  rec: null, tab: 'map', follow: true, measuring: false, mpts: [], tie: null, placing: null, nav: null,
  pdfLayer: null, baseBeforePdf: null, panelOpen: false
}
const cats = Prefs.get('cats', null) || { cats: ['Durian', 'Jengkol', 'Mangga', 'Manggis', 'Kemiri', 'Pala', 'Petai', 'Meranti'], codes: ['DRN', 'JKL', 'MNG', 'MGS', 'KMR', 'PLA', 'PTE', 'MRN'], active: 0 }
cats.enabled = cats.enabled || cats.cats.map(() => true)
const saveCats = () => Prefs.set('cats', cats)
const saveSet = () => { Prefs.set('set3', S.set); document.body.classList.toggle('big', !!S.set.big) }
const ctx = () => ({ project: S.proj ? S.proj.name : '', block: S.proj ? S.proj.block : '', staff: S.set.staff, fields: S.proj ? Survey.photoFieldsOf() : [], markFields: S.proj ? Survey.markFieldsOf() : [] })
// ID foto (DRN-0001…) dihitung sekali lalu disimpan; dihitung ulang hanya saat daftar foto berubah
let codeCache = null, codeVer = 0
function photoCodes () {
  const c = codeCache
  if (c && c.arr === S.photos && c.len === S.photos.length && c.ver === codeVer) return c.m
  const m = new Map(), cnt = {}
  for (const q of S.photos) { cnt[q.i] = (cnt[q.i] || 0) + 1; m.set(q, cats.codes[q.i] + '-' + String(cnt[q.i]).padStart(4, '0')) }
  codeCache = { m, arr: S.photos, len: S.photos.length, ver: codeVer }
  return m
}
function codeOf (p) { if (p.code) return p.code; const c = photoCodes().get(p); if (c) return c; const g = S.photos.filter(q => q.i === p.i); return cats.codes[p.i] + '-' + String(g.indexOf(p) + 1).padStart(4, '0') }
// ID foto tetap: nomor berikutnya = nomor terbesar jenis itu + 1, jadi ID tidak bergeser saat ada foto dihapus atau dipindah jenis
const codeNum = c => +(String(c).match(/(\d+)$/) || [0, 0])[1]
const nextCode = i => cats.codes[i] + '-' + String(Math.max(0, ...S.photos.filter(q => codeOf(q).startsWith(cats.codes[i] + '-')).map(q => codeNum(codeOf(q)))) + 1).padStart(4, '0')
const trackLen = t => t.distance || 0
const activeMs = t => (t.activeMs || 0) + (t.state === 1 ? Date.now() - t.resumedAt : 0)
const trackMeta = t => { const { points, ...m } = t; return m }
function fmtCoord (lat, lon, f = S.set.coordFmt) {
  if (lat == null) return '—'
  if (f === 'utm') return Geo.utm(lat, lon).text.replace('UTM ', '')
  if (f === 'dms') return Geo.dms(lat, true) + ' ' + Geo.dms(lon, false)
  return lat.toFixed(6) + ', ' + lon.toFixed(6)
}

// ================= Data proyek =================
async function loadProjects () {
  S.projects = await DB.all('projects')
  if (!S.projects.length) { const id = await DB.put('projects', { name: 'Survei lapangan', block: '', created: Date.now(), fields: [] }); S.projects = await DB.all('projects'); Prefs.set('proj', id) }
  const want = Prefs.get('proj', S.projects[0].id)
  await openProject(S.projects.find(p => p.id === want) || S.projects[0])
}
async function openProject (p) {
  S.proj = p; Prefs.set('proj', p.id)
  for (const ph of S.photos) ph.url && URL.revokeObjectURL(ph.url)
  const [tracks, photos, marks] = await Promise.all([DB.by('tracks', 'projectId', p.id), DB.by('photos', 'projectId', p.id), DB.by('marks', 'projectId', p.id)])
  for (const t of tracks) t.points = (await DB.by('points', 'trackId', t.id)).sort((a, b) => a.t - b.t)
  S.tracks = tracks.sort((a, b) => a.started - b.started)
  S.photos = photos.sort((a, b) => a.n - b.n)
  { const legacy = S.photos.filter(q => !q.code); if (legacy.length) { codeCache = null; const m = photoCodes(); for (const q of legacy) { q.code = m.get(q); saveRec(q).catch(() => {}) } } }
  S.marks = marks.sort((a, b) => a.epoch - b.epoch)
  await Survey.loadProject(p)
  const live = S.tracks.find(t => t.state === 1 || t.state === 2)
  if (live && live.state === 1 && !S.rec) { // aplikasi sempat tertutup saat merekam
    const last = live.points.at(-1); live.activeMs += Math.max(0, (last ? last.t : live.resumedAt) - live.resumedAt); live.state = 2
    await DB.put('tracks', trackMeta(live)); setTimeout(() => toast('Rekaman "' + live.name + '" dijeda karena aplikasi sempat ditutup. Tekan Rekam untuk melanjutkan.', 6000), 900)
  }
  S.rec = live || null
  refreshAll()
  fixOldPhotos()
}
// foto dari versi 2.0: buat thumbnail yang belum ada
async function fixOldPhotos () {
  for (const p of S.photos.filter(p => !p.thumb && p.blob)) {
    try { const bmp = await createImageBitmap(p.blob), c = document.createElement('canvas'), s = 320 / Math.max(bmp.width, bmp.height); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height); p.thumb = c.toDataURL('image/jpeg', 0.7); p.extra = p.extra || {}; p.note = p.note || ''; const { url, ...rec } = p; await DB.put('photos', rec) } catch (e) { console.warn(e) }
  }
  renderData()
}
function refreshAll () { $('mapTitle').textContent = S.proj.name + (S.proj.block ? ' · ' + S.proj.block : ''); renderRec(); renderPanel(); renderData(); renderCats(); map && map.render() }

// ================= Navigasi =================
let page = 'start', prevPage = 'dash'
const PAGES = ['start', 'dash', 'mapview', 'camera', 'recap', 'library']
function go (k) {
  if ($('sheet').open) closeSheet()
  if (k !== page) prevPage = page
  page = k
  for (const n of PAGES) $(n).hidden = n !== k
  $('app').classList.toggle('first', k === 'start'); $('app').classList.toggle('cam', k === 'camera')
  document.querySelectorAll('#dock [data-go]').forEach(b => b.classList.toggle('active', b.dataset.go === k))
  if (k === 'camera') startCamera(); else stopCamera()
  if (k === 'mapview') setTimeout(() => { map.resize(); layoutMap() }, 0)
  if (k === 'library') renderDocs()
  if (k === 'dash' || k === 'recap') renderData()
  if (k === 'mapview' && map && S.follow && S.fix && map.zoom < 14 && !(S.pdfLayer && !S.pdfLayer.geo)) map.setView(S.fix.lat, S.fix.lon, 17) // GPS terkunci saat di halaman lain
  if (k === 'camera') { renderCats(); setTimeout(layoutCam, 0); refreshLiveSnap() } else { S.linkMark = null; if (S.revisit) S.revisit.capture = false }
  Survey.camBanner()
  const el = $(k); if (el && k !== 'mapview') el.scrollTop = 0
}
const showTab = k => go({ map: 'mapview', maps: 'library', data: 'recap' }[k] || k)
document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) return go(g.dataset.go)
  const a = e.target.closest('[data-act]'); if (a && A[a.dataset.act]) { A[a.dataset.act](a, e); return }
  const x = e.target.closest('[data-ex]'); if (x && !x.closest('#sheet')) return doExport(x.dataset.ex)
  const f = e.target.closest('[data-filter]'); if (f) { docFilter = f.dataset.filter; document.querySelectorAll('[data-filter]').forEach(b => b.classList.toggle('chosen', b === f)); renderDocs() }
})
$('start').addEventListener('click', e => { if (!e.target.closest('button')) go('dash') })
function onBack () {
  if ($('sheet').open) return closeSheet()
  if (S.tie) return endTie(false)
  if (S.placing) return endPlacing(false)
  if (S.measuring) return toggleMeasure()
  if (S.polyRec) return A.polyCancel()
  if (page === 'camera') return go(prevPage === 'camera' || prevPage === 'start' ? 'mapview' : prevPage)
  if (page !== 'dash') return go('dash')
  const AP = Exporter.Native.plugin('App'); if (AP) AP.minimizeApp ? AP.minimizeApp() : AP.exitApp()
}
{ const AP = Exporter.Native.plugin('App'); if (AP) AP.addListener('backButton', onBack) }

// ================= GPS =================
let watchId = null
function startGPS () {
  if (!navigator.geolocation) { S.gpsErr = 'Perangkat tidak mendukung GPS'; return renderPanel() }
  if (watchId != null) navigator.geolocation.clearWatch(watchId)
  // posisi perkiraan (jaringan) hanya untuk menampilkan peta inset sambil menunggu GPS; tidak pernah dipakai sebagai koordinat foto
  if (!S.fix) navigator.geolocation.getCurrentPosition(p => { S.near = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }; if (page === 'camera') { refreshLiveSnap(); drawCamOver() } }, () => {}, { enableHighAccuracy: false, maximumAge: 300000, timeout: 20000 })
  watchId = navigator.geolocation.watchPosition(p => {
    const c = p.coords
    onFix({ lat: c.latitude, lon: c.longitude, acc: c.accuracy, alt: c.altitude, t: p.timestamp || Date.now(), speed: c.speed, heading: c.heading }, 'web')
  }, err => {
    S.gpsErr = err.code === 1 ? 'Izin lokasi ditolak. Buka Pengaturan HP › Aplikasi › ImpactGeo › Izin › Lokasi › "Izinkan" dan aktifkan "Lokasi akurat".' : err.code === 2 ? 'Lokasi HP mati atau tidak ada sinyal. Nyalakan GPS dan cari area terbuka.' : null
    renderPanel()
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 })
}
function onFix (f, src) {
  const prev = S.fix
  if (f.heading != null && isNaN(f.heading)) f.heading = null
  if (f.speed == null && prev) { const dt = (f.t - prev.t) / 1000; if (dt > 0) f.speed = Geo.dist(prev, f) / dt }
  if (prev && Geo.dist(prev, f) > 3 && (f.speed || 0) > 0.6) S.course = f.heading != null ? f.heading : Geo.bearing(prev, f)
  S.fix = f; S.gpsErr = null
  Survey.onFix(f, prev)
  if (S.rec && S.rec.state === 1 && (src === 'bg' || !bgWatcher)) recordPoint(f)
  if (S.follow && map && page === 'mapview' && !S.tie && !S.placing && !(S.pdfLayer && !S.pdfLayer.geo)) map.setView(f.lat, f.lon, map.zoom < 14 ? 17 : null); else map && map.render()
  renderPanel(); headUpTick()
  Prefs.set('lastFix', { lat: f.lat, lon: f.lon })
}
function gpsQ () {
  const f = S.fix
  if (S.gpsErr) return { cls: 'bad', t: S.gpsErr.startsWith('Izin') ? 'GPS: izin ditolak' : 'GPS: tidak aktif' }
  if (!f) return { cls: 'fair', t: 'GPS: mencari sinyal…' }
  const age = (Date.now() - f.t) / 1000
  if (age > 30) return { cls: 'bad', t: 'GPS: sinyal hilang ' + Math.round(age) + ' dtk' }
  if (f.acc > 500) return { cls: 'bad', t: 'GPS ±' + Math.round(f.acc) + ' m · aktifkan "Lokasi akurat"' }
  return { cls: f.acc <= 10 ? 'good' : f.acc <= 30 ? 'fair' : 'bad', t: 'GPS ±' + Math.round(f.acc) + ' m' }
}
setInterval(() => { renderPanel(); if (S.rec) renderRec() }, 1000)
// kompas perangkat
// Arah kamera belakang (azimut foto) dihitung dari kemiringan HP penuh, bukan hanya putaran mendatar:
// saat HP tegak untuk memotret, arah "atas layar" tidak sama dengan arah lensa.
function camHeadingFrom (e) {
  if (!(e.absolute || e.type === 'deviceorientationabsolute') || e.alpha == null || e.beta == null || e.gamma == null) return null
  const r = Math.PI / 180, ca = Math.cos(e.alpha * r), sa = Math.sin(e.alpha * r), cb = Math.cos(e.beta * r), sb = Math.sin(e.beta * r), cg = Math.cos(e.gamma * r), sg = Math.sin(e.gamma * r)
  const vx = -ca * sg - sa * sb * cg, vy = -sa * sg + ca * sb * cg // arah lensa di bidang datar (x timur, y utara)
  if (Math.hypot(vx, vy) < 0.45) return null // HP hampir mendatar: lensa menghadap tanah
  return (Math.atan2(vx, vy) * 180 / Math.PI + 360) % 360
}
const camHeading = () => S.camHead ?? heading()
// Posisi HP saat memotret (tampilan aplikasi tetap tegak): 0 = tegak, 90 = miring ke kiri, -90 = miring ke kanan
let devRot = 0
window.addEventListener('devicemotion', e => {
  const g = e.accelerationIncludingGravity; if (!g || g.x == null || g.y == null) return
  let r = devRot
  if (Math.abs(g.x) > 6.5 && Math.abs(g.x) > Math.abs(g.y) + 2) r = g.x > 0 ? 90 : -90
  else if (g.y > 6.5 && g.y > Math.abs(g.x) + 2) r = 0
  if (r !== devRot) { devRot = r; if (page === 'camera') drawCamOver() }
})
let camT = 0
function onOrient (e) {
  S.camHead = camHeadingFrom(e)
  if (page === 'camera' && performance.now() - camT > 100) { camT = performance.now(); if (Stamp.pref.compass || Stamp.pref.azimut || Stamp.pref.inset) drawCamOver() }
  let h = e.webkitCompassHeading != null ? e.webkitCompassHeading : (e.absolute && e.alpha != null ? 360 - e.alpha : null)
  if (h == null) return
  const nh = (h + ((screen.orientation && screen.orientation.angle) || 0) + 360) % 360
  const prev = S.compass; S.compass = nh
  // sensor kompas mengirim puluhan data per detik: gambar ulang hanya bila arah berubah ≥1,5° dan maks ~20×/detik
  const now = performance.now()
  if (prev != null && Math.abs(((nh - prev + 540) % 360) - 180) < 1.5) { S.compass = prev; return }
  if (now - orientT < 50) return
  orientT = now
  headUpTick()
  map && page === 'mapview' && map.render()
}
let orientT = 0
if ('ondeviceorientationabsolute' in window) window.addEventListener('deviceorientationabsolute', onOrient); else window.addEventListener('deviceorientation', onOrient)
const heading = () => S.compass ?? S.course
// Peta mengikuti arah HP (heading-up)
function headUpTick () { if (!S.headUp || !map || page !== 'mapview') return; const h = heading(); if (h == null) return; if (Math.abs(((h - map.bearing + 540) % 360) - 180) > 2) map.setBearing(h) }
function compassTap () {
  if (S.headUp) { S.headUp = false; $('north').classList.remove('headup'); map.animateBearing(0); return toast('Utara di atas') }
  if (map.bearing) { map.animateBearing(0); return toast('Peta kembali: utara di atas') }
  if (heading() == null) return toast('Arah HP belum terbaca. Putar peta dengan dua jari, atau berjalan sebentar.')
  S.headUp = true; $('north').classList.add('headup'); headUpTick(); toast('Peta mengikuti arah HP · ketuk kompas lagi untuk kembali')
}

// ================= Tracking =================
let bgWatcher = null, wakeLock = null
async function keepAwake (on) {
  try { if (on && 'wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null }) } if (!on && wakeLock) { await wakeLock.release(); wakeLock = null } } catch {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { if (S.rec && S.rec.state === 1) keepAwake(true); if (page === 'camera') startCamera() } else stopCamera() })
async function startBg () {
  const BG = Exporter.Native.plugin('BackgroundGeolocation'); if (!BG || bgWatcher) return
  try {
    bgWatcher = await BG.addWatcher({ backgroundTitle: 'ImpactGeo sedang merekam jalur', backgroundMessage: 'Ketuk untuk membuka. Rekaman tetap berjalan saat layar mati.', requestPermissions: true, stale: false, distanceFilter: 0 }, (loc, err) => {
      if (err) { if (err.code === 'NOT_AUTHORIZED') toast('Izin lokasi diperlukan untuk merekam saat layar mati', 5000); return }
      if (loc) onFix({ lat: loc.latitude, lon: loc.longitude, acc: loc.accuracy, alt: loc.altitude, t: loc.time || Date.now(), speed: loc.speed, heading: loc.bearing }, 'bg')
    })
  } catch (e) { console.warn('bg', e); bgWatcher = null }
}
async function stopBg () { const BG = Exporter.Native.plugin('BackgroundGeolocation'); if (BG && bgWatcher) { try { await BG.removeWatcher({ id: bgWatcher }) } catch {} } bgWatcher = null }
let lastMetaSave = 0, newSeg = false
function recordPoint (f) {
  const t = S.rec; if (!t || t.state !== 1 || f.acc > S.set.accLimit) return
  const last = t.points.at(-1)
  if (last && !newSeg) {
    const d = Geo.dist(last, f)
    if (d < Math.max(S.set.minDist, f.acc * 0.3)) return
    if (d / Math.max(1, (f.t - last.t) / 1000) > 70) return
    t.distance += d
  }
  const p = { trackId: t.id, lat: f.lat, lon: f.lon, alt: f.alt, acc: f.acc, t: f.t, seg: newSeg && t.points.length ? 1 : 0 }
  newSeg = false; t.points.push(p); DB.put('points', p).catch(errStore)
  if (Date.now() - lastMetaSave > 8000) { lastMetaSave = Date.now(); DB.put('tracks', trackMeta(t)).catch(errStore) }
  map && map.render()
}
const errStore = e => { console.error(e); toast('Gagal menyimpan: ' + (e && e.message || e), 5000) }
async function recStart () {
  const t = { projectId: S.proj.id, name: 'Jalur ' + nowLabel(Date.now()), started: Date.now(), distance: 0, activeMs: 0, state: 1, resumedAt: Date.now() }
  t.id = await DB.put('tracks', t); t.points = []; S.tracks.push(t); S.rec = t; newSeg = false; S.follow = true
  await afterStateChange()
  if (!S.fix) toast('GPS belum terkunci. Titik direkam otomatis begitu sinyal didapat.', 4000)
}
async function recPause () { const t = S.rec; t.activeMs += Date.now() - t.resumedAt; t.state = 2; await afterStateChange() }
async function recResume () { const t = S.rec; t.state = 1; t.resumedAt = Date.now(); newSeg = true; await afterStateChange() }
async function recFinish () { const t = S.rec; if (t.state === 1) t.activeMs += Date.now() - t.resumedAt; t.state = 3; t.ended = Date.now(); S.rec = null; await afterStateChange(t); toast(t.name + ' tersimpan · ' + Geo.fmtDist(t.distance)) }
async function afterStateChange (t = S.rec) {
  if (t) await DB.put('tracks', trackMeta(t))
  const on = !!(S.rec && S.rec.state === 1)
  keepAwake(on); if (on) startBg(); else stopBg()
  if (on && S.fix && Date.now() - S.fix.t < 15000) recordPoint(S.fix)
  renderRec(); renderPanel(); renderData(); map.render()
}
function renderRec () {
  const t = S.rec, n = !t ? 0 : t.state
  $('actions').innerHTML = [
    '<button class=primary data-act="recStart">▶ Mulai tracking</button>',
    '<button data-act="recPause">Ⅱ Jeda</button><button class=stop data-act="recFinish">■ Selesai</button>',
    '<button class=primary data-act="recResume">▶ Lanjutkan</button><button class=stop data-act="recFinish">■ Selesai</button>'][n]
  const lab = ['Siap merekam', '● Merekam', 'Ⅱ Dijeda'][n]
  $('tag').textContent = lab; $('tag').classList.toggle('rec', n === 1)
  $('dashState').textContent = lab; $('dashState').classList.toggle('rec', n === 1)
  $('trackLabel').textContent = n === 1 ? '● Merekam →' : n === 2 ? 'Dijeda · lanjutkan →' : 'Rekam jalur →'
}

// ================= Peta =================
let map
function initMap () {
  $('north').innerHTML = Stamp.roseSVG()
  const last = Prefs.get('lastFix', null), view = Prefs.get('view', null)
  map = new TileMap($('map'), view || (last ? { lat: last.lat, lon: last.lon, zoom: 16 } : { lat: -1.4, lon: 120.75, zoom: 5 }))
  map.setBase(Prefs.get('basemap', 'osm'))
  map.overlays.push(drawOverlay)
  map.onMove = m => { updateScale(m); clearTimeout(m._sv); m._sv = setTimeout(() => { if (!S.pdfLayer || S.pdfLayer.geo) Prefs.set('view', { lat: m.lat, lon: m.lon, zoom: m.zoom }) }, 800) }
  map.onUserMove = () => { if (S.follow) { S.follow = false; $('followBtn').classList.remove('on') } }
  map.onTap = onMapTap
  map.onRotate = b => { $('north').querySelector('svg').style.transform = b ? 'rotate(' + (-b).toFixed(1) + 'deg)' : ''; $('north').querySelectorAll('text').forEach(t => t.setAttribute('transform', 'rotate(' + b.toFixed(1) + ' ' + t.dataset.c + ')')) }
  map.onUserRotate = () => { if (S.headUp) { S.headUp = false; $('north').classList.remove('headup') } }
  map.onLongPress = (sx, sy, ll) => { if (!S.measuring && !S.tie && !(S.pdfLayer && !S.pdfLayer.geo)) pointMenu(ll) }
  new ResizeObserver(layoutMap).observe($('panel'))
  $('followBtn').classList.add('on')
  $('attr').textContent = map.attribution
}
function layoutMap () {
  if (!map) return
  const ph = $('panel').offsetHeight
  $('mapfoot').style.bottom = (ph + 18) + 'px'
  map.centerOffset = (70 - (ph + 20)) / 2
  $('cross').style.top = (map.h / 2 + map.centerOffset) + 'px'
  map.render()
}
// Panel bawah bisa digeser: tarik ke bawah = kecil, tarik ke atas = penuh, ketuk garis = ganti
{
  const P = $('panel'); let y0 = null, dy = 0, cap = false
  P.addEventListener('pointerdown', e => { if (e.target.closest('button,#info')) return; y0 = e.clientY; dy = 0; cap = false })
  P.addEventListener('pointermove', e => {
    if (y0 == null) return; dy = e.clientY - y0
    if (!cap && Math.abs(dy) > 6) { cap = true; P.setPointerCapture(e.pointerId); P.classList.add('dragging') }
    if (cap) P.style.transform = 'translateY(' + Math.max(-30, Math.min(dy, P.offsetHeight - 70)) + 'px)'
  })
  const up = e => {
    if (y0 == null) return
    P.classList.remove('dragging'); P.style.transform = ''
    if (cap) { if (dy > 35) setMini(true); else if (dy < -25) setMini(false) } else if (e.type === 'pointerup' && e.target.closest('.grip')) setMini(!P.classList.contains('mini'))
    y0 = null; cap = false
  }
  P.addEventListener('pointerup', up); P.addEventListener('pointercancel', up)
}
function setMini (on) { $('panel').classList.toggle('mini', on); $('collapse').textContent = on ? '＋' : '−'; setTimeout(layoutMap, 220) }
function updateScale (m) {
  const mpp = m.metersPerPixel()
  if (S.pdfLayer && !S.pdfLayer.geo) { $('scale').hidden = true; return } $('scale').hidden = false
  const nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000].find(v => v >= mpp * 80) || 1e6
  $('scale').querySelector('i').style.width = (nice / mpp) + 'px'; $('scale').querySelector('span').textContent = nice >= 1000 ? nice / 1000 + ' km' : nice + ' m'
}
const show = () => Prefs.get('show', { track: true, photos: true, marks: true, acc: true })
let hits = []
function drawOverlay (g, m) {
  const sh = show(), geoView = !(S.pdfLayer && !S.pdfLayer.geo)
  g.lineJoin = g.lineCap = 'round'; hits = []
  Survey.draw(g, m); g.lineJoin = g.lineCap = 'round'
  if (geoView && sh.track) for (const t of S.tracks) {
    if (t.points.length < 2) continue
    const live = t === S.rec
    const path = new Path2D(), n = t.points.length; let lx = -1e9, ly = -1e9
    for (let i = 0; i < n; i++) { // titik yang jatuh di piksel yang sama dilewati
      const p = t.points[i], s = m.toScreen(p.lat, p.lon)
      if (i && !p.seg && i < n - 1 && Math.abs(s.x - lx) < 1.5 && Math.abs(s.y - ly) < 1.5) continue
      if (i && !p.seg) path.lineTo(s.x, s.y); else path.moveTo(s.x, s.y)
      lx = s.x; ly = s.y
    }
    for (const [col, w] of [['#ffffff', live ? 8 : 6], [live ? '#e53935' : '#6a3fd8', live ? 4.5 : 3.5]]) { g.strokeStyle = col; g.lineWidth = w; g.stroke(path) }
  }
  if (geoView && S.nav && S.fix) { const a = m.toScreen(S.fix.lat, S.fix.lon), b = m.toScreen(S.nav.lat, S.nav.lon); g.setLineDash([8, 6]); g.strokeStyle = '#e53935'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); g.setLineDash([]) }
  g.font = 'bold 11px Roboto,sans-serif'; g.textAlign = 'center'
  if (geoView && sh.marks) for (const k of S.marks) {
    const s = m.toScreen(k.lat, k.lon); if (s.x < -60 || s.y < -60 || s.x > m.w + 60 || s.y > m.h + 60) continue
    g.fillStyle = '#6a3fd8'; g.strokeStyle = '#fff'; g.lineWidth = 2.5
    g.beginPath(); g.moveTo(s.x, s.y); g.arc(s.x, s.y - 16, 9, Math.PI * 0.8, Math.PI * 2.2); g.closePath(); g.fill(); g.stroke()
    g.beginPath(); g.arc(s.x, s.y - 16, 3.5, 0, 7); g.fillStyle = '#fff'; g.fill()
    if (m.zoom > 15) { g.lineWidth = 3; g.strokeStyle = '#fff'; g.strokeText(k.name, s.x, s.y + 13); g.fillStyle = '#2b1d6b'; g.fillText(k.name, s.x, s.y + 13) }
    hits.push({ kind: 'mark', o: k, x: s.x, y: s.y - 14, r: 18 })
  }
  if (geoView && sh.photos) for (const p of S.photos) {
    if (p.lat == null) continue
    const s = m.toScreen(p.lat, p.lon); if (s.x < -60 || s.y < -60 || s.x > m.w + 60 || s.y > m.h + 60) continue
    g.beginPath(); g.arc(s.x, s.y, 7, 0, 7); g.fillStyle = '#f7a825'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2.5; g.stroke()
    if (m.zoom > 16.5) { const l = codeOf(p); g.lineWidth = 3; g.strokeText(l, s.x, s.y - 11); g.fillStyle = '#5a3500'; g.fillText(l, s.x, s.y - 11) }
    hits.push({ kind: 'photo', o: p, x: s.x, y: s.y, r: 14 })
  }
  if (S.mpts.length) {
    const sp = S.mpts.map(p => m.toScreen(p.lat, p.lon))
    g.strokeStyle = '#d84315'; g.lineWidth = 2.5; g.fillStyle = '#ff704333'; g.beginPath(); sp.forEach((s, i) => (i ? g.lineTo : g.moveTo).call(g, s.x, s.y)); if (sp.length > 2) { g.closePath(); g.fill() } g.stroke()
    sp.forEach(s => { g.beginPath(); g.arc(s.x, s.y, 6, 0, 7); g.fillStyle = '#d84315'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke() })
  }
  if (S.tie && S.pdfLayer) for (const [i, tp] of S.tie.pts.entries()) {
    const mm = S.pdfLayer.pageToMerc(tp.page[0], tp.page[1]), s = m.mercToScreen(mm[0], mm[1])
    g.beginPath(); g.arc(s.x, s.y, 11, 0, 7); g.fillStyle = '#e53935'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); g.fillStyle = '#fff'; g.fillText(String(i + 1), s.x, s.y + 4)
  }
  const f = S.fix
  if (f && geoView) {
    const s = m.toScreen(f.lat, f.lon), r = f.acc / m.metersPerPixel()
    if (sh.acc && r > 9) { g.fillStyle = '#1e88e522'; g.strokeStyle = '#1e88e566'; g.lineWidth = 1; g.beginPath(); g.arc(s.x, s.y, r, 0, 7); g.fill(); g.stroke() }
    const h = heading()
    if (h != null) { g.save(); g.translate(s.x, s.y); g.rotate((h - m.bearing) * Math.PI / 180); const gr = g.createLinearGradient(0, 0, 0, -44); gr.addColorStop(0, '#1e88e5cc'); gr.addColorStop(1, '#1e88e500'); g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(-18, -42); g.quadraticCurveTo(0, -50, 18, -42); g.closePath(); g.fill(); g.restore() }
    g.beginPath(); g.arc(s.x, s.y, 9, 0, 7); g.fillStyle = Date.now() - f.t > 30000 ? '#9095a8' : '#1e88e5'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke()
    // di luar peta PDF: panah ke arah peta
    if (S.pdfLayer && S.pdfLayer.geo) {
      const [x0, y0, x1, y1] = S.pdfLayer.bounds, me = Merc.project(f.lat, f.lon)
      if (me.x < x0 || me.x > x1 || me.y < y0 || me.y > y1) {
        const c = m.mercToScreen((x0 + x1) / 2, (y0 + y1) / 2), ang = Math.atan2(c.y - s.y, c.x - s.x)
        g.save(); g.translate(s.x, s.y); g.rotate(ang); g.fillStyle = '#e53935'; g.beginPath(); g.moveTo(34, 0); g.lineTo(20, -8); g.lineTo(20, 8); g.fill(); g.restore()
      }
    }
  }
}
function onMapTap (sx, sy, ll) {
  if (S.measuring) { S.mpts.push(ll); paintMeasure(); return }
  if (S.tie || S.placing) return
  if (Survey.onTap(ll)) return
  const h = hits.slice().reverse().find(h => Math.hypot(h.x - sx, h.y - sy) < h.r)
  if (h) { if (S.revisit && S.revisit.uid === h.o.uid) return Survey.revisitSheet(S.revisit.kind, S.revisit.uid); h.kind === 'mark' ? markSheet(h.o) : photoSheet(h.o) } else Survey.onTapEmpty(ll)
}
function toggleMeasure () {
  S.measuring = !S.measuring; S.mpts = []
  $('measureBtn').classList.toggle('on', S.measuring)
  if (S.measuring) { S.follow = false; $('followBtn').classList.remove('on') }
  paintMeasure()
}
function paintMeasure () {
  const msg = $('mapmsg')
  if (!S.measuring) { msg.hidden = true; map.render(); return }
  const P = S.mpts, L = Geo.length(P), closed = P.length > 2 ? L + Geo.dist(P.at(-1), P[0]) : L
  msg.hidden = false
  msg.innerHTML = '<b>' + (P.length < 2 ? 'Ketuk peta untuk menambah titik ukur' : P.length > 2 ? 'Luas ' + Geo.fmtArea(Geo.area(P)) + ' · keliling ' + Geo.fmtDist(closed) : 'Jarak ' + Geo.fmtDist(L)) + '</b><div class=row><button data-act="measureUndo">Urung</button>' + (P.length > 2 ? '<button data-act="measureSave">Simpan area</button>' : '') + '<button data-act="measure">Selesai</button></div>'
  map.render()
}
function pointMenu (ll) {
  const d = S.fix ? Geo.dist(S.fix, ll) : null
  sheet('Lokasi ini', '<div class=kv><span>Koordinat</span><b>' + fmtCoord(ll.lat, ll.lon) + '</b></div>' + (d != null ? '<div class=kv><span>Dari posisi saya</span><b>' + Geo.fmtDist(d) + ' · ' + Math.round(Geo.bearing(S.fix, ll)) + '°</b></div>' : '') +
    '<button class="wide primary" id=pmAdd>Tambah titik di sini</button><button class=wide id=pmCopy>Salin koordinat</button>')
  $('pmAdd').onclick = () => markForm(null, { lat: ll.lat, lon: ll.lon, acc: null, alt: null, t: Date.now() })
  $('pmCopy').onclick = () => copy(ll.lat.toFixed(7) + ', ' + ll.lon.toFixed(7))
}
function copy (t) { (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Disalin: ' + t), () => toast(t, 6000)) }

function layersSheet () {
  const sh = show(), cur = map.base, P = S.pdfLayer
  const th = { osm: 'https://tile.openstreetmap.org/12/3415/2063.png', sat: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/12/2063/3415', hyb: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/12/2063/3415' }
  sheet('Layer peta', '<label>Peta dasar</label><div class=bases>' + ['osm', 'sat', 'hyb'].map(k => '<button data-act="setBase" data-k="' + k + '" class="' + (k === cur || (P && !P.geo && k === S.baseBeforePdf) ? 'on' : '') + '"><img src="' + th[k] + '" alt="" loading=lazy>' + BASEMAPS[k].name + '</button>').join('') + '</div>' +
    (P ? '<label>Peta PDF: ' + esc(P.doc.name) + '</label><label class=row>Kepekatan<input type=range id=pdfOp min=0.2 max=1 step=0.05 value="' + P.opacity + '" style="width:55%"></label>' : '') +
    [['track', 'Jalur'], ['photos', 'Foto geotag'], ['marks', 'Titik lapangan'], ['acc', 'Lingkar akurasi GPS']].map(([k, t]) => '<label class="row line">' + t + '<input type=checkbox data-show="' + k + '"' + (sh[k] ? ' checked' : '') + '></label>').join('') +
    Survey.layerSection() + '<button class=wide data-act="fitAll">Tampilkan semua data proyek</button><button class=wide data-act="offlineMenu">Simpan peta dasar untuk offline</button>')
  Survey.bindLayerSection()
  $('sheet').querySelectorAll('[data-show]').forEach(c => { c.onchange = () => { sh[c.dataset.show] = c.checked; Prefs.set('show', sh); map.render() } })
  if ($('pdfOp')) $('pdfOp').oninput = e => { P.opacity = +e.target.value; Prefs.set('pdfOp', P.opacity); map.render() }
}
async function offlineMenu () {
  if (S.pdfLayer && !S.pdfLayer.geo) return toast('Tutup peta PDF dulu')
  const n1 = Offline.countArea(map, 2), n2 = Offline.countArea(map, 4), have = await DB.count('tiles').catch(() => 0)
  sheet('Peta dasar offline', '<p class=muted>Tile ' + BASEMAPS[map.base].name + ' untuk area yang terlihat di layar disimpan di HP, lalu dipakai otomatis saat tidak ada sinyal. Tersimpan sekarang: ' + have + ' tile.</p>' +
    '<button class="wide primary" id=dl2>Simpan area ini · ' + n1 + ' tile</button><button class=wide id=dl4>Lebih detail (+4 zoom) · ' + n2 + ' tile</button><div class=progress hidden id=dlp><i></i></div><small id=dlt></small><button class="wide danger" id=dlClear>Hapus semua tile offline</button>')
  const go = async extra => {
    const ctrl = new AbortController(); $('sheet').onclose = () => ctrl.abort(); $('dlp').hidden = false
    try { const n = await Offline.downloadArea(map, extra, (d, t) => { $('dlp').firstChild.style.width = (100 * d / t) + '%'; $('dlt').textContent = d + ' / ' + t + ' tile' }, ctrl.signal); toast(n + ' tile tersimpan untuk offline') } catch (e) { toast(e.message, 5000) }
  }
  $('dl2').onclick = () => go(2); $('dl4').onclick = () => go(4)
  $('dlClear').onclick = async () => { await DB.clear('tiles'); toast('Tile offline dihapus'); closeSheet() }
}

// ================= Panel bawah =================
function renderPanel () {
  const f = S.fix, q = gpsQ(), t = S.rec
  $('gpsChip').textContent = q.t; $('gpsChip').className = q.cls
  $('camGps').textContent = q.t; $('camGps').className = q.cls
  $('shoot').classList.toggle('warn', !f || f.acc > 15 || Date.now() - f.t > 10000)
  $('dashGps').textContent = S.gpsErr || (f ? q.t + ' · ' + fmtCoord(f.lat, f.lon) : 'GPS: mencari sinyal… (pastikan Lokasi HP aktif)')
  $('dist').textContent = Geo.fmtDist(t ? t.distance : 0)
  $('duration').textContent = Geo.fmtDur(t ? activeMs(t) : 0)
  $('speed').textContent = (t && t.state === 1 && f && f.speed != null && Date.now() - f.t < 10000 ? (Math.max(0, f.speed) * 3.6).toFixed(1).replace('.', ',') : '0') + ' km/j'
  $('cnt').textContent = (t ? t.points.length + ' titik GPS · ' : '') + S.photos.length + ' foto · ' + S.marks.length + ' titik'
  let info = S.gpsErr || (f ? fmtCoord(f.lat, f.lon) + ' · ±' + Math.round(f.acc) + ' m' + (f.alt != null ? ' · ▲ ' + Math.round(f.alt) + ' m' : '') + ' · WGS 84' : 'Menunggu posisi GPS… Pastikan Lokasi HP aktif dan berada di area terbuka.')
  if (S.nav && f) info = '➤ ' + S.nav.name + ': ' + Geo.fmtDist(Geo.dist(f, S.nav)) + ' arah ' + Math.round(Geo.bearing(f, S.nav)) + '° · ketuk untuk berhenti'
  const extra = Survey.panelInfo(); if (extra) info = extra + ' · ' + info
  $('info').textContent = info; $('info').classList.toggle('mock', Survey.isMock())
  if (Survey.isMock()) { $('gpsChip').textContent = '⚠ GPS palsu?'; $('gpsChip').className = 'bad'; $('camGps').textContent = '⚠ GPS palsu?'; $('camGps').className = 'bad' }
  if (page === 'camera') updateLiveStamp()
  if ($('gpsBody')) fillGps()
}
function fillGps () {
  const f = S.fix, h = heading(), u = f ? Geo.utm(f.lat, f.lon) : null
  $('gpsBody').innerHTML = (S.gpsErr ? '<p class=muted>' + esc(S.gpsErr) + '</p><button class="wide primary" data-act="gpsRetry">Coba lagi</button>' : '') +
    [['Desimal', f ? f.lat.toFixed(7) + ', ' + f.lon.toFixed(7) : '—'], ['DMS', f ? Geo.dms(f.lat, true) + ' ' + Geo.dms(f.lon, false) : '—'], ['UTM', u ? u.zone + (u.south ? 'S' : 'N') + ' ' + u.e.toFixed(1) + ' ' + u.n.toFixed(1) : '—'], ['Akurasi', f ? '±' + Math.round(f.acc) + ' m' : '—'], ['Elevasi GPS', f && f.alt != null ? Math.round(f.alt) + ' m (elipsoid)' : '—'], ['Arah HP', h != null ? Math.round(h) + '° ' + Geo.dirName(h) : '—'], ['Kecepatan', f && f.speed != null ? (f.speed * 3.6).toFixed(1) + ' km/j' : '—'], ['Waktu fix', f ? new Date(f.t).toLocaleTimeString('id-ID') : '—']].map(([a, b]) => '<div class=kv><span>' + a + '</span><b>' + b + '</b></div>').join('')
}
function gpsSheet () {
  if (S.nav) { S.nav = null; renderPanel(); map.render(); return toast('Navigasi dihentikan') }
  sheet('Kompas & GPS', '<div id=gpsBody></div><div class=btns><button data-act="copyCoord">Salin koordinat</button><button data-act="shareCoord">Bagikan lokasi</button></div>'); fillGps()
}

// ================= Titik lapangan =================
function markForm (mk, pos) {
  const isNew = !mk
  mk = mk || { projectId: S.proj.id, name: 'T-' + String(Math.max(S.marks.length, ...S.marks.map(m => +(String(m.name).match(/^T-(\d+)$/) || [0, 0])[1])) + 1).padStart(3, '0'), cat: '', note: '', lat: pos.lat, lon: pos.lon, acc: pos.acc, alt: pos.alt, epoch: pos.t || Date.now(), nAvg: 1 }
  sheet(isNew ? 'Titik baru' : 'Ubah titik', '<div class=kv><span>Koordinat</span><b id=mkC>' + fmtCoord(mk.lat, mk.lon) + '</b></div><div class=kv><span>Akurasi</span><b id=mkA>' + (mk.acc != null ? '±' + mk.acc.toFixed(1) + ' m' : 'dipilih di peta') + '</b></div>' +
    (isNew && pos.acc != null ? '<button class=wide id=mkAvg>Rata-ratakan GPS 15 detik</button>' : '') +
    '<label>Nama<input id=mkName value="' + esc(mk.name) + '" maxlength=40></label><label>Kategori<input id=mkCat value="' + esc(mk.cat) + '" list=mkCats placeholder="mis. Batas, Patok, Sumber air" maxlength=40></label><datalist id=mkCats>' + [...new Set(S.marks.map(m => m.cat).filter(Boolean))].map(c => '<option value="' + esc(c) + '">').join('') + '</datalist>' +
    Survey.markFormFields(mk) + '<label>Catatan<textarea id=mkNote rows=2 maxlength=254>' + esc(mk.note) + '</textarea></label><button class="wide primary" id=mkSave>Simpan titik</button>')
  if ($('mkAvg')) $('mkAvg').onclick = async e => {
    const b = e.target; b.disabled = true; const got = []; const t0 = Date.now()
    while (Date.now() - t0 < 15000) { await new Promise(r => setTimeout(r, 1000)); if (!b.isConnected) return; if (S.fix && Date.now() - S.fix.t < 3000) got.push({ ...S.fix }); b.textContent = 'Merata-ratakan… ' + Math.round((Date.now() - t0) / 1000) + ' dtk · ' + got.length + ' fix' }
    if (!b.isConnected) return
    if (got.length) {
      const w = got.map(f => 1 / Math.max(1, f.acc) ** 2), W = w.reduce((a, b) => a + b, 0)
      mk.lat = got.reduce((s, f, i) => s + f.lat * w[i], 0) / W; mk.lon = got.reduce((s, f, i) => s + f.lon * w[i], 0) / W
      mk.acc = Math.min(...got.map(f => f.acc)) / Math.sqrt(got.length); const alts = got.filter(f => f.alt != null); mk.alt = alts.length ? alts.reduce((s, f) => s + f.alt, 0) / alts.length : null; mk.nAvg = got.length
      $('mkC').textContent = fmtCoord(mk.lat, mk.lon); $('mkA').textContent = '±' + mk.acc.toFixed(1) + ' m (' + got.length + ' fix)'
    }
    b.textContent = 'Selesai dirata-ratakan'
  }
  $('mkSave').onclick = async () => {
    if (isNew && !Survey.mockGuard()) return
    mk.name = $('mkName').value.trim() || mk.name; mk.cat = $('mkCat').value.trim(); mk.note = $('mkNote').value.trim(); Survey.markFormRead(mk)
    mk.id = await DB.put('marks', mk); if (isNew) S.marks.push(mk)
    closeSheet(); renderData(); renderPanel(); map.render(); toast('Titik ' + mk.name + ' tersimpan')
  }
}
function markSheet (mk) {
  const d = S.fix ? Geo.dist(S.fix, mk) : null
  sheet(esc(mk.name), [['Kategori', esc(mk.cat || '—')], ['Koordinat', fmtCoord(mk.lat, mk.lon)], ['Akurasi', mk.acc != null ? '±' + mk.acc.toFixed(1) + ' m' + (mk.nAvg > 1 ? ' · rata-rata ' + mk.nAvg : '') : '—'], ['Waktu', new Date(mk.epoch).toLocaleString('id-ID')], ['Dari posisi saya', d != null ? Geo.fmtDist(d) + ' · ' + Math.round(Geo.bearing(S.fix, mk)) + '°' : '—'], ['Catatan', esc(mk.note || '—')]].map(([a, b]) => '<div class=kv><span>' + a + '</span><b>' + b + '</b></div>').join('') +
    Survey.markExtras(mk) + '<button class="wide primary" id=mkNav>Navigasi ke titik ini</button><button class=wide id=mkShow>Lihat di peta</button><button class=wide id=mkEdit>Ubah</button><button class="wide danger" id=mkDel>Hapus</button>')
  Survey.bindHistory()
  $('mkNav').onclick = () => { S.nav = mk; closeSheet(); showTab('map'); renderPanel(); map.fitBounds(S.fix ? [S.fix, mk] : [mk]); S.follow = false }
  $('mkShow').onclick = () => { closeSheet(); showTab('map'); S.follow = false; map.setView(mk.lat, mk.lon, Math.max(map.zoom, 17)) }
  $('mkEdit').onclick = () => markForm(mk)
  $('mkDel').onclick = async () => { if (!await ask('Hapus titik?', esc(mk.name) + ' akan dihapus.', 'Hapus', true)) return; await DB.del('marks', mk.id); S.marks.splice(S.marks.indexOf(mk), 1); await Survey.dropVisits(mk.uid); if (S.nav === mk) S.nav = null; renderData(); map.render() }
}

// ================= Kamera (layar penuh, info geotag tampil langsung) =================
let stream = null, facing = 'environment', starting = false, imgCap = null, torchOn = false, photoMax = null
const camRatio = () => S.set.camRatio === '16:9' ? 16 / 9 : 4 / 3 // tinggi/lebar (potret)
function openCamera () { go('camera') }
function closeCamera () { go(prevPage === 'camera' || prevPage === 'start' ? 'mapview' : prevPage) }
async function startCamera () {
  if (stream || starting || page !== 'camera') return
  starting = true; $('camMsg').hidden = true
  try {
    const wide = S.set.camRatio === '16:9'
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: wide ? 1080 : 1440 }, aspectRatio: { ideal: wide ? 16 / 9 : 4 / 3 } }, audio: false })
    if (page !== 'camera') { stopCamera(); return }
    const v = $('video'); v.srcObject = stream; await v.play().catch(() => {})
    const track = stream.getVideoTracks()[0], caps = track.getCapabilities ? track.getCapabilities() : {}
    imgCap = 'ImageCapture' in window ? new ImageCapture(track) : null; photoMax = null
    if (imgCap && imgCap.getPhotoCapabilities) imgCap.getPhotoCapabilities().then(c => { if (c.imageWidth && c.imageWidth.max) photoMax = { imageWidth: c.imageWidth.max, imageHeight: c.imageHeight.max } }).catch(() => {})
    $('torchBtn').hidden = !caps.torch; torchOn = false; $('torchBtn').classList.remove('on')
    const z = $('zoom'); if (caps.zoom && caps.zoom.max > caps.zoom.min) { z.hidden = false; z.min = caps.zoom.min; z.max = Math.min(caps.zoom.max, 10); z.step = caps.zoom.step || 0.1; z.value = caps.zoom.min; z.oninput = () => track.applyConstraints({ advanced: [{ zoom: +z.value }] }).catch(() => {}) } else z.hidden = true
  } catch (e) {
    stream = null; $('camMsg').hidden = false
    $('camMsg').innerHTML = '<b>Kamera belum aktif</b><span>' + esc(e && e.name === 'NotAllowedError' ? 'Izin kamera ditolak. Buka Pengaturan HP › Aplikasi › ImpactGeo › Izin › Kamera › Izinkan.' : e && e.name === 'NotReadableError' ? 'Kamera dipakai aplikasi lain. Tutup aplikasi itu lalu coba lagi.' : 'Kamera tidak dapat dibuka (' + (e && e.name || e) + ').') + '</span><button class=primary data-act="camRetry">Coba lagi</button><button data-act="gallery">Ambil dari galeri</button><button data-act="closeCamera">Kembali</button>'
  } finally { starting = false; layoutCam() }
}
function stopCamera () { if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; imgCap = null; $('video').srcObject = null } }
// Bingkai foto: 4:3 di bawah bilah atas (seperti kamera HP), 16:9 hampir penuh layar
function layoutCam () {
  if (page !== 'camera') return
  const v = $('view').getBoundingClientRect(), A = camRatio(), top0 = $('camera').querySelector('.camtop').offsetHeight - 14, bot = $('camera').querySelector('.cambottom').offsetHeight - 22
  // bingkai selalu utuh di antara bilah atas dan tombol bawah, agar info geotag (kompas, peta inset) tidak tertutup ikon
  const avail = Math.max(200, v.height - top0 - bot)
  let fw = v.width, fh = fw * A; if (fh > avail) { fh = avail; fw = fh / A }
  const top = top0 + Math.max(0, (avail - fh) * 0.35)
  Object.assign($('frame').style, { width: fw + 'px', height: fh + 'px', left: (v.width - fw) / 2 + 'px', top: top + 'px' })
  $('ratioBtn').textContent = S.set.camRatio === '16:9' ? '16:9' : '4:3'
  drawCamOver(true)
}
window.addEventListener('resize', () => layoutCam())
// Lapisan info geotag di atas kamera = persis yang akan terpasang di foto
let camOverRaf = 0, liveSnap = null, liveSnapBusy = false
function drawCamOver (now) {
  if (page !== 'camera') return
  if (!now) { if (!camOverRaf) camOverRaf = requestAnimationFrame(() => { camOverRaf = 0; drawCamOver(true) }); return }
  const c = $('camOver'), r = $('frame').getBoundingClientRect(); if (!r.width || !S.proj) return
  const dpr = Math.min(2, window.devicePixelRatio || 1), f = S.fix, a = cats.active
  const p = { cat: cats.cats[a], code: nextCode(a), lat: f ? f.lat : null, lon: f ? f.lon : null, acc: f ? f.acc : null, alt: f ? f.alt : null, heading: camHeading(), epoch: Date.now(), note: '', extra: {} }
  p._live = true; if (!f && S.near) p._near = { lat: S.near.lat, lon: S.near.lon }
  if (liveSnap && (f || S.near)) p._snapImg = { img: liveSnap.canvas, lat: liveSnap.lat, lon: liveSnap.lon, span: liveSnap.span }
  const W = Math.round(r.width * dpr), H = Math.round(r.height * dpr)
  if (!devRot) return Stamp.paint(null, p, Stamp.pref, ctx(), c, 0, { w: W, h: H })
  // HP dipegang mendatar: info geotag disusun untuk foto lanskap lalu diputar agar terbaca
  const off = camOffCanvas || (camOffCanvas = document.createElement('canvas'))
  Stamp.paint(null, p, Stamp.pref, ctx(), off, 0, { w: H, h: W })
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H }
  const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, W, H)
  g.translate(W / 2, H / 2); g.rotate(devRot === 90 ? Math.PI / 2 : -Math.PI / 2); g.drawImage(off, -off.width / 2, -off.height / 2); g.setTransform(1, 0, 0, 1, 0, 0)
}
let camOffCanvas = null
// Peta dasar peta inset untuk posisi sekarang (diperbarui saat berpindah)
async function refreshLiveSnap () {
  const o = Stamp.pref, f = S.fix || S.near
  if (!o.inset || !f || liveSnapBusy || Stamp.insetBase() === 'none') return
  const span = 800 / o.insetZoom * 1.5, base = Stamp.insetBase()
  if (liveSnap && liveSnap.base === base && Math.abs(liveSnap.span - span) < 1 && Geo.dist(liveSnap, f) < span * 0.12) return
  liveSnapBusy = true
  try { const s = await Stamp.mapSnap(f.lat, f.lon, span, base); if (s) { liveSnap = s; drawCamOver() } } catch (e) { console.warn(e) } finally { liveSnapBusy = false }
}
setInterval(() => { if (page === 'camera') refreshLiveSnap() }, 3000)
function renderCats () {
  const a = cats.active, en = cats.enabled
  $('jenis').innerHTML = cats.cats.map((c, i) => en[i] ? '<button aria-pressed="' + (a === i) + '" data-act="chooseCat" data-i="' + i + '">' + esc(c) + '</button>' : '').join('') + '<button class=add data-act="setupCats">＋ Jenis</button>'
  const act = $('jenis').querySelector('[aria-pressed=true]'); if (act && page === 'camera') act.scrollIntoView({ block: 'nearest', inline: 'center' })
  $('count').textContent = S.photos.length
  const last = S.photos.at(-1); if (last && last.thumb) $('lastThumb').src = last.thumb; else $('lastThumb').removeAttribute('src')
  drawCamOver()
}
function updateLiveStamp () { drawCamOver() }
// Foto hasil jepretan dipotong sama dengan bingkai pratinjau (apa yang terlihat = yang tersimpan)
async function cropToFrame (src) {
  let bmp = await createImageBitmap(src, { imageOrientation: 'from-image' })
  const v = $('video'), portraitView = v.videoHeight >= v.videoWidth
  let w = bmp.width, h = bmp.height, rot = (h >= w) !== portraitView && v.videoWidth > 0
  if (rot) [w, h] = [h, w]
  const fr = $('frame').getBoundingClientRect(), A = fr.height / fr.width // tinggi/lebar bingkai
  let cw = w, ch = Math.round(w * A); if (ch > h) { ch = h; cw = Math.round(h / A) }
  const c = document.createElement('canvas'); c.width = cw; c.height = ch
  const g = c.getContext('2d'); g.translate(cw / 2, ch / 2); if (rot) g.rotate(Math.PI / 2)
  g.drawImage(bmp, -bmp.width / 2, -bmp.height / 2); bmp.close && bmp.close()
  if (!devRot) return c
  // HP dipegang mendatar → foto lanskap yang tegak
  const o = document.createElement('canvas'); o.width = ch; o.height = cw
  const q = o.getContext('2d'); q.translate(ch / 2, cw / 2); q.rotate(devRot === 90 ? -Math.PI / 2 : Math.PI / 2); q.drawImage(c, -cw / 2, -ch / 2); c.width = c.height = 0
  return o
}
// Pengaturan Geotag dengan pratinjau langsung (foto terakhir, bingkai kamera, atau contoh)
async function geotagSettings () {
  const last = S.photos.at(-1), f = S.fix, v = $('video')
  let img
  try {
    if (last && last.blob) img = await createImageBitmap(last.blob)
    else if (stream && v.videoWidth) { const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); img = c }
    else { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; const g = c.getContext('2d'), gr = g.createLinearGradient(0, 0, 0, 900); gr.addColorStop(0, '#8fb8d8'); gr.addColorStop(0.5, '#7fa65a'); gr.addColorStop(1, '#2f4a22'); g.fillStyle = gr; g.fillRect(0, 0, 1200, 900); img = c }
  } catch { const c = document.createElement('canvas'); c.width = 1200; c.height = 900; img = c }
  const a = cats.active
  const p = last ? { ...last, code: codeOf(last), cat: cats.cats[last.i] } : { cat: cats.cats[a], code: nextCode(a), lat: f ? f.lat : -1.38808, lon: f ? f.lon : 120.751422, acc: f ? f.acc : 4, alt: f ? f.alt : 412, heading: heading() ?? 135, epoch: Date.now(), note: 'Contoh catatan', extra: {} }
  Stamp.settings(() => { liveSnap = null; refreshLiveSnap(); drawCamOver(); renderData() }, () => ({ img, p, ctx: ctx() }))
}
async function toJpeg (src, maxSide = 4000) { // normalisasi orientasi + ukuran, hasil JPEG Uint8Array
  const bmp = await createImageBitmap(src, { imageOrientation: 'from-image' })
  const s = Math.min(1, maxSide / Math.max(bmp.width, bmp.height)), c = document.createElement('canvas')
  c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s); c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height)
  const t = document.createElement('canvas'), ts = 320 / Math.max(c.width, c.height); t.width = Math.round(c.width * ts); t.height = Math.round(c.height * ts); t.getContext('2d').drawImage(c, 0, 0, t.width, t.height)
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.92)); bmp.close && bmp.close()
  return { bytes: new Uint8Array(await blob.arrayBuffer()), thumb: t.toDataURL('image/jpeg', 0.7), w: c.width, h: c.height }
}
const exifTags = p => ({ lat: p.lat, lon: p.lon, alt: p.alt, heading: p.heading, acc: p.acc, epoch: p.epoch, desc: (p.cat || cats.cats[p.i]) + ' ' + (p.code || codeOf(p)) + ' | ' + S.proj.name + (S.proj.block ? ' | ' + S.proj.block : ''), artist: S.set.staff })
async function savePhoto (src, pos, extra = {}) {
  const n = (Math.max(0, ...S.photos.map(p => p.n), Prefs.get('maxN', 0))) + 1; Prefs.set('maxN', n)
  const j = await toJpeg(src)
  const p = { n, projectId: S.proj.id, i: cats.active, epoch: pos.t || Date.now(), lat: pos.lat, lon: pos.lon, acc: pos.acc, alt: pos.alt, heading: pos.heading ?? heading(), speed: pos.speed, note: '', extra: {}, thumb: j.thumb, w: j.w, h: j.h, src: extra.src || 'kamera' }
  // potret peta dasar inset saat memotret ikut disimpan, jadi foto ekspor tetap punya peta walau nanti offline
  const o = Stamp.pref
  if (liveSnap && p.lat != null && liveSnap.base === Stamp.insetBase() && liveSnap.span >= 800 / o.insetZoom && Geo.dist(liveSnap, p) < liveSnap.span * 0.2) p.snap = { data: liveSnap.canvas.toDataURL('image/jpeg', 0.82), lat: liveSnap.lat, lon: liveSnap.lon, span: liveSnap.span, base: liveSnap.base, v: 2 }
  p.code = nextCode(p.i); p.uid = Survey.newUid(); p.status = 'Hidup'; if (Survey.isMock()) p.mock = true
  if (S.linkMark && extra.src !== 'galeri') p.markUid = S.linkMark
  S.photos.push(p)
  p.blob = new Blob([Exif.write(j.bytes, exifTags(p))], { type: 'image/jpeg' })
  await DB.put('photos', p)
  renderCats(); renderData(); map.render()
  return p
}
// Salinan foto berinfo geotag (dengan EXIF GPS) ke Galeri HP: Pictures/ImpactGeo/<proyek>/
let galleryQ = Promise.resolve(), galleryWarned = false
const saveRec = p => { const { url, ...rec } = p; return DB.put('photos', rec) }
function toGallery (p) {
  if (!S.set.toGallery || !Exporter.Native.on) return
  galleryQ = galleryQ.then(async () => {
    const FS = Exporter.Native.plugin('Filesystem'); if (!FS) return
    const d = new Date(p.epoch), name = codeOf(p) + '_' + d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '_' + pad(d.getHours()) + pad(d.getMinutes()) + pad(d.getSeconds()) + '.jpg'
    const data = await Exporter.b64(new Blob([await photoBytes(p, true)]))
    const dir = Exporter.safeName(S.proj.name)
    try { await FS.writeFile({ path: 'Pictures/ImpactGeo/' + dir + '/' + name, data, directory: 'EXTERNAL_STORAGE', recursive: true }) } catch (e) {
      try { await FS.writeFile({ path: 'ImpactGeo/Foto/' + dir + '/' + name, data, directory: 'DOCUMENTS', recursive: true }) } catch (e2) { if (!galleryWarned) { galleryWarned = true; toast('Salinan ke Galeri HP gagal: ' + (e2.message || e2), 5000) } }
    }
  }).catch(e => console.warn(e))
}
async function snap () {
  const btn = $('shoot'); if (btn.classList.contains('busy')) return
  const f = S.fix
  if (!f) return toast(S.gpsErr || 'GPS belum terkunci. Tunggu status GPS menunjukkan akurasi, lalu jepret.', 4500)
  const age = (Date.now() - f.t) / 1000
  if (age > 30) return toast('Posisi GPS terakhir ' + Math.round(age) + ' detik lalu, bisa sudah bergeser. Tunggu GPS baru (cari tempat lebih terbuka), lalu jepret.', 5000)
  if (!stream) return toast('Kamera belum siap')
  if (!Survey.mockGuard()) return
  btn.classList.add('busy')
  try {
    let src = null
    $('frame').animate([{ opacity: 0.15 }, { opacity: 1 }], 280)
    if (imgCap) { try { src = await imgCap.takePhoto(photoMax || undefined) } catch (e) { try { src = await imgCap.takePhoto() } catch (e2) { console.warn('takePhoto', e2) } } }
    if (!src) { const v = $('video'), c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); src = c }
    const img = await cropToFrame(src)
    if (await Survey.onSnap(img, f)) return
    const p = await savePhoto(img, { ...f, heading: camHeading() })
    toGallery(p)
    toast(codeOf(p) + ' · ' + cats.cats[p.i] + ' tersimpan' + (f.acc > 15 ? ' (akurasi ±' + Math.round(f.acc) + ' m)' : ''))
    if (Survey.photoFieldsOf().length) photoSheet(p, true)
  } catch (e) { errStore(e) } finally { btn.classList.remove('busy') }
}
$('galleryFile').onchange = async e => {
  const files = [...e.target.files]; e.target.value = ''; if (!files.length) return
  toast('Membaca ' + files.length + ' foto…', 20000)
  const missing = []; let ok = 0
  for (const file of files) {
    try {
      const ex = Exif.read(await file.slice(0, 256 * 1024).arrayBuffer())
      const pos = { lat: ex.lat, lon: ex.lon, acc: ex.acc ?? null, alt: ex.alt ?? null, heading: ex.heading ?? null, t: ex.epoch || file.lastModified }
      const p = await savePhoto(file, pos, { src: 'galeri' })
      if (ex.lat == null) missing.push(p); else ok++
    } catch (err) { console.warn(err) }
  }
  toast(ok + ' foto dengan lokasi dari EXIF' + (missing.length ? ', ' + missing.length + ' tanpa lokasi' : ''), 4000)
  if (missing.length) sheet(missing.length + ' foto tanpa lokasi', '<p>Foto ini tidak menyimpan koordinat GPS. Tentukan lokasinya:</p><button class="wide primary" id=mUseGps>Pakai posisi saya sekarang</button><button class=wide id=mPick>Pilih titik di peta</button><button class=wide id=mLater>Nanti (tidak ikut di SHP)</button>')
  if (missing.length) {
    $('mUseGps').onclick = async () => { if (!S.fix) return toast('GPS belum terkunci'); for (const p of missing) await setPhotoPos(p, S.fix); closeSheet(); toast('Lokasi diisi dari posisi saat ini') }
    $('mPick').onclick = () => { closeSheet(); closeCamera(); startPlacing(missing) }
    $('mLater').onclick = closeSheet
  }
}
async function setPhotoPos (p, pos) {
  Object.assign(p, { lat: pos.lat, lon: pos.lon, acc: pos.acc ?? null, alt: pos.alt ?? null })
  const bytes = new Uint8Array(await p.blob.arrayBuffer()); p.blob = new Blob([Exif.write(bytes, exifTags(p))], { type: 'image/jpeg' })
  const { url, ...rec } = p; await DB.put('photos', rec); map.render(); renderData()
}
function startPlacing (list) {
  S.placing = list; showTab('map'); $('cross').hidden = false; S.follow = false
  $('mapmsg').hidden = false; $('mapmsg').innerHTML = 'Geser peta sampai tanda + tepat di lokasi ' + list.length + ' foto.<div class=row><button class=primary data-act="placeOk">Simpan lokasi</button><button data-act="placeCancel">Batal</button></div>'
}
async function endPlacing (ok) {
  if (ok) { const ll = map.toLatLon(map.w / 2, map.cy()); for (const p of S.placing) await setPhotoPos(p, { lat: ll.lat, lon: ll.lon, acc: null }); toast('Lokasi foto disimpan') }
  S.placing = null; $('cross').hidden = true; $('mapmsg').hidden = true
}

function photoSheet (p, afterSnap = false) {
  let url = URL.createObjectURL(p.blob), stampUrl = null; const fields = Survey.photoFieldsOf()
  sheet(esc(cats.cats[p.i]) + ' · ' + codeOf(p), '<div class=phWrap><img class=photoBig id=phImg data-n="' + p.n + '" src="' + url + '" alt=""><button id=phToggle hidden>Foto asli</button></div>' +
    [['Koordinat', p.lat != null ? fmtCoord(p.lat, p.lon) : 'belum ada'], ['Akurasi', p.acc != null ? '±' + Math.round(p.acc) + ' m' : '—'], ['Waktu', new Date(p.epoch).toLocaleString('id-ID')], ['Sumber', p.src || 'kamera']].map(([a, b]) => '<div class=kv><span>' + a + '</span><b>' + b + '</b></div>').join('') +
    '<label>Jenis<select id=phCat>' + cats.cats.map((c, i) => '<option value="' + i + '"' + (i === p.i ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select></label>' + Survey.photoExtras(p) +
    fields.map((f, k) => '<label>' + esc(f.name) + (f.type === 'choice' ? '<select data-fx="' + k + '"><option value=""></option>' + (f.options || []).map(o => '<option' + ((p.extra || {})[f.name] === o ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select>' : '<input data-fx="' + k + '" ' + (f.type === 'number' ? 'type=number step=any inputmode=decimal' : '') + ' value="' + esc((p.extra || {})[f.name] ?? '') + '">') + '</label>').join('') +
    '<label>Catatan<textarea id=phNote rows=2 maxlength=254>' + esc(p.note || '') + '</textarea></label><button class="wide primary" id=phSave>' + (afterSnap ? 'Simpan & lanjut memotret' : 'Simpan') + '</button>' +
    (afterSnap ? '' : Survey.photoHistory(p) + '<button class=wide id=phMap>Lihat di peta</button><button class=wide id=phShare>Bagikan foto</button><button class="wide danger" id=phDel>Hapus foto</button>') + (p.lowres ? '<p class=muted>Foto ini versi kecil (dipulihkan dari cadangan tanpa foto).</p>' : ''), { onClose: () => { URL.revokeObjectURL(url); stampUrl && URL.revokeObjectURL(stampUrl) } })
  // tampilkan foto dengan info geotag (seperti di kamera & hasil ekspor); tombol untuk melihat foto asli
  ;(async () => {
    try {
      const q = { ...p, code: codeOf(p), cat: cats.cats[p.i] }; q._snapImg = await Stamp.prep(p).catch(() => null)
      const bmp = await createImageBitmap(p.blob), c = document.createElement('canvas'); Stamp.paint(bmp, q, Stamp.pref, ctx(), c, 1600); bmp.close && bmp.close()
      const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.88)); if (!$('phImg') || $('phImg').dataset.n !== String(p.n)) return
      stampUrl = URL.createObjectURL(b); $('phImg').src = stampUrl; $('phToggle').hidden = false
      $('phToggle').onclick = () => { const s = $('phImg').src === stampUrl; $('phImg').src = s ? url : stampUrl; $('phToggle').textContent = s ? 'Dengan info geotag' : 'Foto asli' }
    } catch (e) { console.warn(e) }
  })()
  $('phSave').onclick = async () => {
    if (p.i !== +$('phCat').value) { p.i = +$('phCat').value; p.code = null; p.code = nextCode(p.i); codeVer++ }
    p.i = +$('phCat').value; p.note = $('phNote').value.trim(); p.extra = p.extra || {}; Survey.photoSave(p)
    $('sheet').querySelectorAll('[data-fx]').forEach(el => { p.extra[fields[+el.dataset.fx].name] = el.type === 'number' ? (el.value === '' ? '' : +el.value) : el.value })
    const { url: _, ...rec } = p; await DB.put('photos', rec); closeSheet(); renderCats(); renderData(); map.render(); toast('Disimpan')
  }
  if (afterSnap) return
  Survey.bindHistory()
  $('phMap').onclick = () => { if (p.lat == null) return toast('Foto belum punya lokasi'); closeSheet(); showTab('map'); S.follow = false; map.setView(p.lat, p.lon, Math.max(map.zoom, 18)) }
  $('phShare').onclick = async () => Exporter.saveFile(codeOf(p) + '.jpg', await photoBytes(p), 'image/jpeg')
  $('phDel').onclick = async () => { if (!await ask('Hapus foto?', codeOf(p) + (Survey.visitsOf(p.uid).length ? ' beserta riwayat kunjungannya' : '') + ' akan dihapus permanen dari HP.', 'Hapus', true)) return; await DB.del('photos', p.n); S.photos.splice(S.photos.indexOf(p), 1); codeVer++; await Survey.dropVisits(p.uid); renderData(); renderCats(); map.render() }
}
function setupCats () {
  sheet('Jenis tanaman', '<p class=muted>Centang jenis yang tampil di bawah kamera.</p>' + cats.cats.map((c, i) => '<label class="row line">' + esc(cats.codes[i]) + ' · ' + esc(c) + '<input class=tg type=checkbox' + (cats.enabled[i] ? ' checked' : '') + '></label>').join('') +
    '<button class="wide primary" id=catSave>Simpan pilihan</button><label>Tambah jenis<input id=newCat placeholder="mis. Alpukat" maxlength=30></label><input id=newCode placeholder="Kode 3 huruf, mis. ALP (opsional)" maxlength=5><button class=wide id=catAdd>＋ Tambah</button>')
  $('catSave').onclick = () => { const v = [...document.querySelectorAll('#sheet .tg')].map(e => e.checked); if (!v.includes(true)) return toast('Pilih minimal satu jenis'); cats.enabled = v; if (!v[cats.active]) cats.active = v.indexOf(true); saveCats(); closeSheet(); renderCats() }
  $('catAdd').onclick = () => {
    const c = $('newCat').value.trim(); let k = $('newCode').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (!c || cats.cats.some(x => x.toLowerCase() === c.toLowerCase())) return toast('Isi nama jenis baru')
    if (!k) { const a = c.toUpperCase().replace(/[^A-Z0-9]/g, ''); k = (a[0] + a.slice(1).replace(/[AEIOU]/g, '') + a.slice(1)).slice(0, 3) }
    for (let n = 1; cats.codes.includes(k); n++) k = k.slice(0, 2) + n
    cats.cats.push(c); cats.codes.push(k); cats.enabled.push(true); cats.active = cats.cats.length - 1; saveCats(); renderCats(); setupCats(); toast(c + ' (' + k + ') ditambahkan')
  }
}

// ================= Peta PDF =================
let docFilter = 'all'
async function loadDocs () { S.docs = (await DB.all('docs')).sort((a, b) => b.added - a.added) }
function docCenter (d) { if (!d.georef || !d.georef.bounds) return null; const b = d.georef.bounds; return Merc.unproject((b[0] + b[2]) / 2, (b[1] + b[3]) / 2) }
function renderDocs () {
  const q = $('search').value.toLowerCase(), f = S.fix
  const list = S.docs.filter(d => d.name.toLowerCase().includes(q) && (docFilter === 'all' || (docFilter === 'geo' && d.georef) || (docFilter === 'star' && d.star)))
  $('docs').innerHTML = list.map(d => {
    let dist = ''
    if (f && d.georef && d.georef.bounds) { const me = Merc.project(f.lat, f.lon), b = d.georef.bounds; if (me.x >= b[0] && me.x <= b[2] && me.y >= b[1] && me.y <= b[3]) dist = 'Anda di dalam peta ini'; else { const c = docCenter(d); dist = Geo.fmtDist(Geo.dist(f, c)) + ' dari Anda' } }
    return '<div class=doc data-act="openDoc" data-id="' + d.id + '">' + (d.thumb ? '<img src="' + d.thumb + '" alt="">' : '<div class=noimg></div>') + '<div class=grow><b>' + (d.star ? '★ ' : '') + esc(d.name) + '</b><small>' + (d.size / 1048576).toFixed(1) + ' MB' + (d.pages > 1 ? ' · ' + d.pages + ' hal.' : '') + (dist ? ' · ' + dist : '') + '</small>' +
      (d.error ? '<span class="badge err">Gagal dibaca</span>' : d.processing ? '<span class="badge no">Memproses…</span>' : d.georef ? '<span class="badge geo">Bergeoreferensi</span>' : '<span class="badge no">Belum bergeoreferensi</span>') + '</div><button class=more data-act="docMenu" data-id="' + d.id + '" aria-label="Menu">⋯</button></div>'
  }).join('') || '<div class=empty>' + (S.docs.length ? 'Tidak ada yang cocok.' : 'Belum ada peta. Ketuk "Impor PDF" untuk menambahkan peta PDF atau GeoPDF dari HP.') + '</div>'
}
$('search').oninput = renderDocs
$('pdfFiles').onchange = async e => {
  const files = [...e.target.files]; e.target.value = ''
  for (const file of files) {
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') { toast(file.name + ' bukan PDF'); continue }
    const d = { name: file.name.replace(/\.pdf$/i, ''), size: file.size, added: Date.now(), star: false, page: 1, blob: file, processing: true }
    try { d.id = await DB.put('docs', d) } catch (err) { errStore(err); continue }
    S.docs.unshift(d); renderDocs(); processDoc(d)
  }
}
async function processDoc (d) {
  try {
    const t = await PdfMap.thumbnail(d); d.thumb = t.thumb; d.pages = t.pages; d.view = t.view; d.error = null
    try {
      await needPdfLib()
      const g = await PdfMap.readGeoref(new Uint8Array(await d.blob.arrayBuffer()), (d.page || 1) - 1)
      if (g) { const T = PdfMap.buildTransform(g.pagePts, g.geo); d.georef = { v: 2, B: T.B, source: g.source, frame: g.frame, crs: g.crs, pts: g.pagePts.map((p, i) => ({ page: p, geo: g.geo[i] })) } }
    } catch (e) { console.warn('georef', e) }
  } catch (e) { console.error(e); d.error = String(e && e.message || e) }
  d.processing = false
  if (d.georef) setDocBounds(d)
  await DB.put('docs', d); renderDocs()
  toast(d.error ? d.name + ': gagal dibaca' : d.name + (d.georef ? ' · georeferensi terbaca' : ' · tanpa georeferensi'))
}
function setDocBounds (d, view) {
  view = view || d.view; if (!view || !d.georef) return
  const c = [[view[0], view[1]], [view[2], view[1]], [view[2], view[3]], [view[0], view[3]]].map(([x, y]) => PdfMap.M.ap(d.georef.B, x, y))
  d.georef.bounds = [Math.min(...c.map(v => v[0])), Math.min(...c.map(v => v[1])), Math.max(...c.map(v => v[0])), Math.max(...c.map(v => v[1]))]
}
// Georeferensi yang disimpan versi ≤3.3 bisa terbalik (BBox ArcGIS, ikat 2 titik): dihitung ulang sekali
async function fixGeoref (d) {
  if (!d.georef || d.georef.v === 2) return
  try {
    let T
    if (/manual/i.test(d.georef.source)) T = PdfMap.buildTransform(d.georef.pts.map(p => p.page), d.georef.pts.map(p => p.geo))
    else { await needPdfLib(); const g = await PdfMap.readGeoref(new Uint8Array(await d.blob.arrayBuffer()), (d.page || 1) - 1); if (!g) return; T = PdfMap.buildTransform(g.pagePts, g.geo); d.georef.pts = g.pagePts.map((p, i) => ({ page: p, geo: g.geo[i] })) }
    d.georef.B = T.B; d.georef.v = 2; setDocBounds(d); await DB.put('docs', d)
  } catch (e) { console.warn('fixGeoref', e) }
}
async function openDoc (id) {
  const d = S.docs.find(x => x.id === id); if (!d) return
  if (d.processing) return toast('Masih diproses…')
  showTab('map'); toast('Membuka ' + d.name + '…', 15000)
  try {
    if (S.pdfLayer && S.pdfLayer.doc.id !== id) PdfMap.forget(S.pdfLayer.doc.id)
    await fixGeoref(d)
    const L = await PdfMap.makeLayer(d, { opacity: d.georef ? Prefs.get('pdfOp', 1) : 1 })
    S.pdfLayer = L; Prefs.set('activePdf', id)
    if (!L.geo) { if (S.baseBeforePdf == null) S.baseBeforePdf = map.base; map.setBase('none'); $('attr').textContent = '' } else if (S.baseBeforePdf != null) { map.setBase(S.baseBeforePdf); S.baseBeforePdf = null; $('attr').textContent = map.attribution }
    map.setPdf(L); S.follow = false; $('followBtn').classList.remove('on')
    const [x0, y0, x1, y1] = L.bounds
    const f = S.fix, me = f && Merc.project(f.lat, f.lon)
    if (L.geo && me && me.x >= x0 && me.x <= x1 && me.y >= y0 && me.y <= y1) map.setView(f.lat, f.lon, Math.max(16, Math.min(L.maxZoom, 18))); else map.fitMerc(x0, y0, x1, y1, 16)
    renderPdfBar(); L.ready.then(() => toast(d.name + ' terbuka' + (L.geo ? '' : ' · belum bergeoreferensi'))).catch(e => toast('Sebagian halaman gagal digambar: ' + e.message, 5000))
  } catch (e) { console.error(e); toast('PDF gagal dibuka: ' + (e && e.message || e), 6000) }
}
function renderPdfBar () {
  const L = S.pdfLayer; $('pdfbar').hidden = !L
  $('mapview').classList.toggle('haspdf', !!L)
  if (!L) return
  $('pdfName').textContent = (L.geo ? '🗺 ' : '📄 ') + L.doc.name + (L.geo ? '' : ' · belum diikat')
}
function closePdf () {
  if (!S.pdfLayer) return
  PdfMap.forget(S.pdfLayer.doc.id); S.pdfLayer = null; Prefs.set('activePdf', null); map.setPdf(null)
  if (S.baseBeforePdf != null) { map.setBase(S.baseBeforePdf); S.baseBeforePdf = null }
  $('attr').textContent = map.attribution; renderPdfBar(); if (S.fix) map.setView(S.fix.lat, S.fix.lon)
}
function docMenu (id) {
  const d = S.docs.find(x => x.id === id); if (!d) return
  sheet(esc(d.name), (d.georef ? '<div class=kv><span>Georeferensi</span><b>' + esc(d.georef.source) + '</b></div>' + (d.georef.err != null ? '<div class=kv><span>Selisih titik ikat</span><b>±' + d.georef.err.toFixed(1) + ' m</b></div>' : '') : '<p class=muted>PDF ini belum punya georeferensi. Ikat ke koordinat agar posisi GPS tampil di atasnya.</p>') + (d.error ? '<p class=muted>Kesalahan: ' + esc(d.error) + '</p>' : '') +
    '<div class=opts><button id=dOpen>Buka di peta</button><button id=dTie>' + (d.georef ? 'Ikat ulang ke koordinat' : 'Ikat ke koordinat (2+ titik)') + '</button>' + (d.pages > 1 ? '<button id=dPage>Pilih halaman<small>hal. ' + (d.page || 1) + ' dari ' + d.pages + '</small></button>' : '') + '<button id=dStar>' + (d.star ? 'Hapus dari favorit' : 'Jadikan favorit') + '</button><button id=dRename>Ganti nama</button>' + (d.error ? '<button id=dRetry>Coba baca ulang</button>' : '') + '<button id=dDel class=danger>Hapus peta</button></div>')
  $('dOpen').onclick = () => { closeSheet(); openDoc(d.id) }
  $('dTie').onclick = async () => { closeSheet(); await openDoc(d.id); startTie() }
  if ($('dPage')) $('dPage').onclick = async () => { const n = +prompt('Halaman (1–' + d.pages + ')', d.page || 1); if (n >= 1 && n <= d.pages) { d.page = n; d.georef = null; d.processing = true; await DB.put('docs', d); closeSheet(); renderDocs(); PdfMap.forget(d.id); processDoc(d) } }
  $('dStar').onclick = async () => { d.star = !d.star; await DB.put('docs', d); closeSheet(); renderDocs() }
  $('dRename').onclick = async () => { const n = prompt('Nama peta', d.name); if (n && n.trim()) { d.name = n.trim(); await DB.put('docs', d); closeSheet(); renderDocs(); renderPdfBar() } }
  if ($('dRetry')) $('dRetry').onclick = () => { d.processing = true; closeSheet(); renderDocs(); processDoc(d) }
  $('dDel').onclick = async () => { if (!await ask('Hapus peta?', esc(d.name) + ' akan dihapus dari HP.', 'Hapus', true)) return; if (S.pdfLayer && S.pdfLayer.doc.id === d.id) closePdf(); await DB.del('docs', d.id); S.docs.splice(S.docs.indexOf(d), 1); renderDocs() }
}
// ---- ikat manual ----
function startTie () {
  if (!S.pdfLayer) return
  S.tie = { pts: [] }; $('cross').hidden = false; S.follow = false; renderTie()
}
function renderTie () {
  const n = S.tie.pts.length
  $('mapmsg').hidden = false
  $('mapmsg').innerHTML = '<b>Ikat peta · ' + n + ' titik</b><br>Geser PDF sampai tanda + tepat di titik yang koordinatnya diketahui (simpang jalan, patok, grid koordinat), lalu tandai. Minimal 2 titik, 3–4 lebih akurat.<div class=row><button class=primary data-act="tieMark">Tandai titik ini</button>' + (n >= 2 ? '<button class=primary data-act="tieDone">Selesai</button>' : '') + (n ? '<button data-act="tieUndo">Urung</button>' : '') + '<button data-act="tieCancel">Batal</button></div>'
  layoutMap()
}
function tieMark () {
  const m = map.screenToMerc(map.w / 2, map.cy()), page = S.pdfLayer.mercToPage(m.x, m.y)
  sheet('Koordinat titik ' + (S.tie.pts.length + 1), '<p class=muted>Ketik koordinat dari peta (grid/label), atau pakai GPS bila Anda berdiri tepat di titik ini.</p><label>Koordinat<input id=tieIn placeholder="-1.388080, 120.751422  ·  51S 249797 9846456" autocomplete=off></label><small>Bisa desimal, derajat-menit-detik, atau UTM.</small><button class="wide primary" id=tieOk>Simpan titik</button><button class=wide id=tieGps>Pakai posisi GPS saya</button>')
  const add = g => { S.tie.pts.push({ page, geo: { lat: g.lat, lon: g.lon } }); closeSheet(); renderTie(); map.render() }
  $('tieOk').onclick = () => { const g = Geo.parse($('tieIn').value); if (!g) return toast('Format koordinat tidak dikenali'); add(g) }
  $('tieGps').onclick = () => { if (!S.fix) return toast('GPS belum terkunci'); add(S.fix) }
}
async function endTie (ok) {
  const t = S.tie; S.tie = null; $('cross').hidden = true; $('mapmsg').hidden = true
  if (!ok || !S.pdfLayer) return map.render()
  const d = S.pdfLayer.doc, T = PdfMap.buildTransform(t.pts.map(p => p.page), t.pts.map(p => p.geo))
  const errM = T.err * 40075016.7 * Math.cos((t.pts[0].geo.lat) * Math.PI / 180)
  d.georef = { v: 2, B: T.B, source: 'Ikat manual (' + t.pts.length + ' titik)', pts: t.pts, err: t.pts.length > 2 ? errM : null }
  setDocBounds(d, S.pdfLayer.page.view); await DB.put('docs', d)
  await openDoc(d.id)
  toast('Peta terikat' + (t.pts.length > 2 ? ' · selisih maks ±' + errM.toFixed(1) + ' m' : '') + '. Posisi GPS kini tampil di peta.', 5000)
}

// ================= Beranda & Hasil =================
function renderData () {
  if (!S.proj) return
  const tot = S.tracks.reduce((s, t) => s + trackLen(t), 0), n = S.photos.length
  $('dashProject').textContent = S.proj.name
  $('dashBlock').textContent = (S.proj.block ? S.proj.block + ' · ' : '') + 'ganti / ubah proyek'
  $('mapTitle').textContent = S.proj.name + (S.proj.block ? ' · ' + S.proj.block : '')
  const metrics = S.rec ? [[Geo.fmtDist(S.rec.distance), 'Jarak'], [Geo.fmtDur(activeMs(S.rec)), 'Durasi'], [S.marks.length, 'Titik'], [n, 'Foto']] : [[Geo.fmtDist(tot), 'Panjang jalur'], [S.tracks.length, 'Jalur'], [S.marks.length, 'Titik'], [n, 'Foto']]
  $('metrics').innerHTML = metrics.map(([a, b]) => '<div><b>' + a + '</b><small>' + b + '</small></div>').join('')
  $('summary').innerHTML = [[S.tracks.length, 'Jalur'], [Geo.fmtDist(tot), 'Panjang'], [S.marks.length, 'Titik'], [n, 'Foto']].map(([a, b]) => '<div><b>' + a + '</b><small>' + b + '</small></div>').join('')
  $('recapSub').textContent = S.proj.name + (S.proj.block ? ' · ' + S.proj.block : '')
  $('species').innerHTML = n ? cats.cats.map((c, i) => { const k = S.photos.filter(p => p.i === i).length; return k ? '<div class=species><strong>' + esc(c) + '</strong> · ' + k + ' foto<div><i style="width:' + 100 * k / n + '%"></i></div></div>' : '' }).join('') : '<small>Belum ada foto. Buka Foto Geotag untuk mulai.</small>'
  $('dashMarks').textContent = S.marks.length ? S.marks.length + ' titik · ' + [...new Set(S.marks.map(m => m.cat).filter(Boolean))].slice(0, 3).join(', ') : 'Patok, batas, sumber air…'
  $('dashPhotos').textContent = n ? n + ' foto · ' + cats.cats.filter((c, i) => S.photos.some(p => p.i === i)).length + ' jenis' : 'Foto berkoordinat per jenis'
  $('rTracks').textContent = S.tracks.length + ' jalur · ' + Geo.fmtDist(tot); $('rMarks').textContent = S.marks.length + ' titik'; $('rPhotos').textContent = n + ' foto' + (S.photos.some(p => p.lat == null) ? ' · ada foto tanpa lokasi' : '')
  const has = S.tracks.some(t => t.points.length > 1) || S.marks.length || S.photos.some(p => p.lat != null) || Survey.hasData()
  Survey.renderBackupNote()
  const trs = S.photos.filter(p => p.lat != null); if ($('dashMon')) { const st = trs.reduce((c, p) => { c[Survey.statusOf(p)]++; return c }, { Hidup: 0, Merana: 0, Mati: 0, Hilang: 0 }); $('dashMon').textContent = trs.length ? trs.length + ' tanaman · hidup ' + Math.round(100 * (st.Hidup + st.Merana) / trs.length) + '% · ' + S.visits.length + ' kunjungan' : 'Cek ulang kondisi tanaman, persen tumbuh' }
  if ($('dashArea')) $('dashArea').textContent = (S.polys.length || S.plots.length) ? S.polys.length + ' area · ' + S.plots.length + ' plot contoh' : 'Rekam batas area, plot contoh kerapatan'
  document.querySelectorAll('#recap [data-ex]').forEach(b => { b.disabled = ['csv', 'pdf', 'cat'].includes(b.dataset.ex) ? !(n || (b.dataset.ex === 'csv' && S.marks.length)) : !has })
  $('tip').textContent = has ? 'Info geotag pada foto: ' + (S.set.stampOn ? 'aktif' : 'nonaktif') + ' · file tersimpan di Documents/ImpactGeo' : 'Rekam jalur, tandai titik, atau ambil foto untuk mengaktifkan ekspor.'
  $('count').textContent = n
}
function tracksSheet () {
  sheet('Jalur tracking', S.tracks.slice().reverse().map(t => '<div class=item data-act="trackSheet" data-id="' + t.id + '"><div class=ic>' + (t === S.rec ? '●' : '〰') + '</div><div class=grow><b>' + esc(t.name) + '</b><small>' + Geo.fmtDist(trackLen(t)) + ' · ' + Geo.fmtDur(activeMs(t)) + ' · ' + t.points.length + ' titik' + (t === S.rec ? ' · ' + (t.state === 1 ? 'merekam' : 'dijeda') : '') + '</small></div><b>›</b></div>').join('') || '<p class=muted>Belum ada jalur. Buka Peta lalu tekan Mulai tracking.</p>')
}
function marksSheet () {
  sheet('Titik lapangan', S.marks.slice().reverse().map(m => '<div class=item data-act="markOpen" data-id="' + m.id + '"><div class=ic>⚑</div><div class=grow><b>' + esc(m.name) + '</b><small>' + esc(m.cat ? m.cat + ' · ' : '') + fmtCoord(m.lat, m.lon) + '</small></div><b>›</b></div>').join('') + '<button class="wide primary" data-act="addMark">＋ Tandai titik di posisi saya</button><p class=muted>Bisa juga: tahan lama di peta untuk menandai lokasi lain.</p>')
}
// Titik Foto: setiap foto = satu titik koordinat (sama dengan layer Titik_Foto di SHP/ArcGIS)
let albumView = 'list', albumCat = -1
function albumSheet () {
  const all = S.photos.slice().reverse(), list = all.filter(p => albumCat < 0 || p.i === albumCat), noLoc = S.photos.filter(p => p.lat == null).length
  const chips = '<div class=chips><button data-acat="-1" class="' + (albumCat < 0 ? 'on' : '') + '">Semua · ' + S.photos.length + '</button>' + cats.cats.map((c, i) => { const n = S.photos.filter(p => p.i === i).length; return n ? '<button data-acat="' + i + '" class="' + (albumCat === i ? 'on' : '') + '">' + esc(c) + ' · ' + n + '</button>' : '' }).join('') + '</div>'
  const item = p => '<div class=pitem data-act="photoOpen" data-n="' + p.n + '"><img src="' + p.thumb + '" loading=lazy alt=""><div class=grow><b>' + codeOf(p) + ' · ' + esc(cats.cats[p.i]) + '</b><small>' + (p.lat != null ? fmtCoord(p.lat, p.lon) + (p.acc != null ? ' · ±' + Math.round(p.acc) + ' m' : '') : '<span class=warn>⚠ belum ada koordinat</span>') + '</small><small>' + new Date(p.epoch).toLocaleString('id-ID', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + (p.note ? ' · ' + esc(p.note.slice(0, 40)) : '') + '</small></div>' + (p.lat != null ? '<button class=go data-act="photoMap" data-n="' + p.n + '" aria-label="Lihat di peta">⌖</button>' : '') + '</div>'
  sheet('Titik Foto · ' + S.photos.length, S.photos.length ? chips +
    '<div class=row style="margin:4px 0 8px"><small class=muted>' + (noLoc ? noLoc + ' foto tanpa koordinat (tidak ikut SHP)' : 'Semua foto punya koordinat') + '</small><span><button class=link data-act="albumView">' + (albumView === 'list' ? 'Kisi' : 'Daftar') + '</button></span></div>' +
    (albumView === 'list' ? list.slice(0, 400).map(item).join('') : '<div class=grid>' + list.slice(0, 400).map(p => '<div class=ph data-act="photoOpen" data-n="' + p.n + '"><img src="' + p.thumb + '" loading=lazy alt=""><span>' + codeOf(p) + (p.lat == null ? ' ⚠' : '') + '</span></div>').join('') + '</div>') +
    '<button class="wide primary" data-act="photosOnMap">Lihat semua titik foto di peta</button>' + (albumCat >= 0 ? '<button class=wide data-act="zipCat" data-i="' + albumCat + '">↓ ZIP ' + esc(cats.cats[albumCat]) + ' (SHP + foto)</button>' : '')
    : '<p class=muted>Belum ada foto. Buka tab Geotag, pilih jenis, lalu tekan tombol putih.</p>')
  $('sheet').querySelectorAll('[data-acat]').forEach(b => { b.onclick = () => { albumCat = +b.dataset.acat; albumSheet() } })
}
function trackSheet (t) {
  sheet(esc(t.name), [['Panjang', Geo.fmtDist(trackLen(t))], ['Durasi aktif', Geo.fmtDur(activeMs(t))], ['Titik GPS', t.points.length], ['Mulai', t.points[0] ? new Date(t.points[0].t).toLocaleString('id-ID') : '—'], ['Selesai', t.points.length ? new Date(t.points.at(-1).t).toLocaleString('id-ID') : '—']].map(([a, b]) => '<div class=kv><span>' + a + '</span><b>' + b + '</b></div>').join('') +
    '<button class="wide primary" id=tShow>Lihat di peta</button><button class=wide id=tGpx>Ekspor GPX jalur ini</button><button class=wide id=tRen>Ganti nama</button>' + (t === S.rec ? '' : '<button class="wide danger" id=tDel>Hapus jalur</button>'))
  $('tShow').onclick = () => { closeSheet(); showTab('map'); S.follow = false; if (t.points.length) map.fitBounds(t.points) }
  $('tGpx').onclick = () => Exporter.saveFile(Exporter.safeName(t.name) + '.gpx', Exporter.buildGPX({ title: t.name, tracks: [t], photos: [], marks: [] }), 'application/gpx+xml')
  $('tRen').onclick = async () => { const n = prompt('Nama jalur', t.name); if (n && n.trim()) { t.name = n.trim(); await DB.put('tracks', trackMeta(t)); closeSheet(); renderData() } }
  if ($('tDel')) $('tDel').onclick = async () => { if (!await ask('Hapus jalur?', esc(t.name) + ' (' + t.points.length + ' titik GPS) akan dihapus.', 'Hapus', true)) return; await DB.delBy('points', 'trackId', t.id); await DB.del('tracks', t.id); S.tracks.splice(S.tracks.indexOf(t), 1); renderData(); map.render() }
}
function projectsSheet () {
  sheet('Proyek', '<div class=opts>' + S.projects.map(p => '<button data-pid="' + p.id + '">' + esc(p.name) + (p.block ? ' · ' + esc(p.block) : '') + '<small>' + (p.id === S.proj.id ? '✓ aktif' : 'buka') + '</small></button>').join('') + '</div>' +
    '<button class="wide primary" id=pNew>＋ Proyek baru</button><button class=wide id=pEdit>Ubah proyek aktif</button><button class=wide id=pFields>Kolom atribut tambahan</button>' + (S.projects.length > 1 ? '<button class="wide danger" id=pDel>Hapus proyek aktif</button>' : ''))
  $('sheet').querySelectorAll('[data-pid]').forEach(b => { b.onclick = async () => { if (S.rec && S.rec.state === 1) return toast('Jeda/selesaikan rekaman dulu'); closeSheet(); await openProject(S.projects.find(p => p.id === +b.dataset.pid)) } })
  $('pNew').onclick = () => projectForm(null); $('pEdit').onclick = () => projectForm(S.proj); $('pFields').onclick = fieldsSheet
  if ($('pDel')) $('pDel').onclick = async () => {
    if (!await ask('Hapus proyek?', 'Proyek "' + esc(S.proj.name) + '" beserta ' + S.tracks.length + ' jalur, ' + S.marks.length + ' titik, ' + S.photos.length + ' foto, ' + S.polys.length + ' area, ' + S.plots.length + ' plot, dan ' + S.visits.length + ' kunjungan akan dihapus permanen. Ekspor atau buat cadangan dulu.', 'Hapus permanen', true)) return
    const id = S.proj.id
    for (const t of S.tracks) { await DB.delBy('points', 'trackId', t.id); await DB.del('tracks', t.id) }
    await DB.delBy('photos', 'projectId', id); await DB.delBy('marks', 'projectId', id); for (const s of ['polys', 'plots', 'visits']) await DB.delBy(s, 'projectId', id); await DB.del('projects', id)
    S.rec = null; afterStateChange(null); await loadProjects()
  }
}
function projectForm (p) {
  sheet(p ? 'Ubah proyek' : 'Proyek baru', '<label>Nama proyek<input id=pfName value="' + esc(p ? p.name : '') + '" placeholder="mis. Rehab DAS Mayoa" maxlength=60></label><label>Blok / lokasi<input id=pfBlock value="' + esc(p ? p.block : '') + '" placeholder="mis. Blok A · Poso" maxlength=30></label><button class="wide primary" id=pfSave>Simpan</button>')
  $('pfSave').onclick = async () => {
    const name = $('pfName').value.trim(); if (!name) return toast('Isi nama proyek')
    if (p) { p.name = name; p.block = $('pfBlock').value.trim(); await DB.put('projects', p); closeSheet(); refreshAll() } else {
      if (S.rec && S.rec.state === 1) return toast('Jeda/selesaikan rekaman dulu')
      const np = { name, block: $('pfBlock').value.trim(), created: Date.now(), fields: S.proj ? S.proj.fields || [] : [] }; np.id = await DB.put('projects', np); S.projects.push(np); closeSheet(); await openProject(np); toast('Proyek ' + name + ' dibuat')
    }
  }
}
function fieldsSheet () {
  const F = S.proj.fields = S.proj.fields || []
  const FOR = { photo: 'titik foto', mark: 'titik lapangan', both: 'foto & titik' }
  sheet('Kolom atribut tambahan', '<p class=muted>Diisi saat memotret / menandai titik dan ikut ke atribut SHP, Excel, CSV. Contoh: TINGGI_CM, DIAMETER, PEMILIK.</p>' + (F.map((f, i) => '<div class="row line" style="display:flex;justify-content:space-between;align-items:center"><span><b>' + esc(f.name) + '</b> · ' + ({ text: 'teks', number: 'angka', choice: 'pilihan: ' + esc((f.options || []).join(', ')) }[f.type]) + '<br><small>untuk ' + FOR[f.for || 'photo'] + '</small></span><button data-fdel="' + i + '">Hapus</button></div>').join('') || '<p class=muted>Belum ada.</p>') +
    '<label>Nama kolom<input id=fName maxlength=10 placeholder="mis. PEMILIK"></label><label>Berlaku untuk<select id=fFor><option value=photo>Titik foto</option><option value=mark>Titik lapangan</option><option value=both>Keduanya</option></select></label><label>Jenis<select id=fType><option value=text>Teks</option><option value=number>Angka</option><option value=choice>Pilihan</option></select></label><label id=fOptL hidden>Pilihan (pisahkan dengan koma)<input id=fOpt placeholder="Hidup, Merana, Mati"></label><button class="wide primary" id=fAdd>＋ Tambah kolom</button>')
  $('fType').onchange = () => { $('fOptL').hidden = $('fType').value !== 'choice' }
  $('sheet').querySelectorAll('[data-fdel]').forEach(b => { b.onclick = async () => { F.splice(+b.dataset.fdel, 1); await DB.put('projects', S.proj); fieldsSheet() } })
  $('fAdd').onclick = async () => {
    const name = $('fName').value.trim().toUpperCase().replace(/[^A-Z0-9_]/g, '_'); if (!name) return toast('Isi nama kolom')
    if (F.some(f => f.name === name)) return toast('Nama kolom sudah ada')
    F.push({ name, for: $('fFor').value, type: $('fType').value, options: $('fType').value === 'choice' ? $('fOpt').value.split(',').map(s => s.trim()).filter(Boolean) : [] })
    await DB.put('projects', S.proj); fieldsSheet(); renderData()
  }
}
function settingsSheet () {
  const s = S.set
  sheet('Pengaturan', '<label>Nama petugas<input id=sStaff value="' + esc(s.staff) + '" maxlength=40 placeholder="Masuk ke atribut PETUGAS"></label>' +
    '<label class="row line">Format koordinat<select id=sFmt><option value=dd>Desimal</option><option value=dms>Derajat-menit-detik</option><option value=utm>UTM</option></select></label>' +
    '<label class="row line">Batas akurasi tracking<select id=sAcc><option value=20>20 m</option><option value=30>30 m</option><option value=50>50 m</option><option value=100>100 m</option></select></label>' +
    '<label class="row line">Jarak minimal antar titik jalur<select id=sDist><option value=1>1 m</option><option value=3>3 m</option><option value=5>5 m</option><option value=10>10 m</option></select></label>' +
    '<label class="row line">Huruf besar<input type=checkbox id=sBig' + (s.big ? ' checked' : '') + '></label><label class="row line">Pasang info geotag pada foto ekspor<input type=checkbox id=sStamp' + (s.stampOn ? ' checked' : '') + '></label><label class="row line">Simpan salinan foto ke Galeri HP<input type=checkbox id=sGal' + (s.toGallery ? ' checked' : '') + '></label>' +
    '<label class="row line">Cadangan otomatis harian<input type=checkbox id=sAuto' + (s.autoBackup ? ' checked' : '') + '></label><label class="row line">Sertakan foto di cadangan otomatis<input type=checkbox id=sAutoPh' + (s.autoPhotos ? ' checked' : '') + '></label><label class="row line">Tolak foto & titik saat GPS palsu terdeteksi<input type=checkbox id=sMock' + (s.blockMock ? ' checked' : '') + '></label>' +
    '<div class=opts><button id=sStampCfg>Pengaturan geotag foto<small>isi, huruf, latar, koordinat, kompas, peta inset</small></button><button id=sCats>Jenis tanaman</button><button id=sHelp>Panduan singkat</button></div><button class="wide primary" id=sSave>Simpan</button><p class="muted center">ImpactGeo Studio 3.4</p>')
  $('sFmt').value = s.coordFmt; $('sAcc').value = s.accLimit; $('sDist').value = s.minDist
  $('sSave').onclick = () => { s.staff = $('sStaff').value.trim(); s.coordFmt = $('sFmt').value; s.accLimit = +$('sAcc').value; s.minDist = +$('sDist').value; s.big = $('sBig').checked; s.stampOn = $('sStamp').checked; s.toGallery = $('sGal').checked; s.autoBackup = $('sAuto').checked; s.autoPhotos = $('sAutoPh').checked; s.blockMock = $('sMock').checked; saveSet(); closeSheet(); renderPanel(); renderData(); toast('Pengaturan disimpan') }
  $('sStampCfg').onclick = () => geotagSettings(); $('sCats').onclick = setupCats; $('sHelp').onclick = helpSheet
}
function helpSheet () {
  sheet('Panduan singkat', '<p><b>Peta & Tracking</b> · Tekan Mulai tracking. Rekaman tetap berjalan saat layar mati. Tarik panel bawah, putar peta dengan dua jari, ketuk kompas untuk kembali ke utara. Layer: OSM / Satelit, layer batas (KML, SHP, GeoJSON, GPX), peta offline.</p><p><b>Area & Plot</b> · Tombol "Area / Plot": rekam batas area sambil berjalan atau ketuk sudutnya di peta (luas dalam ha), dan buat plot contoh lingkaran/persegi untuk menghitung kerapatan dan persen hidup.</p><p><b>Titik</b> · Tandai lokasi dengan nama, kategori, kolom tambahan, foto, dan kunjungan ulang.</p><p><b>Geotag</b> · Pilih jenis, tekan tombol putih. Info geotag tampil langsung di kamera dan terpasang di foto. HP dimiringkan = foto mendatar.</p><p><b>Monitoring</b> · Buka tanaman (titik foto) lalu "Kunjungi ulang": pilih Hidup / Merana / Mati / Hilang, isi tinggi, ambil foto kunjungan. Rekap persen tumbuh per blok dan per jenis ada di Hasil.</p><p><b>Peta PDF</b> · Impor PDF/GeoPDF; PDF biasa bisa diikat ke 2–4 titik koordinat.</p><p><b>Hasil</b> · Ekspor SHP, KMZ, Excel, GPX, GeoJSON, CSV, laporan PDF. Cadangan otomatis harian, dan gabungkan cadangan petugas lain ke satu proyek tanpa duplikat.</p>')
}

// ================= Ekspor =================
function exportData (sel = {}) {
  const c = ctx()
  const photos = S.photos.filter(p => p.lat != null && (sel.cat == null || p.i === sel.cat)).map(p => ({ ...Survey.enrichPhoto(p), code: codeOf(p), cat: cats.cats[p.i], kode: cats.codes[p.i] }))
  const marks = sel.cat == null ? S.marks.map(Survey.enrichMark) : []
  const tracks = sel.cat == null ? S.tracks.filter(t => t.points.length > 1).map(t => ({ ...t, activeMs: activeMs(t), ctx: c })) : []
  return { c, photos, marks, tracks, title: c.project + (c.block ? ' ' + c.block : ''), rowsPhoto: photos.map(p => Exporter.photoRow(p, c)), rowsMark: marks.map(m => Exporter.markRow(m, c)) }
}
const today = () => Exporter.isoLocal(Date.now()).slice(0, 10) // tanggal lokal HP, bukan UTC
const fname = ext => Exporter.safeName(S.proj.name + (S.proj.block ? '_' + S.proj.block : '')) + '_' + today() + ext
async function photoBytes (p, stamp = S.set.stampOn) { // JPEG ber-EXIF GPS, dengan info geotag bila diaktifkan
  const q = { ...p, code: p.code || codeOf(p), cat: p.cat || cats.cats[p.i] }
  let bytes = new Uint8Array(await p.blob.arrayBuffer())
  if (stamp) {
    const orig = S.photos.find(x => x.n === p.n) || p
    const sn = await Stamp.prep(orig).catch(() => null); if (sn && sn.fresh && orig.n) saveRec(orig).catch(() => {})
    q._snapImg = sn
    const bmp = await createImageBitmap(p.blob), c = document.createElement('canvas')
    Stamp.paint(bmp, q, Stamp.pref, ctx(), c); bmp.close && bmp.close()
    bytes = new Uint8Array(await (await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9))).arrayBuffer())
    c.width = c.height = 0
  }
  return Exif.write(bytes, exifTags(q))
}
async function busy (label, fn) {
  const d = $('sheet'); sheet(label, '<div class=progress><i id=bp></i></div><small id=bt>Menyiapkan…</small>')
  const prog = (k, n, t) => { $('bp') && ($('bp').style.width = (100 * k / Math.max(1, n)) + '%'); $('bt') && ($('bt').textContent = t || (k + ' / ' + n)) }
  try { await fn(prog); closeSheet() } catch (e) { console.error(e); if (d.open) $('bt').textContent = 'Gagal: ' + (e && e.message || e); else toast('Gagal: ' + (e && e.message || e), 6000) }
}
async function addPhotos (z, photos, prog, dir = 'foto/') { for (let k = 0; k < photos.length; k++) { z.add(dir + photos[k].code + '.jpg', await photoBytes(photos[k]), true); prog(k + 1, photos.length, 'Foto ' + (k + 1) + ' / ' + photos.length) } }
function readme (E) { return 'ImpactGeo Studio 3.4\r\nProyek: ' + E.c.project + '\r\nBlok: ' + (E.c.block || '-') + '\r\nPetugas: ' + (E.c.staff || '-') + '\r\nDibuat: ' + Exporter.isoLocal(Date.now()) + '\r\nSistem koordinat: WGS 84 (EPSG:4326); kolom X_UTM/Y_UTM dalam zona UTM masing-masing.\r\n\r\nTitik_Foto.shp      lokasi foto geotag (kolom FOTO = alamat foto relatif)\r\nTitik_Lapangan.shp  titik yang ditandai\r\nJalur_Tracking.shp  jalur GPS\r\nArea_Poligon.shp    area yang direkam (luas ha, keliling)\r\nPlot_Contoh.shp     plot contoh (kerapatan, persen hidup)\r\nKunjungan.shp       kunjungan ulang / monitoring (status, tinggi)\r\nfoto_kunjungan/     foto kunjungan ulang (paket lengkap)\r\n*_Tabel.xlsx        semua tabel + Rekap_Blok, Rekap_Jenis (persen tumbuh)\r\nfoto/               foto JPG ber-EXIF GPS (WGS 84)\r\n\r\nMEMBUKA DI ArcGIS Pro\r\n1. Ekstrak ZIP ini dulu (jangan dibuka langsung dari dalam ZIP).\r\n2. Cara A - langsung dari foto: Analysis > Tools > cari "GeoTagged Photos To Points".\r\n   Input Folder = folder foto, centang Add Photos As Attachments, Run.\r\n   Hasilnya titik per foto (kolom Path, Name, DateTime, Direction) dan fotonya muncul di popup.\r\n3. Cara B - dengan atribut lengkap: Add Data > Titik_Foto.shp (proyeksi sudah ada di .prj).\r\n   Kolom FOTO berisi alamat foto relatif, misalnya foto/MRN-0001.jpg.\r\n\r\nQGIS: Processing > Import Geotagged Photos, atau tambahkan Titik_Foto.shp.\r\n' }
async function kmz (E, prog, z0) {
  const z = z0 || Exporter.zipStream()
  z.add('doc.kml', Exporter.buildKML(kmlArgs(E)))
  await addPhotos(z, E.photos, prog)
  return z
}
async function reportPDF (E, prog) {
  await needPdfLib()
  const { PDFDocument, StandardFonts, rgb } = PDFLib
  const doc = await PDFDocument.create(), bold = await doc.embedFont(StandardFonts.HelveticaBold), reg = await doc.embedFont(StandardFonts.Helvetica)
  const clean = s => String(s ?? '').replace(/[^\x20-\x7E\u00A0-\u00FF]/g, '')
  const vio = rgb(0.29, 0.18, 0.62), gray = rgb(0.35, 0.36, 0.42)
  // halaman rekap persen tumbuh (per blok & per jenis)
  const T = Survey.recapRows(Survey.recapData())
  if (T.blok.length) {
    const page = doc.addPage([595, 842]); let y = 800
    const line = (cells, xs, f = reg, sz = 10, col) => { cells.forEach((c, i) => page.drawText(clean(c).slice(0, i ? 14 : 34), { x: xs[i], y, size: sz, font: f, color: col })); y -= sz + 7 }
    page.drawText('ImpactGeo  |  REKAP PERSEN TUMBUH', { x: 40, y, size: 10, font: bold, color: vio }); y -= 28
    page.drawText(clean([E.c.project, E.c.block].filter(Boolean).join('  ·  ')), { x: 40, y, size: 16, font: bold }); y -= 18
    page.drawText(clean('Per ' + Exporter.isoLocal(Date.now()).slice(0, 10) + ' · hidup = hidup + merana · status dari kunjungan terakhir'), { x: 40, y, size: 9.5, font: reg, color: gray }); y -= 26
    const xs = [40, 250, 310, 360, 410, 460, 510]
    line(['Blok', 'Pohon', 'Hidup', 'Merana', 'Mati', 'Hilang', '% hidup'], xs, bold, 10, gray)
    for (const r of T.blok) { if (y < 120) break; line([r.BLOK, r.JML_POHON, r.HIDUP, r.MERANA, r.MATI, r.HILANG, r.PERSEN_HDP + '%'], xs) }
    y -= 14; line(['Jenis', 'Pohon', 'Hidup', 'Merana', 'Mati', 'Hilang', '% hidup'], xs, bold, 10, gray)
    for (const r of T.jenis) { if (y < 50) break; line([r.JENIS, r.JML_POHON, r.HIDUP, r.MERANA, r.MATI, r.HILANG, r.PERSEN_HDP + '%'], xs) }
    page.drawText('CV. Impact Bumi Khatulistiwa', { x: 40, y: 24, size: 8.5, font: reg, color: gray })
  }
  for (let k = 0; k < E.photos.length; k++) {
    const p = E.photos[k], r = E.rowsPhoto[k], page = doc.addPage([595, 842])
    const img = await doc.embedJpg(await photoBytes(p)), s = Math.min(515 / img.width, 470 / img.height)
    page.drawText('ImpactGeo  |  DOKUMENTASI LAPANGAN', { x: 40, y: 800, size: 10, font: bold, color: vio })
    page.drawText(clean(p.cat + '  ·  ' + p.code), { x: 40, y: 772, size: 20, font: bold, color: rgb(0.1, 0.1, 0.15) })
    page.drawText(clean([E.c.project, E.c.block].filter(Boolean).join('  ·  ')), { x: 40, y: 754, size: 11, font: reg, color: gray })
    page.drawImage(img, { x: (595 - img.width * s) / 2, y: 740 - img.height * s, width: img.width * s, height: img.height * s })
    let y = 740 - img.height * s - 26
    const rows = [['Koordinat', r.LATITUDE.toFixed(7) + ', ' + r.LONGITUDE.toFixed(7)], ['DMS', r.KOORD_DMS], ['UTM ' + r.ZONA_UTM, 'X ' + r.X_UTM.toFixed(2) + '   Y ' + r.Y_UTM.toFixed(2)], ['Akurasi', r.AKURASI_M != null ? '± ' + r.AKURASI_M.toFixed(1) + ' m' : '-'], ['Elevasi', r.ELEVASI_M != null ? r.ELEVASI_M.toFixed(1) + ' m' : '-'], ['Waktu', r.WAKTU_ISO], ['Petugas', r.PETUGAS || '-'], ['Blok', r.BLOK || '-'], ['Status', r.STATUS + (r.TGL_CEK ? ' (cek ' + r.TGL_CEK + ')' : '')], ['Catatan', r.CATATAN || '-'], ...(E.c.fields || []).map(f => [f.name, String((p.extra || {})[f.name] ?? '-')])]
    for (const [a, b] of rows) { if (y < 50) break; page.drawText(clean(a), { x: 40, y, size: 10.5, font: bold, color: gray }); page.drawText(clean(b).slice(0, 80), { x: 150, y, size: 10.5, font: reg }); y -= 17 }
    page.drawText(clean('CV. Impact Bumi Khatulistiwa  ·  ' + (k + 1) + ' / ' + E.photos.length), { x: 40, y: 24, size: 8.5, font: reg, color: gray })
    prog(k + 1, E.photos.length, 'Halaman ' + (k + 1) + ' / ' + E.photos.length)
  }
  return doc.save()
}
function exportMenu () {
  const E = exportData(), none = !E.photos.length && !E.marks.length && !E.tracks.length
  const noLoc = S.photos.filter(p => p.lat == null).length
  sheet('Ekspor · ' + esc(S.proj.name), (none ? '<p class=muted>Belum ada data untuk diekspor.</p>' : '<p class=muted>' + E.tracks.length + ' jalur · ' + E.marks.length + ' titik · ' + E.photos.length + ' foto' + (noLoc ? ' (' + noLoc + ' foto tanpa lokasi tidak ikut)' : '') + '</p>') +
    '<div class=opts><button data-ex=pkg' + (none ? ' disabled' : '') + '>Paket lengkap (ZIP)<small>SHP + KMZ + Excel + GPX + GeoJSON + CSV + foto</small></button><button data-ex=shp' + (none ? ' disabled' : '') + '>Shapefile (ZIP)<small>QGIS / ArcGIS, + folder foto</small></button><button data-ex=kmz' + (none ? ' disabled' : '') + '>KMZ<small>Google Earth, foto di popup</small></button><button data-ex=gpx' + (none ? ' disabled' : '') + '>GPX<small>GPS / Avenza</small></button><button data-ex=json' + (none ? ' disabled' : '') + '>GeoJSON</button><button data-ex=xlsx' + (E.photos.length || E.marks.length ? '' : ' disabled') + '>Excel (XLSX)<small>tabel atribut titik foto, titik lapangan, jalur</small></button><button data-ex=csv' + (E.photos.length || E.marks.length ? '' : ' disabled') + '>CSV<small>tabel titik foto & titik lapangan</small></button><button data-ex=pdf' + (E.photos.length ? '' : ' disabled') + '>Laporan PDF foto</button><button data-ex=cat' + (E.photos.length ? '' : ' disabled') + '>ZIP foto per jenis</button></div>' +
    '<p class=muted>Info geotag pada foto: ' + (S.set.stampOn ? 'aktif' : 'nonaktif') + ' (ubah di Pengaturan).</p>')
  $('sheet').querySelectorAll('[data-ex]').forEach(b => { b.onclick = () => doExport(b.dataset.ex) })
}
function zipCategory (i) {
  return busy('ZIP ' + cats.cats[i], async prog => { const F = exportData({ cat: i }), z = Exporter.zipStream(); const shp = Exporter.shapefiles({ tracks: [], photos: F.photos, marks: [], ctx: F.c }); for (const [k, v] of Object.entries(shp)) z.add(k, v); z.add('rekap.csv', Exporter.csv(F.rowsPhoto)); await addPhotos(z, F.photos, prog); await Exporter.saveFile(fname('_' + Exporter.safeName(cats.cats[i]) + '.zip'), await z.end(), 'application/zip') })
}
const xlsxSheets = E => [{ name: 'Titik_Foto', rows: E.rowsPhoto }, { name: 'Titik_Lapangan', rows: E.rowsMark }, { name: 'Jalur_Tracking', rows: E.tracks.map(t => Exporter.trackRow(t)) }, ...Survey.xlsxSheets()]
const kmlArgs = E => ({ title: E.title, tracks: E.tracks, photos: E.photos, marks: E.marks, rowsPhoto: E.rowsPhoto, rowsMark: E.rowsMark, withImages: true, extra: Survey.kmlFolders() })
const geoArgs = E => ({ title: E.title, tracks: E.tracks, photos: E.photos, marks: E.marks, rowsPhoto: E.rowsPhoto, rowsMark: E.rowsMark, extraFeatures: Survey.geojsonFeatures() })
async function doExport (kind) {
  const E = exportData()
  if (kind === 'cat') { sheet('ZIP foto per jenis', '<div class=opts>' + cats.cats.map((c, i) => { const n = S.photos.filter(p => p.i === i && p.lat != null).length; return n ? '<button data-ci="' + i + '">' + esc(c) + '<small>' + n + ' foto</small></button>' : '' }).join('') + '</div>'); $('sheet').querySelectorAll('[data-ci]').forEach(b => { b.onclick = () => zipCategory(+b.dataset.ci) }); return }
  if (kind === 'gpx') return busy('GPX', () => Exporter.saveFile(fname('.gpx'), Exporter.buildGPX({ title: E.title, tracks: E.tracks, photos: E.photos, marks: E.marks }), 'application/gpx+xml'))
  if (kind === 'json') return busy('GeoJSON', () => Exporter.saveFile(fname('.geojson'), Exporter.buildGeoJSON(geoArgs(E)), 'application/geo+json'))
  if (kind === 'xlsx') return busy('Excel', async () => Exporter.saveFile(fname('_Tabel.xlsx'), await Exporter.xlsx(xlsxSheets(E)), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'))
  if (kind === 'csv') return busy('CSV', async () => { if (E.rowsPhoto.length) await Exporter.saveFile(fname('_Titik_Foto.csv'), Exporter.csv(E.rowsPhoto), 'text/csv', { share: !E.rowsMark.length }); if (E.rowsMark.length) await Exporter.saveFile(fname('_Titik_Lapangan.csv'), Exporter.csv(E.rowsMark), 'text/csv') })
  if (kind === 'pdf') return busy('Laporan PDF', async prog => Exporter.saveFile(fname('_Laporan_Foto.pdf'), await reportPDF(E, prog), 'application/pdf'))
  if (kind === 'kmz') return busy('KMZ', async prog => { const z = await kmz(E, prog); await Exporter.saveFile(fname('.kmz'), await z.end(), 'application/vnd.google-earth.kmz') })
  if (kind === 'shp' || kind === 'pkg') return busy(kind === 'shp' ? 'Shapefile' : 'Paket lengkap', async prog => {
    const z = Exporter.zipStream(), shp = { ...Exporter.shapefiles({ tracks: E.tracks, photos: E.photos, marks: E.marks, ctx: E.c }), ...Survey.shapefiles() }
    for (const [k, v] of Object.entries(shp)) z.add(k, v)
    z.add('BACA.txt', readme(E))
    if (kind === 'pkg') {
      z.add(Exporter.safeName(E.title) + '.gpx', Exporter.buildGPX({ title: E.title, tracks: E.tracks, photos: E.photos, marks: E.marks }))
      z.add(Exporter.safeName(E.title) + '.geojson', Exporter.buildGeoJSON(geoArgs(E)))
      if (E.rowsPhoto.length) z.add('Titik_Foto.csv', Exporter.csv(E.rowsPhoto)); if (E.rowsMark.length) z.add('Titik_Lapangan.csv', Exporter.csv(E.rowsMark))
      z.add(Exporter.safeName(E.title) + '_Tabel.xlsx', new Uint8Array(await (await Exporter.xlsx(xlsxSheets(E))).arrayBuffer()), true)
      z.add(Exporter.safeName(E.title) + '.kml', Exporter.buildKML(kmlArgs(E)))
      await Survey.addVisitPhotos(z)
    }
    await addPhotos(z, E.photos, prog)
    await Exporter.saveFile(fname(kind === 'shp' ? '_SHP.zip' : '_Paket.zip'), await z.end(), 'application/zip')
  })
}

// ================= Cadangan =================
function backupMenu () {
  sheet('Cadangan', Survey.backupMenuHTML())
  const save = full => busy(full ? 'Membuat cadangan lengkap' : 'Membuat cadangan cepat', async prog => {
    await Exporter.saveFile(Exporter.safeName(S.proj.name) + (full ? '_cadangan_' : '_cadangan_data_') + today() + '.igeo.zip', await Survey.buildBackup(full, prog), 'application/zip')
    Survey.noteBackup(full)
  })
  $('bkMake').onclick = () => save(true)
  $('bkData').onclick = () => save(false)
  $('bkRestore').onclick = () => $('restoreFile').click()
  $('bkMerge').onclick = () => $('mergeFile').click()
}
$('restoreFile').onchange = e => { const file = e.target.files[0]; e.target.value = ''; if (file) busy('Memulihkan', prog => Survey.restore(file, prog)) }
$('mergeFile').onchange = e => { const fs = [...e.target.files]; e.target.value = ''; if (fs.length) busy('Menggabungkan data', prog => Survey.merge(fs, prog)) }

// ================= Aksi =================
const A = {
  ...Survey.actions,
  closeSheet,
  layers: layersSheet, offlineMenu,
  setBase (b) { const k = b.dataset.k; if (S.pdfLayer && !S.pdfLayer.geo) { S.baseBeforePdf = k; Prefs.set('basemap', k); return layersSheet() } map.setBase(k); Prefs.set('basemap', k); $('attr').textContent = map.attribution; layersSheet() },
  fitAll () { closeSheet(); const pts = [...S.tracks.flatMap(t => t.points), ...S.marks, ...S.photos.filter(p => p.lat != null)]; if (!pts.length) return toast('Belum ada data'); if (S.pdfLayer && !S.pdfLayer.geo) closePdf(); S.follow = false; $('followBtn').classList.remove('on'); map.fitBounds(pts) },
  zoomIn: () => map.animateZoom(1), zoomOut: () => map.animateZoom(-1),
  follow () { if (S.pdfLayer && !S.pdfLayer.geo) return toast('PDF belum bergeoreferensi. Ikat dulu agar posisi tampil.'); S.follow = true; $('followBtn').classList.add('on'); if (S.fix) map.setView(S.fix.lat, S.fix.lon, Math.max(16, Math.round(map.zoom))); else toast(S.gpsErr || 'Menunggu posisi GPS…') },
  measure: toggleMeasure, measureUndo () { S.mpts.pop(); paintMeasure() },
  gpsInfo () { gpsSheet(); if (S.gpsErr) startGPS() },
  compass: compassTap,
  gpsRetry () { startGPS(); toast('Mencoba ulang GPS…') },
  copyCoord () { if (S.fix) copy(S.fix.lat.toFixed(7) + ', ' + S.fix.lon.toFixed(7)) },
  async shareCoord () { if (!S.fix) return; const t = 'Lokasi saya: ' + S.fix.lat.toFixed(6) + ', ' + S.fix.lon.toFixed(6) + ' (±' + Math.round(S.fix.acc) + ' m) https://maps.google.com/?q=' + S.fix.lat.toFixed(6) + ',' + S.fix.lon.toFixed(6); const Sh = Exporter.Native.plugin('Share'); try { if (Sh) await Sh.share({ text: t }); else if (navigator.share) await navigator.share({ text: t }); else copy(t) } catch {} },
  navStop () { S.nav = null; renderPanel(); map.render() },
  recStart: () => recStart(), recPause: () => recPause(), recResume: () => recResume(),
  recFinish () { const t = S.rec; sheet('Selesaikan jalur?', '<div class=kv><span>Panjang</span><b>' + Geo.fmtDist(t.distance) + '</b></div><div class=kv><span>Durasi aktif</span><b>' + Geo.fmtDur(activeMs(t)) + '</b></div><div class=kv><span>Titik GPS</span><b>' + t.points.length + '</b></div><button class="wide primary" id=rFin>■ Selesai & simpan</button><button class=wide data-act="closeSheet">Kembali</button>'); $('rFin').onclick = () => { closeSheet(); recFinish() } },
  collapse () { setMini(!$('panel').classList.contains('mini')) },
  album: () => albumSheet(), marksSheet, tracksSheet,
  albumView () { albumView = albumView === 'list' ? 'grid' : 'list'; albumSheet() },
  photoMap (b, e) { e.stopPropagation(); const p = S.photos.find(x => x.n === +b.dataset.n); if (!p) return; closeSheet(); showTab('map'); S.follow = false; $('followBtn').classList.remove('on'); map.setView(p.lat, p.lon, Math.max(map.zoom, 18)) },
  photosOnMap () { const pts = S.photos.filter(p => p.lat != null); if (!pts.length) return toast('Belum ada foto berkoordinat'); closeSheet(); showTab('map'); S.follow = false; $('followBtn').classList.remove('on'); const sh = show(); if (!sh.photos) { sh.photos = true; Prefs.set('show', sh) } map.fitBounds(pts) },
  zipCat: b => zipCategory(+b.dataset.i),
  stampCfg: () => geotagSettings(),
  help: () => helpSheet(),
  addMark () {
    if (S.pdfLayer && !S.pdfLayer.geo) return toast('PDF belum bergeoreferensi')
    if (!S.fix) return toast(S.gpsErr || 'GPS belum terkunci', 4000)
    markForm(null, S.fix)
  },
  openCamera, closeCamera, snap,
  camRetry () { stopCamera(); startCamera() },
  flip () { facing = facing === 'environment' ? 'user' : 'environment'; stopCamera(); startCamera() },
  torch () { if (!stream) return; torchOn = !torchOn; stream.getVideoTracks()[0].applyConstraints({ advanced: [{ torch: torchOn }] }).catch(() => toast('Senter tidak didukung')); $('torchBtn').classList.toggle('on', torchOn) },
  camRatio () { S.set.camRatio = S.set.camRatio === '16:9' ? '4:3' : '16:9'; saveSet(); stopCamera(); layoutCam(); startCamera(); toast('Rasio foto ' + S.set.camRatio) },
  camGrid (b) { const g = $('grid'); g.hidden = !g.hidden; b.classList.toggle('on', !g.hidden) },
  gallery: () => $('galleryFile').click(),
  chooseCat (b) { cats.active = +b.dataset.i; saveCats(); renderCats() },
  setupCats,
  importPDF: () => $('pdfFiles').click(),
  openDoc: (b, e) => { if (e.target.closest('.more')) return; openDoc(+b.dataset.id) },
  docMenu: (b, e) => { e.stopPropagation(); docMenu(+b.dataset.id) },
  pdfMenu: () => S.pdfLayer && docMenu(S.pdfLayer.doc.id),
  pdfClose: closePdf,
  tieMark, tieDone: () => endTie(true), tieCancel: () => endTie(false), tieUndo () { S.tie.pts.pop(); renderTie(); map.render() },
  placeOk: () => endPlacing(true), placeCancel: () => endPlacing(false),
  projects: projectsSheet, settings: settingsSheet,
  exportMenu, backupMenu,
  trackSheet: b => trackSheet(S.tracks.find(t => t.id === +b.dataset.id)),
  markOpen: b => markSheet(S.marks.find(m => m.id === +b.dataset.id)),
  photoOpen: (b, e) => { if (e.target.closest('.go')) return; photoSheet(S.photos.find(p => p.n === +b.dataset.n)) }
}

// ================= Mulai =================
async function init () {
  saveSet()
  if (window.IG_BEFORE_INIT) { try { await window.IG_BEFORE_INIT() } catch (e) { console.error(e) } }
  initMap()
  Survey.init()
  try { await Survey.loadGlobal(); await loadProjects(); await loadDocs() } catch (e) { errStore(e) }
  try { const keys = await DB._tx('photos', 'readonly', os => os.getAllKeys()); Prefs.set('maxN', Math.max(Prefs.get('maxN', 0), 0, ...keys)) } catch {}
  startGPS(); renderDocs(); go('start')
  const ap = Prefs.get('activePdf', null); if (ap && S.docs.find(d => d.id === ap)) openDoc(ap)
  for (const d of S.docs) if (d.processing) processDoc(d) // lanjutkan proses yang terputus
}
init()
if ('serviceWorker' in navigator && !Exporter.Native.on && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {})
