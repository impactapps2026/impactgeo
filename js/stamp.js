// Info Geotag pada foto: teks informasi lokasi + elemen opsional (kompas, peta inset, logo).
// Bawaan: teks putih bergaris tepi tipis, tanpa latar. Semua bisa diatur di Pengaturan Geotag.
'use strict'
;(() => {
const BASE = {
  jenis: true, coord: true, acc: true, elev: false, azimut: false, time: true, day: false, project: true, staff: false, note: true, extra: false, free: '',
  fmt: 'dd', dateFmt: 'long', zone: '8',
  font: 'sans', size: 3.6, bold: false, color: '#ffffff', outline: true,
  bg: 'none', bgColor: '#101326', bgAlpha: 60,
  pos: 'bl', compass: false, inset: false, insetZoom: 3, logo: false, logoData: '', elPos: 'tr', elSize: 20
}
let pref = { ...BASE, ...Prefs.get('stamp4', {}) }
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
// Panah utara gaya ArcGIS Pro: setengah hitam, setengah putih, huruf U. Diputar sesuai arah kamera.
function drawCompass (g, x, y, s, hd) {
  const rot = hd != null ? -hd * Math.PI / 180 : 0
  g.save(); g.translate(x + s / 2, y + s / 2); g.rotate(rot)
  const h = s * 0.3, w = s * 0.12, notch = s * 0.17
  g.lineJoin = 'round'; g.lineWidth = s * 0.05; g.strokeStyle = 'rgba(255,255,255,.95)'
  g.beginPath(); g.moveTo(0, -h); g.lineTo(w, h); g.lineTo(0, notch); g.lineTo(-w, h); g.closePath(); g.stroke() // halo putih agar terbaca
  g.fillStyle = '#1d1d1d'; g.beginPath(); g.moveTo(0, -h); g.lineTo(w, h); g.lineTo(0, notch); g.closePath(); g.fill()
  g.fillStyle = '#ffffff'; g.beginPath(); g.moveTo(0, -h); g.lineTo(-w, h); g.lineTo(0, notch); g.closePath(); g.fill()
  g.lineWidth = s * 0.018; g.strokeStyle = '#1d1d1d'; g.beginPath(); g.moveTo(0, -h); g.lineTo(w, h); g.lineTo(0, notch); g.lineTo(-w, h); g.closePath(); g.stroke()
  g.font = 'bold ' + (s * 0.16) + 'px Roboto, Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic'
  g.lineWidth = s * 0.05; g.strokeStyle = 'rgba(255,255,255,.95)'; g.strokeText('U', 0, -h - s * 0.03); g.fillStyle = '#1d1d1d'; g.fillText('U', 0, -h - s * 0.03)
  g.restore()
}
function drawInset (g, x, y, s, p, zoom) {
  g.save(); g.beginPath(); g.roundRect(x, y, s, s, s * 0.08); g.clip()
  g.fillStyle = '#eef3e6'; g.fillRect(x, y, s, s)
  const span = 800 / zoom, k = s / span, cos = Math.cos(p.lat * Math.PI / 180)
  const X = q => x + s / 2 + (q.lon - p.lon) * 111320 * cos * k, Y = q => y + s / 2 - (q.lat - p.lat) * 110540 * k
  g.strokeStyle = '#d5ddc9'; g.lineWidth = Math.max(1, s * 0.004); for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(x + i * s / 4, y); g.lineTo(x + i * s / 4, y + s); g.moveTo(x, y + i * s / 4); g.lineTo(x + s, y + i * s / 4); g.stroke() }
  const S_ = typeof S !== 'undefined' ? S : null
  if (S_) {
    g.lineJoin = g.lineCap = 'round'
    for (const t of S_.tracks || []) { if (t.points.length < 2) continue; for (const [c, w] of [['#fff', s * 0.028], ['#6a3fd8', s * 0.014]]) { g.strokeStyle = c; g.lineWidth = w; g.beginPath(); t.points.forEach((q, i) => (i && !q.seg ? g.lineTo : g.moveTo).call(g, X(q), Y(q))); g.stroke() } }
    for (const m of S_.marks || []) { g.fillStyle = '#6a3fd8'; g.beginPath(); g.arc(X(m), Y(m), s * 0.02, 0, 7); g.fill() }
  }
  g.fillStyle = '#e53935'; g.strokeStyle = '#fff'; g.lineWidth = s * 0.012; g.beginPath(); g.arc(x + s / 2, y + s / 2, s * 0.04, 0, 7); g.fill(); g.stroke()
  const bar = 100 * k
  g.fillStyle = '#20223a'; g.font = 'bold ' + (s * 0.075) + 'px Roboto, sans-serif'; g.textAlign = 'left'; g.textBaseline = 'alphabetic'
  g.fillText('U ↑', x + s * 0.05, y + s * 0.11); g.fillText('100 m', x + s * 0.05, y + s * 0.88); g.fillRect(x + s * 0.05, y + s * 0.91, Math.min(bar, s * 0.9), s * 0.018)
  g.restore(); g.strokeStyle = 'rgba(0,0,0,.35)'; g.lineWidth = Math.max(1, s * 0.006); g.beginPath(); g.roundRect(x, y, s, s, s * 0.08); g.stroke()
}

// gambar foto + info geotag ke kanvas (lebar maks 4000 px)
function paint (img, p, o, ctx, canvas, maxW = 4000) {
  const iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height, sc = Math.min(1, maxW / Math.max(iw, ih))
  const W = Math.round(iw * sc), H = Math.round(ih * sc); canvas.width = W; canvas.height = H
  const g = canvas.getContext('2d'); g.drawImage(img, 0, 0, W, H)
  const short = Math.min(W, H), m = Math.round(short * 0.03)
  // elemen
  const els = [o.compass ? 'compass' : '', o.inset && p.lat != null ? 'inset' : '', o.logo && logoImg.naturalWidth ? 'logo' : ''].filter(Boolean)
  const es = Math.round(short * o.elSize / 100), gap = Math.round(es * 0.08)
  let ex = o.elPos[1] === 'r' ? W - m - es : m
  const ey = o.elPos[0] === 't' ? m : H - m - es
  for (const k of els) {
    if (k === 'compass') drawCompass(g, ex, ey, es, p.heading)
    if (k === 'inset') drawInset(g, ex, ey, es, p, o.insetZoom)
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
    grp('Kompas, peta inset & logo', sw('compass', 'Panah utara') + sw('inset', 'Peta inset (jalur & posisi)') + rng('insetZoom', 'Perbesaran peta inset', 1, 8, 0.5) + sw('logo', 'Logo instansi') + '<label>Unggah logo (PNG/JPG)<input type=file id=gtLogo accept="image/png,image/jpeg"></label>' + sel('elPos', 'Posisi elemen', { tr: 'Kanan atas', tl: 'Kiri atas', br: 'Kanan bawah', bl: 'Kiri bawah' }) + rng('elSize', 'Ukuran elemen', 12, 32, 1)) +
    '<button class="wide primary" id=gtSave>Simpan pengaturan</button><button class=wide id=gtReset>Kembalikan bawaan (teks saja)</button><p class=muted>Info geotag dipasang pada foto saat diekspor. Foto asli tetap tersimpan, dan koordinat selalu tertulis di data EXIF.</p>')
  const ctrls = [...$('sheet').querySelectorAll('[data-k]')]
  const paintPrev = () => {
    const c = $('gtPrev'); if (!c) return
    const o = { ...d }; const s = sample(); if (!s || !s.img) return
    const prevLogo = logoImg; logoImg = logo; paint(s.img, s.p, o, s.ctx, c, 1200); logoImg = prevLogo
  }
  const sync = () => { ctrls.forEach(e => { if (e.type === 'checkbox') e.checked = !!d[e.dataset.k]; else e.value = d[e.dataset.k]; const v = $('v_' + e.dataset.k); if (v) v.textContent = e.value }); paintPrev() }
  $('sheet').oninput = e => { const k = e.target.dataset && e.target.dataset.k; if (!k) return; d[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : e.target.value; const v = $('v_' + k); if (v) v.textContent = e.target.value; paintPrev() }
  $('sheet').querySelectorAll('[data-pre]').forEach(b => { b.onclick = () => { d = { ...BASE, logoData: d.logoData, free: d.free, ...PRESETS[b.dataset.pre] }; sync() } })
  $('gtLogo').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { const bm = await createImageBitmap(f), c = document.createElement('canvas'), z = Math.min(1, 400 / Math.max(bm.width, bm.height)); c.width = bm.width * z; c.height = bm.height * z; c.getContext('2d').drawImage(bm, 0, 0, c.width, c.height); d.logoData = c.toDataURL('image/png'); logo = new Image(); logo.src = d.logoData; await logo.decode(); d.logo = true; sync() } catch { toast('Logo tidak dapat dibaca') } }
  $('gtSave').onclick = () => { pref = d; logoImg = logo; Prefs.set('stamp4', pref); closeSheet(); toast('Pengaturan geotag disimpan'); onSave && onSave() }
  $('gtReset').onclick = () => { d = { ...BASE, logoData: d.logoData }; sync() }
  sync()
}

window.Stamp = { paint, lines, settings, get pref () { return pref } }
})()
