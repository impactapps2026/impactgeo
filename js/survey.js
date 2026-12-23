// ImpactGeo 3.3 · fitur survei: layer batas, area poligon, plot contoh, kunjungan ulang (monitoring),
// rekap persen tumbuh, cadangan otomatis, gabung data petugas, deteksi GPS palsu.
// Modul ini memakai variabel global aplikasi (S, map, DB, sheet, toast, …) saat fungsinya dipanggil.
'use strict'
const Survey = (() => {
const STATUS = ['Hidup', 'Merana', 'Mati', 'Hilang']
const SCOL = { Hidup: '#2e7d32', Merana: '#f9a825', Mati: '#c62828', Hilang: '#757575' }
const newUid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9)
const chip = st => '<span class=stchip style="background:' + (SCOL[st] || '#999') + '">' + esc(st) + '</span>'
const ha = m2 => (m2 / 10000).toLocaleString('id-ID', { maximumFractionDigits: m2 < 1e5 ? 3 : 2 }) + ' ha'
const pct = (a, b) => b ? (100 * a / b).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + '%' : '—'
const dateStr = t => new Date(t).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' })
const kv = rows => rows.map(([a, b]) => '<div class=kv><span>' + a + '</span><b>' + b + '</b></div>').join('')
const native = () => Exporter.Native.on

// ================= memuat & ID unik =================
async function loadGlobal () {
  S.layers = (await DB.all('layers').catch(() => [])).sort((a, b) => a.created - b.created)
  for (const L of S.layers) for (const [i, f] of L.feats.entries()) if (!f.n) f.n = Layers.featName(f.p, i)
}
async function loadProject (p) {
  const [polys, plots, visits] = await Promise.all(['polys', 'plots', 'visits'].map(s => DB.by(s, 'projectId', p.id).catch(() => [])))
  S.polys = polys.sort((a, b) => a.epoch - b.epoch); S.plots = plots.sort((a, b) => a.epoch - b.epoch); S.visits = visits.sort((a, b) => a.epoch - b.epoch)
  for (const a of S.polys) polyFeat(a)
  indexVisits()
  // rekaman lama belum punya ID unik (perlu untuk kunjungan ulang & gabung data antarpetugas)
  for (const q of S.photos) if (!q.uid) { q.uid = 'p' + (q.epoch || 0).toString(36) + '-' + q.n; saveRec(q).catch(() => {}) }
  for (const m of S.marks) if (!m.uid) { m.uid = 'm' + (m.epoch || 0).toString(36) + '-' + m.id; DB.put('marks', m).catch(() => {}) }
  for (const t of S.tracks) if (!t.uid) { t.uid = 't' + (t.started || 0).toString(36) + '-' + t.id; DB.put('tracks', trackMeta(t)).catch(() => {}) }
}
let vIndex = new Map()
function indexVisits () { vIndex = new Map(); for (const v of S.visits) { if (!vIndex.has(v.ref)) vIndex.set(v.ref, []); vIndex.get(v.ref).push(v) } for (const a of vIndex.values()) a.sort((x, y) => x.epoch - y.epoch) }
const visitsOf = uid => vIndex.get(uid) || []
async function dropVisits (uid) { const vs = S.visits.filter(v => v.ref === uid); for (const v of vs) await DB.del('visits', v.id); if (vs.length) { S.visits = S.visits.filter(v => v.ref !== uid); indexVisits() } }
const lastVisit = uid => { const a = visitsOf(uid); return a.length ? a[a.length - 1] : null }
const statusOf = o => { const v = lastVisit(o.uid); return v ? v.status : (o.status || 'Hidup') }
const trees = () => S.photos.filter(p => p.lat != null)

// ================= blok: dari area rekaman, layer batas, atau blok proyek =================
function polyFeat (a) { const ring = a.pts.map(q => [q.lon, q.lat]); a._f = { g: 'pg', c: [ring], b: Layers.bboxOf(ring), n: a.name }; return a._f }
const projBlock = () => (S.proj && S.proj.block) || 'Tanpa blok'
const blockSrc = () => Prefs.get('blockSrc', 'auto')
function blockOf (lat, lon, src = blockSrc()) {
  if (lat == null) return projBlock()
  if (src === 'proj') return projBlock()
  if (src === 'auto' || src === 'polys') for (const a of S.polys) if (Layers.featContains(a._f || polyFeat(a), lat, lon)) return a.name
  if (src === 'auto' || src.startsWith('layer:')) {
    for (const L of S.layers) {
      if (src === 'auto' ? !L.visible : 'layer:' + L.id !== src) continue
      for (const f of L.feats) if (Layers.featContains(f, lat, lon)) return f.n
    }
  }
  return projBlock()
}
function blockAreas (src = blockSrc()) { // nama blok → luas m² (untuk perkiraan jumlah pohon)
  const out = {}
  const add = (n, a) => { out[n] = (out[n] || 0) + a }
  if (src === 'auto' || src === 'polys') for (const a of S.polys) add(a.name, a.area)
  if (src === 'auto' || src.startsWith('layer:')) for (const L of S.layers) { if (src === 'auto' ? !L.visible : 'layer:' + L.id !== src) continue; for (const f of L.feats) if (f.g === 'pg') add(f.n, Layers.featArea(f)) }
  return out
}
function whereAmI (f) { // nama area tempat petugas berada
  if (!f) return null
  for (const a of S.polys) if (Layers.featContains(a._f || polyFeat(a), f.lat, f.lon)) return a.name
  for (const L of S.layers) { if (!L.visible) continue; for (const ft of L.feats) if (Layers.featContains(ft, f.lat, f.lon)) return ft.n }
  return null
}

// ================= menggambar di peta =================
function viewBox (m) { const c = [[0, 0], [m.w, 0], [0, m.h], [m.w, m.h]].map(([x, y]) => m.toLatLon(x, y)); return [Math.min(...c.map(q => q.lon)), Math.min(...c.map(q => q.lat)), Math.max(...c.map(q => q.lon)), Math.max(...c.map(q => q.lat))] }
const hitBox = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1]
function ringPath (path, m, r) { let lx = -1e9, ly = -1e9; r.forEach((c, i) => { const s = m.toScreen(c[1], c[0]); if (i && i < r.length - 1 && Math.abs(s.x - lx) < 1 && Math.abs(s.y - ly) < 1) return; if (i) path.lineTo(s.x, s.y); else path.moveTo(s.x, s.y); lx = s.x; ly = s.y }) }
function label (g, t, x, y, col = '#1d1d35') { g.lineWidth = 3.5; g.strokeStyle = 'rgba(255,255,255,.92)'; g.strokeText(t, x, y); g.fillStyle = col; g.fillText(t, x, y) }
function draw (g, m) {
  if (S.pdfLayer && !S.pdfLayer.geo) return
  const vb = viewBox(m), sh = show()
  g.lineJoin = g.lineCap = 'round'; g.textAlign = 'center'
  // layer batas impor
  for (const L of S.layers || []) {
    if (!L.visible) continue
    const col = L.color || '#ff6d00', labels = []
    for (const f of L.feats) {
      if (!hitBox(f.b, vb)) continue
      if (f.g === 'pt') { const s = m.toScreen(f.c[1], f.c[0]); g.fillStyle = col; g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(s.x, s.y - 7); g.lineTo(s.x + 6, s.y); g.lineTo(s.x, s.y + 7); g.lineTo(s.x - 6, s.y); g.closePath(); g.fill(); g.stroke(); if (m.zoom > 15) labels.push([f.n, s.x, s.y - 11]); continue }
      const path = new Path2D(); for (const r of f.c) { ringPath(path, m, r); if (f.g === 'pg') path.closePath() }
      if (f.g === 'pg') { g.fillStyle = col + '22'; g.fill(path, 'evenodd') }
      g.strokeStyle = '#fff'; g.lineWidth = 4.5; g.stroke(path); g.strokeStyle = col; g.lineWidth = 2.2; g.stroke(path)
      if (f.g === 'pg' && m.zoom >= 12) { const a = m.toScreen(f.b[1], f.b[0]), b = m.toScreen(f.b[3], f.b[2]); if (Math.abs(b.x - a.x) > 60 || Math.abs(b.y - a.y) > 40) { const c = f._ctr || (f._ctr = Layers.featCenter(f)), s = m.toScreen(c[1], c[0]); labels.push([f.n, s.x, s.y]) } }
    }
    g.font = 'bold 12px Roboto,sans-serif'; for (const [t, x, y] of labels.slice(0, 150)) label(g, t, x, y, col === '#ffd600' || col === '#aeea00' ? '#3d3d00' : '#1d1d35')
  }
  // area rekaman
  if (sh.areas !== false) for (const a of S.polys || []) {
    const f = a._f || polyFeat(a); if (!hitBox(f.b, vb)) continue
    const path = new Path2D(); ringPath(path, m, f.c[0]); path.closePath()
    g.fillStyle = '#6a3fd826'; g.fill(path); g.strokeStyle = '#fff'; g.lineWidth = 5; g.stroke(path); g.strokeStyle = '#6a3fd8'; g.lineWidth = 2.5; g.setLineDash([9, 5]); g.stroke(path); g.setLineDash([])
    if (m.zoom >= 14) { const c = f._ctr || (f._ctr = Layers.featCenter(f)), s = m.toScreen(c[1], c[0]); g.font = 'bold 12px Roboto,sans-serif'; label(g, a.name, s.x, s.y, '#3a1d8f'); g.font = '11px Roboto,sans-serif'; label(g, ha(a.area), s.x, s.y + 14, '#3a1d8f') }
  }
  // plot contoh
  if (sh.plots !== false) for (const pl of S.plots || []) {
    const ring = plotRing(pl), s0 = m.toScreen(pl.lat, pl.lon); if (s0.x < -200 || s0.y < -200 || s0.x > m.w + 200 || s0.y > m.h + 200) continue
    const path = new Path2D(); ring.forEach((c, i) => { const s = m.toScreen(c[1], c[0]); i ? path.lineTo(s.x, s.y) : path.moveTo(s.x, s.y) }); path.closePath()
    g.fillStyle = '#00897b22'; g.fill(path); g.strokeStyle = '#fff'; g.lineWidth = 4.5; g.stroke(path); g.strokeStyle = '#00897b'; g.lineWidth = 2.2; g.stroke(path)
    g.beginPath(); g.arc(s0.x, s0.y, 3.5, 0, 7); g.fillStyle = '#00897b'; g.fill()
    if (m.zoom >= 16) { g.font = 'bold 11px Roboto,sans-serif'; label(g, pl.name, s0.x, s0.y - 8, '#00594f') }
  }
  // area yang sedang direkam
  const R = S.polyRec
  if (R && R.pts.length) {
    const sp = R.pts.map(q => m.toScreen(q.lat, q.lon))
    g.strokeStyle = '#7b1fa2'; g.lineWidth = 3; g.fillStyle = '#ab47bc33'; g.beginPath(); sp.forEach((s, i) => (i ? g.lineTo : g.moveTo).call(g, s.x, s.y)); if (sp.length > 2) { g.closePath(); g.fill() } g.stroke()
    sp.forEach((s, i) => { g.beginPath(); g.arc(s.x, s.y, i === 0 ? 7 : 5, 0, 7); g.fillStyle = i === 0 ? '#4a148c' : '#7b1fa2'; g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke() })
  }
}

