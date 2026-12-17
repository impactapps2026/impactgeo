// ImpactGeo Studio — logika utama: navigasi, GPS, tracking, peta, kamera geotag, ekspor, pustaka PDF.
'use strict'

const $ = id => document.getElementById(id)
const esc = s => String(s ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]))
let toastTimer
function toast (msg, ms = 2600) { clearTimeout(toastTimer); const t = $('toast'); t.textContent = msg; t.hidden = false; toastTimer = setTimeout(() => { t.hidden = true }, ms) }
function sheet (title, body, cls = '') {
  const d = $('sheet'); d.className = cls
  d.innerHTML = '<div class="row"><h2>' + title + '</h2><button data-act="closeSheet" aria-label="Tutup">✕</button></div>' + body
  if (!d.open) d.showModal()
  d.scrollTop = 0
}
function closeSheet () { if ($('sheet').open) $('sheet').close() }
window.sheet = sheet; window.closeSheet = closeSheet; window.toast = toast; window.$ = $

// ---------------- State ----------------
const DEFAULT_CATS = { cats: ['Durian', 'Jengkol', 'Mangga', 'Manggis', 'Kemiri', 'Pala', 'Petai', 'Meranti'], codes: ['DRN', 'JKL', 'MNG', 'MGS', 'KMR', 'PLA', 'PTE', 'MRN'] }
const catState = Prefs.get('cats', null) || { ...DEFAULT_CATS, enabled: DEFAULT_CATS.cats.map(() => true), active: 0 }
const App = window.App = {
  session: Object.assign({ project: '', block: '', state: 0, activeMs: 0, resumedAt: 0, distance: 0, started: 0 }, Prefs.get('session', {})),
  track: [], photos: [], docs: [],
  fix: null, heading: null, compassHeading: null,
  get cats () { return catState.cats },
  get codes () { return catState.codes },
  codeOf (p) { const g = this.photos.filter(q => q.i === p.i); return this.codes[p.i] + '-' + String(g.indexOf(p) + 1).padStart(4, '0') },
  nextCode (i) { return this.codes[i] + '-' + String(this.photos.filter(q => q.i === i).length + 1).padStart(4, '0') },
  activeMs () { const s = this.session; return s.activeMs + (s.state === 1 ? Date.now() - s.resumedAt : 0) },
  title () { return this.session.project || 'Survei lapangan' }
}
const saveSession = () => Prefs.set('session', App.session)
const saveCats = () => Prefs.set('cats', catState)

// ---------------- Navigasi ----------------
let page = 'start'
function go (k) {
  if ($('sheet').open) closeSheet()
  if (!$('pdfview').hidden && k !== 'pdfview') exitPDF()
  if (measuring && k !== 'mapview') toggleMeasure()
  page = k
  for (const p of document.querySelectorAll('#app > .page')) p.hidden = p.id !== k
  $('app').classList.toggle('first', k === 'start')
  document.querySelectorAll('#dock [data-go]').forEach(b => b.classList.toggle('active', b.dataset.go === k))
  if (k === 'mapview') openMap()
  if (k === 'camera') startCamera(); else stopCamera()
  if (k === 'library') renderDocs()
  if (k === 'dash' || k === 'recap') updateHome()
  const el = $(k); if (el && k !== 'mapview') el.scrollTop = 0
}

document.addEventListener('click', e => {
  const g = e.target.closest('[data-go]'); if (g) { go(g.dataset.go); return }
  const a = e.target.closest('[data-act]'); if (a && actions[a.dataset.act]) { actions[a.dataset.act](a, e); return }
  const t = e.target.closest('[data-tab]'); if (t) { docTab = +t.dataset.tab; renderDocs() }
})
$('start').addEventListener('click', e => { if (!e.target.closest('button')) go('dash') })

// Tombol Back Android
function onBack () {
  if ($('sheet').open) return closeSheet()
  if (!$('pdfview').hidden) return exitPDF()
  if (measuring) return toggleMeasure()
  if (page !== 'dash' && page !== 'start') return go('dash')
  const AppPlugin = Exporter.Native.plugin('App')
  if (AppPlugin) AppPlugin.minimizeApp ? AppPlugin.minimizeApp() : AppPlugin.exitApp()
}
document.addEventListener('DOMContentLoaded', () => {
  const AppPlugin = Exporter.Native.plugin('App')
  if (AppPlugin) AppPlugin.addListener('backButton', onBack)
})

// ---------------- GPS ----------------
let watchId = null, gpsError = null
function startGPS () {
  if (!('geolocation' in navigator)) { gpsError = 'Perangkat tidak mendukung GPS'; updateGpsUI(); return }
  if (watchId != null) navigator.geolocation.clearWatch(watchId)
  gpsError = null
  watchId = navigator.geolocation.watchPosition(onFix, err => {
    if (err.code === 1) gpsError = 'Izin lokasi ditolak. Buka Pengaturan HP › Aplikasi › ImpactGeo › Izin › Lokasi › Izinkan, lalu ketuk status GPS untuk mencoba lagi.'
    else if (err.code === 2) gpsError = 'Lokasi HP mati atau belum ada sinyal. Nyalakan Lokasi (GPS) dan cari area terbuka.'
    else gpsError = null // timeout: tetap menunggu
    updateGpsUI()
  }, { enableHighAccuracy: true, maximumAge: 0, timeout: 30000 })
}
function onFix (pos) {
  const c = pos.coords, prev = App.fix
  const fix = { lat: c.latitude, lon: c.longitude, acc: c.accuracy, alt: c.altitude, t: pos.timestamp || Date.now(), speed: c.speed, heading: (c.heading != null && !isNaN(c.heading)) ? c.heading : null }
  if (fix.speed == null && prev) { const dt = (fix.t - prev.t) / 1000; if (dt > 0) fix.speed = Geo.dist(prev, fix) / dt }
  if (fix.heading == null && prev && Geo.dist(prev, fix) > 4) fix.heading = Geo.bearing(prev, fix)
  App.fix = fix; gpsError = null
  if (fix.heading != null && (fix.speed || 0) > 0.7) App.heading = fix.heading
  recordPoint(fix)
  updateGpsUI()
  if (map) { if (follow) map.setView(fix.lat, fix.lon, map.zoom < 14 ? 17 : null); else map.render() }
  Prefs.set('lastFix', { lat: fix.lat, lon: fix.lon })
}
function gpsQuality () {
  const f = App.fix
  if (gpsError) return { cls: 'bad', text: 'GPS: ' + (gpsError.startsWith('Izin') ? 'izin ditolak' : 'tidak aktif') }
  if (!f) return { cls: 'fair', text: 'GPS: mencari sinyal…' }
  const age = (Date.now() - f.t) / 1000
  if (age > 30) return { cls: 'bad', text: 'GPS: sinyal hilang ' + Math.round(age) + ' dtk' }
  if (f.acc > 500) return { cls: 'bad', text: 'GPS ± ' + Math.round(f.acc) + ' m · aktifkan "Lokasi akurat" di izin aplikasi' }
  return { cls: f.acc <= 10 ? 'good' : f.acc <= 30 ? 'fair' : 'bad', text: 'GPS ± ' + Math.round(f.acc) + ' m' + (f.acc > 30 ? ' · lemah' : '') }
}
function updateGpsUI () {
  const q = gpsQuality(), f = App.fix
  const chip = $('gpsChip'); chip.textContent = q.text; chip.className = q.cls
  $('dashGps').textContent = gpsError || (f ? q.text + ' · ' + f.lat.toFixed(6) + ', ' + f.lon.toFixed(6) : 'GPS: mencari sinyal… (pastikan Lokasi HP aktif)')
  $('info').textContent = gpsError || (f ? f.lat.toFixed(6) + '°, ' + f.lon.toFixed(6) + '° · ±' + Math.round(f.acc) + ' m' + (f.alt != null ? ' · ▲ ' + Math.round(f.alt) + ' m' : '') + ' · WGS 84' : 'Menunggu posisi GPS… Pastikan Lokasi HP aktif dan berada di area terbuka.')
  updateLiveStamp()
}
$('gpsChip').parentElement.addEventListener('click', () => { if (gpsError) { startGPS(); toast('Mencoba ulang GPS…') } else details() })
setInterval(updateGpsUI, 5000)

