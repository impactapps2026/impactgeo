// Info Geotag pada foto: teks informasi lokasi + elemen opsional (kompas, peta inset, logo).
// Bawaan: teks putih bergaris tepi tipis, tanpa latar. Semua bisa diatur di Pengaturan Geotag.
'use strict'
;(() => {
const BASE = {
  jenis: true, coord: true, acc: true, elev: false, azimut: false, time: true, day: false, project: true, staff: false, note: true, extra: false, free: '',
  fmt: 'dd', dateFmt: 'long', zone: String([7, 8, 9].includes(-new Date().getTimezoneOffset() / 60) ? -new Date().getTimezoneOffset() / 60 : 8),
  font: 'sans', size: 3.6, bold: false, color: '#ffffff', outline: true,
  bg: 'none', bgColor: '#101326', bgAlpha: 60,
  pos: 'bl', compass: true, inset: true, insetZoom: 3, insetBase: 'auto', logo: false, logoData: '', elPos: 'tr', elSize: 22
}
let pref = { ...BASE, ...Prefs.get('stamp4', {}) }
// 3.2: kompas & peta inset aktif secara bawaan (sebelumnya mati sehingga tidak muncul)
if (!pref.v32) { if (!Prefs.get('stamp4', null) || Prefs.get('stamp4', {}).zone == null) pref.zone = BASE.zone; pref.compass = true; pref.inset = true; pref.insetBase = pref.insetBase || 'auto'; pref.v32 = 1; Prefs.set('stamp4', pref) }
let logoImg = new Image(); if (pref.logoData) logoImg.src = pref.logoData
const FONTS = { sans: 'Roboto, Arial, sans-serif', cond: '"Roboto Condensed", "Arial Narrow", sans-serif', serif: 'Georgia, "Times New Roman", serif', mono: '"Roboto Mono", Consolas, monospace' }
const pad = n => String(n).padStart(2, '0')
function ddm (v, lat) { const a = Math.abs(v), d = Math.floor(a), m = (a - d) * 60; return d + '°' + m.toFixed(4) + "' " + (lat ? (v < 0 ? 'LS' : 'LU') : (v < 0 ? 'BB' : 'BT')) }
function coordLines (p, o) {
  const dd = p.lat.toFixed(6) + '  ' + p.lon.toFixed(6), dms = Geo.dms(p.lat, true) + '  ' + Geo.dms(p.lon, false), u = () => Geo.utm(p.lat, p.lon).text
  return { dd: [dd], dms: [dms], ddm: [ddm(p.lat, true) + '  ' + ddm(p.lon, false)], utm: [u()], dd_utm: [dd, u()], dms_utm: [dms, u()] }[o.fmt] || [dd]
}
function timeText (t, o) {
  const tz = +o.zone, d = new Date(t + tz * 3600000), mon = 'Januari Februari Maret April Mei Juni Juli Agustus September Oktober November Desember'.split(' ')[d.getUTCMonth()]
  const day = 'Minggu Senin Selasa Rabu Kamis Jumat Sabtu'.split(' ')[d.getUTCDay()]
  const date = { long: pad(d.getUTCDate()) + ' ' + mon + ' ' + d.getUTCFullYear(), short: pad(d.getUTCDate()) + '/' + pad(d.getUTCMonth() + 1) + '/' + d.getUTCFullYear(), iso: d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) }[o.dateFmt]
  return (o.day ? day + ', ' : '') + date + '  ' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()) + ' ' + ({ 7: 'WIB', 8: 'WITA', 9: 'WIT', 0: 'UTC' })[o.zone]
}
function lines (p, o, ctx) {
  const L = []
  if (o.jenis) L.push(p.cat + ' · ' + p.code)
  if (o.coord) { if (p.lat != null) { const c = coordLines(p, o); if (o.acc && p.acc != null) c[0] += '  ±' + Math.round(p.acc) + ' m'; L.push(...c) } else L.push('Koordinat belum ada') }
  else if (o.acc && p.acc != null) L.push('Akurasi ±' + Math.round(p.acc) + ' m')
  const ex = [o.elev && p.alt != null ? 'Elevasi ' + Math.round(p.alt) + ' m' : '', o.azimut && p.heading != null ? 'Arah ' + Math.round(p.heading) + '° ' + Geo.dir8(p.heading) : ''].filter(Boolean)
  if (ex.length) L.push(ex.join(' · '))
  if (o.time) L.push(timeText(p.epoch, o))
  if (o.project) { const t = [ctx.project, ctx.block].filter(Boolean).join(' · '); if (t) L.push(t) }
  if (o.staff && ctx.staff) L.push('Petugas: ' + ctx.staff)
  if (o.extra) for (const f of ctx.fields || []) { const v = (p.extra || {})[f.name]; if (v !== '' && v != null) L.push(f.name + ': ' + v) }
  if (o.note && p.note) L.push(p.note)
  if (o.free) L.push(o.free)
  return L
}