// ================= ketukan di peta =================
function onTap (ll) { // sebelum hit titik/foto
  if (S.polyRec && S.polyRec.mode === 'tap') { S.polyRec.pts.push({ lat: ll.lat, lon: ll.lon }); polyBar(); map.render(); return true }
  return !!S.polyRec
}
function onTapEmpty (ll) { // tidak mengenai titik/foto: buka area/plot/fitur layer di bawah jari
  for (const pl of (S.plots || []).slice().reverse()) if (plotContains(pl, ll.lat, ll.lon)) { plotSheet(pl); return true }
  for (const a of (S.polys || []).slice().reverse()) if (Layers.featContains(a._f || polyFeat(a), ll.lat, ll.lon)) { polySheet(a); return true }
  for (const L of (S.layers || []).slice().reverse()) {
    if (!L.visible) continue
    for (const f of L.feats.slice().reverse()) if (Layers.featContains(f, ll.lat, ll.lon)) { featureSheet(f, L); return true }
  }
  return false
}
function featureSheet (f, L) {
  const area = Layers.featArea(f), props = Object.entries(f.p || {}).filter(([k, v]) => v !== '' && v != null).slice(0, 40)
  sheet(esc(f.n), kv([['Layer', esc(L.name) + ' · ' + L.src], ['Luas', area ? ha(area) + ' (' + Math.round(area).toLocaleString('id-ID') + ' m²)' : '—']]) +
    (props.length ? '<table class=attr>' + props.map(([k, v]) => '<tr><td>' + esc(k) + '</td><td>' + esc(v) + '</td></tr>').join('') + '</table>' : '') +
    '<button class="wide primary" id=ftNav>Navigasi ke tengah area</button><button class=wide id=ftZoom>Perbesar ke area ini</button>')
  const c = Layers.featCenter(f)
  $('ftNav').onclick = () => { S.nav = { name: f.n, lat: c[1], lon: c[0] }; closeSheet(); showTab('map'); renderPanel(); map.render() }
  $('ftZoom').onclick = () => { closeSheet(); S.follow = false; fitBox(f.b) }
}
function fitBox (b) { map.fitBounds([{ lat: b[1], lon: b[0] }, { lat: b[3], lon: b[2] }]) }

// ================= layer batas: impor & daftar =================
function layerSection () {
  const L = S.layers || []
  return '<label>Layer batas (KML, SHP, GeoJSON, GPX)</label>' + (L.length ? L.map(l => {
    const n = { pt: 0, ln: 0, pg: 0 }; for (const f of l.feats) n[f.g]++
    return '<div class=lyr><input type=checkbox data-lyr="' + l.id + '"' + (l.visible ? ' checked' : '') + '><button class=dot data-lcol="' + l.id + '" style="background:' + l.color + '" aria-label="Ganti warna"></button><div class=grow><b>' + esc(l.name) + '</b><small>' + l.src + ' · ' + [n.pg && n.pg + ' poligon', n.ln && n.ln + ' garis', n.pt && n.pt + ' titik'].filter(Boolean).join(', ') + '</small></div><button class=mini data-lzoom="' + l.id + '" aria-label="Perbesar">⌖</button><button class=mini data-ldel="' + l.id + '" aria-label="Hapus">✕</button></div>'
  }).join('') : '<p class=muted>Belum ada. Impor batas blok, persil, atau areal kerja agar tampil di peta.</p>') +
    '<button class=wide data-act="layerImport">＋ Impor layer batas</button>' +
    [['areas', 'Area rekaman'], ['plots', 'Plot contoh']].map(([k, t]) => '<label class="row line">' + t + '<input type=checkbox data-show="' + k + '"' + (show()[k] !== false ? ' checked' : '') + '></label>').join('')
}
function bindLayerSection () {
  const q = s => $('sheet').querySelectorAll(s)
  q('[data-lyr]').forEach(c => { c.onchange = async () => { const l = S.layers.find(x => x.id === +c.dataset.lyr); l.visible = c.checked; await DB.put('layers', l); map.render(); renderPanel() } })
  q('[data-lcol]').forEach(b => { b.onclick = async () => { const l = S.layers.find(x => x.id === +b.dataset.lcol), C = Layers.COLORS; l.color = C[(C.indexOf(l.color) + 1) % C.length]; b.style.background = l.color; await DB.put('layers', l); map.render() } })
  q('[data-lzoom]').forEach(b => { b.onclick = () => { const l = S.layers.find(x => x.id === +b.dataset.lzoom); closeSheet(); S.follow = false; $('followBtn').classList.remove('on'); fitBox(Layers.bboxOf(l.feats.map(f => [[f.b[0], f.b[1]], [f.b[2], f.b[3]]]))) } })
  q('[data-ldel]').forEach(b => { b.onclick = async () => { const l = S.layers.find(x => x.id === +b.dataset.ldel); if (!await ask('Hapus layer?', esc(l.name) + ' akan dihapus dari HP.', 'Hapus', true)) return; await DB.del('layers', l.id); S.layers.splice(S.layers.indexOf(l), 1); map.render(); layersSheet() } })
}
async function importLayers (files) {
  if (!files.length) return
  return busy('Membaca layer', async () => {
    const res = await Layers.importFiles(files)
    if (!res.length) throw new Error('Tidak ada fitur berkoordinat di file itu')
    const added = []
    for (const r of res) {
      const L = { name: r.name, src: r.src, feats: r.feats, visible: true, color: Layers.COLORS[(S.layers.length) % Layers.COLORS.length], created: Date.now() }
      L.id = await DB.put('layers', L); S.layers.push(L); added.push(L)
    }
    const b = Layers.bboxOf(added.flatMap(l => l.feats.map(f => [[f.b[0], f.b[1]], [f.b[2], f.b[3]]])))
    if (S.pdfLayer && !S.pdfLayer.geo) closePdf()
    showTab('map'); S.follow = false; $('followBtn').classList.remove('on'); fitBox(b); renderPanel()
    toast(added.map(l => l.name + ': ' + l.feats.length + ' fitur').join(' · '), 5000)
  })
}

// ================= area poligon: rekam dengan berjalan / ketuk peta / dari alat ukur =================
function polyStart (mode) {
  if (S.measuring) toggleMeasure()
  if (S.pdfLayer && !S.pdfLayer.geo) return toast('Tutup atau ikat dulu peta PDF ini')
  S.polyRec = { mode, pts: [] }
  showTab('map')
  if (mode === 'walk') { S.follow = true; $('followBtn').classList.add('on'); const f = S.fix; if (f && Date.now() - f.t < 15000 && f.acc <= S.set.accLimit) S.polyRec.pts.push({ lat: f.lat, lon: f.lon, acc: f.acc, t: f.t }) } else { S.follow = false; $('followBtn').classList.remove('on') }
  polyBar(); map.render()
}
function polyBar () {
  const R = S.polyRec, msg = $('mapmsg')
  if (!R) { msg.hidden = true; return }
  const n = R.pts.length, a = n > 2 ? Geo.area(R.pts) : 0, per = n > 1 ? Geo.length([...R.pts, ...(n > 2 ? [R.pts[0]] : [])]) : 0
  msg.hidden = false
  msg.innerHTML = '<span><b>' + (R.mode === 'walk' ? 'Rekam area · berjalan' : 'Gambar area · ketuk peta') + '</b><br>' + n + ' titik' + (n > 2 ? ' · ' + ha(a) : '') + (per ? ' · keliling ' + Geo.fmtDist(per) : '') + (R.mode === 'walk' ? '<br><small>Titik ditambah otomatis tiap ' + Math.max(3, S.set.minDist) + ' m berjalan</small>' : '') + '</span><span class=mbtn>' + (R.mode === 'walk' ? '<button data-act="polyGps">＋ Titik</button>' : '') + '<button data-act="polyUndo">Urung</button><button class=primary data-act="polyDone">Selesai</button><button data-act="polyCancel">Batal</button></span>'
}
function onFix (f, prev) {
  // deteksi lompatan posisi tidak wajar (>250 km/j) dengan akurasi baik
  if (prev && f.acc < 50 && prev.acc < 50) { const dt = (f.t - prev.t) / 1000, d = Geo.dist(prev, f); if (dt > 0 && dt < 120 && d > 150 && d / dt > 70) flagMock('Posisi melompat ' + Geo.fmtDist(d) + ' dalam ' + Math.round(dt) + ' detik') }
  const R = S.polyRec
  if (R && R.mode === 'walk' && f.acc <= S.set.accLimit) {
    const last = R.pts.at(-1)
    if (!last || Geo.dist(last, f) >= Math.max(3, S.set.minDist)) { R.pts.push({ lat: f.lat, lon: f.lon, acc: f.acc, t: f.t }); polyBar() }
  }
}
function polyForm (a, pts, method) {
  const isNew = !a
  const next = 'A-' + String(Math.max(0, ...(S.polys || []).map(x => +(String(x.name).match(/^A-(\d+)$/) || [0, 0])[1])) + 1).padStart(2, '0')
  a = a || { uid: newUid(), projectId: S.proj.id, name: next, cat: '', note: '', pts, method, epoch: Date.now(), staff: S.set.staff, mock: isMock() }
  const area = Geo.area(a.pts), per = Geo.length([...a.pts, a.pts[0]])
  sheet(isNew ? 'Simpan area' : 'Ubah area', kv([['Luas', ha(area) + ' · ' + Math.round(area).toLocaleString('id-ID') + ' m²'], ['Keliling', Geo.fmtDist(per)], ['Titik sudut', a.pts.length]]) +
    '<label>Nama<input id=aName value="' + esc(a.name) + '" maxlength=40></label><label>Kategori<input id=aCat value="' + esc(a.cat) + '" list=aCats placeholder="mis. Blok tanam, Persil, Areal kerja" maxlength=40></label><datalist id=aCats>' + [...new Set(['Blok tanam', 'Persil', 'Areal kerja', 'Petak', 'Areal terbuka', ...(S.polys || []).map(x => x.cat).filter(Boolean)])].map(c => '<option value="' + esc(c) + '">').join('') + '</datalist>' +
    '<label>Catatan<textarea id=aNote rows=2 maxlength=254>' + esc(a.note) + '</textarea></label><button class="wide primary" id=aSave>Simpan area</button>')
  $('aSave').onclick = async () => {
    a.name = $('aName').value.trim() || a.name; a.cat = $('aCat').value.trim(); a.note = $('aNote').value.trim(); a.area = area; a.perim = per
    const { _f, ...rec } = a; a.id = await DB.put('polys', rec); polyFeat(a)
    if (isNew) S.polys.push(a)
    S.polyRec = null; polyBar(); closeSheet(); map.render(); renderPanel(); toast('Area ' + a.name + ' tersimpan · ' + ha(area))
  }
}
function polySheet (a) {
  const trs = trees().filter(p => Layers.featContains(a._f || polyFeat(a), p.lat, p.lon)), st = countStatus(trs)
  sheet(esc(a.name), kv([['Kategori', esc(a.cat || '—')], ['Luas', ha(a.area) + ' · ' + Math.round(a.area).toLocaleString('id-ID') + ' m²'], ['Keliling', Geo.fmtDist(a.perim)], ['Cara', { walk: 'berjalan (GPS)', tap: 'ketuk peta', ukur: 'alat ukur' }[a.method] || a.method], ['Dibuat', dateStr(a.epoch) + (a.staff ? ' · ' + esc(a.staff) : '')], ['Titik foto di dalam', trs.length ? trs.length + ' · hidup ' + pct(st.Hidup + st.Merana, trs.length) : '0'], ['Catatan', esc(a.note || '—')]]) + (a.mock ? '<p class=warnbox>⚠ Direkam saat GPS palsu terdeteksi</p>' : '') +
    '<button class="wide primary" id=aZoom>Lihat di peta</button><button class=wide id=aNav>Navigasi ke tengah area</button><button class=wide id=aEdit>Ubah</button><button class="wide danger" id=aDel>Hapus area</button>')
  $('aZoom').onclick = () => { closeSheet(); showTab('map'); S.follow = false; $('followBtn').classList.remove('on'); map.fitBounds(a.pts) }
  $('aNav').onclick = () => { const c = Layers.featCenter(a._f || polyFeat(a)); S.nav = { name: a.name, lat: c[1], lon: c[0] }; closeSheet(); showTab('map'); renderPanel(); map.render() }
  $('aEdit').onclick = () => polyForm(a)
  $('aDel').onclick = async () => { if (!await ask('Hapus area?', esc(a.name) + ' akan dihapus.', 'Hapus', true)) return; await DB.del('polys', a.id); S.polys.splice(S.polys.indexOf(a), 1); map.render() }
}