// Kompas perangkat (arah HP)
function onOrient (e) {
  let h = null
  if (e.webkitCompassHeading != null) h = e.webkitCompassHeading
  else if (e.absolute && e.alpha != null) h = 360 - e.alpha
  if (h == null) return
  const so = (screen.orientation && screen.orientation.angle) || 0
  App.compassHeading = (h + so + 360) % 360
  drawCompass()
}
if ('ondeviceorientationabsolute' in window) window.addEventListener('deviceorientationabsolute', onOrient)
else window.addEventListener('deviceorientation', onOrient)
let compassRaf = 0
function drawCompass () {
  if (compassRaf) return
  compassRaf = requestAnimationFrame(() => {
    compassRaf = 0
    const h = App.compassHeading ?? App.heading
    $('needle').setAttribute('transform', 'rotate(' + (h || 0) + ' 50 50)')
    $('az').textContent = h == null ? 'Arah —' : String(Math.round(h) % 360).padStart(3, '0') + '° ' + Geo.dir8(h)
    if (map && page === 'mapview') map.render()
    if ($('detailbody')) fillDetails()
  })
}
const heading = () => App.compassHeading ?? App.heading

// ---------------- Tracking ----------------
let wakeLock = null
async function keepAwake (on) {
  try {
    if (on && 'wakeLock' in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null }) }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null }
  } catch {}
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { if (App.session.state === 1) keepAwake(true); if (page === 'camera') startCamera() } else stopCamera()
})

let newSeg = false
function recordPoint (f) {
  const S = App.session
  if (S.state !== 1 || f.acc > 35) return
  const last = App.track[App.track.length - 1]
  if (last && !newSeg) {
    const d = Geo.dist(last, f)
    if (d < Math.max(3, f.acc * 0.35)) return // diam / getaran GPS
    if (d / Math.max(1, (f.t - last.t) / 1000) > 70) return // lonjakan tidak wajar
    S.distance += d
  }
  const p = { lat: f.lat, lon: f.lon, alt: f.alt, acc: f.acc, t: f.t, seg: newSeg && App.track.length > 0 ? 1 : 0 }
  newSeg = false
  App.track.push(p); DB.put('points', p).catch(storageError); saveSession()
}
function storageError (e) { console.error(e); toast('Gagal menyimpan ke perangkat: ' + (e && e.message || e)) }

function setState (n) {
  const S = App.session, now = Date.now()
  if (S.state === 1 && n !== 1) S.activeMs += now - S.resumedAt
  if (n === 1) { S.resumedAt = now; if (!S.started) S.started = now; newSeg = true; follow = true }
  S.state = n; saveSession()
  keepAwake(n === 1)
  if (n === 1 && App.fix && (now - App.fix.t) < 15000) recordPoint(App.fix)
  renderActions(); tick()
}
function renderActions () {
  const n = App.session.state
  $('actions').innerHTML = [
    '<button class=primary data-act="trackStart">▶ Mulai tracking</button>',
    '<button data-act="trackPause">Ⅱ Jeda</button><button class=stop data-act="trackFinish">■ Selesai</button>',
    '<button class=primary data-act="trackResume">▶ Lanjutkan</button><button class=stop data-act="trackFinish">■ Selesai</button>',
    '<button class=primary data-go="recap">Ekspor hasil</button><button data-act="trackResume">Lanjutkan</button>'][n]
  const tag = $('tag'); tag.textContent = ['Siap merekam', '● Merekam', 'Ⅱ Dijeda', '✓ Selesai'][n]; tag.classList.toggle('rec', n === 1)
}
function tick () {
  const S = App.session, f = App.fix
  $('dist').textContent = Geo.fmtDist(S.distance)
  $('duration').textContent = Geo.fmtDur(App.activeMs())
  $('speed').textContent = (f && S.state === 1 && (Date.now() - f.t) < 10000 ? (Math.max(0, f.speed || 0) * 3.6).toFixed(1).replace('.', ',') : '0') + ' km/j'
  $('cnt').textContent = App.track.length + ' titik · ' + App.photos.length + ' foto'
  $('trackLabel').textContent = S.state === 1 ? '● Sedang merekam →' : S.state ? 'Buka jalur →' : 'Rekam jalur →'
  if (page === 'dash' || page === 'recap') updateHome()
}
setInterval(tick, 1000)