// ---------- elemen ----------
// Mawar angin 8 arah (U, T, S, B) tanpa latar. Satu sumber bentuk untuk peta (SVG) dan foto (kanvas). Kotak 120×120, pusat (60,60).
function roseShapes () {
  const out = [], f = n => n.toFixed(2)
  const kite = (deg, L, w, c) => {
    const a = deg * Math.PI / 180, R = (x, y) => [60 + x * Math.cos(a) - y * Math.sin(a), 60 + x * Math.sin(a) + y * Math.cos(a)]
    const tip = R(0, -L), r = R(w, -c), l = R(-w, -c), o = R(0, 0)
    out.push(['M' + f(tip[0]) + ' ' + f(tip[1]) + 'L' + f(l[0]) + ' ' + f(l[1]) + 'L' + f(o[0]) + ' ' + f(o[1]) + 'Z', '#fff'])
    out.push(['M' + f(tip[0]) + ' ' + f(tip[1]) + 'L' + f(r[0]) + ' ' + f(r[1]) + 'L' + f(o[0]) + ' ' + f(o[1]) + 'Z', '#141414'])
  }
  for (const d of [45, 135, 225, 315]) kite(d, 27, 6, 6)
  for (const d of [0, 90, 180, 270]) kite(d, 40, 8, 8)
  return out
}
const ROSE = roseShapes()
function roseSVG () {
  const ring = '<circle cx="60" cy="60" r="25" fill="none" stroke="#141414" stroke-width="3.2"/><circle cx="60" cy="60" r="20.5" fill="none" stroke="#141414" stroke-width="1.1"/>'
  const halo = ROSE.map(([d]) => '<path d="' + d + '" fill="#fff" stroke="#fff" stroke-width="4" stroke-linejoin="round"/>').join('')
  const pts = ROSE.map(([d, c]) => '<path d="' + d + '" fill="' + c + '" stroke="#141414" stroke-width="1" stroke-linejoin="round"/>').join('')
  const lab = [['U', 60, 13], ['T', 110, 64], ['S', 60, 115], ['B', 10, 64]].map(([t, x, y]) => '<text x="' + x + '" y="' + y + '" data-c="' + x + ' ' + (y - 4.6) + '" text-anchor="middle" font-size="13" font-weight="700" font-family="Roboto,Arial,sans-serif" fill="#141414" stroke="#fff" stroke-width="3" paint-order="stroke">' + t + '</text>').join('')
  return '<svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="25" fill="none" stroke="#fff" stroke-width="6.5"/>' + ring + halo + pts + '<circle cx="60" cy="60" r="5" fill="#fff" stroke="#141414" stroke-width="1.6"/><circle cx="60" cy="60" r="2.4" fill="#141414"/>' + lab + '</svg>'
}
// Di foto: mawar selalu tegak (U di atas, searah peta inset). Arah kamera ditunjukkan jarum merah + derajatnya.
const DIR8 = ['U', 'TL', 'T', 'TG', 'S', 'BD', 'B', 'BL']
function drawCompass (g, x, y, s, hd) {
  const has = hd != null
  g.save(); g.translate(x, y); g.scale(s / 136, s / 136); g.translate(8, 0)
  g.lineJoin = 'round'
  g.beginPath(); g.arc(60, 60, 25, 0, 7); g.strokeStyle = '#fff'; g.lineWidth = 6.5; g.stroke()
  g.beginPath(); g.arc(60, 60, 25, 0, 7); g.strokeStyle = '#141414'; g.lineWidth = 3.2; g.stroke()
  g.beginPath(); g.arc(60, 60, 20.5, 0, 7); g.lineWidth = 1.1; g.stroke()
  for (const [d] of ROSE) { const p = new Path2D(d); g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke(p); g.fill(p) }
  for (const [d, c] of ROSE) { const p = new Path2D(d); g.fillStyle = c; g.fill(p); g.strokeStyle = '#141414'; g.lineWidth = 1; g.stroke(p) }
  if (has) { // jarum arah kamera
    g.save(); g.translate(60, 60); g.rotate(hd * Math.PI / 180)
    const p = new Path2D('M0 -44L7.5 -24L2.6 -26L2.6 0L-2.6 0L-2.6 -26L-7.5 -24Z')
    g.strokeStyle = '#fff'; g.lineWidth = 4; g.stroke(p); g.fillStyle = '#e53935'; g.fill(p); g.restore()
  }
  g.beginPath(); g.arc(60, 60, 5, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 1.6; g.strokeStyle = '#141414'; g.stroke()
  g.beginPath(); g.arc(60, 60, 2.4, 0, 7); g.fillStyle = has ? '#e53935' : '#141414'; g.fill()
  g.textAlign = 'center'; g.textBaseline = 'alphabetic'
  const txt = (t, tx, ty, col) => { g.lineWidth = 3.4; g.strokeStyle = '#fff'; g.strokeText(t, tx, ty); g.fillStyle = col; g.fillText(t, tx, ty) }
  g.font = '700 14px Roboto, Arial, sans-serif'
  for (const [t, tx, ty] of [['U', 60, 13], ['T', 111, 65], ['S', 60, 117], ['B', 9, 65]]) txt(t, tx, ty, '#141414')
  if (has) { const h = Math.round(hd) % 360; g.font = '700 14px Roboto, Arial, sans-serif'; txt(h + '° ' + DIR8[Math.round(h / 45) % 8], 60, 133, '#c62828') }
  g.restore()
}
// ---------- peta dasar untuk peta inset (OSM / satelit), dari internet atau tile offline ----------
const tileMem = new Map()
const S0 = () => typeof S !== 'undefined' ? S : null
const pdfOn = () => { const s = S0(); return !!(s && s.pdfLayer && s.pdfLayer.geo) }
function tileBase () { const b = typeof map !== 'undefined' && map ? (S0() && S0().baseBeforePdf) || map.base : 'osm'; return b === 'sat' || b === 'hyb' ? 'sat' : 'osm' }
function insetBase (o = pref) {
  if (o.insetBase === 'pdf') return pdfOn() ? 'pdf' : tileBase()
  if (o.insetBase && o.insetBase !== 'auto') return o.insetBase
  return pdfOn() ? 'pdf' : tileBase() // ikuti yang tampil di peta
}
async function tileImg (L, z, x, y) {
  const k = L.id + '/' + z + '/' + x + '/' + y
  if (tileMem.has(k)) return tileMem.get(k)
  const p = (async () => {
    let blob = null
    try {
      const ac = new AbortController(), to = setTimeout(() => ac.abort(), 6000)
      const r = await fetch(L.url.replace('{s}', 'a').replace('{z}', z).replace('{x}', x).replace('{y}', y), { mode: 'cors', signal: ac.signal }); clearTimeout(to)
      if (r.ok) blob = await r.blob()
    } catch {}
    if (!blob && typeof DB !== 'undefined') { const rec = await DB.get('tiles', k).catch(() => null); if (rec) blob = rec.blob }
    return blob ? createImageBitmap(blob).catch(() => null) : null
  })()
  tileMem.set(k, p); if (tileMem.size > 80) tileMem.delete(tileMem.keys().next().value)
  const img = await p; if (!img) tileMem.delete(k)
  return img
}
// Potret peta di sekitar (lat, lon) selebar spanM meter → kanvas px×px; null bila tidak ada tile sama sekali
async function mapSnap (lat, lon, spanM, base, px = 512) {
  const B = window.BASEMAPS && BASEMAPS[base === 'pdf' ? tileBase() : base]; if (!B || !B.layers.length) return null
  const L = B.layers[0], cos = Math.cos(lat * Math.PI / 180), mpp = spanM / px
  const z = Math.max(2, Math.min(L.native || L.max, Math.round(Math.log2(156543.03392 * cos / mpp))))
  const f = (156543.03392 * cos / Math.pow(2, z)) / mpp, n = Math.pow(2, z), P = Merc.project(lat, lon), wx = P.x * n * 256, wy = P.y * n * 256, half = px / 2 / f
  const c = document.createElement('canvas'); c.width = c.height = px
  const g = c.getContext('2d'); g.fillStyle = '#e9ecef'; g.fillRect(0, 0, px, px)
  const jobs = []
  for (let ty = Math.max(0, Math.floor((wy - half) / 256)); ty <= Math.min(n - 1, Math.floor((wy + half) / 256)); ty++) {
    for (let tx = Math.floor((wx - half) / 256); tx <= Math.floor((wx + half) / 256); tx++) {
      jobs.push(tileImg(L, z, ((tx % n) + n) % n, ty).then(img => { if (img) { g.drawImage(img, (tx * 256 - wx) * f + px / 2, (ty * 256 - wy) * f + px / 2, 256 * f + 0.5, 256 * f + 0.5); return 1 } return 0 }))
    }
  }
  let got = (await Promise.all(jobs)).reduce((a, b) => a + b, 0)
  if (base === 'pdf' && pdfOn()) { // peta PDF (GeoPDF/terikat) di atas peta dasar
    const Lp = S0().pdfLayer, sc = px / (spanM / (40075016.686 * cos)) // piksel per satuan merkator
    await Lp.ready.catch(() => {})
    for (const R of Lp.rasters()) {
      const [a, b, cc, d, e, f2] = R.matrix
      g.save(); g.setTransform(a * sc, b * sc, cc * sc, d * sc, (e - P.x) * sc + px / 2, (f2 - P.y) * sc + px / 2); g.drawImage(R.canvas, 0, 0); g.restore(); got++
    }
  }
  return got ? { canvas: c, lat, lon, span: spanM, base } : null
}
// Siapkan peta dasar inset untuk foto p (dari potret yang disimpan saat memotret, atau diambil sekarang)
async function prep (p, o = pref) {
  if (!o.inset || p.lat == null || insetBase(o) === 'none') return null
  const span = 800 / o.insetZoom
  if (p.snap && p.snap.data && (p.snap.base !== 'pdf' || p.snap.v === 2) && p.snap.base === insetBase(o) && p.snap.span >= span * 0.99) {
    try { const im = new Image(); im.src = p.snap.data; await im.decode(); return { img: im, lat: p.snap.lat, lon: p.snap.lon, span: p.snap.span } } catch {}
  }
  const s = await mapSnap(p.lat, p.lon, span * 1.5, insetBase(o))
  if (!s) return null
  p.snap = { data: s.canvas.toDataURL('image/jpeg', 0.82), lat: s.lat, lon: s.lon, span: s.span, base: s.base, v: 2 }
  return { img: s.canvas, lat: s.lat, lon: s.lon, span: s.span, fresh: true }
}

function drawInset (g, x, y, s, p, zoom, snap) {
  g.save(); g.beginPath(); g.roundRect(x, y, s, s, s * 0.08); g.clip()
  g.fillStyle = '#eef3e6'; g.fillRect(x, y, s, s)
  const span = 800 / zoom, k = s / span, cos = Math.cos(p.lat * Math.PI / 180)
  const X = q => x + s / 2 + (q.lon - p.lon) * 111320 * cos * k, Y = q => y + s / 2 - (q.lat - p.lat) * 110540 * k
  if (snap && snap.img) { const sz = snap.span * k; g.drawImage(snap.img, X(snap) - sz / 2, Y(snap) - sz / 2, sz, sz) } else { g.strokeStyle = '#d5ddc9'; g.lineWidth = Math.max(1, s * 0.004); for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(x + i * s / 4, y); g.lineTo(x + i * s / 4, y + s); g.moveTo(x, y + i * s / 4); g.lineTo(x + s, y + i * s / 4); g.stroke() } }
  const S_ = typeof S !== 'undefined' ? S : null
  if (S_) {
    g.lineJoin = g.lineCap = 'round'
    // batas blok (layer impor yang tampil) dan area rekaman
    const hw = span / 2, B = [p.lon - hw / (111320 * cos), p.lat - hw / 110540, p.lon + hw / (111320 * cos), p.lat + hw / 110540]
    const ringP = (path, r) => r.forEach((c, i) => i ? path.lineTo(X({ lon: c[0], lat: c[1] }), Y({ lon: c[0], lat: c[1] })) : path.moveTo(X({ lon: c[0], lat: c[1] }), Y({ lon: c[0], lat: c[1] })))
    for (const L of S_.layers || []) { if (!L.visible) continue; for (const f of L.feats) { if (f.g === 'pt' || f.b[0] > B[2] || f.b[2] < B[0] || f.b[1] > B[3] || f.b[3] < B[1]) continue; const path = new Path2D(); for (const r of f.c) { ringP(path, r); if (f.g === 'pg') path.closePath() } g.strokeStyle = '#fff'; g.lineWidth = s * 0.02; g.stroke(path); g.strokeStyle = L.color || '#ff6d00'; g.lineWidth = s * 0.01; g.stroke(path) } }
    for (const a of S_.polys || []) { const path = new Path2D(); a.pts.forEach((q, i) => i ? path.lineTo(X(q), Y(q)) : path.moveTo(X(q), Y(q))); path.closePath(); g.fillStyle = 'rgba(106,63,216,.12)'; g.fill(path); g.strokeStyle = '#6a3fd8'; g.lineWidth = s * 0.01; g.stroke(path) }
    for (const t of S_.tracks || []) { if (t.points.length < 2) continue; const path = new Path2D(); t.points.forEach((q, i) => i && !q.seg ? path.lineTo(X(q), Y(q)) : path.moveTo(X(q), Y(q))); for (const [c, w] of [['#fff', s * 0.028], ['#6a3fd8', s * 0.014]]) { g.strokeStyle = c; g.lineWidth = w; g.stroke(path) } }
    for (const m of S_.marks || []) { g.fillStyle = '#6a3fd8'; g.strokeStyle = '#fff'; g.lineWidth = s * 0.006; g.beginPath(); g.arc(X(m), Y(m), s * 0.02, 0, 7); g.fill(); g.stroke() }
  }
  // posisi foto + arah kamera
  if (p.heading != null) { g.save(); g.translate(x + s / 2, y + s / 2); g.rotate(p.heading * Math.PI / 180); const gr = g.createLinearGradient(0, 0, 0, -s * 0.22); gr.addColorStop(0, 'rgba(229,57,53,.75)'); gr.addColorStop(1, 'rgba(229,57,53,0)'); g.fillStyle = gr; g.beginPath(); g.moveTo(0, 0); g.lineTo(-s * 0.09, -s * 0.21); g.quadraticCurveTo(0, -s * 0.25, s * 0.09, -s * 0.21); g.closePath(); g.fill(); g.restore() }
  g.fillStyle = '#e53935'; g.strokeStyle = '#fff'; g.lineWidth = s * 0.012; g.beginPath(); g.arc(x + s / 2, y + s / 2, s * 0.04, 0, 7); g.fill(); g.stroke()
  // batang skala: angka bulat terbesar yang muat ±45% lebar, panjangnya selalu sesuai peta
  const sb = [500, 200, 100, 50, 25, 20, 10, 5].find(v => v <= span * 0.45) || 5, bar = sb * k, fs = s * 0.075
  g.font = 'bold ' + fs + 'px Roboto, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic'; g.lineJoin = 'round'
  const label = (t, tx, ty) => { g.lineWidth = fs * 0.28; g.strokeStyle = 'rgba(255,255,255,.95)'; g.strokeText(t, tx, ty); g.fillStyle = '#20223a'; g.fillText(t, tx, ty) }
  label('U ↑', x + s * 0.05, y + s * 0.11); label(sb + ' m', x + s * 0.05, y + s * 0.88)
  if (p._approx) label('Lokasi perkiraan', x + s * 0.27, y + s * 0.11)
  g.fillStyle = '#fff'; g.fillRect(x + s * 0.05 - 1, y + s * 0.91 - 1, bar + 2, s * 0.018 + 2); g.fillStyle = '#20223a'; g.fillRect(x + s * 0.05, y + s * 0.91, bar, s * 0.018)
  g.restore(); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = Math.max(1.5, s * 0.01); g.beginPath(); g.roundRect(x, y, s, s, s * 0.08); g.stroke()
}