// ================= plot contoh =================
const PLOT_SIZES = { circle: [[5.64, '100 m² (r 5,64 m)'], [7.98, '200 m² (r 7,98 m)'], [11.28, '400 m² (r 11,28 m)'], [17.84, '0,1 ha (r 17,84 m)']], square: [[10, '10 × 10 m (100 m²)'], [20, '20 × 20 m (400 m²)'], [31.62, '0,1 ha (31,62 m)'], [50, '50 × 50 m (0,25 ha)']] }
const plotArea = pl => pl.shape === 'circle' ? Math.PI * pl.size * pl.size : pl.size * pl.size
function local (pl, lat, lon) { const k = Math.cos(pl.lat * Math.PI / 180); return [(lon - pl.lon) * 111320 * k, (lat - pl.lat) * 110540] }
function plotContains (pl, lat, lon) { const [x, y] = local(pl, lat, lon); return pl.shape === 'circle' ? Math.hypot(x, y) <= pl.size : Math.abs(x) <= pl.size / 2 && Math.abs(y) <= pl.size / 2 }
function plotRing (pl) {
  const k = Math.cos(pl.lat * Math.PI / 180), P = (x, y) => [pl.lon + x / (111320 * k), pl.lat + y / 110540]
  if (pl.shape === 'circle') return Array.from({ length: 49 }, (_, i) => { const a = -i / 48 * 2 * Math.PI; return P(pl.size * Math.sin(a), pl.size * Math.cos(a)) }) // searah jarum jam
  const h = pl.size / 2; return [P(-h, h), P(h, h), P(h, -h), P(-h, -h), P(-h, h)]
}
function countStatus (list) { const c = { Hidup: 0, Merana: 0, Mati: 0, Hilang: 0 }; for (const p of list) c[statusOf(p)]++; return c }
function plotStats (pl) {
  const inside = trees().filter(p => plotContains(pl, p.lat, p.lon)), st = countStatus(inside), area = plotArea(pl)
  const bySp = {}; for (const p of inside) { const s = cats.cats[p.i]; bySp[s] = bySp[s] || { n: 0, live: 0 }; bySp[s].n++; if (['Hidup', 'Merana'].includes(statusOf(p))) bySp[s].live++ }
  const live = st.Hidup + st.Merana
  return { inside, st, area, n: inside.length, live, bySp, dens: inside.length / area * 1e4, densLive: live / area * 1e4, block: blockOf(pl.lat, pl.lon) }
}
function plotForm (pl, center) {
  const isNew = !pl
  const next = 'P-' + String(Math.max(0, ...(S.plots || []).map(x => +(String(x.name).match(/^P-(\d+)$/) || [0, 0])[1])) + 1).padStart(2, '0')
  pl = pl || { uid: newUid(), projectId: S.proj.id, name: next, shape: Prefs.get('plotShape', 'circle'), size: Prefs.get('plotSize', 11.28), lat: center.lat, lon: center.lon, acc: center.acc ?? null, src: center.src, epoch: Date.now(), note: '', staff: S.set.staff, mock: isMock() }
  const opts = sh => PLOT_SIZES[sh].map(([v, t]) => '<option value="' + v + '"' + (Math.abs(v - pl.size) < 0.01 ? ' selected' : '') + '>' + t + '</option>').join('') + '<option value=custom' + (PLOT_SIZES[sh].some(([v]) => Math.abs(v - pl.size) < 0.01) ? '' : ' selected') + '>Ukuran lain…</option>'
  sheet(isNew ? 'Plot contoh baru' : 'Ubah plot', kv([['Pusat plot', fmtCoord(pl.lat, pl.lon)], ['Sumber', pl.src === 'gps' ? 'GPS' + (pl.acc != null ? ' ±' + Math.round(pl.acc) + ' m' : '') : 'tengah peta']]) +
    '<label>Nama<input id=plName value="' + esc(pl.name) + '" maxlength=30></label><label>Bentuk<select id=plShape><option value=circle' + (pl.shape === 'circle' ? ' selected' : '') + '>Lingkaran (jari-jari)</option><option value=square' + (pl.shape === 'square' ? ' selected' : '') + '>Persegi (sisi, menghadap utara)</option></select></label>' +
    '<label>Ukuran<select id=plSize>' + opts(pl.shape) + '</select></label><label id=plCustL hidden>Jari-jari / sisi (meter)<input id=plCust type=number step=any inputmode=decimal value="' + pl.size + '"></label>' +
    '<label>Catatan<textarea id=plNote rows=2 maxlength=254>' + esc(pl.note) + '</textarea></label><button class="wide primary" id=plSave>Simpan plot</button><p class=muted>Semua titik foto di dalam plot dihitung untuk kerapatan dan persen tumbuh.</p>')
  const sync = () => { $('plCustL').hidden = $('plSize').value !== 'custom' }
  $('plShape').onchange = () => { $('plSize').innerHTML = opts($('plShape').value); $('plSize').value = String(PLOT_SIZES[$('plShape').value][2][0]); sync() }
  $('plSize').onchange = sync; sync()
  $('plSave').onclick = async () => {
    const size = $('plSize').value === 'custom' ? +$('plCust').value : +$('plSize').value
    if (!(size > 0 && size < 1000)) return toast('Ukuran plot tidak valid')
    pl.name = $('plName').value.trim() || pl.name; pl.shape = $('plShape').value; pl.size = size; pl.note = $('plNote').value.trim()
    Prefs.set('plotShape', pl.shape); Prefs.set('plotSize', pl.size)
    pl.id = await DB.put('plots', pl); if (isNew) S.plots.push(pl)
    closeSheet(); map.render(); const s = plotStats(pl); toast(pl.name + ' tersimpan · ' + s.n + ' titik foto di dalam plot')
  }
}
function plotSheet (pl) {
  const s = plotStats(pl)
  sheet(esc(pl.name) + ' · plot contoh', kv([['Bentuk', (pl.shape === 'circle' ? 'Lingkaran r ' : 'Persegi ') + pl.size.toLocaleString('id-ID') + ' m · ' + Math.round(s.area).toLocaleString('id-ID') + ' m²'], ['Blok', esc(s.block)], ['Titik foto di dalam', s.n], ['Status', STATUS.map(k => k + ' ' + s.st[k]).join(' · ')], ['Persen hidup', pct(s.live, s.n) + ' (hidup + merana)'], ['Kerapatan', Math.round(s.dens).toLocaleString('id-ID') + ' pohon/ha · hidup ' + Math.round(s.densLive).toLocaleString('id-ID') + '/ha']]) +
    (Object.keys(s.bySp).length ? '<table class=attr><tr><th>Jenis</th><th>Jumlah</th><th>Hidup</th></tr>' + Object.entries(s.bySp).map(([k, v]) => '<tr><td>' + esc(k) + '</td><td>' + v.n + '</td><td>' + pct(v.live, v.n) + '</td></tr>').join('') + '</table>' : '') +
    (pl.mock ? '<p class=warnbox>⚠ Dibuat saat GPS palsu terdeteksi</p>' : '') +
    '<button class="wide primary" id=plNav>Navigasi ke pusat plot</button><button class=wide id=plZoom>Lihat di peta</button><button class=wide id=plEdit>Ubah</button><button class="wide danger" id=plDel>Hapus plot</button>')
  $('plNav').onclick = () => { S.nav = { name: pl.name, lat: pl.lat, lon: pl.lon }; closeSheet(); showTab('map'); renderPanel(); map.render() }
  $('plZoom').onclick = () => { closeSheet(); showTab('map'); S.follow = false; $('followBtn').classList.remove('on'); map.fitBounds(plotRing(pl).map(c => ({ lat: c[1], lon: c[0] }))) }
  $('plEdit').onclick = () => plotForm(pl)
  $('plDel').onclick = async () => { if (!await ask('Hapus plot?', esc(pl.name) + ' akan dihapus. Titik foto di dalamnya tetap ada.', 'Hapus', true)) return; await DB.del('plots', pl.id); S.plots.splice(S.plots.indexOf(pl), 1); map.render() }
}
function plotHere (src) {
  if (S.pdfLayer && !S.pdfLayer.geo) return toast('Tutup atau ikat dulu peta PDF ini')
  if (src === 'gps') { const f = S.fix; if (!f || Date.now() - f.t > 30000) return toast('GPS belum siap. Tunggu posisi terkunci.'); if (!mockGuard()) return; plotForm(null, { lat: f.lat, lon: f.lon, acc: f.acc, src: 'gps' }) } else { const c = map.toLatLon(map.w / 2, map.cy()); plotForm(null, { lat: c.lat, lon: c.lon, src: 'peta' }) }
}