// ---------------- Peta ----------------
let map = null, follow = true, measuring = false, measurePts = [], pinHits = []
function openMap () {
  $('mapTitle').textContent = App.title() + (App.session.block ? ' · ' + App.session.block : '')
  if (!map) {
    const last = Prefs.get('lastFix', null), view = Prefs.get('view', null)
    map = new TileMap($('map'), view || (last ? { lat: last.lat, lon: last.lon, zoom: 16 } : { lat: -1.4, lon: 120.75, zoom: 5 }))
    map.setBase(Prefs.get('basemap', 'osm'))
    map.overlays.push(drawOverlay)
    map.onMove = m => { updateScale(m); clearTimeout(map._sv); map._sv = setTimeout(() => Prefs.set('view', { lat: m.lat, lon: m.lon, zoom: m.zoom }), 800) }
    map.onUserMove = () => { if (follow) { follow = false; $('followBtn').classList.remove('on') } }
    map.onTap = onMapTap
    new ResizeObserver(layoutMap).observe($('panel'))
    if (App.fix) map.setView(App.fix.lat, App.fix.lon, Math.max(map.zoom, 16))
  }
  $('attr').textContent = map.attribution
  $('followBtn').classList.toggle('on', follow)
  layoutMap(); map.resize()
}
function layoutMap () {
  if (!map) return
  const top = 70, bottom = $('panel').offsetTop || map.h
  map.centerOffset = (top + bottom) / 2 - map.h / 2
  $('mapfoot').style.bottom = (map.h - bottom + 8) + 'px'
  map.render()
}
function updateScale (m) {
  const mpp = m.metersPerPixel(), target = mpp * 90
  const nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000].find(v => v >= target) || 1000000
  $('scale').querySelector('i').style.width = (nice / mpp) + 'px'
  $('scale').querySelector('span').textContent = nice >= 1000 ? nice / 1000 + ' km' : nice + ' m'
}
function drawOverlay (g, m) {
  const show = Prefs.get('show', { track: true, photos: true, acc: true })
  g.lineJoin = g.lineCap = 'round'
  // jalur
  if (show.track && App.track.length > 1) {
    for (const [col, w] of [['#ffffff', 8], ['#6936d0', 4.5]]) {
      g.strokeStyle = col; g.lineWidth = w; g.beginPath()
      App.track.forEach((p, i) => { const s = m.toScreen(p.lat, p.lon); (i && !p.seg ? g.lineTo : g.moveTo).call(g, s.x, s.y) })
      g.stroke()
    }
    const s0 = m.toScreen(App.track[0].lat, App.track[0].lon)
    g.fillStyle = '#1c8a4b'; g.strokeStyle = '#fff'; g.lineWidth = 3; g.beginPath(); g.arc(s0.x, s0.y, 7, 0, 7); g.fill(); g.stroke()
  }
  // titik foto
  pinHits = []
  if (show.photos) {
    g.font = 'bold 11px system-ui'; g.textAlign = 'center'
    App.photos.forEach(p => {
      if (p.lat == null) return
      const s = m.toScreen(p.lat, p.lon); if (s.x < -40 || s.y < -40 || s.x > m.w + 40 || s.y > m.h + 40) return
      const label = App.codeOf(p), w = g.measureText(label).width + 14
      g.fillStyle = '#221542'; g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(s.x - 6, s.y - 9); g.lineTo(s.x + 6, s.y - 9); g.fill()
      g.beginPath(); g.roundRect(s.x - w / 2, s.y - 30, w, 21, 8); g.fill()
      g.fillStyle = '#fff'; g.fillText(label, s.x, s.y - 15.5)
      pinHits.push({ p, x: s.x, y: s.y - 20, w })
    })
  }
  // titik ukur
  if (measurePts.length) {
    const sp = measurePts.map(p => m.toScreen(p.lat, p.lon))
    g.strokeStyle = '#ad5000'; g.lineWidth = 2.5; g.fillStyle = '#ffb53155'; g.beginPath()
    sp.forEach((s, i) => (i ? g.lineTo : g.moveTo).call(g, s.x, s.y))
    if (sp.length > 2) { g.closePath(); g.fill() }
    g.stroke()
    sp.forEach(s => { g.beginPath(); g.arc(s.x, s.y, 6, 0, 7); g.fillStyle = '#db6300'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke() })
  }
  // posisi saya
  const f = App.fix
  if (f) {
    const s = m.toScreen(f.lat, f.lon), r = f.acc / m.metersPerPixel()
    if (show.acc && r > 8) { g.fillStyle = '#336aff22'; g.strokeStyle = '#3574dc88'; g.lineWidth = 1; g.beginPath(); g.arc(s.x, s.y, r, 0, 7); g.fill(); g.stroke() }
    const h = heading()
    if (h != null) {
      g.save(); g.translate(s.x, s.y); g.rotate(h * Math.PI / 180)
      const grad = g.createLinearGradient(0, 0, 0, -42); grad.addColorStop(0, '#1359f3cc'); grad.addColorStop(1, '#1359f300')
      g.fillStyle = grad; g.beginPath(); g.moveTo(0, 0); g.lineTo(-17, -40); g.quadraticCurveTo(0, -48, 17, -40); g.closePath(); g.fill(); g.restore()
    }
    const stale = Date.now() - f.t > 30000
    g.beginPath(); g.arc(s.x, s.y, 9, 0, 7); g.fillStyle = stale ? '#8a8fa8' : '#1b70fa'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 3; g.stroke()
  }
}
function onMapTap (sx, sy, ll) {
  if (measuring) { measurePts.push(ll); paintMeasure(); return }
  const hit = pinHits.slice().reverse().find(h => Math.abs(h.x - sx) < h.w / 2 + 6 && Math.abs(h.y - sy) < 18)
  if (hit) showPhoto(hit.p)
}
function toggleMeasure () {
  measuring = !measuring; measurePts = []
  $('toolmsg').hidden = !measuring; $('north').hidden = measuring; $('measureBtn').classList.toggle('on', measuring)
  if (measuring) { follow = false; $('followBtn').classList.remove('on') }
  paintMeasure()
}
function paintMeasure () {
  const L = Geo.length(measurePts) + (measurePts.length > 2 ? Geo.dist(measurePts[measurePts.length - 1], measurePts[0]) : 0)
  $('reading').textContent = measurePts.length < 2 ? 'Ketuk titik pertama' : measurePts.length > 2 ? 'Keliling ' + Geo.fmtDist(L) + ' · Luas ' + Geo.fmtArea(Geo.area(measurePts)) : 'Jarak ' + Geo.fmtDist(Geo.length(measurePts))
  map && map.render()
}
function layersSheet () {
  const show = Prefs.get('show', { track: true, photos: true, acc: true }), cur = map ? map.base : 'osm'
  const thumbs = { osm: 'https://tile.openstreetmap.org/15/26966/16571.png', sat: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/15/16571/26966', hyb: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/15/16571/26966' }
  sheet('Layer peta', '<small>Peta dasar (butuh internet; area yang pernah dibuka tetap tampil dari cache)</small><div class=basemaps>' +
    Object.entries(BASEMAPS).map(([k, b]) => '<button data-act="setBase" data-k="' + k + '" class="' + (k === cur ? 'on' : '') + '"><img src="' + thumbs[k] + '" alt="" loading="lazy">' + b.name + '</button>').join('') + '</div>' +
    [['track', 'Jalur tracking'], ['photos', 'Titik foto geotag'], ['acc', 'Lingkar akurasi GPS']].map(([k, t]) => '<label class="row line">' + t + '<input type=checkbox data-show="' + k + '" ' + (show[k] ? 'checked' : '') + '></label>').join('') +
    '<button class="wide" data-act="fitTrack">Tampilkan seluruh jalur & foto</button>')
  $('sheet').querySelectorAll('[data-show]').forEach(c => { c.onchange = () => { show[c.dataset.show] = c.checked; Prefs.set('show', show); map && map.render() } })
}
function fillDetails () {
  const f = App.fix, h = heading()
  const rows = [['Arah HP', h == null ? 'tidak tersedia' : Math.round(h) + '° · ' + Geo.dirName(h)], ['Lintang', f ? f.lat.toFixed(7) + '°' : '—'], ['Bujur', f ? f.lon.toFixed(7) + '°' : '—'], ['Koordinat DMS', f ? Geo.dms(f.lat, true) + ' ' + Geo.dms(f.lon, false) : '—'], ['UTM', f ? Geo.utm(f.lat, f.lon).text.replace('UTM ', '') : '—'], ['Akurasi', f ? '± ' + Math.round(f.acc) + ' m' : '—'], ['Elevasi GPS', f && f.alt != null ? Math.round(f.alt) + ' m' : 'tidak tersedia'], ['Kecepatan', f && f.speed != null ? (f.speed * 3.6).toFixed(1) + ' km/j' : '—'], ['Waktu fix', f ? new Date(f.t).toLocaleTimeString('id-ID') : '—']]
  $('detailbody').innerHTML = '<div class=dial>' + $('north').querySelector('svg').outerHTML.replace('id="needle"', '').replace('id="dial"', '') + '</div>' + rows.map(([a, b]) => '<div class=kv><span>' + a + '</span><b>' + b + '</b></div>').join('') + '<small>' + (gpsError ? esc(gpsError) : 'WGS 84 · Utara peta selalu di atas. Jarum menunjukkan arah HP (kompas) atau arah gerak bila kompas tidak tersedia.') + '</small>'
}
function details () { sheet('Kompas & GPS', '<div id=detailbody></div><button class="wide" data-act="copyCoord">Salin koordinat</button>'); fillDetails() }