// gambar foto + info geotag ke kanvas (lebar maks 4000 px)
// img = null → hanya lapisan info geotag (transparan) seukuran size {w,h}, untuk tampilan langsung di kamera
function paint (img, p, o, ctx, canvas, maxW = 4000, size) {
  let W, H
  if (img) { const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, sc = Math.min(1, maxW / Math.max(iw, ih)); W = Math.round(iw * sc); H = Math.round(ih * sc) } else { W = Math.round(size.w); H = Math.round(size.h) }
  if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H }
  const g = canvas.getContext('2d'); g.clearRect(0, 0, W, H); if (img) g.drawImage(img, 0, 0, W, H)
  const short = Math.min(W, H), m = Math.round(short * 0.03)
  // elemen
  const els = [o.compass ? 'compass' : '', o.inset && (p.lat != null || p._live) ? 'inset' : '', o.logo && logoImg.naturalWidth ? 'logo' : ''].filter(Boolean)
  const es = Math.round(short * o.elSize / 100), gap = Math.round(es * 0.08)
  let ex = o.elPos[1] === 'r' ? W - m - es : m
  const ey = o.elPos[0] === 't' ? m : H - m - es
  for (const k of els) {
    if (k === 'compass') drawCompass(g, ex, ey, es, p.heading)
    if (k === 'inset') {
      const q = p.lat != null ? p : p._near ? { ...p, ...p._near, _approx: true } : null
      if (q) drawInset(g, ex, ey, es, q, o.insetZoom, p._snapImg)
      else { // kamera langsung, GPS belum terkunci
        g.save(); g.fillStyle = 'rgba(20,22,48,.55)'; g.strokeStyle = 'rgba(255,255,255,.8)'; g.lineWidth = Math.max(1.5, es * 0.01); g.beginPath(); g.roundRect(ex, ey, es, es, es * 0.08); g.fill(); g.stroke()
        g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '600 ' + es * 0.1 + 'px Roboto, Arial, sans-serif'; g.fillText('Peta inset', ex + es / 2, ey + es * 0.42); g.fillText('menunggu GPS…', ex + es / 2, ey + es * 0.58); g.restore()
      }
    }
    if (k === 'logo') { const z = es / Math.max(logoImg.naturalWidth, logoImg.naturalHeight); g.drawImage(logoImg, ex + (es - logoImg.naturalWidth * z) / 2, ey + (es - logoImg.naturalHeight * z) / 2, logoImg.naturalWidth * z, logoImg.naturalHeight * z) }
    ex += (o.elPos[1] === 'r' ? -1 : 1) * (es + gap)
  }
  // teks
  const L = lines(p, o, ctx); if (!L.length) return canvas
  const fs = Math.round(short * o.size / 100), lh = fs * 1.3, fam = FONTS[o.font] || FONTS.sans
  const font = i => (i === 0 && o.jenis ? '700 ' : o.bold ? '700 ' : '500 ') + fs + 'px ' + fam
  g.textBaseline = 'alphabetic'; g.lineJoin = 'round'
  const widths = L.map((t, i) => { g.font = font(i); return g.measureText(t).width }), bw = Math.min(W - 2 * m, Math.max(...widths) + fs * 1.2), bh = L.length * lh + fs * 0.6
  const right = o.pos[1] === 'r', center = o.pos[1] === 'c', top = o.pos[0] === 't'
  const bx = right ? W - m - bw : center ? (W - bw) / 2 : m, by = top ? m : H - m - bh
  if (o.bg === 'box') { g.save(); g.globalAlpha = o.bgAlpha / 100; g.fillStyle = o.bgColor; g.beginPath(); g.roundRect(bx, by, bw, bh, fs * 0.45); g.fill(); g.restore() }
  g.textAlign = right ? 'right' : center ? 'center' : 'left'
  const tx = right ? bx + bw - fs * 0.6 : center ? bx + bw / 2 : bx + fs * 0.6
  L.forEach((t, i) => {
    const y = by + fs * 0.3 + lh * (i + 1) - lh * 0.25
    g.font = font(i)
    if (o.bg === 'shadow') { g.shadowColor = 'rgba(0,0,0,.85)'; g.shadowBlur = fs * 0.35; g.shadowOffsetY = fs * 0.06 } else g.shadowColor = 'transparent'
    if (o.outline && o.bg !== 'box') { g.lineWidth = Math.max(2, fs * 0.16); g.strokeStyle = 'rgba(0,0,0,.75)'; g.strokeText(t, tx, y, W - 2 * m) }
    g.fillStyle = o.color; g.fillText(t, tx, y, W - 2 * m)
  })
  g.shadowColor = 'transparent'
  return canvas
}