// ================= Area & Plot (daftar) =================
function areasSheet () {
  const P = S.polys || [], L = S.plots || []
  const stats = L.map(plotStats), nT = stats.reduce((s, x) => s + x.n, 0), nL = stats.reduce((s, x) => s + x.live, 0), aT = stats.reduce((s, x) => s + x.area, 0)
  sheet('Area & plot contoh', '<label>Area (' + P.length + ' · ' + ha(P.reduce((s, a) => s + a.area, 0)) + ')</label>' +
    (P.map(a => '<div class=item data-act="polyOpen" data-uid="' + a.uid + '"><div class=ic>▱</div><div class=grow><b>' + esc(a.name) + '</b><small>' + esc(a.cat ? a.cat + ' · ' : '') + ha(a.area) + ' · keliling ' + Geo.fmtDist(a.perim) + '</small></div><b>›</b></div>').join('') || '<p class=muted>Belum ada area.</p>') +
    '<label>Plot contoh (' + L.length + ')</label>' + (L.length ? '<p class=muted>Rata-rata: ' + (aT ? Math.round(nT / aT * 1e4).toLocaleString('id-ID') + ' pohon/ha · hidup ' + pct(nL, nT) : '—') + '</p>' : '') +
    (L.map((pl, i) => '<div class=item data-act="plotOpen" data-uid="' + pl.uid + '"><div class=ic>◎</div><div class=grow><b>' + esc(pl.name) + '</b><small>' + stats[i].n + ' pohon · hidup ' + pct(stats[i].live, stats[i].n) + ' · ' + Math.round(stats[i].dens).toLocaleString('id-ID') + '/ha · ' + esc(stats[i].block) + '</small></div><b>›</b></div>').join('') || '<p class=muted>Belum ada plot.</p>') +
    '<div class=btns><button data-act="polyWalk">Rekam area (jalan)</button><button data-act="polyTap">Gambar area</button></div><div class=btns><button data-act="plotGps">Plot di posisi saya</button><button data-act="plotMap">Plot di tengah peta</button></div>')
}
function addMenu () {
  sheet('Tambah ke peta', '<div class=opts>' +
    '<button data-act="addMark">Titik lapangan<small>di posisi GPS saya (bisa dirata-ratakan)</small></button>' +
    '<button data-act="polyWalk">Rekam area dengan berjalan<small>keliling batas; titik sudut dari GPS</small></button>' +
    '<button data-act="polyTap">Gambar area di peta<small>ketuk sudut-sudutnya di peta / peta PDF</small></button>' +
    '<button data-act="plotGps">Plot contoh di posisi saya<small>lingkaran / persegi untuk hitung kerapatan</small></button>' +
    '<button data-act="plotMap">Plot contoh di tengah peta</button>' +
    '<button data-act="layerImport">Impor layer batas<small>KML, KMZ, SHP (ZIP), GeoJSON, GPX</small></button></div>')
}

// ================= kunjungan ulang (monitoring tanaman) =================
function objOf (kind, uid) { return kind === 'mark' ? S.marks.find(m => m.uid === uid) : S.photos.find(p => p.uid === uid) }
const nameOf = (kind, o) => kind === 'mark' ? o.name : codeOf(o)
function historyHTML (o) {
  const vs = visitsOf(o.uid).slice().reverse()
  return '<label>Riwayat kunjungan (' + vs.length + ')</label>' + (vs.length ? vs.map(v => '<div class=visit>' + (v.thumb ? '<img src="' + v.thumb + '" data-vimg="' + v.uid + '" alt="">' : '<div class=noimg>—</div>') + '<div class=grow><b>' + dateStr(v.epoch) + '</b> ' + chip(v.status) + (v.mock ? ' <span class=warn>⚠ GPS palsu</span>' : '') + '<small>' + [v.height != null && v.height !== '' ? 'tinggi ' + v.height + ' cm' : '', v.staff, v.note].filter(Boolean).map(esc).join(' · ') + '</small></div></div>').join('') : '<p class=muted>Belum pernah dicek ulang.</p>')
}
function bindHistory () { $('sheet').querySelectorAll('[data-vimg]').forEach(im => { im.onclick = () => { const v = S.visits.find(x => x.uid === im.dataset.vimg); if (v && v.blob) visitView(v) } }) }
function visitView (v) {
  const url = URL.createObjectURL(v.blob)
  sheet('Foto kunjungan · ' + dateStr(v.epoch), '<img class=photoBig src="' + url + '" alt="">' + kv([['Status', chip(v.status)], ['Koordinat', v.lat != null ? fmtCoord(v.lat, v.lon) : '—'], ['Tinggi', v.height != null && v.height !== '' ? v.height + ' cm' : '—'], ['Petugas', esc(v.staff || '—')], ['Catatan', esc(v.note || '—')]]), { onClose: () => URL.revokeObjectURL(url) })
}
function photoExtras (p) { // dalam lembar foto: status + riwayat + tombol kunjungan
  return '<label>Status tanaman<select id=phStatus>' + STATUS.map(s => '<option' + (s === (p.status || 'Hidup') ? ' selected' : '') + '>' + s + '</option>').join('') + '</select></label>' +
    (lastVisit(p.uid) ? '<p class=muted>Status terakhir dari kunjungan ' + dateStr(lastVisit(p.uid).epoch) + ': ' + chip(statusOf(p)) + '</p>' : '') +
    (p.markUid ? '<p class=muted>Foto untuk titik: <b>' + esc((S.marks.find(m => m.uid === p.markUid) || {}).name || '—') + '</b></p>' : '') + (p.mock ? '<p class=warnbox>⚠ Diambil saat GPS palsu terdeteksi</p>' : '')
}
function photoHistory (p) { return '<button class="wide primary" data-act="revisit" data-kind="photo" data-uid="' + p.uid + '">Kunjungi ulang / cek kondisi</button>' + historyHTML(p) }
function photoSave (p) { if ($('phStatus') && !lastVisit(p.uid)) p.status = $('phStatus').value }
function revisitSheet (kind, uid) {
  const o = objOf(kind, uid); if (!o) return
  const R = S.revisit && S.revisit.uid === uid ? S.revisit : (S.revisit = { kind, uid, status: statusOf(o), height: '', note: '' })
  const f = S.fix, d = f && o.lat != null ? Geo.dist(f, o) : null, lv = lastVisit(uid)
  sheet('Kunjungan · ' + esc(nameOf(kind, o)), (kind === 'photo' ? '<div class=revhead><img src="' + o.thumb + '" alt=""><div>' : '<div class=revhead><div>') + '<b>' + esc(kind === 'photo' ? cats.cats[o.i] : (o.cat || 'Titik lapangan')) + '</b><br>Status sekarang ' + chip(statusOf(o)) + '<br><small>' + (lv ? 'Dicek terakhir ' + dateStr(lv.epoch) : 'Belum pernah dicek ulang') + (d != null ? ' · ' + Geo.fmtDist(d) + ' dari saya' : '') + '</small></div></div>' +
    (d != null && d > 15 ? '<button class=wide id=rvNav>Navigasi ke titik ini (' + Geo.fmtDist(d) + ')</button>' : '') +
    '<label>Kondisi sekarang</label><div class=seg>' + STATUS.map(s => '<button data-st="' + s + '" class="' + (R.status === s ? 'on' : '') + '" style="--c:' + SCOL[s] + '">' + s + '</button>').join('') + '</div>' +
    '<label>Tinggi (cm)<input id=rvH type=number step=any inputmode=decimal value="' + esc(R.height) + '" placeholder="opsional"></label><label>Catatan<textarea id=rvNote rows=2 maxlength=254 placeholder="mis. daun menguning, dimakan ternak">' + esc(R.note) + '</textarea></label>' +
    (R.thumb ? '<img class=revimg src="' + R.thumb + '" alt="">' : '') + '<button class=wide id=rvPhoto>' + (R.thumb ? 'Ganti foto kunjungan' : '📷 Ambil foto kunjungan') + '</button><button class="wide primary" id=rvSave>Simpan kunjungan</button>' + historyHTML(o), { onClose: () => {} })
  bindHistory()
  const read = () => { R.height = $('rvH').value; R.note = $('rvNote').value.trim() }
  $('sheet').querySelectorAll('[data-st]').forEach(b => { b.onclick = () => { R.status = b.dataset.st; $('sheet').querySelectorAll('[data-st]').forEach(x => x.classList.toggle('on', x === b)) } })
  if ($('rvNav')) $('rvNav').onclick = () => { read(); S.nav = { name: nameOf(kind, o), lat: o.lat, lon: o.lon }; closeSheet(); showTab('map'); renderPanel(); map.fitBounds(S.fix ? [S.fix, o] : [o]); S.follow = false; toast('Ketuk ' + nameOf(kind, o) + ' di peta saat sampai untuk melanjutkan kunjungan', 4500) }
  $('rvPhoto').onclick = () => { read(); R.capture = true; go('camera') }
  $('rvSave').onclick = async () => {
    read()
    const pos = R.lat != null ? R : (S.fix && Date.now() - S.fix.t < 60000 ? S.fix : null)
    if (!pos) return toast('GPS belum siap. Tunggu posisi terkunci atau ambil foto kunjungan.')
    if (!mockGuard()) return
    const v = { uid: newUid(), projectId: S.proj.id, kind, ref: uid, epoch: Date.now(), status: R.status, height: R.height === '' ? '' : +R.height, note: R.note, lat: pos.lat, lon: pos.lon, acc: pos.acc ?? null, staff: S.set.staff, mock: isMock(), dist: o.lat != null ? Math.round(Geo.dist(pos, o)) : null }
    if (R.blob) Object.assign(v, { blob: R.blob, thumb: R.thumb, w: R.w, h: R.h })
    v.id = await DB.put('visits', v); S.visits.push(v); indexVisits()
    o.status = R.status; if (kind === 'photo') await saveRec(o); else await DB.put('marks', o)
    S.revisit = null; closeSheet(); renderData(); map.render()
    toast(nameOf(kind, o) + ': ' + R.status + ' · kunjungan ke-' + visitsOf(uid).length + (v.dist != null && v.dist > 25 ? ' · ⚠ dicatat ' + v.dist + ' m dari titik' : ''), 4500)
  }
}
async function onSnap (canvas, f) { // jepretan kamera: foto kunjungan ulang?
  const R = S.revisit
  if (!R || !R.capture) return false
  const o = objOf(R.kind, R.uid); if (!o) { S.revisit = null; return false }
  const j = await toJpeg(canvas, 3000)
  const tags = { lat: f.lat, lon: f.lon, alt: f.alt, heading: camHeading(), acc: f.acc, epoch: Date.now(), desc: 'Kunjungan ' + nameOf(R.kind, o) + ' | ' + R.status + ' | ' + S.proj.name, artist: S.set.staff }
  Object.assign(R, { blob: new Blob([Exif.write(j.bytes, tags)], { type: 'image/jpeg' }), thumb: j.thumb, w: j.w, h: j.h, lat: f.lat, lon: f.lon, acc: f.acc, capture: false })
  closeCamera(); setTimeout(() => revisitSheet(R.kind, R.uid), 150)
  return true
}
function camBanner () { // pita di kamera: foto untuk titik / foto kunjungan
  const b = $('camLink'); if (!b) return
  const R = S.revisit && S.revisit.capture ? S.revisit : null, mk = S.linkMark ? S.marks.find(m => m.uid === S.linkMark) : null
  b.hidden = !R && !mk
  if (R) { const o = objOf(R.kind, R.uid); b.innerHTML = '<span>Foto kunjungan · <b>' + esc(o ? nameOf(R.kind, o) : '') + '</b></span><button data-act="camLinkOff">✕</button>' } else if (mk) b.innerHTML = '<span>Foto untuk titik <b>' + esc(mk.name) + '</b></span><button data-act="camLinkOff">✕</button>'
}
function monitorSheet (filter = Prefs.get('monF', 'all'), sort = Prefs.get('monS', 'near')) {
  Prefs.set('monF', filter); Prefs.set('monS', sort)
  const f = S.fix && Date.now() - S.fix.t < 60000 ? S.fix : null, now = Date.now(), DAY = 864e5
  let list = trees().map(p => ({ p, st: statusOf(p), lv: lastVisit(p.uid), d: f ? Geo.dist(f, p) : null }))
  const nAll = list.length, st = countStatus(list.map(x => x.p))
  if (filter === 'due') list = list.filter(x => !x.lv || now - x.lv.epoch > 30 * DAY)
  else if (STATUS.includes(filter)) list = list.filter(x => x.st === filter)
  list.sort(sort === 'near' && f ? (a, b) => a.d - b.d : sort === 'old' ? (a, b) => (a.lv ? a.lv.epoch : 0) - (b.lv ? b.lv.epoch : 0) : (a, b) => codeOf(a.p).localeCompare(codeOf(b.p)))
  const fchip = (k, t) => '<button data-mf="' + k + '" class="' + (filter === k ? 'on' : '') + '">' + t + '</button>'
  sheet('Monitoring tanaman · ' + nAll, '<p class=muted>Hidup ' + pct(st.Hidup + st.Merana, nAll) + ' · ' + STATUS.map(k => k + ' ' + st[k]).join(' · ') + '</p>' +
    '<div class=chips>' + fchip('all', 'Semua') + fchip('due', 'Perlu dicek (>30 hari)') + STATUS.map(s => fchip(s, s)).join('') + '</div>' +
    '<div class=row style="margin:4px 0 6px"><small class=muted>Urut:</small><span>' + [['near', 'Terdekat'], ['old', 'Terlama dicek'], ['code', 'ID']].map(([k, t]) => '<button class="link' + (sort === k ? ' b' : '') + '" data-ms="' + k + '">' + t + '</button>').join(' ') + '</span></div>' +
    (list.slice(0, 300).map(x => '<div class=pitem data-act="revisit" data-kind="photo" data-uid="' + x.p.uid + '"><img src="' + x.p.thumb + '" loading=lazy alt=""><div class=grow><b>' + codeOf(x.p) + ' · ' + esc(cats.cats[x.p.i]) + '</b> ' + chip(x.st) + '<small>' + (x.lv ? 'Dicek ' + dateStr(x.lv.epoch) + ' · ' + visitsOf(x.p.uid).length + '× kunjungan' : 'Belum pernah dicek ulang') + (x.d != null ? ' · ' + Geo.fmtDist(x.d) : '') + '</small></div><button class=go data-act="photoMap" data-n="' + x.p.n + '" aria-label="Lihat di peta">⌖</button></div>').join('') || '<p class=muted>Tidak ada tanaman pada filter ini.</p>'))
  $('sheet').querySelectorAll('[data-mf]').forEach(b => { b.onclick = () => monitorSheet(b.dataset.mf, sort) })
  $('sheet').querySelectorAll('[data-ms]').forEach(b => { b.onclick = () => monitorSheet(filter, b.dataset.ms) })
}