// ---------------- Kamera ----------------
let stream = null, facing = 'environment', camStarting = false
async function startCamera () {
  renderCats(); updateLiveStamp()
  if (stream || camStarting) return
  const msg = $('camMsg')
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { camFail('Kamera langsung tidak didukung di perangkat ini.'); return }
  camStarting = true
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false })
    if (page !== 'camera') { stopCamera(); return }
    const v = $('video'); v.srcObject = stream; await v.play().catch(() => {})
    msg.hidden = true; $('still').hidden = true
  } catch (e) {
    stream = null
    camFail(e && e.name === 'NotAllowedError' ? 'Izin kamera ditolak. Buka Pengaturan HP › Aplikasi › ImpactGeo › Izin › Kamera › Izinkan.' : e && e.name === 'NotReadableError' ? 'Kamera sedang dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.' : 'Kamera tidak dapat dibuka (' + (e && e.name || e) + ').')
  } finally { camStarting = false }
}
function camFail (text) {
  const msg = $('camMsg'); msg.hidden = false
  msg.innerHTML = '<b>Kamera belum aktif</b><span>' + esc(text) + '</span><button class=primary data-act="camRetry">Coba lagi</button><button data-act="gallery">Pakai kamera bawaan HP</button>'
}
function stopCamera () { if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; $('video').srcObject = null } }

function renderCats () {
  const en = catState.enabled, total = en.filter(Boolean).length
  $('jenis').style.setProperty('--cols', Math.min(5, Math.ceil(total / Math.ceil(total / 5))))
  const a = catState.active
  $('current').innerHTML = '<strong>' + esc(App.cats[a]) + '</strong>&nbsp;· ' + App.photos.filter(p => p.i === a).length + ' foto'
  $('jenis').innerHTML = App.cats.map((c, i) => en[i] ? '<button title="' + esc(c) + '" aria-pressed="' + (a === i) + '" data-act="chooseCat" data-i="' + i + '">' + esc(App.codes[i]) + '</button>' : '').join('')
  $('count').textContent = App.photos.length
  $('camSub').textContent = App.title() + (App.session.block ? ' · ' + App.session.block : '')
}
function updateLiveStamp () {
  const f = App.fix, q = gpsQuality(), a = catState.active
  $('liveStamp').innerHTML = '<b>' + esc(App.cats[a]) + ' · ' + App.nextCode(a) + '</b><br>' +
    (f ? 'Lat ' + f.lat.toFixed(6) + '° Lon ' + f.lon.toFixed(6) + '°<br><span class="' + (q.cls === 'bad' ? 'warn' : '') + '">' + q.text + '</span>' : '<span class=warn>' + esc(gpsError || 'Menunggu sinyal GPS…') + '</span>') +
    '<br>' + new Date().toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'medium' })
}
setInterval(() => { if (page === 'camera') updateLiveStamp() }, 1000)