// ---------- Pengaturan Geotag ----------
const PRESETS = {
  'Teks saja': { bg: 'none', outline: true, compass: false, inset: false, logo: false, fmt: 'dd', pos: 'bl' },
  'Survei GIS': { bg: 'box', outline: false, compass: true, inset: true, fmt: 'dd_utm', elev: true, azimut: true, acc: true, pos: 'bl', elPos: 'tr' },
  'Dokumentasi': { bg: 'shadow', outline: false, compass: false, inset: true, day: true, staff: true, extra: true, fmt: 'dms', pos: 'bl', elPos: 'tr' },
  'Rapi kotak': { bg: 'box', outline: false, compass: false, inset: false, fmt: 'dd', pos: 'bc' }
}
function settings (onSave, sample) {
  let d = { ...pref }, logo = logoImg
  const sw = (k, t) => '<label class="row line">' + t + '<input type=checkbox data-k="' + k + '"></label>'
  const sel = (k, t, o) => '<label class="row line">' + t + '<select data-k="' + k + '">' + Object.entries(o).map(([v, n]) => '<option value="' + v + '">' + n + '</option>').join('') + '</select></label>'
  const rng = (k, t, a, b, st) => '<label>' + t + ' <small id="v_' + k + '" style="display:inline"></small><input type=range data-k="' + k + '" min="' + a + '" max="' + b + '" step="' + st + '"></label>'
  const grp = (t, h, open) => '<details' + (open ? ' open' : '') + ' class=grp><summary>' + t + '</summary>' + h + '</details>'
  sheet('Pengaturan Geotag', '<div id=gtLook><canvas id=gtPrev></canvas></div><div class=presets>' + Object.keys(PRESETS).map(n => '<button data-pre="' + n + '">' + n + '</button>').join('') + '</div>' +
    grp('Isi informasi', sw('jenis', 'Jenis & ID foto') + sw('coord', 'Koordinat') + sw('acc', 'Akurasi GPS') + sw('elev', 'Elevasi') + sw('azimut', 'Arah kamera (azimut)') + sw('time', 'Tanggal & jam') + sw('day', 'Nama hari') + sw('project', 'Proyek & blok') + sw('staff', 'Nama petugas') + sw('extra', 'Kolom tambahan proyek') + sw('note', 'Catatan foto') + '<label>Teks bebas<input data-k="free" maxlength=60 placeholder="mis. Monitoring P1 2026"></label>', true) +
    grp('Format koordinat & waktu', sel('fmt', 'Koordinat', { dd: 'Desimal (DD) · -1.388080', dms: 'Derajat-menit-detik (DMS)', ddm: 'Derajat-menit desimal (DDM)', utm: 'UTM', dd_utm: 'Desimal + UTM', dms_utm: 'DMS + UTM' }) + sel('dateFmt', 'Tanggal', { long: '17 Desember 2026', short: '17/12/2026', iso: '2026-12-17' }) + sel('zone', 'Zona waktu', { 7: 'WIB', 8: 'WITA', 9: 'WIT', 0: 'UTC' })) +
    grp('Huruf', sel('font', 'Jenis huruf', { sans: 'Sans (Roboto)', cond: 'Sans rapat', serif: 'Serif', mono: 'Monospace' }) + rng('size', 'Ukuran huruf', 2, 6.5, 0.1) + sw('bold', 'Semua tebal') + '<label class="row line">Warna huruf<input type=color data-k="color"></label>' + sw('outline', 'Garis tepi huruf')) +
    grp('Latar belakang & posisi', sel('bg', 'Latar', { none: 'Tanpa latar', shadow: 'Bayangan lembut', box: 'Kotak' }) + '<label class="row line">Warna kotak<input type=color data-k="bgColor"></label>' + rng('bgAlpha', 'Kepekatan kotak', 10, 100, 5) + sel('pos', 'Posisi teks', { bl: 'Kiri bawah', bc: 'Tengah bawah', br: 'Kanan bawah', tl: 'Kiri atas', tr: 'Kanan atas' })) +
    grp('Kompas, peta inset & logo', sw('compass', 'Kompas (U, T, S, B)') + sw('inset', 'Peta inset (peta dasar, jalur & posisi)') + sel('insetBase', 'Peta dasar inset', { auto: 'Ikuti peta (PDF / OSM / Satelit)', pdf: 'Peta PDF yang sedang dibuka', osm: 'OpenStreetMap', sat: 'Satelit', none: 'Tanpa peta dasar (garis saja)' }) + rng('insetZoom', 'Perbesaran peta inset', 1, 8, 0.5) + sw('logo', 'Logo instansi') + '<label>Unggah logo (PNG/JPG)<input type=file id=gtLogo accept="image/png,image/jpeg"></label>' + sel('elPos', 'Posisi elemen', { tr: 'Kanan atas', tl: 'Kiri atas', br: 'Kanan bawah', bl: 'Kiri bawah' }) + rng('elSize', 'Ukuran elemen', 12, 32, 1)) +
    '<button class="wide primary" id=gtSave>Simpan pengaturan</button><button class=wide id=gtReset>Kembalikan bawaan</button><p class=muted>Tampilan ini sama dengan yang terlihat di kamera dan yang terpasang pada foto (salinan di Galeri HP dan foto ekspor). Foto asli tetap tersimpan, dan koordinat selalu tertulis di data EXIF.</p>')
  const ctrls = [...$('sheet').querySelectorAll('[data-k]')]; let prevTok = 0
  const paintPrev = () => {
    const c = $('gtPrev'); if (!c) return
    const o = { ...d }; const s = sample(); if (!s || !s.img) return
    const draw = snap => { const prevLogo = logoImg; logoImg = logo; paint(s.img, { ...s.p, _snapImg: snap }, o, s.ctx, c, 1200); logoImg = prevLogo }
    draw(null)
    if (o.inset) { const tok = ++prevTok; prep({ ...s.p }, o).then(sn => { if (tok === prevTok && sn) draw(sn) }) }
  }
  const sync = () => { ctrls.forEach(e => { if (e.type === 'checkbox') e.checked = !!d[e.dataset.k]; else e.value = d[e.dataset.k]; const v = $('v_' + e.dataset.k); if (v) v.textContent = e.value }); paintPrev() }
  $('sheet').oninput = e => { const k = e.target.dataset && e.target.dataset.k; if (!k) return; d[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : e.target.value; const v = $('v_' + k); if (v) v.textContent = e.target.value; paintPrev() }
  $('sheet').querySelectorAll('[data-pre]').forEach(b => { b.onclick = () => { d = { ...BASE, v32: 1, logoData: d.logoData, free: d.free, ...PRESETS[b.dataset.pre] }; sync() } })
  $('gtLogo').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const bm = await createImageBitmap(f), c = document.createElement('canvas'), z = Math.min(1, 400 / Math.max(bm.width, bm.height)); c.width = bm.width * z; c.height = bm.height * z; c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); d.logoData = c.toDataURL('image/png'); logo = new Image(); logo.src = d.logoData; await logo.decode(); d.logo = true; sync() } catch { toast('Logo tidak dapat dibaca') } }
  $('gtSave').onclick = () => { pref = d; logoImg = logo; Prefs.set('stamp4', pref); closeSheet(); toast('Pengaturan geotag disimpan'); onSave && onSave() }
  $('gtReset').onclick = () => { d = { ...BASE, v32: 1, logoData: d.logoData }; sync() }
  sync()
}

window.Stamp = { paint, lines, settings, roseSVG, mapSnap, prep, insetBase, get pref () { return pref } }
})()