// ================= titik lapangan: kolom tambahan + foto tertaut =================
const markFieldsOf = () => (S.proj.fields || []).filter(f => f.for === 'mark' || f.for === 'both')
const photoFieldsOf = () => (S.proj.fields || []).filter(f => (f.for || 'photo') !== 'mark')
function fieldInputs (fields, vals, attr) {
  return fields.map((f, k) => '<label>' + esc(f.name) + (f.type === 'choice' ? '<select ' + attr + '="' + k + '"><option value=""></option>' + (f.options || []).map(o => '<option' + (vals[f.name] === o ? ' selected' : '') + '>' + esc(o) + '</option>').join('') + '</select>' : '<input ' + attr + '="' + k + '" ' + (f.type === 'number' ? 'type=number step=any inputmode=decimal' : '') + ' value="' + esc(vals[f.name] ?? '') + '">') + '</label>').join('')
}
function readInputs (fields, out, attr) { $('sheet').querySelectorAll('[' + attr + ']').forEach(el => { out[fields[+el.getAttribute(attr)].name] = el.type === 'number' ? (el.value === '' ? '' : +el.value) : el.value }) }
function markFormFields (mk) { return fieldInputs(markFieldsOf(), mk.extra || {}, 'data-mfx') }
function markFormRead (mk) { mk.extra = mk.extra || {}; readInputs(markFieldsOf(), mk.extra, 'data-mfx'); if (!mk.uid) { mk.uid = newUid(); mk.mock = isMock() } }
function markExtras (mk) {
  const ph = S.photos.filter(p => p.markUid === mk.uid), ex = Object.entries(mk.extra || {}).filter(([, v]) => v !== '' && v != null)
  return (ex.length ? kv(ex.map(([k, v]) => [esc(k), esc(v)])) : '') + (mk.mock ? '<p class=warnbox>⚠ Ditandai saat GPS palsu terdeteksi</p>' : '') +
    '<label>Foto titik ini (' + ph.length + ')</label>' + (ph.length ? '<div class=grid>' + ph.map(p => '<div class=ph data-act="photoOpen" data-n="' + p.n + '"><img src="' + p.thumb + '" alt=""><span>' + codeOf(p) + '</span></div>').join('') + '</div>' : '') +
    '<div class=btns><button data-act="markPhoto" data-uid="' + mk.uid + '">📷 Foto untuk titik ini</button><button data-act="revisit" data-kind="mark" data-uid="' + mk.uid + '">Kunjungi ulang</button></div>' + (visitsOf(mk.uid).length ? historyHTML(mk) : '')
}