function gpsForPhoto () {
  const f = App.fix
  if (!f || Date.now() - f.t > 120000) { toast(gpsError || 'GPS belum terkunci. Tunggu sampai status GPS muncul, lalu jepret lagi.', 4000); return null }
  if (f.acc > 50) toast('Peringatan: akurasi GPS lemah (± ' + Math.round(f.acc) + ' m)')
  return f
}
async function addPhoto (blob) {
  const f = gpsForPhoto(); if (!f) return false
  const S = App.session, n = (App.photos.reduce((m, p) => Math.max(m, p.n), 0) || 0) + 1
  const p = { n, i: catState.active, epoch: Date.now(), lat: f.lat, lon: f.lon, acc: f.acc, alt: f.alt, heading: heading(), speed: f.speed, dist: S.distance, dur: App.activeMs(), blob }
  await DB.put('photos', p)
  p.url = URL.createObjectURL(blob)
  App.photos.push(p)
  renderCats(); updateLiveStamp(); map && map.render()
  toast(App.codeOf(p) + ' · ' + App.cats[p.i] + ' tersimpan')
  return true
}
async function snap () {
  const v = $('video'), btn = $('shoot')
  if (!stream || !v.videoWidth) { toast('Kamera belum siap'); return }
  if (btn.classList.contains('busy')) return
  if (!gpsForPhoto()) return
  btn.classList.add('busy')
  try {
    const s = Math.min(1, 1920 / Math.max(v.videoWidth, v.videoHeight)), c = document.createElement('canvas')
    c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s)
    c.getContext('2d').drawImage(v, 0, 0, c.width, c.height)
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9))
    $('view').animate([{ opacity: 0.1 }, { opacity: 1 }], 260)
    await addPhoto(blob)
  } catch (e) { storageError(e) } finally { btn.classList.remove('busy') }
}
$('file').onchange = async () => {
  const f = $('file').files[0]; $('file').value = ''; if (!f) return
  try {
    const im = await createImageBitmap(f), s = Math.min(1, 1920 / Math.max(im.width, im.height)), c = document.createElement('canvas')
    c.width = Math.round(im.width * s); c.height = Math.round(im.height * s); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height)
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.9))
    await addPhoto(blob)
  } catch (e) { toast('Foto tidak dapat dibaca') }
}
function loadImg (p) {
  return new Promise((resolve, reject) => { const im = new Image(); im.onload = () => resolve(im); im.onerror = reject; im.src = p.url })
}
async function exportPhoto (p) { return { ...p, img: await loadImg(p), code: App.codeOf(p), cat: App.cats[p.i] } }

function showPhoto (p) {
  sheet(esc(App.cats[p.i]) + ' · ' + App.codeOf(p), '<img class=photoBig src="' + p.url + '"><div class=kv><span>Koordinat</span><b>' + p.lat.toFixed(6) + ', ' + p.lon.toFixed(6) + '</b></div><div class=kv><span>Akurasi</span><b>± ' + Math.round(p.acc) + ' m</b></div><div class=kv><span>Waktu</span><b>' + new Date(p.epoch).toLocaleString('id-ID') + '</b></div>')
}

function albumSheet () {
  const groups = App.cats.map((c, i) => App.photos.filter(p => p.i === i))
  sheet('Album · ' + App.photos.length + ' foto', '<p><small>Unduh ZIP tiap jenis berisi JPG berstempel, CSV dan Shapefile titik. Ubah jenis untuk koreksi; nomor diperbarui otomatis.</small></p>' +
    groups.map((g, i) => g.length ? '<div class="row line"><strong>' + esc(App.cats[i]) + ' · ' + g.length + '</strong><button class=primary data-act="zipCat" data-i="' + i + '">↓ ZIP</button></div>' : '').join('') +
    (App.photos.length ? '<h3>Koreksi jenis</h3>' : '<small>Belum ada foto. Pilih jenis lalu tekan tombol putih di kamera.</small>') +
    App.photos.slice().reverse().map(p => '<div class="row line"><img class=thumb src="' + p.url + '" data-act="openPhoto" data-n="' + p.n + '"><span class=grow>' + App.codeOf(p) + '<small>' + new Date(p.epoch).toLocaleTimeString('id-ID') + ' · ±' + Math.round(p.acc) + ' m</small></span><select data-move="' + p.n + '" style="width:38%">' + App.cats.map((c, i) => '<option value="' + i + '"' + (i === p.i ? ' selected' : '') + '>' + esc(c) + '</option>').join('') + '</select><button data-act="delPhoto" data-n="' + p.n + '" aria-label="Hapus foto">🗑</button></div>').join(''))
  $('sheet').querySelectorAll('[data-move]').forEach(s => { s.onchange = async () => { const p = App.photos.find(q => q.n === +s.dataset.move); p.i = +s.value; const { url, ...rec } = p; await DB.put('photos', rec); renderCats(); albumSheet() } })
}
function setupCats () {
  sheet('Atur jenis tanaman', '<p><small>Centang jenis yang tampil di bawah kamera. Foto yang sudah diambil tetap ada.</small></p>' +
    App.cats.map((c, i) => '<label class="row line">' + esc(App.codes[i]) + ' · ' + esc(c) + '<input class=toggle type=checkbox ' + (catState.enabled[i] ? 'checked' : '') + '></label>').join('') +
    '<small id=warn></small><button class="wide primary" data-act="applyCats">Simpan pilihan</button><h3>Tambah jenis</h3><input id=newCat placeholder="Contoh: Alpukat" maxlength=24><input id=newCode placeholder="Kode 3 huruf (opsional), contoh: ALP" maxlength=4><button class=wide data-act="addCat">＋ Tambah jenis</button>')
}

