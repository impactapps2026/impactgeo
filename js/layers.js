// Layer batas: impor KML/KMZ, Shapefile (ZIP atau .shp+.dbf+.prj), GeoJSON, GPX → fitur WGS 84.
// Fitur internal: { g: 'pt'|'ln'|'pg', c, p: atribut, n: nama, b: [minLon,minLat,maxLon,maxLat] }
//   pt: [lon,lat]   ln: [[[lon,lat]…] bagian…]   pg: [[[lon,lat]…] cincin…] (diisi aturan genap-ganjil)
'use strict'
;(() => {
const NAME_KEYS = ['name', 'Name', 'NAME', 'nama', 'Nama', 'NAMA', 'NAMA_BLOK', 'NM_BLOK', 'blok', 'Blok', 'BLOK', 'PETAK', 'Petak', 'ANAK_PETAK', 'NAMOBJ', 'KETERANGAN', 'Keterangan', 'id', 'ID', 'Id', 'FID']
const COLORS = ['#ff6d00', '#00b8d4', '#ffd600', '#d500f9', '#00c853', '#ff1744', '#2962ff', '#aeea00']

function bboxOf (coords) {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity
  const walk = x => { if (typeof x[0] === 'number') { if (x[0] < a) a = x[0]; if (x[1] < b) b = x[1]; if (x[0] > c) c = x[0]; if (x[1] > d) d = x[1] } else for (const y of x) walk(y) }
  walk(coords); return [a, b, c, d]
}
function featName (p, i, key) {
  if (key && p[key] != null && p[key] !== '') return String(p[key])
  for (const k of NAME_KEYS) if (p[k] != null && String(p[k]).trim() !== '') return String(p[k]).trim()
  const s = Object.values(p).find(v => typeof v === 'string' && v.trim() && v.length < 60)
  return s ? s.trim() : 'Fitur ' + (i + 1)
}
function mk (g, c, p) { const f = { g, c, p: p || {} }; f.b = bboxOf(c); return f }

// ---------- KML / KMZ ----------
function parseKML (text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('File KML rusak atau bukan KML')
  const out = []
  const kids = (el, tag) => [...el.children].filter(c => c.localName === tag)
  const first = (el, tag) => { const r = el.getElementsByTagNameNS('*', tag); return r.length ? r[0] : null }
  const coords = el => { const c = first(el, 'coordinates'); return c ? c.textContent.trim().split(/\s+/).map(t => t.split(',').map(Number)).filter(a => a.length >= 2 && isFinite(a[0]) && isFinite(a[1])).map(a => [a[0], a[1]]) : [] }
  const geoms = (el, acc) => {
    for (const g of el.children) {
      const t = g.localName
      if (t === 'Point') { const c = coords(g); if (c.length) acc.push(['pt', c[0]]) } else if (t === 'LineString' || t === 'LinearRing') { const c = coords(g); if (c.length > 1) acc.push(['ln', [c]]) } else if (t === 'Polygon') {
        const rings = []
        for (const b of g.children) if (b.localName === 'outerBoundaryIs' || b.localName === 'innerBoundaryIs') { const r = first(b, 'LinearRing'); if (r) { const c = coords(r); if (c.length > 2) rings.push(c) } }
        if (rings.length) acc.push(['pg', rings])
      } else if (t === 'MultiGeometry') geoms(g, acc)
    }
    return acc
  }
  for (const pm of doc.getElementsByTagNameNS('*', 'Placemark')) {
    const p = {}
    const nm = kids(pm, 'name')[0]; if (nm) p.name = nm.textContent.trim()
    for (const d of pm.getElementsByTagNameNS('*', 'Data')) { const v = first(d, 'value'); p[d.getAttribute('name')] = v ? v.textContent.trim() : '' }
    for (const d of pm.getElementsByTagNameNS('*', 'SimpleData')) p[d.getAttribute('name')] = d.textContent.trim()
    const ds = kids(pm, 'description')[0]
    if (ds && Object.keys(p).length <= 1) { // atribut dalam tabel HTML deskripsi (umum dari ArcGIS/QGIS)
      const h = new DOMParser().parseFromString(ds.textContent, 'text/html')
      for (const tr of h.querySelectorAll('tr')) { const td = tr.querySelectorAll('td,th'); if (td.length === 2 && td[0].textContent.trim()) p[td[0].textContent.trim()] = td[1].textContent.trim() }
      if (Object.keys(p).length <= 1 && ds.textContent.trim().length < 200) p.keterangan = h.body.textContent.trim()
    }
    let folder = pm.parentElement; while (folder && folder.localName !== 'Folder' && folder.localName !== 'Document') folder = folder.parentElement
    if (folder && folder.localName === 'Folder') { const fn = kids(folder, 'name')[0]; if (fn) p.folder = fn.textContent.trim() }
    const gs = geoms(pm, [])
    // gabungkan geometri sejenis dari MultiGeometry
    const pts = gs.filter(x => x[0] === 'pt'), lns = gs.filter(x => x[0] === 'ln'), pgs = gs.filter(x => x[0] === 'pg')
    if (pgs.length) out.push(mk('pg', pgs.flatMap(x => x[1]), p))
    if (lns.length) out.push(mk('ln', lns.flatMap(x => x[1]), p))
    for (const x of pts) out.push(mk('pt', x[1], p))
  }
  return out
}

// ---------- GPX ----------
function parseGPX (text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.querySelector('parsererror')) throw new Error('File GPX rusak')
  const out = [], pt = e => [+e.getAttribute('lon'), +e.getAttribute('lat')]
  const props = e => { const p = {}; for (const k of ['name', 'desc', 'cmt', 'type', 'sym']) { const x = [...e.children].find(c => c.localName === k); if (x) p[k] = x.textContent.trim() } return p }
  for (const w of doc.getElementsByTagNameNS('*', 'wpt')) out.push(mk('pt', pt(w), props(w)))
  for (const t of doc.getElementsByTagNameNS('*', 'trk')) { const parts = [...t.getElementsByTagNameNS('*', 'trkseg')].map(s => [...s.getElementsByTagNameNS('*', 'trkpt')].map(pt)).filter(s => s.length > 1); if (parts.length) out.push(mk('ln', parts, props(t))) }
  for (const r of doc.getElementsByTagNameNS('*', 'rte')) { const c = [...r.getElementsByTagNameNS('*', 'rtept')].map(pt); if (c.length > 1) out.push(mk('ln', [c], props(r))) }
  return out
}

// ---------- GeoJSON ----------
function projFor (def) { if (!def) return null; try { return proj4(def, 'EPSG:4326') } catch { return null } }
function epsgDef (code) {
  code = +code
  if (code === 4326 || code === 4755 || code === 4019) return null // WGS 84 / DGN95 geografis
  if (code === 3857 || code === 900913) return 'EPSG:3857'
  const utm = (z, s) => '+proj=utm +zone=' + z + (s ? ' +south' : '') + ' +datum=WGS84 +units=m +no_defs'
  if (code >= 32601 && code <= 32660) return utm(code - 32600, false)
  if (code >= 32701 && code <= 32760) return utm(code - 32700, true)
  if (code >= 23866 && code <= 23872) return utm(code - 23820, false) // DGN95 / UTM 46N–52N
  if (code >= 23877 && code <= 23884) return utm(code - 23830, true) // DGN95 / UTM 47S–54S
  return undefined
}
function parseGeoJSON (text) {
  let j; try { j = JSON.parse(text) } catch { throw new Error('File GeoJSON rusak') }
  let tr = null
  const crs = j.crs && j.crs.properties && j.crs.properties.name
  if (crs) { const m = String(crs).match(/(\d{4,5})\s*$/); if (m) { const d = epsgDef(m[1]); if (d === undefined) throw new Error('Proyeksi EPSG:' + m[1] + ' belum didukung. Simpan ulang sebagai WGS 84 (EPSG:4326).'); if (d) tr = projFor(d) } }
  const feats = j.type === 'FeatureCollection' ? j.features : j.type === 'Feature' ? [j] : [{ type: 'Feature', geometry: j, properties: {} }]
  const out = []
  const P = c => tr ? tr.forward([c[0], c[1]]) : [c[0], c[1]]
  const add = (g, p) => {
    if (!g) return
    const t = g.type, c = g.coordinates
    if (t === 'Point') out.push(mk('pt', P(c), p))
    else if (t === 'MultiPoint') for (const x of c) out.push(mk('pt', P(x), p))
    else if (t === 'LineString') out.push(mk('ln', [c.map(P)], p))
    else if (t === 'MultiLineString') out.push(mk('ln', c.map(l => l.map(P)), p))
    else if (t === 'Polygon') out.push(mk('pg', c.map(r => r.map(P)), p))
    else if (t === 'MultiPolygon') out.push(mk('pg', c.flatMap(pl => pl.map(r => r.map(P))), p))
    else if (t === 'GeometryCollection') for (const x of g.geometries) add(x, p)
  }
  for (const f of feats) add(f.geometry, f.properties || {})
  return out
}

// ---------- Shapefile ----------
function parseDBF (buf, enc) {
  const v = new DataView(buf), n = v.getUint32(4, true), hl = v.getUint16(8, true), rl = v.getUint16(10, true)
  let dec
  try { dec = new TextDecoder(enc || 'utf-8', { fatal: !enc }) } catch { dec = new TextDecoder('utf-8') }
  const latin = new TextDecoder('windows-1252')
  const txt = b => { try { return dec.decode(b) } catch { return latin.decode(b) } }
  const fields = []
  for (let o = 32; o < hl - 1 && new Uint8Array(buf, o, 1)[0] !== 0x0D; o += 32) {
    const nb = new Uint8Array(buf, o, 11); const name = latin.decode(nb.slice(0, nb.indexOf(0) >= 0 ? nb.indexOf(0) : 11)).trim()
    fields.push({ name, type: String.fromCharCode(v.getUint8(o + 11)), len: v.getUint8(o + 16), dec: v.getUint8(o + 17) })
  }
  const rows = []
  for (let i = 0; i < n; i++) {
    let o = hl + i * rl; if (o + rl > buf.byteLength) break
    const del = v.getUint8(o) === 0x2A; o++
    const r = {}
    for (const f of fields) {
      const raw = txt(new Uint8Array(buf, o, f.len)).replace(/\0/g, '').trim(); o += f.len
      if (f.type === 'N' || f.type === 'F') r[f.name] = raw === '' || raw.startsWith('*') ? null : +raw
      else if (f.type === 'L') r[f.name] = /^[YyTt]/.test(raw)
      else if (f.type === 'D' && /^\d{8}$/.test(raw)) r[f.name] = raw.slice(0, 4) + '-' + raw.slice(4, 6) + '-' + raw.slice(6)
      else r[f.name] = raw
    }
    rows.push(del ? null : r)
  }
  return rows
}
function parseSHP (buf, rows, prj) {
  const v = new DataView(buf), out = []
  const tr = prj ? projFor(prj) : null
  if (prj && !tr) throw new Error('Proyeksi di file .prj tidak dikenali')
  let projected = false
  const P = (x, y) => { if (tr) return tr.forward([x, y]); if (Math.abs(x) > 180 || Math.abs(y) > 90) projected = true; return [x, y] }
  let o = 100, i = 0
  while (o + 8 <= buf.byteLength) {
    const len = v.getInt32(o + 4) * 2, q = o + 8; o = q + len
    if (q + 4 > buf.byteLength) break
    const t = v.getInt32(q, true), p = rows ? rows[i] : {}; i++
    if (p === null || t === 0) continue
    const base = t % 10 // 1 titik, 3 garis, 5 poligon, 8 multipoint (Z/M ikut)
    if (base === 1) out.push(mk('pt', P(v.getFloat64(q + 4, true), v.getFloat64(q + 12, true)), p))
    else if (base === 8) { const np = v.getInt32(q + 36, true); for (let k = 0; k < np; k++) out.push(mk('pt', P(v.getFloat64(q + 40 + 16 * k, true), v.getFloat64(q + 48 + 16 * k, true)), p)) } else if (base === 3 || base === 5) {
      const nparts = v.getInt32(q + 36, true), npts = v.getInt32(q + 40, true), parts = []
      for (let k = 0; k < nparts; k++) parts.push(v.getInt32(q + 44 + 4 * k, true))
      const p0 = q + 44 + 4 * nparts, rings = []
      for (let k = 0; k < nparts; k++) { const a = parts[k], b = k + 1 < nparts ? parts[k + 1] : npts, r = []; for (let j = a; j < b; j++) r.push(P(v.getFloat64(p0 + 16 * j, true), v.getFloat64(p0 + 16 * j + 8, true))); if (r.length > 1) rings.push(r) }
      if (rings.length) out.push(mk(base === 5 ? 'pg' : 'ln', rings, p || {}))
    }
  }
  if (projected) throw new Error('Koordinat Shapefile berproyeksi (mis. UTM) tetapi file .prj tidak ada. Sertakan .prj di ZIP atau pilih bersama .shp/.dbf.')
  return out
}

// ---------- pintu masuk: daftar File → [{ name, src, feats }] ----------
async function importFiles (files) {
  const results = [], loose = {}
  const handleSet = (base, set, src) => { // satu shapefile
    if (!set.shp) return
    const enc = set.cpg ? new TextDecoder().decode(set.cpg).trim().replace(/^ANSI\s*/i, 'windows-') : null
    const rows = set.dbf ? parseDBF(set.dbf.buffer ? set.dbf.buffer.slice(set.dbf.byteOffset, set.dbf.byteOffset + set.dbf.byteLength) : set.dbf, enc && !/utf-?8/i.test(enc) ? (/^\d+$/.test(enc) ? 'windows-' + enc : enc) : null) : null
    const shpBuf = set.shp.buffer ? set.shp.buffer.slice(set.shp.byteOffset, set.shp.byteOffset + set.shp.byteLength) : set.shp
    results.push({ name: base, src, feats: parseSHP(shpBuf, rows, set.prj ? new TextDecoder().decode(set.prj) : null) })
  }
  for (const f of files) {
    const ext = (f.name.split('.').pop() || '').toLowerCase(), base = f.name.replace(/\.[^.]+$/, '')
    const buf = new Uint8Array(await f.arrayBuffer())
    if (ext === 'kml') results.push({ name: base, src: 'KML', feats: parseKML(new TextDecoder().decode(buf)) })
    else if (ext === 'gpx') results.push({ name: base, src: 'GPX', feats: parseGPX(new TextDecoder().decode(buf)) })
    else if (ext === 'geojson' || ext === 'json') results.push({ name: base, src: 'GeoJSON', feats: parseGeoJSON(new TextDecoder().decode(buf)) })
    else if (ext === 'kmz' || ext === 'zip') {
      const z = fflate.unzipSync(buf), sets = {}
      let any = false
      for (const [path, data] of Object.entries(z)) {
        const nm = path.split('/').pop(), e = (nm.split('.').pop() || '').toLowerCase(), b = nm.replace(/\.[^.]+$/, '')
        if (path.startsWith('__MACOSX') || nm.startsWith('.')) continue
        if (e === 'kml') { results.push({ name: ext === 'kmz' ? base : b, src: ext === 'kmz' ? 'KMZ' : 'KML', feats: parseKML(new TextDecoder().decode(data)) }); any = true; if (ext === 'kmz') break } else if (['shp', 'dbf', 'prj', 'cpg'].includes(e)) { (sets[b] = sets[b] || {})[e] = data } else if (e === 'geojson' || e === 'json') { results.push({ name: b, src: 'GeoJSON', feats: parseGeoJSON(new TextDecoder().decode(data)) }); any = true } else if (e === 'gpx') { results.push({ name: b, src: 'GPX', feats: parseGPX(new TextDecoder().decode(data)) }); any = true }
      }
      for (const [b, s] of Object.entries(sets)) { if (s.shp) { handleSet(b, s, 'SHP'); any = true } }
      if (!any) throw new Error('Tidak ada KML/SHP/GeoJSON/GPX di dalam ' + f.name)
    } else if (['shp', 'dbf', 'prj', 'cpg', 'shx', 'sbn', 'sbx', 'qmd', 'xml'].includes(ext)) { (loose[base] = loose[base] || {})[ext] = buf } else throw new Error(f.name + ': format belum didukung (pakai KML, KMZ, ZIP shapefile, SHP+DBF+PRJ, GeoJSON, GPX)')
  }
  for (const [b, s] of Object.entries(loose)) { if (!s.shp) throw new Error(b + ': file .shp tidak ikut dipilih'); handleSet(b, s, 'SHP') }
  for (const r of results) {
    r.feats = r.feats.filter(f => f.b.every(isFinite))
    r.feats.forEach((f, i) => { f.n = featName(f.p, i) })
  }
  return results.filter(r => r.feats.length)
}

// ---------- geometri ----------
// titik di dalam poligon (genap-ganjil, semua cincin)
function inRings (lon, lat, rings) {
  let inside = false
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const xi = r[i][0], yi = r[i][1], xj = r[j][0], yj = r[j][1]
    if ((yi > lat) !== (yj > lat) && lon < (xj - xi) * (lat - yi) / (yj - yi) + xi) inside = !inside
  }
  return inside
}
const inBox = (lon, lat, b) => lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3]
function featContains (f, lat, lon) { return f.g === 'pg' && inBox(lon, lat, f.b) && inRings(lon, lat, f.c) }
// luas (m²) cincin-cincin genap-ganjil: cincin luar ditambah, lubang dikurangi (perkiraan: lubang = cincin di dalam cincin lain)
function ringArea (r) { return Geo.area(r.map(c => ({ lat: c[1], lon: c[0] }))) }
function featArea (f) {
  if (f.g !== 'pg') return 0
  let a = 0
  f.c.forEach((r, i) => { const hole = f.c.some((o, j) => j !== i && o.length > 2 && inRings(r[0][0], r[0][1], [o])); a += hole ? -ringArea(r) : ringArea(r) })
  return Math.abs(a)
}
function featCenter (f) {
  if (f.g === 'pt') return f.c
  if (f.g === 'pg') { // titik tengah cincin terbesar; bila di luar (bentuk L/U), cari titik dalam
    const r = f.c.reduce((a, b) => (ringArea(b) > ringArea(a) ? b : a))
    let sx = 0, sy = 0; for (const c of r) { sx += c[0]; sy += c[1] }
    let c = [sx / r.length, sy / r.length]
    if (!inRings(c[0], c[1], f.c)) { for (let k = 1; k < r.length - 1; k++) { const m = [(r[0][0] + r[k][0] + r[k + 1][0]) / 3, (r[0][1] + r[k][1] + r[k + 1][1]) / 3]; if (inRings(m[0], m[1], f.c)) { c = m; break } } }
    return c
  }
  const l = f.c.reduce((a, b) => (b.length > a.length ? b : a)); return l[Math.floor(l.length / 2)]
}

window.Layers = { importFiles, parseKML, parseGPX, parseGeoJSON, parseSHP, parseDBF, featName, featContains, featArea, featCenter, inRings, inBox, bboxOf, COLORS }
})()