// ================= rekap persen tumbuh =================
function recapData (src = blockSrc()) {
  const rows = {}, sp = {}, tot = { n: 0, Hidup: 0, Merana: 0, Mati: 0, Hilang: 0 }
  for (const p of trees()) {
    const b = blockOf(p.lat, p.lon, src), s = cats.cats[p.i], st = statusOf(p)
    const r = rows[b] = rows[b] || { n: 0, Hidup: 0, Merana: 0, Mati: 0, Hilang: 0, sp: {} }
    r.n++; r[st]++; r.sp[s] = r.sp[s] || { n: 0, Hidup: 0, Merana: 0, Mati: 0, Hilang: 0 }; r.sp[s].n++; r.sp[s][st]++
    const q = sp[s] = sp[s] || { n: 0, Hidup: 0, Merana: 0, Mati: 0, Hilang: 0 }; q.n++; q[st]++
    tot.n++; tot[st]++
  }
  const areas = blockAreas(src)
  // perkiraan jumlah pohon hidup per blok dari plot contoh di blok itu
  const pst = (S.plots || []).map(plotStats), est = {}
  for (const b of Object.keys(areas)) { const ps = pst.filter(s => s.block === b); if (ps.length && areas[b]) { const a = ps.reduce((s, x) => s + x.area, 0), live = ps.reduce((s, x) => s + x.live, 0), n = ps.reduce((s, x) => s + x.n, 0); est[b] = { plots: ps.length, densLive: live / a * 1e4, estLive: live / a * areas[b], estAll: n / a * areas[b] } } }
  return { rows, sp, tot, areas, est }
}
function recapRows (R) {
  const live = r => r.Hidup + r.Merana
  const blok = Object.entries(R.rows).sort((a, b) => a[0].localeCompare(b[0], 'id', { numeric: true })).map(([b, r]) => ({ BLOK: b, LUAS_HA: R.areas[b] ? +(R.areas[b] / 1e4).toFixed(3) : '', JML_POHON: r.n, HIDUP: r.Hidup, MERANA: r.Merana, MATI: r.Mati, HILANG: r.Hilang, PERSEN_HDP: +(100 * live(r) / r.n).toFixed(1), KERAPATAN: R.areas[b] ? +(r.n / R.areas[b] * 1e4).toFixed(1) : '', N_PLOT: R.est[b] ? R.est[b].plots : '', HIDUP_HA: R.est[b] ? +R.est[b].densLive.toFixed(1) : '', PERKIRAAN: R.est[b] ? Math.round(R.est[b].estLive) : '' }))
  const jenis = Object.entries(R.sp).sort((a, b) => b[1].n - a[1].n).map(([s, r]) => ({ JENIS: s, JML_POHON: r.n, HIDUP: r.Hidup, MERANA: r.Merana, MATI: r.Mati, HILANG: r.Hilang, PERSEN_HDP: +(100 * live(r) / r.n).toFixed(1) }))
  const detail = []
  for (const [b, r] of Object.entries(R.rows)) for (const [s, q] of Object.entries(r.sp)) detail.push({ BLOK: b, JENIS: s, JML_POHON: q.n, HIDUP: q.Hidup, MERANA: q.Merana, MATI: q.Mati, HILANG: q.Hilang, PERSEN_HDP: +(100 * live(q) / q.n).toFixed(1) })
  return { blok, jenis, detail }
}
function recapSheet () {
  const src = blockSrc(), R = recapData(src), T = recapRows(R), live = R.tot.Hidup + R.tot.Merana
  const opts = [['auto', 'Otomatis (area rekaman → layer tampil → blok proyek)'], ['polys', 'Area rekaman'], ...(S.layers || []).filter(l => l.feats.some(f => f.g === 'pg')).map(l => ['layer:' + l.id, 'Layer: ' + l.name]), ['proj', 'Blok proyek saja']]
  const bar = r => '<div class=sbar>' + STATUS.map(k => r[k] ? '<i style="width:' + 100 * r[k] / r.n + '%;background:' + SCOL[k] + '" title="' + k + '"></i>' : '').join('') + '</div>'
  sheet('Rekap persen tumbuh', '<label>Batas blok dari<select id=rcSrc>' + opts.map(([k, t]) => '<option value="' + k + '"' + (k === src ? ' selected' : '') + '>' + esc(t) + '</option>').join('') + '</select></label>' +
    (R.tot.n ? '<div class=bigstat><b>' + pct(live, R.tot.n) + '</b><span>hidup dari ' + R.tot.n + ' tanaman<br>' + STATUS.map(k => k + ' ' + R.tot[k]).join(' · ') + '</span></div>' + bar(R.tot) +
      '<label>Per blok</label><table class=attr><tr><th>Blok</th><th>Pohon</th><th>Hidup</th><th>Mati+hilang</th></tr>' + T.blok.map(r => '<tr><td>' + esc(r.BLOK) + (r.LUAS_HA ? '<small> · ' + r.LUAS_HA.toLocaleString('id-ID') + ' ha</small>' : '') + '</td><td>' + r.JML_POHON + '</td><td><b>' + r.PERSEN_HDP.toLocaleString('id-ID') + '%</b></td><td>' + (r.MATI + r.HILANG) + '</td></tr>' + (r.PERKIRAAN !== '' ? '<tr class=sub><td colspan=4>Perkiraan dari ' + r.N_PLOT + ' plot: ±' + r.PERKIRAAN.toLocaleString('id-ID') + ' pohon hidup (' + r.HIDUP_HA.toLocaleString('id-ID') + '/ha)</td></tr>' : '')).join('') + '</table>' +
      '<label>Per jenis</label><table class=attr><tr><th>Jenis</th><th>Pohon</th><th>Hidup</th><th>Mati+hilang</th></tr>' + T.jenis.map(r => '<tr><td>' + esc(r.JENIS) + '</td><td>' + r.JML_POHON + '</td><td><b>' + r.PERSEN_HDP.toLocaleString('id-ID') + '%</b></td><td>' + (r.MATI + r.HILANG) + '</td></tr>').join('') + '</table>' +
      '<p class=muted>Hidup = hidup + merana. Status diambil dari kunjungan terakhir tiap tanaman (atau status saat difoto). Tanaman di luar semua batas masuk ke "' + esc(projBlock()) + '".</p><button class="wide primary" data-ex="xlsx">Ekspor Excel (dengan rekap)</button><button class=wide data-act="monitor">Buka daftar monitoring</button>'
      : '<p class=muted>Belum ada titik foto. Foto tanaman dengan kamera Geotag, lalu cek ulang kondisinya lewat Monitoring tanaman.</p>'))
  $('rcSrc').onchange = e => { Prefs.set('blockSrc', e.target.value); recapSheet() }
  $('sheet').querySelectorAll('[data-ex]').forEach(b => { b.onclick = () => doExport(b.dataset.ex) })
}

// ================= ekspor =================
function enrichPhoto (p) { const lv = lastVisit(p.uid); return { ...p, statusNow: statusOf(p), lastCheck: lv ? lv.epoch : null, nVisit: visitsOf(p.uid).length, markName: p.markUid ? ((S.marks.find(m => m.uid === p.markUid) || {}).name || '') : '', block: blockOf(p.lat, p.lon) } }
function enrichMark (m) { return { ...m, statusNow: visitsOf(m.uid).length || m.status ? statusOf(m) : '', nPhoto: S.photos.filter(p => p.markUid === m.uid).length, block: blockOf(m.lat, m.lon) } }
const D8 = t => t ? Exporter.isoLocal(t).slice(0, 10) : ''
function areaRows () { return (S.polys || []).map(a => ({ NAMA: a.name, KATEGORI: a.cat || '', LUAS_HA: +(a.area / 1e4).toFixed(4), LUAS_M2: Math.round(a.area), KELILING_M: +a.perim.toFixed(1), METODE: { walk: 'berjalan', tap: 'ketuk peta', ukur: 'alat ukur' }[a.method] || a.method, N_SUDUT: a.pts.length, TANGGAL: D8(a.epoch), PETUGAS: a.staff || '', GPS_PALSU: a.mock ? 'Y' : '', CATATAN: a.note || '' })) }
function plotRows () { return (S.plots || []).map(pl => { const s = plotStats(pl); return { NAMA: pl.name, BENTUK: pl.shape === 'circle' ? 'lingkaran' : 'persegi', UKURAN_M: pl.size, LUAS_M2: +s.area.toFixed(1), BLOK: s.block, LATITUDE: pl.lat, LONGITUDE: pl.lon, JML_POHON: s.n, HIDUP: s.st.Hidup, MERANA: s.st.Merana, MATI: s.st.Mati, HILANG: s.st.Hilang, PERSEN_HDP: s.n ? +(100 * s.live / s.n).toFixed(1) : '', KERAPATAN: +s.dens.toFixed(1), HIDUP_HA: +s.densLive.toFixed(1), TANGGAL: D8(pl.epoch), PETUGAS: pl.staff || '', GPS_PALSU: pl.mock ? 'Y' : '', CATATAN: pl.note || '' } }) }
function visitFile (v) { const o = objOf(v.kind, v.ref); return 'foto_kunjungan/' + Exporter.safeName((o ? nameOf(v.kind, o) : v.ref) + '_K' + (visitsOf(v.ref).indexOf(v) + 1) + '_' + D8(v.epoch)) + '.jpg' }
function visitRows () {
  return (S.visits || []).filter(v => v.lat != null).map(v => { const o = objOf(v.kind, v.ref); return { ID: o ? nameOf(v.kind, o) : v.ref, JENIS: o ? (v.kind === 'photo' ? cats.cats[o.i] : (o.cat || '')) : '', KUNJ_KE: visitsOf(v.ref).indexOf(v) + 1, TANGGAL: D8(v.epoch), JAM: Exporter.isoLocal(v.epoch).slice(11, 19), STATUS: v.status, TINGGI_CM: v.height === '' ? null : v.height, LATITUDE: v.lat, LONGITUDE: v.lon, AKURASI_M: v.acc, JARAK_M: v.dist, BLOK: blockOf(v.lat, v.lon), PETUGAS: v.staff || '', GPS_PALSU: v.mock ? 'Y' : '', CATATAN: v.note || '', FOTO: v.blob ? visitFile(v) : '' } })
}
const AREA_F = [['NAMA', 'C', 40], ['KATEGORI', 'C', 40], ['LUAS_HA', 'N', 12, 4], ['LUAS_M2', 'N', 12, 0], ['KELILING_M', 'N', 12, 1], ['METODE', 'C', 12], ['N_SUDUT', 'N', 6, 0], ['TANGGAL', 'D', 8], ['PETUGAS', 'C', 40], ['GPS_PALSU', 'C', 1], ['CATATAN', 'C', 254]]
const PLOT_F = [['NAMA', 'C', 30], ['BENTUK', 'C', 10], ['UKURAN_M', 'N', 8, 2], ['LUAS_M2', 'N', 10, 1], ['BLOK', 'C', 40], ['LATITUDE', 'N', 13, 7], ['LONGITUDE', 'N', 13, 7], ['JML_POHON', 'N', 6, 0], ['HIDUP', 'N', 6, 0], ['MERANA', 'N', 6, 0], ['MATI', 'N', 6, 0], ['HILANG', 'N', 6, 0], ['PERSEN_HDP', 'N', 6, 1], ['KERAPATAN', 'N', 10, 1], ['HIDUP_HA', 'N', 10, 1], ['TANGGAL', 'D', 8], ['PETUGAS', 'C', 40], ['GPS_PALSU', 'C', 1], ['CATATAN', 'C', 254]]
const VISIT_F = [['ID', 'C', 30], ['JENIS', 'C', 40], ['KUNJ_KE', 'N', 4, 0], ['TANGGAL', 'D', 8], ['JAM', 'C', 8], ['STATUS', 'C', 10], ['TINGGI_CM', 'N', 8, 1], ['LATITUDE', 'N', 13, 7], ['LONGITUDE', 'N', 13, 7], ['AKURASI_M', 'N', 7, 1], ['JARAK_M', 'N', 7, 0], ['BLOK', 'C', 40], ['PETUGAS', 'C', 40], ['GPS_PALSU', 'C', 1], ['CATATAN', 'C', 254], ['FOTO', 'C', 80]]
function shapefiles () {
  const out = {}
  if ((S.polys || []).length) Object.assign(out, Exporter.polyShp('Area_Poligon', S.polys.map(a => [a.pts.map(q => ({ lat: q.lat, lon: q.lon }))]), AREA_F, areaRows()))
  if ((S.plots || []).length) Object.assign(out, Exporter.polyShp('Plot_Contoh', S.plots.map(pl => [plotRing(pl).map(c => ({ lat: c[1], lon: c[0] }))]), PLOT_F, plotRows()))
  const vr = visitRows(); if (vr.length) Object.assign(out, Exporter.pointShp('Kunjungan', vr.map(r => ({ lat: r.LATITUDE, lon: r.LONGITUDE })), VISIT_F, vr))
  return out
}
function xlsxSheets () {
  const T = recapRows(recapData())
  return [{ name: 'Area_Poligon', rows: areaRows() }, { name: 'Plot_Contoh', rows: plotRows() }, { name: 'Kunjungan', rows: visitRows().map(({ FOTO, ...r }) => ({ ...r, FOTO })) }, { name: 'Rekap_Blok', rows: T.blok }, { name: 'Rekap_Jenis', rows: T.jenis }, { name: 'Rekap_Blok_Jenis', rows: T.detail }]
}
function kmlFolders () {
  const esc2 = s => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))
  const ring = pts => pts.map(q => q.lon.toFixed(7) + ',' + q.lat.toFixed(7) + ',0').join(' ')
  const tbl = r => '<![CDATA[<table border="1" cellpadding="3" style="border-collapse:collapse;font-size:12px">' + Object.entries(r).filter(([, v]) => v !== '' && v != null).map(([k, v]) => '<tr><td><b>' + k + '</b></td><td>' + esc2(v) + '</td></tr>').join('') + '</table>]]>'
  const ar = areaRows(), pr = plotRows()
  return '<Style id="area"><LineStyle><color>ffd83f6a</color><width>3</width></LineStyle><PolyStyle><color>40d83f6a</color></PolyStyle></Style><Style id="plot"><LineStyle><color>ff7b8900</color><width>2</width></LineStyle><PolyStyle><color>407b8900</color></PolyStyle></Style>' +
    ((S.polys || []).length ? '<Folder><name>Area poligon</name>' + S.polys.map((a, i) => '<Placemark><name>' + esc2(a.name) + '</name><description>' + tbl(ar[i]) + '</description><styleUrl>#area</styleUrl><Polygon><outerBoundaryIs><LinearRing><coordinates>' + ring([...a.pts, a.pts[0]]) + '</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>').join('') + '</Folder>' : '') +
    ((S.plots || []).length ? '<Folder><name>Plot contoh</name>' + S.plots.map((pl, i) => '<Placemark><name>' + esc2(pl.name) + '</name><description>' + tbl(pr[i]) + '</description><styleUrl>#plot</styleUrl><Polygon><outerBoundaryIs><LinearRing><coordinates>' + ring(plotRing(pl).map(c => ({ lon: c[0], lat: c[1] }))) + '</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>').join('') + '</Folder>' : '')
}
function geojsonFeatures () {
  const ar = areaRows(), pr = plotRows()
  return [...(S.polys || []).map((a, i) => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [[...a.pts, a.pts[0]].map(q => [+q.lon.toFixed(7), +q.lat.toFixed(7)]).reverse()] }, properties: { LAYER: 'Area_Poligon', ...ar[i] } })),
    ...(S.plots || []).map((pl, i) => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: [plotRing(pl).map(c => [+c[0].toFixed(7), +c[1].toFixed(7)]).reverse()] }, properties: { LAYER: 'Plot_Contoh', ...pr[i] } }))]
}
async function addVisitPhotos (z) { for (const v of S.visits || []) if (v.blob && v.lat != null) z.add(visitFile(v), new Uint8Array(await v.blob.arrayBuffer()), true) }
const hasData = () => (S.polys || []).length || (S.plots || []).length || (S.visits || []).length