// ---------------- Ekspor ----------------
const fname = ext => Exporter.safeName(App.title()) + (App.session.block ? '_' + Exporter.safeName(App.session.block) : '') + '_' + new Date().toISOString().slice(0, 10) + ext
const sess = () => ({ ...App.session, project: App.title(), activeMs: App.activeMs() })
const plainPhotos = () => App.photos.map(p => ({ ...p, code: App.codeOf(p), cat: App.cats[p.i] }))
async function withBusy (label, fn) {
  toast(label + '…', 60000)
  try { await fn() } catch (e) { console.error(e); toast('Gagal: ' + (e && e.message || e), 5000) }
}
async function zipCategory (i) {
  await withBusy('Menyiapkan ZIP ' + App.cats[i], async () => {
    const group = App.photos.filter(p => p.i === i), files = {}
    for (const p of group) { const q = await exportPhoto(p); files[q.code + '.jpg'] = await Stamp.stampedJpeg(q) }
    const pl = plainPhotos().filter(p => p.i === i)
    Object.assign(files, Exporter.photosShp('Titik_' + Exporter.safeName(App.cats[i]), pl, sess()))
    files['rekap.csv'] = fflate.strToU8('\ufeff' + Exporter.photosCSV(pl, sess()))
    await Exporter.saveFile(fname('_' + Exporter.safeName(App.cats[i]) + '.zip'), fflate.zipSync(files, { level: 0 }), 'application/zip')
  })
}
let pdfLibLoading = null
function loadScript (src) { return new Promise((resolve, reject) => { const s = document.createElement('script'); s.src = src; s.onload = resolve; s.onerror = () => reject(new Error('Gagal memuat ' + src)); document.head.append(s) }) }
async function reportPDF () {
  await withBusy('Menyusun PDF', async () => {
    if (!window.PDFLib) await (pdfLibLoading ||= loadScript('lib/pdf-lib.min.js'))
    const doc = await PDFLib.PDFDocument.create(), font = await doc.embedFont('Helvetica-Bold'), reg = await doc.embedFont('Helvetica'), violet = PDFLib.rgb(0.32, 0.19, 0.68)
    let k = 0
    for (const p0 of App.photos) {
      const p = await exportPhoto(p0), page = doc.addPage([595, 842]), im = await doc.embedJpg(await Stamp.stampedJpeg(p)), s = Math.min(515 / im.width, 520 / im.height)
      const txt = (t, y, size, f = font) => page.drawText(String(t).replace(/[^\x20-\x7E°±·]/g, ''), { x: 40, y, size, font: f, color: violet })
      txt('ImpactGeo  /  DOKUMENTASI LAPANGAN', 790, 12); txt(p.cat + '  /  ' + p.code, 755, 22); txt([App.session.project, App.session.block].filter(Boolean).join('  /  ') || 'Survei lapangan', 730, 13, reg)
      page.drawImage(im, { x: (595 - im.width * s) / 2, y: 440 - im.height * s / 2, width: im.width * s, height: im.height * s })
      txt(new Date(p.epoch).toLocaleString('id-ID') + ' WITA', 140, 12, reg)
      txt('WGS 84  /  Lintang ' + p.lat.toFixed(6) + '  /  Bujur ' + p.lon.toFixed(6), 118, 12, reg)
      txt(Geo.utm(p.lat, p.lon).text + '  /  Akurasi +/- ' + Math.round(p.acc) + ' m', 96, 12, reg)
      txt('CV. Impact Bumi Khatulistiwa  /  ' + (++k) + ' dari ' + App.photos.length, 40, 9, reg)
    }
    await Exporter.saveFile(fname('_Laporan_Foto.pdf'), await doc.save(), 'application/pdf')
  })
}
async function exportSHP () {
  await withBusy('Menyiapkan Shapefile', async () => {
    const files = { ...Exporter.photosShp('Titik_Foto', plainPhotos(), sess()), ...Exporter.trackShp('Jalur_Tracking', App.track, sess()) }
    files['BACA.txt'] = fflate.strToU8('ImpactGeo Studio\r\nProyek: ' + App.title() + '\r\nBlok: ' + (App.session.block || '-') + '\r\nSistem koordinat: WGS 84 (EPSG:4326)\r\nTitik_Foto = lokasi foto geotag\r\nJalur_Tracking = jalur GPS yang direkam\r\nDibuat: ' + new Date().toLocaleString('id-ID') + '\r\n')
    await Exporter.saveFile(fname('_SHP.zip'), fflate.zipSync(files), 'application/zip')
  })
}

// ---------------- Beranda & hasil ----------------
function updateHome () {
  const S = App.session
  $('dashProject').textContent = App.title()
  $('dashBlock').textContent = S.block ? S.block + ' · ubah' : (S.project ? 'Tambahkan blok / lokasi' : 'Atur nama proyek & blok')
  $('dashState').textContent = ['Siap', '● Merekam', 'Ⅱ Dijeda', '✓ Selesai'][S.state]; $('dashState').classList.toggle('rec', S.state === 1)
  const metrics = '<div><b>' + Geo.fmtDist(S.distance) + '</b><small>Jarak</small></div><div><b>' + Geo.fmtDur(App.activeMs()) + '</b><small>Durasi</small></div><div><b>' + App.photos.length + '</b><small>Foto</small></div>'
  $('metrics').innerHTML = $('summary').innerHTML = metrics
  $('recapSub').textContent = App.title() + (S.block ? ' · ' + S.block : '') + ' · ' + App.track.length + ' titik GPS'
  const n = App.photos.length
  $('species').innerHTML = n ? App.cats.map((c, i) => { const k = App.photos.filter(p => p.i === i).length; return k ? '<div class=species><strong>' + esc(c) + '</strong> · ' + k + ' foto<div><i style="width:' + 100 * k / n + '%"></i></div></div>' : '' }).join('') : '<small>Belum ada foto. Buka Foto Geotag untuk mulai.</small>'
  const hasTrack = App.track.length > 1
  $('exSHP').disabled = !n && !hasTrack; $('exGPX').disabled = !n && !hasTrack; $('exJSON').disabled = !n && !hasTrack; $('exCSV').disabled = !n; $('exPDF').disabled = !n
  $('tip').textContent = n || hasTrack ? 'Koordinat WGS 84 · EPSG:4326' : 'Rekam jalur atau ambil foto untuk mengaktifkan ekspor.'
}
function editProject () {
  sheet('Proyek & blok', '<label>Nama proyek<input id=pName value="' + esc(App.session.project) + '" placeholder="Contoh: Rehab DAS Mayoa" maxlength=60></label><label>Blok / lokasi<input id=pBlock value="' + esc(App.session.block) + '" placeholder="Contoh: Blok A · Poso" maxlength=40></label><button class="wide primary" data-act="saveProject">Simpan</button>')
}
function helpSheet () {
  sheet('Panduan', '<p><b>1. Izinkan Lokasi & Kamera</b><br>Saat pertama dibuka, pilih <i>Izinkan</i>. Nyalakan Lokasi (GPS) HP dan tunggu sampai status GPS menunjukkan akurasi (mis. ± 5 m).</p>' +
    '<p><b>2. Tracking</b><br>Buka Peta, tekan <i>Mulai tracking</i>. Layar dibuat tetap menyala selama merekam; jangan kunci layar atau pindah aplikasi terlalu lama agar jalur tidak terputus. Tekan Jeda/Selesai kapan saja.</p>' +
    '<p><b>3. Foto geotag</b><br>Pilih kode jenis tanaman di bawah kamera, lalu tekan tombol putih. Koordinat, akurasi, dan waktu tercatat otomatis.</p>' +
    '<p><b>4. Peta dasar</b><br>Tombol Layer: OpenStreetMap, Satelit, atau Satelit + Label. Butuh internet; area yang pernah dibuka biasanya tetap tampil saat offline.</p>' +
    '<p><b>5. Ekspor</b><br>Menu Hasil: Shapefile, GPX, GeoJSON, CSV, PDF, dan ZIP foto. File tersimpan di Documents/ImpactGeo dan dapat dibagikan.</p>' +
    '<p><b>6. Ukur</b><br>Ikon penggaris di peta: ketuk titik-titik untuk mengukur jarak; 3 titik atau lebih untuk luas.</p>')
}
function resetAsk () {
  sheet('Mulai sesi baru?', '<p>Jalur (' + App.track.length + ' titik) dan ' + App.photos.length + ' foto akan dihapus dari perangkat. Pastikan hasil sudah diekspor.</p><button class="wide stop" data-act="resetNow">Hapus & mulai baru</button><button class="wide" data-act="closeSheet">Batal</button>')
}
async function resetNow () {
  await DB.clear('points'); await DB.clear('photos')
  App.photos.forEach(p => URL.revokeObjectURL(p.url))
  App.track = []; App.photos = []
  Object.assign(App.session, { state: 0, activeMs: 0, resumedAt: 0, distance: 0, started: 0 }); saveSession()
  keepAwake(false); closeSheet(); renderActions(); tick(); renderCats(); map && map.render(); toast('Sesi baru dimulai')
}

// ---------------- Peta PDF ----------------
let docTab = 0, pdfApi = null, pdfDoc = null, pdfPage = 1, pdfMag = 1, pdfSeq = 0, curDoc = null
function renderDocs () {
  const q = $('search').value.toLowerCase()
  document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('chosen', +b.dataset.tab === docTab))
  const list = App.docs.filter(d => (!docTab || d.star) && d.name.toLowerCase().includes(q))
  $('docs').innerHTML = list.map(d => '<button class=doc data-act="openPDF" data-id="' + d.id + '"><i>PDF</i><span>' + esc(d.name) + '<small>' + (d.size / 1048576).toFixed(2) + ' MB · ' + new Date(d.added).toLocaleDateString('id-ID') + '</small></span>' + (d.star ? '★' : '›') + '</button>').join('') ||
    '<button class=doc data-act="importPDF"><i>PDF</i><span>' + (q || docTab ? 'Tidak ada hasil' : 'Tambahkan peta PDF') + '<small>Ketuk untuk memilih file dari HP</small></span>＋</button>'
}
$('search').oninput = renderDocs
$('files').onchange = async e => {
  for (const file of e.target.files) {
    const rec = { name: file.name, size: file.size, star: false, added: Date.now(), blob: file }
    try { rec.id = await DB.put('docs', rec); App.docs.push(rec) } catch (err) { storageError(err) }
  }
  e.target.value = ''; renderDocs(); toast('PDF tersimpan di perangkat')
}
async function openPDF (id) {
  curDoc = App.docs.find(d => d.id === id); if (!curDoc) return
  const token = ++pdfSeq
  $('pdfview').hidden = false; $('filename').textContent = curDoc.name; $('starBtn').textContent = curDoc.star ? '★' : '☆'; $('pages').textContent = 'Memuat…'
  try {
    if (!pdfApi) { pdfApi = await import('../lib/pdf.min.mjs'); pdfApi.GlobalWorkerOptions.workerSrc = new URL('lib/pdf.worker.min.mjs', location.href).href }
    const d = await pdfApi.getDocument({ data: new Uint8Array(await curDoc.blob.arrayBuffer()), isEvalSupported: false, useSystemFonts: true }).promise
    if (token !== pdfSeq) { d.destroy(); return }
    pdfDoc = d; pdfPage = 1; pdfMag = 1; paintPDF()
  } catch (e) { console.error(e); $('pages').textContent = 'Gagal membaca PDF' }
}
async function paintPDF () {
  if (!pdfDoc) return
  const ticket = ++pdfSeq
  try {
    const pg = await pdfDoc.getPage(pdfPage); if (ticket !== pdfSeq) return
    const width = ($('reader').clientWidth - 24) * pdfMag, v = pg.getViewport({ scale: 1 })
    const vp = pg.getViewport({ scale: Math.min(width * 2 / v.width, Math.sqrt(12000000 / (v.width * v.height))) }), c = document.createElement('canvas')
    c.width = vp.width; c.height = vp.height; c.style.width = width + 'px'; c.id = 'sheetCanvas'
    await pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise
    if (ticket !== pdfSeq) return
    $('sheetCanvas').replaceWith(c); $('pages').textContent = pdfPage + ' / ' + pdfDoc.numPages
  } catch (e) { if (ticket === pdfSeq) $('pages').textContent = 'Halaman gagal' }
}
function exitPDF () { pdfSeq++; $('pdfview').hidden = true; pdfDoc && pdfDoc.destroy(); pdfDoc = null }