// ================= cadangan: buat, pulihkan, gabung =================
const DATA_STORES = new Set(['projects', 'tracks', 'points', 'photos', 'marks', 'polys', 'plots', 'visits'])
function patchDB () { // catat waktu perubahan data agar tahu kapan perlu dicadangkan
  for (const k of ['put', 'del', 'putMany', 'delBy']) { const f = DB[k]; DB[k] = function (store, ...a) { if (DATA_STORES.has(store) && S.proj) Prefs.set('chg-' + S.proj.id, Date.now()); return f.call(this, store, ...a) } }
}
async function buildBackup (withPhotos = true, prog = () => {}) {
  const z = Exporter.zipStream()
  const data = { app: 'ImpactGeo', version: 4, created: Date.now(), withPhotos, staff: S.set.staff, project: S.proj, cats,
    tracks: S.tracks.map(t => ({ ...trackMeta(t), points: t.points.map(({ id, trackId, ...p }) => p) })), marks: S.marks, photos: S.photos.map(({ blob, url, ...p }) => p),
    polys: (S.polys || []).map(({ _f, ...a }) => a), plots: S.plots || [], visits: (S.visits || []).map(({ blob, ...v }) => ({ ...v, hasPhoto: !!blob })), layers: (S.layers || []).filter(l => l.visible) }
  z.add('data.json', JSON.stringify(data))
  if (withPhotos) {
    const vs = (S.visits || []).filter(v => v.blob), tot = S.photos.length + vs.length
    for (let k = 0; k < S.photos.length; k++) { if (S.photos[k].blob) z.add('foto/' + S.photos[k].n + '.jpg', new Uint8Array(await S.photos[k].blob.arrayBuffer()), true); prog(k + 1, tot) }
    for (let k = 0; k < vs.length; k++) { z.add('kunjungan/' + vs[k].uid + '.jpg', new Uint8Array(await vs[k].blob.arrayBuffer()), true); prog(S.photos.length + k + 1, tot) }
  }
  return z.end()
}
function noteBackup (full) { if (!S.proj) return; Prefs.set('bk-' + S.proj.id, Date.now()); if (full) Prefs.set('bkFull-' + S.proj.id, Date.now()); renderBackupNote() }
const thumbBlob = async p => p.thumb ? (await fetch(p.thumb)).blob() : null
function readBackup (buf) {
  const files = fflate.unzipSync(new Uint8Array(buf))
  if (!files['data.json']) throw new Error('Bukan file cadangan ImpactGeo')
  return { files, D: JSON.parse(fflate.strFromU8(files['data.json'])) }
}
function mapCats (D) { const out = (D.cats ? D.cats.cats : []).map((c, i) => { let j = cats.cats.indexOf(c); if (j < 0) { cats.cats.push(c); cats.codes.push(D.cats.codes[i]); cats.enabled.push(true); j = cats.cats.length - 1 } return j }); saveCats(); return out }
async function importLayersFrom (D) { for (const l of D.layers || []) { if (S.layers.some(x => x.name === l.name && x.feats.length === l.feats.length)) continue; const { id, ...L } = l; L.id = await DB.put('layers', L); S.layers.push(L) } }
// pulihkan sebagai proyek baru
async function restore (file, prog) {
  const { files, D } = readBackup(await file.arrayBuffer())
  const cm = mapCats(D)
  const { id, ...pj } = D.project; pj.name = pj.name + ' (pulihan)'; const pid = await DB.put('projects', pj)
  for (const t of D.tracks || []) { const { id: _, points, ...tm } = t; tm.projectId = pid; if (tm.state === 1 || tm.state === 2) tm.state = 3; const tid = await DB.put('tracks', tm); await DB.putMany('points', points.map(p => ({ ...p, trackId: tid }))) }
  for (const m of D.marks || []) { const { id: _, ...mm } = m; mm.projectId = pid; await DB.put('marks', mm) }
  let n = Math.max(Prefs.get('maxN', 0), ...(await DB.all('photos')).map(p => p.n), 0), low = 0
  const ph = D.photos || []
  for (let k = 0; k < ph.length; k++) {
    const p = ph[k], bytes = files['foto/' + p.n + '.jpg']
    const blob = bytes ? new Blob([bytes], { type: 'image/jpeg' }) : await thumbBlob(p); if (!blob) continue
    if (!bytes) low++
    await DB.put('photos', { ...p, n: ++n, projectId: pid, i: cm[p.i] ?? p.i, blob, lowres: !bytes || p.lowres || undefined }); prog(k + 1, ph.length)
  }
  Prefs.set('maxN', n)
  for (const a of D.polys || []) { const { id: _, ...r } = a; await DB.put('polys', { ...r, projectId: pid }) }
  for (const pl of D.plots || []) { const { id: _, ...r } = pl; await DB.put('plots', { ...r, projectId: pid }) }
  for (const v of D.visits || []) { const { id: _, hasPhoto, ...r } = v; const b = files['kunjungan/' + v.uid + '.jpg']; if (b) r.blob = new Blob([b], { type: 'image/jpeg' }); await DB.put('visits', { ...r, projectId: pid }) }
  await importLayersFrom(D)
  S.projects = await DB.all('projects'); await openProject(S.projects.find(p => p.id === pid))
  toast('Proyek dipulihkan: ' + pj.name + (low ? ' · ' + low + ' foto hanya versi kecil (cadangan tanpa foto)' : ''), 6000)
}
// gabungkan cadangan petugas lain ke proyek yang sedang dibuka, tanpa duplikat
async function merge (fileList, prog) {
  const sum = { tracks: 0, marks: 0, photos: 0, polys: 0, plots: 0, visits: 0, dup: 0, renamed: 0, low: 0 }
  for (const file of fileList) {
    const { files, D } = readBackup(await file.arrayBuffer())
    const cm = mapCats(D), pid = S.proj.id
    const F = S.proj.fields = S.proj.fields || []
    for (const f of (D.project && D.project.fields) || []) if (!F.some(x => x.name === f.name)) F.push(f)
    await DB.put('projects', S.proj)
    const have = new Set([...S.tracks, ...S.marks, ...S.photos, ...(S.polys || []), ...(S.plots || []), ...(S.visits || [])].map(o => o.uid).filter(Boolean))
    const key = o => [o.epoch ?? o.started, o.lat != null ? o.lat.toFixed(6) : '', o.lon != null ? o.lon.toFixed(6) : ''].join('|')
    const haveKey = new Set([...S.marks, ...S.photos].map(key)), haveT = new Set(S.tracks.map(t => t.started + '|' + t.name))
    const seen = o => { if ((o.uid && have.has(o.uid))) { sum.dup++; return true } return false }
    for (const t of D.tracks || []) { if (seen(t) || haveT.has(t.started + '|' + t.name)) { if (!t.uid || !have.has(t.uid)) sum.dup++; continue } const { id, points, ...tm } = t; tm.projectId = pid; if (tm.state === 1 || tm.state === 2) tm.state = 3; tm.uid = tm.uid || newUid(); const tid = await DB.put('tracks', tm); await DB.putMany('points', points.map(p => ({ ...p, trackId: tid }))); sum.tracks++ }
    for (const m of D.marks || []) { if (seen(m) || haveKey.has(key(m))) { if (!m.uid || !have.has(m.uid)) sum.dup++; continue } const { id, ...mm } = m; mm.projectId = pid; mm.uid = mm.uid || newUid(); mm.id = await DB.put('marks', mm); S.marks.push(mm); sum.marks++ }
    let n = Math.max(Prefs.get('maxN', 0), ...(await DB.all('photos')).map(p => p.n), 0)
    const ph = D.photos || []
    for (let k = 0; k < ph.length; k++) {
      const p = ph[k]; prog(k + 1, ph.length)
      if (seen(p) || haveKey.has(key(p))) { if (!p.uid || !have.has(p.uid)) sum.dup++; continue }
      const bytes = files['foto/' + p.n + '.jpg'], blob = bytes ? new Blob([bytes], { type: 'image/jpeg' }) : await thumbBlob(p); if (!blob) continue
      if (!bytes) sum.low++
      const rec = { ...p, n: ++n, projectId: pid, i: cm[p.i] ?? p.i, blob, uid: p.uid || newUid(), lowres: !bytes || p.lowres || undefined }
      if (S.photos.some(q => codeOf(q) === p.code)) { rec.code0 = p.code; rec.code = nextCode(rec.i); sum.renamed++ } // ID bentrok → nomor baru, ID asli disimpan
      await DB.put('photos', rec); S.photos.push(rec); sum.photos++
    }
    Prefs.set('maxN', n)
    for (const a of D.polys || []) { if (seen(a)) continue; const { id, ...r } = a; await DB.put('polys', { ...r, projectId: pid }); sum.polys++ }
    for (const pl of D.plots || []) { if (seen(pl)) continue; const { id, ...r } = pl; await DB.put('plots', { ...r, projectId: pid }); sum.plots++ }
    for (const v of D.visits || []) { if (seen(v)) continue; const { id, hasPhoto, ...r } = v; const b = files['kunjungan/' + v.uid + '.jpg']; if (b) r.blob = new Blob([b], { type: 'image/jpeg' }); await DB.put('visits', { ...r, projectId: pid }); sum.visits++ }
    await importLayersFrom(D)
  }
  await openProject(S.proj)
  sheet('Data digabungkan', kv([['Jalur', '+' + sum.tracks], ['Titik lapangan', '+' + sum.marks], ['Foto', '+' + sum.photos + (sum.renamed ? ' (' + sum.renamed + ' diberi ID baru karena bentrok; ID asli di kolom ID_ASLI)' : '')], ['Area', '+' + sum.polys], ['Plot', '+' + sum.plots], ['Kunjungan', '+' + sum.visits], ['Dilewati (sudah ada)', sum.dup]]) + (sum.low ? '<p class=muted>' + sum.low + ' foto hanya versi kecil karena cadangan dibuat tanpa foto.</p>' : ''))
}
// cadangan otomatis harian (data tanpa foto; foto sudah tersalin ke Galeri HP) ke Documents/ImpactGeo/Cadangan
let abBusy = false
async function autoBackup (reason) {
  if (!S.proj || !S.set.autoBackup || !native() || abBusy) return
  const id = S.proj.id, chg = Prefs.get('chg-' + id, 0), last = Prefs.get('auto-' + id, 0)
  if (chg <= last) return // tidak ada perubahan
  if (reason !== 'hide' && Date.now() - last < 6 * 3600e3) return
  if (reason === 'hide' && Date.now() - last < 30 * 60e3) return
  abBusy = true
  try {
    const FS = Exporter.Native.plugin('Filesystem'); if (!FS) return
    const name = Exporter.safeName(S.proj.name) + '_otomatis_' + today() + '.igeo.zip', dir = 'ImpactGeo/Cadangan'
    const data = await Exporter.b64(await buildBackup(!!S.set.autoPhotos))
    await FS.writeFile({ path: dir + '/' + name, data, directory: 'DOCUMENTS', recursive: true })
    Prefs.set('auto-' + id, Date.now()); noteBackup(!!S.set.autoPhotos)
    try { // simpan 7 cadangan otomatis terakhir per proyek
      const ls = await FS.readdir({ path: dir, directory: 'DOCUMENTS' }), pre = Exporter.safeName(S.proj.name) + '_otomatis_'
      const old = (ls.files || []).map(f => typeof f === 'string' ? f : f.name).filter(n => n.startsWith(pre)).sort().slice(0, -7)
      for (const o of old) await FS.deleteFile({ path: dir + '/' + o, directory: 'DOCUMENTS' }).catch(() => {})
    } catch {}
  } catch (e) { console.warn('auto backup', e) } finally { abBusy = false }
}
function renderBackupNote () {
  const el = $('bkNote'); if (!el || !S.proj) return
  const id = S.proj.id, chg = Prefs.get('chg-' + id, 0), bk = Prefs.get('bk-' + id, 0), has = S.photos.length || S.marks.length || S.tracks.length
  const ref = bk || S.proj.created || chg // sejak cadangan terakhir (atau sejak proyek dibuat bila belum pernah)
  const stale = has && chg > bk && Date.now() - ref > 24 * 3600e3
  el.hidden = !stale
  if (stale) el.innerHTML = '<span>⚠ Data ' + (bk ? 'belum dicadangkan sejak ' + dateStr(bk) : 'proyek ini belum pernah dicadangkan') + '.</span><button data-act="backupMenu">Cadangkan</button>'
}
function backupMenuHTML () {
  const id = S.proj.id, bk = Prefs.get('bk-' + id, 0), full = Prefs.get('bkFull-' + id, 0), auto = Prefs.get('auto-' + id, 0)
  return '<p class=muted>Cadangan berisi seluruh proyek: jalur, titik, foto asli, area, plot, kunjungan, dan kolom tambahan. Simpan di Drive atau laptop.</p>' +
    kv([['Cadangan terakhir', bk ? dateStr(bk) + ' ' + new Date(bk).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) : 'belum pernah'], ['Cadangan lengkap (dengan foto)', full ? dateStr(full) : 'belum pernah'], ['Cadangan otomatis', native() ? (S.set.autoBackup ? 'aktif · ' + (auto ? 'terakhir ' + dateStr(auto) : 'belum berjalan') : 'mati') : 'hanya di aplikasi Android']]) +
    '<button class="wide primary" id=bkMake>Buat cadangan lengkap (dengan foto)</button><button class=wide id=bkData>Buat cadangan cepat (data saja)</button><button class=wide id=bkRestore>Pulihkan sebagai proyek baru</button><button class=wide id=bkMerge>Gabungkan data petugas lain ke proyek ini</button><p class=muted>Gabung: pilih satu atau beberapa file cadangan dari petugas lain. Data yang sudah ada tidak digandakan. Cadangan otomatis harian (tanpa foto) tersimpan di Documents/ImpactGeo/Cadangan.</p>'
}