// ---------------- Aksi tombol ----------------
const actions = {
  closeSheet,
  help: helpSheet,
  editProject,
  saveProject () { App.session.project = $('pName').value.trim(); App.session.block = $('pBlock').value.trim(); saveSession(); closeSheet(); updateHome(); renderCats(); if (map) openMap() },
  album: () => albumSheet(),
  layers: layersSheet,
  setBase (b) { map.setBase(b.dataset.k); Prefs.set('basemap', b.dataset.k); $('attr').textContent = map.attribution; layersSheet() },
  fitTrack () { closeSheet(); const pts = [...App.track, ...App.photos]; if (!pts.length) return toast('Belum ada jalur atau foto'); follow = false; $('followBtn').classList.remove('on'); map.fitBounds(pts) },
  compass: details,
  copyCoord () { const f = App.fix; if (!f) return toast('Belum ada posisi'); const t = f.lat.toFixed(7) + ', ' + f.lon.toFixed(7); (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => toast('Disalin: ' + t), () => toast(t, 6000)) },
  zoomIn: () => map.animateZoom(1), zoomOut: () => map.animateZoom(-1),
  follow () { follow = true; $('followBtn').classList.add('on'); if (App.fix) map.setView(App.fix.lat, App.fix.lon, Math.max(16, Math.round(map.zoom))); else toast(gpsError || 'Menunggu posisi GPS…') },
  measure: toggleMeasure,
  measureUndo () { measurePts.pop(); paintMeasure() },
  collapse (b) { b.textContent = $('panel').classList.toggle('mini') ? '＋' : '−' },
  trackStart () { if (!App.fix) toast('GPS belum terkunci. Rekaman dimulai otomatis begitu sinyal didapat.', 4000); setState(1) },
  trackPause: () => setState(2), trackResume: () => setState(1),
  trackFinish () { setState(2); sheet('Akhiri tracking?', '<p>' + Geo.fmtDist(App.session.distance) + ' · ' + Geo.fmtDur(App.activeMs()) + ' · ' + App.photos.length + ' foto.</p><button class="wide primary" data-act="trackDone">Selesaikan</button><button class=wide data-act="closeSheet">Kembali (tetap dijeda)</button>') },
  trackDone () { closeSheet(); setState(3); go('recap') },
  studio () {
    const last = App.photos[App.photos.length - 1], v = $('video')
    const base = { epoch: Date.now(), ...(App.fix || { lat: null, lon: null, acc: null }), heading: heading(), dist: App.session.distance, dur: App.activeMs(), i: catState.active }
    if (last) return loadImg(last).then(img => Stamp.stampStudio({ ...last, img, code: App.codeOf(last), fromAlbum: true }))
    let img
    if (stream && v.videoWidth) { const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0); img = new Image(); img.src = c.toDataURL('image/jpeg', 0.8) } else { img = new Image(); img.src = 'img/cover.jpg' }
    img.decode().then(() => Stamp.stampStudio({ ...base, img }))
  },
  chooseCat (b) { catState.active = +b.dataset.i; saveCats(); renderCats(); updateLiveStamp() },
  setupCats,
  applyCats () {
    const v = [...document.querySelectorAll('#sheet .toggle')].map(e => e.checked)
    if (!v.includes(true)) { $('warn').textContent = 'Pilih minimal satu jenis.'; return }
    catState.enabled = v; if (!v[catState.active]) catState.active = v.indexOf(true); saveCats(); closeSheet(); renderCats()
  },
  addCat () {
    const c = $('newCat').value.trim(); let k = $('newCode').value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
    if (!c || App.cats.some(x => x.toLowerCase() === c.toLowerCase())) { toast('Isi nama jenis baru yang belum ada'); return }
    if (!k) { const a = c.toUpperCase().replace(/[^A-Z0-9]/g, ''); k = (a[0] + a.slice(1).replace(/[AEIOU]/g, '') + a.slice(1)).slice(0, 3) }
    for (let n = 1; App.codes.includes(k); n++) k = k.slice(0, 2) + n
    catState.cats.push(c); catState.codes.push(k); catState.enabled.push(true); catState.active = catState.cats.length - 1; saveCats(); closeSheet(); renderCats(); toast('Jenis ' + c + ' (' + k + ') ditambahkan')
  },
  snap, gallery: () => $('file').click(),
  flip () { facing = facing === 'environment' ? 'user' : 'environment'; stopCamera(); startCamera() },
  camRetry () { stopCamera(); startCamera() },
  zipCat: b => zipCategory(+b.dataset.i),
  openPhoto (b) { const p = App.photos.find(q => q.n === +b.dataset.n); if (p) showPhoto(p) },
  delPhoto (b) {
    const p = App.photos.find(q => q.n === +b.dataset.n); if (!p) return
    if (b.dataset.sure) { DB.del('photos', p.n).then(() => { App.photos.splice(App.photos.indexOf(p), 1); URL.revokeObjectURL(p.url); renderCats(); map && map.render(); albumSheet(); toast('Foto dihapus') }); return }
    b.dataset.sure = 1; b.textContent = 'Yakin?'; b.classList.add('stop'); setTimeout(() => { if (b.isConnected) { delete b.dataset.sure; b.textContent = '🗑'; b.classList.remove('stop') } }, 3000)
  },
  exSHP: exportSHP,
  exGPX: () => withBusy('Menyiapkan GPX', () => Exporter.saveFile(fname('.gpx'), Exporter.buildGPX({ name: App.title(), track: App.track, photos: plainPhotos() }), 'application/gpx+xml')),
  exJSON: () => withBusy('Menyiapkan GeoJSON', () => Exporter.saveFile(fname('.geojson'), Exporter.buildGeoJSON({ name: App.title(), track: App.track, photos: plainPhotos(), session: sess() }), 'application/geo+json')),
  exCSV: () => withBusy('Menyiapkan CSV', () => Exporter.saveFile(fname('_Titik_Foto.csv'), '\ufeff' + Exporter.photosCSV(plainPhotos(), sess()), 'text/csv')),
  exPDF: reportPDF,
  resetAsk, resetNow,
  importPDF: () => $('files').click(),
  openPDF: b => openPDF(+b.dataset.id),
  exitPDF,
  starPDF () { curDoc.star = !curDoc.star; DB.put('docs', curDoc); $('starBtn').textContent = curDoc.star ? '★' : '☆'; renderDocs() },
  delPDF (b) {
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'Yakin hapus?'; b.classList.add('stop'); return }
    DB.del('docs', curDoc.id).then(() => { App.docs.splice(App.docs.indexOf(curDoc), 1); delete b.dataset.sure; b.textContent = 'Hapus'; b.classList.remove('stop'); exitPDF(); renderDocs(); toast('PDF dihapus') })
  },
  pdfPrev () { if (pdfDoc && pdfPage > 1) { pdfPage--; paintPDF() } },
  pdfNext () { if (pdfDoc && pdfPage < pdfDoc.numPages) { pdfPage++; paintPDF() } },
  pdfIn () { pdfMag = Math.min(5, pdfMag * 1.4); paintPDF() },
  pdfOut () { pdfMag = Math.max(1, pdfMag / 1.4); paintPDF() }
}

// ---------------- Mulai ----------------
async function init () {
  try {
    const [pts, photos, docs] = await Promise.all([DB.all('points'), DB.all('photos'), DB.all('docs')])
    App.track = pts.sort((a, b) => a.t - b.t)
    App.photos = photos.sort((a, b) => a.n - b.n).map(p => ({ ...p, url: URL.createObjectURL(p.blob) }))
    App.docs = docs
  } catch (e) { storageError(e) }
  const S = App.session
  if (S.state === 1) { // aplikasi sempat tertutup saat merekam
    const lastT = App.track.length ? App.track[App.track.length - 1].t : S.resumedAt
    S.activeMs += Math.max(0, lastT - S.resumedAt); S.state = 2; saveSession()
    setTimeout(() => toast('Tracking dijeda karena aplikasi sempat ditutup. Tekan Lanjutkan di Peta.', 5000), 800)
  }
  renderActions(); renderCats(); tick(); updateGpsUI()
  startGPS()
  go('start')
}
init()

if ('serviceWorker' in navigator && !Exporter.Native.on && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {})