// ================= deteksi GPS palsu =================
// hard = Android melaporkan lokasi tiruan (pasti) → boleh memblokir; selain itu (lompatan posisi) hanya peringatan + tanda di data
function flagMock (why, hard = false) { const first = !isMock(); S.mockAt = Date.now(); S.mockWhy = why; if (hard) S.mockHardAt = Date.now(); if (first) { toast('⚠ ' + (hard ? 'GPS palsu terdeteksi: ' : 'Posisi GPS mencurigakan: ') + why, 6000); renderPanel() } }
const isMock = () => !!(S.mockAt && Date.now() - S.mockAt < 120000)
const isMockHard = () => !!(S.mockHardAt && Date.now() - S.mockHardAt < 120000)
function mockGuard () { if (isMockHard() && S.set.blockMock) { toast('Ditolak: GPS palsu terdeteksi (' + S.mockWhy + '). Matikan aplikasi lokasi palsu / opsi pengembang, lalu coba lagi.', 6000); return false } return true }
let mockWatcher = null
async function startMockWatch () { // Android menandai lokasi tiruan (mock) pada data lokasi
  const BG = Exporter.Native.plugin('BackgroundGeolocation'); if (!BG || mockWatcher) return
  try { mockWatcher = await BG.addWatcher({ requestPermissions: false, stale: false, distanceFilter: 5 }, (loc, err) => { if (loc && loc.simulated) flagMock('aplikasi lokasi palsu (mock location) aktif di HP', true) }) } catch (e) { mockWatcher = null }
}
function panelInfo () {
  const parts = []
  if (isMock()) parts.push((isMockHard() ? '⚠ GPS PALSU: ' : '⚠ GPS mencurigakan: ') + S.mockWhy)
  const w = whereAmI(S.fix); if (w) parts.push('Di dalam: ' + w)
  return parts.join(' · ')
}

// ================= aksi =================
const actions = {
  layerImport: () => $('layerFile').click(),
  addMenu, areasSheet, recapSheet, monitor: () => monitorSheet(),
  polyWalk: () => { closeSheet(); polyStart('walk') }, polyTap: () => { closeSheet(); polyStart('tap') },
  polyGps () { const f = S.fix; if (!f || Date.now() - f.t > 15000) return toast('GPS belum siap'); S.polyRec.pts.push({ lat: f.lat, lon: f.lon, acc: f.acc, t: f.t }); polyBar(); map.render() },
  polyUndo () { S.polyRec.pts.pop(); polyBar(); map.render() },
  polyDone () { const R = S.polyRec; if (R.pts.length < 3) return toast('Minimal 3 titik sudut'); if (!mockGuard()) return; polyForm(null, R.pts.slice(), R.mode) },
  async polyCancel () { if (S.polyRec.pts.length > 2 && !await ask('Batalkan area?', 'Titik sudut yang sudah direkam akan dibuang.', 'Buang', true)) return; S.polyRec = null; polyBar(); map.render() },
  measureSave () { const pts = S.mpts.slice(); if (pts.length < 3) return; toggleMeasure(); polyForm(null, pts, 'ukur') },
  plotGps: () => { closeSheet(); plotHere('gps') }, plotMap: () => { closeSheet(); showTab('map'); setTimeout(() => plotHere('map'), 50) },
  polyOpen: b => { const a = S.polys.find(x => x.uid === b.dataset.uid); if (a) polySheet(a) },
  plotOpen: b => { const pl = S.plots.find(x => x.uid === b.dataset.uid); if (pl) plotSheet(pl) },
  revisit: (b, e) => { if (e && e.target.closest('.go')) return; revisitSheet(b.dataset.kind, b.dataset.uid) },
  markPhoto: b => { S.linkMark = b.dataset.uid; closeSheet(); go('camera') },
  camLinkOff () { S.linkMark = null; if (S.revisit) { const R = S.revisit; R.capture = false; camBanner(); closeCamera(); setTimeout(() => revisitSheet(R.kind, R.uid), 150) } camBanner() }
}

function init () {
  S.layers = S.layers || []; S.polys = S.polys || []; S.plots = S.plots || []; S.visits = S.visits || []
  patchDB()
  $('layerFile').onchange = e => { const f = [...e.target.files]; e.target.value = ''; importLayers(f) }
  document.addEventListener('visibilitychange', () => { if (document.hidden) autoBackup('hide'); else renderBackupNote() })
  setInterval(() => autoBackup('timer'), 30 * 60e3)
  if (native()) setTimeout(startMockWatch, 4000)
}

return { dropVisits, STATUS, SCOL, newUid, loadGlobal, loadProject, draw, onTap, onTapEmpty, onFix, layerSection, bindLayerSection, importLayers, polyBar, photoExtras, photoHistory, photoSave, bindHistory, revisitSheet, onSnap, camBanner, markFormFields, markFormRead, markExtras, markFieldsOf, photoFieldsOf, statusOf, visitsOf, blockOf, enrichPhoto, enrichMark, shapefiles, xlsxSheets, kmlFolders, geojsonFeatures, addVisitPhotos, hasData, recapData, recapRows, buildBackup, noteBackup, restore, merge, autoBackup, renderBackupNote, backupMenuHTML, isMock, mockGuard, flagMock, panelInfo, actions, init, plotStats, plotRing, monitorSheet, areasSheet, recapSheet }
})()
