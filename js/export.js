// Ekspor data: simpan file (APK & browser), Shapefile dengan atribut lengkap, KML/KMZ, GPX, GeoJSON, CSV.
'use strict'
;(() => {
const Native = {
  get on () { return !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()) },
  plugin (name) { if (!this.on) return null; return (Capacitor.Plugins && Capacitor.Plugins[name]) || null }
}
const b64 = blob => new Promise((resolve, reject) => { const r = new FileReader(); r.onload = () => resolve(String(r.result).split(',')[1] || ''); r.onerror = () => reject(r.error); r.readAsDataURL(blob) })

// Simpan file. APK: tulis bertahap ke Documents/ImpactGeo, cek, lalu tawarkan Bagikan. Browser: unduh.
async function saveFile (name, data, mime = 'application/octet-stream', { share = true } = {}) {
  const blob = data instanceof Blob ? data : new Blob(Array.isArray(data) ? data : [data], { type: mime })
  if (Native.on) {
    const FS = Native.plugin('Filesystem'), Share = Native.plugin('Share')
    const CH = 3 * 1024 * 1024 // kelipatan 3 agar base64 tiap potong utuh
    const write = async (directory, path) => {
      for (let o = 0; o < Math.max(1, blob.size); o += CH) {
        const part = await b64(blob.slice(o, o + CH))
        if (o === 0) await FS.writeFile({ path, data: part, directory, recursive: true })
        else await FS.appendFile({ path, data: part, directory })
      }
      const st = await FS.stat({ path, directory })
      if (Math.abs((st.size || 0) - blob.size) > 4) throw new Error('Ukuran file tidak cocok')
      return st.uri
    }
    let uri, where = ''
    try { uri = await write('DOCUMENTS', 'ImpactGeo/' + name); where = 'Documents/ImpactGeo/' + name } catch (e) {
      try { uri = await write('EXTERNAL', 'ImpactGeo/' + name); where = 'Android/data/…/ImpactGeo/' + name } catch (e2) { uri = await write('CACHE', name) }
    }
    toast(where ? 'Tersimpan: ' + where : 'File siap dibagikan', 4000)
    if (share && Share) { try { await Share.share({ title: name, files: [uri], dialogTitle: 'Kirim / simpan ' + name }) } catch {} }
    return where
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 120000)
  toast('Mengunduh ' + name)
  return name
}

// ZIP standar: ukuran & CRC ditulis di header lokal (tanpa "data descriptor"), nama UTF-8.
// Terbaca oleh pembuka ZIP Android (ZipInputStream), Windows Explorer, 7-Zip, ArcGIS, QGIS, Google Earth.
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0 } return t })()
function crc32 (u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0 }
function zipStream () {
  const parts = [], central = []; let offset = 0
  const d = new Date(), dosT = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dosD = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate()
  return {
    add (name, data, store = false) {
      const raw = typeof data === 'string' ? fflate.strToU8(data) : data
      const crc = crc32(raw)
      let body = raw, method = 0
      if (!store) { const c = fflate.deflateSync(raw, { level: 6 }); if (c.length < raw.length) { body = c; method = 8 } }
      const nm = fflate.strToU8(name)
      const h = new DataView(new ArrayBuffer(30))
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, method, true)
      h.setUint16(10, dosT, true); h.setUint16(12, dosD, true); h.setUint32(14, crc, true); h.setUint32(18, body.length, true); h.setUint32(22, raw.length, true)
      h.setUint16(26, nm.length, true); h.setUint16(28, 0, true)
      parts.push(new Uint8Array(h.buffer), nm, body)
      central.push({ nm, crc, method, cs: body.length, us: raw.length, off: offset })
      offset += 30 + nm.length + body.length
    },
    end () {
      const start = offset; let size = 0
      for (const e of central) {
        const h = new DataView(new ArrayBuffer(46))
        h.setUint32(0, 0x02014b50, true); h.setUint16(4, 0x031E, true); h.setUint16(6, 20, true); h.setUint16(8, 0x0800, true); h.setUint16(10, e.method, true)
        h.setUint16(12, dosT, true); h.setUint16(14, dosD, true); h.setUint32(16, e.crc, true); h.setUint32(20, e.cs, true); h.setUint32(24, e.us, true)
        h.setUint16(28, e.nm.length, true); h.setUint32(38, 0o100644 << 16, true); h.setUint32(42, e.off, true)
        parts.push(new Uint8Array(h.buffer), e.nm); size += 46 + e.nm.length
      }
      const z = new DataView(new ArrayBuffer(22))
      z.setUint32(0, 0x06054b50, true); z.setUint16(8, central.length, true); z.setUint16(10, central.length, true); z.setUint32(12, size, true); z.setUint32(16, start, true)
      parts.push(new Uint8Array(z.buffer))
      return Promise.resolve(new Blob(parts, { type: 'application/zip' }))
    }
  }
}

const esc = s => String(s ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]))
const pad = n => String(n).padStart(2, '0')
// waktu ISO lokal dengan zona (WITA default +08:00)
const TZ = -new Date().getTimezoneOffset() / 60 // zona waktu HP (WIB +7, WITA +8, WIT +9)
function isoLocal (t, tz = TZ) { const d = new Date(t + tz * 3600000); return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + 'T' + pad(d.getUTCHours()) + ':' + pad(d.getUTCMinutes()) + ':' + pad(d.getUTCSeconds()) + (tz >= 0 ? '+' : '-') + pad(Math.abs(tz)) + ':00' }
const dateOnly = (t, tz) => isoLocal(t, tz).slice(0, 10), timeOnly = (t, tz) => isoLocal(t, tz).slice(11, 19)

function segments (pts) { const out = []; let cur = []; for (const p of pts) { if (p.seg && cur.length) { out.push(cur); cur = [] } cur.push(p) } if (cur.length) out.push(cur); return out }

// ---------- GPX ----------
function buildGPX ({ title, tracks, photos, marks }) {
  const ll = p => ' lat="' + p.lat.toFixed(7) + '" lon="' + p.lon.toFixed(7) + '"', ele = p => p.alt != null ? '<ele>' + (+p.alt).toFixed(1) + '</ele>' : ''
  return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="ImpactGeo Studio 3.3" xmlns="http://www.topografix.com/GPX/1/1">\n<metadata><name>' + esc(title) + '</name><time>' + new Date().toISOString() + '</time></metadata>\n' +
    photos.map(p => '<wpt' + ll(p) + '>' + ele(p) + '<time>' + new Date(p.epoch).toISOString() + '</time><name>' + esc(p.code) + '</name><desc>' + esc(p.cat) + '</desc><sym>Camera</sym></wpt>').join('\n') + '\n' +
    marks.map(m => '<wpt' + ll(m) + '>' + ele(m) + '<time>' + new Date(m.epoch).toISOString() + '</time><name>' + esc(m.name) + '</name><desc>' + esc([m.cat, m.note].filter(Boolean).join(' · ')) + '</desc><sym>Flag</sym></wpt>').join('\n') + '\n' +
    tracks.map(t => '<trk><name>' + esc(t.name) + '</name>' + segments(t.points).map(s => '<trkseg>' + s.map(p => '<trkpt' + ll(p) + '>' + ele(p) + '<time>' + new Date(p.t).toISOString() + '</time></trkpt>').join('') + '</trkseg>').join('') + '</trk>').join('\n') + '\n</gpx>\n'
}

// ---------- GeoJSON ----------
function buildGeoJSON ({ title, tracks, photos, marks, rowsPhoto, rowsMark, extraFeatures = [] }) {
  const f = []
  for (const t of tracks) { const segs = segments(t.points).filter(s => s.length > 1); if (segs.length) f.push({ type: 'Feature', geometry: { type: 'MultiLineString', coordinates: segs.map(s => s.map(p => [+p.lon.toFixed(7), +p.lat.toFixed(7)])) }, properties: trackRow(t) }) }
  photos.forEach((p, i) => f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [+p.lon.toFixed(7), +p.lat.toFixed(7)] }, properties: rowsPhoto[i] }))
  marks.forEach((m, i) => f.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [+m.lon.toFixed(7), +m.lat.toFixed(7)] }, properties: rowsMark[i] }))
  f.push(...extraFeatures)
  return JSON.stringify({ type: 'FeatureCollection', name: title, crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' } }, features: f }, null, 1)
}

// ---------- KML ----------
function buildKML ({ title, tracks, photos, marks, rowsPhoto, rowsMark, withImages, extra = '' }) {
  const table = r => '<table border="1" cellpadding="3" style="border-collapse:collapse;font-size:12px">' + Object.entries(r).filter(([k, v]) => v !== '' && v != null && k !== 'FOTO').map(([k, v]) => '<tr><td><b>' + esc(k) + '</b></td><td>' + esc(v) + '</td></tr>').join('') + '</table>'
  const coord = p => p.lon.toFixed(7) + ',' + p.lat.toFixed(7) + ',' + (p.alt != null ? (+p.alt).toFixed(1) : 0)
  return '<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>' + esc(title) + '</name>' +
    '<Style id="trk"><LineStyle><color>ffd03669</color><width>4</width></LineStyle></Style>' +
    '<Style id="foto"><IconStyle><color>ff2ea9f7</color><Icon><href>http://maps.google.com/mapfiles/kml/shapes/camera.png</href></Icon></IconStyle></Style>' +
    '<Style id="titik"><IconStyle><color>ffd03669</color><Icon><href>http://maps.google.com/mapfiles/kml/paddle/purple-circle.png</href></Icon></IconStyle></Style>' +
    '<Folder><name>Jalur tracking</name>' + tracks.map(t => { const segs = segments(t.points).filter(s => s.length > 1); return segs.length ? '<Placemark><name>' + esc(t.name) + '</name><description><![CDATA[' + table(trackRow(t)) + ']]></description><styleUrl>#trk</styleUrl><MultiGeometry>' + segs.map(s => '<LineString><tessellate>1</tessellate><coordinates>' + s.map(coord).join(' ') + '</coordinates></LineString>').join('') + '</MultiGeometry></Placemark>' : '' }).join('') + '</Folder>' +
    '<Folder><name>Foto geotag</name>' + photos.map((p, i) => '<Placemark><name>' + esc(p.code) + '</name><TimeStamp><when>' + new Date(p.epoch).toISOString() + '</when></TimeStamp><description><![CDATA[' + (withImages ? '<img src="foto/' + esc(p.code) + '.jpg" width="360"><br>' : '') + table(rowsPhoto[i]) + ']]></description><styleUrl>#foto</styleUrl><Point><coordinates>' + coord(p) + '</coordinates></Point></Placemark>').join('') + '</Folder>' +
    '<Folder><name>Titik lapangan</name>' + marks.map((m, i) => '<Placemark><name>' + esc(m.name) + '</name><description><![CDATA[' + table(rowsMark[i]) + ']]></description><styleUrl>#titik</styleUrl><Point><coordinates>' + coord(m) + '</coordinates></Point></Placemark>').join('') + '</Folder>' +
    extra + '</Document></kml>\n'
}

// ---------- Shapefile ----------
const PRJ = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["Degree",0.0174532925199433]]'
const u8 = s => new TextEncoder().encode(String(s ?? ''))
// fields: [nama, tipe 'C'|'N'|'D', panjang, desimal]
function dbf (fields, rows) {
  const h = 33 + 32 * fields.length, r = 1 + fields.reduce((s, f) => s + f[2], 0)
  const db = new Uint8Array(h + rows.length * r + 1), v = new DataView(db.buffer), today = new Date()
  db.set([3, today.getFullYear() - 1900, today.getMonth() + 1, today.getDate()]); v.setUint32(4, rows.length, true); v.setUint16(8, h, true); v.setUint16(10, r, true); db[29] = 0x57
  fields.forEach(([name, type, len, dec], j) => { const a = 32 + j * 32; db.set(u8(name).slice(0, 10), a); db[a + 11] = type.charCodeAt(0); db[a + 16] = len; db[a + 17] = dec || 0 })
  db[h - 1] = 13; db.fill(32, h); db[db.length - 1] = 26
  rows.forEach((row, i) => {
    let off = h + r * i + 1
    fields.forEach(([name, type, len, dec]) => {
      const val = row[name]
      let bytes
      if (val == null || val === '' || (type === 'N' && !isFinite(+val))) bytes = new Uint8Array(0)
      else if (type === 'N') bytes = u8((+val).toFixed(dec || 0).padStart(len).slice(-len))
      else if (type === 'D') bytes = u8(String(val).replace(/-/g, '').slice(0, 8))
      else { bytes = u8(val); while (bytes.length > len) { const s = new TextDecoder().decode(bytes.slice(0, len)).replace(/\uFFFD$/, ''); bytes = u8(s) } }
      db.set(bytes.slice(0, len), off); off += len
    })
  })
  return db
}
function shpHeader (view, type, size, bbox) { view.setInt32(0, 9994); view.setInt32(24, size / 2); view.setInt32(28, 1000, true); view.setInt32(32, type, true); bbox.forEach((b, i) => view.setFloat64(36 + 8 * i, b, true)) }
const bb = pts => pts.length ? [Math.min(...pts.map(p => p.lon)), Math.min(...pts.map(p => p.lat)), Math.max(...pts.map(p => p.lon)), Math.max(...pts.map(p => p.lat))] : [0, 0, 0, 0]
function pointShp (base, pts, fields, rows) {
  const n = pts.length, bbox = bb(pts)
  const shp = new DataView(new ArrayBuffer(100 + n * 28)), shx = new DataView(new ArrayBuffer(100 + n * 8))
  shpHeader(shp, 1, 100 + n * 28, bbox); shpHeader(shx, 1, 100 + n * 8, bbox)
  pts.forEach((p, i) => { const o = 100 + 28 * i; shx.setInt32(100 + i * 8, o / 2); shx.setInt32(104 + i * 8, 10); shp.setInt32(o, i + 1); shp.setInt32(o + 4, 10); shp.setInt32(o + 8, 1, true); shp.setFloat64(o + 12, p.lon, true); shp.setFloat64(o + 20, p.lat, true) })
  return { [base + '.shp']: new Uint8Array(shp.buffer), [base + '.shx']: new Uint8Array(shx.buffer), [base + '.dbf']: dbf(fields, rows), [base + '.prj']: u8(PRJ), [base + '.cpg']: u8('UTF-8') }
}
// poligon: cincin ditutup dan diarahkan searah jarum jam (aturan Shapefile untuk cincin luar)
function polyShp (base, polys, fields, rows) {
  const fix = r => { const q = r[0].lat === r.at(-1).lat && r[0].lon === r.at(-1).lon ? r.slice() : [...r, r[0]]; let s = 0; for (let i = 0; i < q.length - 1; i++) s += (q[i + 1].lon - q[i].lon) * (q[i + 1].lat + q[i].lat); return s < 0 ? q.reverse() : q }
  return lineShp(base, polys.map(parts => parts.map(fix)), fields, rows, 5)
}
function lineShp (base, lines, fields, rows, type = 3) { // lines: [[part[{lat,lon}]]]
  const recLen = parts => 44 + 4 * parts.length + 16 * parts.reduce((s, p) => s + p.length, 0)
  const total = 100 + lines.reduce((s, parts) => s + 8 + recLen(parts), 0)
  const shp = new DataView(new ArrayBuffer(total)), shx = new DataView(new ArrayBuffer(100 + 8 * lines.length)), bbox = bb(lines.flat(2))
  shpHeader(shp, type, total, bbox); shpHeader(shx, type, 100 + 8 * lines.length, bbox)
  let o = 100
  lines.forEach((parts, i) => {
    const len = recLen(parts), pts = parts.flat()
    shx.setInt32(100 + i * 8, o / 2); shx.setInt32(104 + i * 8, len / 2); shp.setInt32(o, i + 1); shp.setInt32(o + 4, len / 2)
    const q = o + 8; shp.setInt32(q, type, true); bb(pts).forEach((b, k) => shp.setFloat64(q + 4 + 8 * k, b, true)); shp.setInt32(q + 36, parts.length, true); shp.setInt32(q + 40, pts.length, true)
    let idx = 0; parts.forEach((part, k) => { shp.setInt32(q + 44 + 4 * k, idx, true); idx += part.length })
    let pq = q + 44 + 4 * parts.length; pts.forEach(p => { shp.setFloat64(pq, p.lon, true); shp.setFloat64(pq + 8, p.lat, true); pq += 16 })
    o += 8 + len
  })
  return { [base + '.shp']: new Uint8Array(shp.buffer), [base + '.shx']: new Uint8Array(shx.buffer), [base + '.dbf']: dbf(fields, rows), [base + '.prj']: u8(PRJ), [base + '.cpg']: u8('UTF-8') }
}

// ---------- skema atribut ----------
const PHOTO_FIELDS = [['ID_FOTO', 'C', 20], ['JENIS', 'C', 40], ['KODE', 'C', 6], ['PROYEK', 'C', 60], ['BLOK', 'C', 30], ['LATITUDE', 'N', 13, 7], ['LONGITUDE', 'N', 13, 7], ['X_UTM', 'N', 12, 2], ['Y_UTM', 'N', 12, 2], ['ZONA_UTM', 'C', 4], ['KOORD_DMS', 'C', 50], ['AKURASI_M', 'N', 7, 1], ['ELEVASI_M', 'N', 8, 1], ['AZIMUT', 'N', 4, 0], ['TANGGAL', 'D', 8], ['JAM', 'C', 8], ['WAKTU_ISO', 'C', 25], ['PETUGAS', 'C', 40], ['STATUS', 'C', 10], ['TGL_CEK', 'D', 8], ['N_KUNJ', 'N', 4, 0], ['ID_TITIK', 'C', 40], ['GPS_PALSU', 'C', 1], ['ID_ASLI', 'C', 20], ['CATATAN', 'C', 254], ['FOTO', 'C', 80]]
const MARK_FIELDS = [['NAMA', 'C', 40], ['KATEGORI', 'C', 40], ['PROYEK', 'C', 60], ['BLOK', 'C', 30], ['LATITUDE', 'N', 13, 7], ['LONGITUDE', 'N', 13, 7], ['X_UTM', 'N', 12, 2], ['Y_UTM', 'N', 12, 2], ['ZONA_UTM', 'C', 4], ['KOORD_DMS', 'C', 50], ['AKURASI_M', 'N', 7, 1], ['ELEVASI_M', 'N', 8, 1], ['N_RATA', 'N', 4, 0], ['TANGGAL', 'D', 8], ['JAM', 'C', 8], ['WAKTU_ISO', 'C', 25], ['PETUGAS', 'C', 40], ['STATUS', 'C', 10], ['JML_FOTO', 'N', 4, 0], ['GPS_PALSU', 'C', 1], ['CATATAN', 'C', 254]]
const TRACK_FIELDS = [['NAMA', 'C', 60], ['PROYEK', 'C', 60], ['BLOK', 'C', 30], ['PANJANG_M', 'N', 12, 1], ['DURASI', 'C', 10], ['MULAI', 'C', 25], ['SELESAI', 'C', 25], ['N_TITIK', 'N', 8, 0], ['AKURASI_R', 'N', 7, 1], ['PETUGAS', 'C', 40]]
const fieldName = s => String(s).toUpperCase().replace(/[^A-Z0-9_]/g, '_').slice(0, 10)
function coordCols (p) {
  const u = Geo.utm(p.lat, p.lon)
  return { LATITUDE: p.lat, LONGITUDE: p.lon, X_UTM: u.e, Y_UTM: u.n, ZONA_UTM: u.zone + (u.south ? 'S' : 'N'), KOORD_DMS: (Geo.dms(p.lat, true) + ' ' + Geo.dms(p.lon, false)).replace(/′/g, "'").replace(/″/g, '"'), AKURASI_M: p.acc, ELEVASI_M: p.alt }
}
function photoRow (p, ctx) {
  const r = { ID_FOTO: p.code, JENIS: p.cat, KODE: p.kode, PROYEK: ctx.project, BLOK: p.block ?? ctx.block, ...coordCols(p), AZIMUT: p.heading != null ? Math.round(p.heading) : null, TANGGAL: dateOnly(p.epoch), JAM: timeOnly(p.epoch), WAKTU_ISO: isoLocal(p.epoch), PETUGAS: ctx.staff, STATUS: p.statusNow || p.status || 'Hidup', TGL_CEK: p.lastCheck ? dateOnly(p.lastCheck) : '', N_KUNJ: p.nVisit || 0, ID_TITIK: p.markName || '', GPS_PALSU: p.mock ? 'Y' : '', ID_ASLI: p.code0 || '', CATATAN: p.note || '', FOTO: 'foto/' + p.code + '.jpg' }
  for (const f of ctx.fields || []) r[fieldName(f.name)] = (p.extra || {})[f.name] ?? ''
  return r
}
function markRow (m, ctx) {
  const r = { NAMA: m.name, KATEGORI: m.cat || '', PROYEK: ctx.project, BLOK: m.block ?? ctx.block, ...coordCols(m), N_RATA: m.nAvg || 1, TANGGAL: dateOnly(m.epoch), JAM: timeOnly(m.epoch), WAKTU_ISO: isoLocal(m.epoch), PETUGAS: ctx.staff, STATUS: m.statusNow || '', JML_FOTO: m.nPhoto || 0, GPS_PALSU: m.mock ? 'Y' : '', CATATAN: m.note || '' }
  for (const f of ctx.markFields || []) r[fieldName(f.name)] = (m.extra || {})[f.name] ?? ''
  return r
}
function markFields (ctx) { return [...MARK_FIELDS.slice(0, -1), ...(ctx.markFields || []).map(f => [fieldName(f.name), f.type === 'number' ? 'N' : 'C', f.type === 'number' ? 14 : 80, f.type === 'number' ? 3 : 0]), MARK_FIELDS.at(-1)] }
function trackRow (t) {
  const accs = t.points.map(p => p.acc).filter(a => a != null)
  return { NAMA: t.name, PROYEK: t.ctx.project, BLOK: t.ctx.block, PANJANG_M: t.distance, DURASI: Geo.fmtDur(t.activeMs || 0), MULAI: t.points[0] ? isoLocal(t.points[0].t) : '', SELESAI: t.points.length ? isoLocal(t.points[t.points.length - 1].t) : '', N_TITIK: t.points.length, AKURASI_R: accs.length ? accs.reduce((a, b) => a + b, 0) / accs.length : null, PETUGAS: t.ctx.staff }
}
function photoFields (ctx) { return [...PHOTO_FIELDS.slice(0, -1), ...(ctx.fields || []).map(f => [fieldName(f.name), f.type === 'number' ? 'N' : 'C', f.type === 'number' ? 14 : 80, f.type === 'number' ? 3 : 0]), PHOTO_FIELDS.at(-1)] }
function shapefiles ({ tracks, photos, marks, ctx }) {
  const out = {}
  if (photos.length) Object.assign(out, pointShp('Titik_Foto', photos, photoFields(ctx), photos.map(p => photoRow(p, ctx))))
  if (marks.length) Object.assign(out, pointShp('Titik_Lapangan', marks, markFields(ctx), marks.map(m => markRow(m, ctx))))
  const lines = tracks.map(t => ({ t, parts: segments(t.points).filter(s => s.length > 1) })).filter(x => x.parts.length)
  if (lines.length) Object.assign(out, lineShp('Jalur_Tracking', lines.map(x => x.parts), TRACK_FIELDS, lines.map(x => trackRow(x.t))))
  return out
}
function csv (rows) {
  if (!rows.length) return ''
  const keys = Object.keys(rows[0]), q = v => v == null ? '' : /[",\n;]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v)
  return '\ufeff' + keys.join(',') + '\r\n' + rows.map(r => keys.map(k => q(typeof r[k] === 'number' ? +r[k].toFixed(7) : r[k])).join(',')).join('\r\n') + '\r\n'
}
// Excel (.xlsx) sederhana: satu lembar per tabel. Terbuka benar di Excel mana pun tanpa masalah pemisah koma/titik koma.
async function xlsx (sheets) {
  sheets = sheets.filter(s => s.rows.length)
  const x = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
  const col = n => { let s = ''; n++; while (n) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26) } return s }
  const cell = (v, r, c) => { const ref = col(c) + (r + 1); if (v == null || v === '') return ''; if (typeof v === 'number' && isFinite(v)) return '<c r="' + ref + '"><v>' + v + '</v></c>'; return '<c r="' + ref + '" t="inlineStr"' + (r === 0 ? ' s="1"' : '') + '><is><t xml:space="preserve">' + x(v) + '</t></is></c>' }
  const z = zipStream()
  z.add('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' + sheets.map((s, i) => '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>')
  z.add('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
  z.add('xl/workbook.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + sheets.map((s, i) => '<sheet name="' + x(s.name.slice(0, 31)) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>').join('') + '</sheets></workbook>')
  z.add('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((s, i) => '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>').join('') + '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
  z.add('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>')
  sheets.forEach((s, i) => {
    const keys = Object.keys(s.rows[0]), all = [keys, ...s.rows.map(r => keys.map(k => typeof r[k] === 'number' ? +r[k].toFixed(7) : r[k]))]
    const widths = keys.map((k, c) => Math.min(60, Math.max(8, ...all.slice(0, 200).map(r => String(r[c] ?? '').length + 2))))
    z.add('xl/worksheets/sheet' + (i + 1) + '.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>' + widths.map((w, c) => '<col min="' + (c + 1) + '" max="' + (c + 1) + '" width="' + w + '" customWidth="1"/>').join('') + '</cols><sheetData>' + all.map((r, ri) => '<row r="' + (ri + 1) + '">' + r.map((v, c) => cell(v, ri, c)).join('') + '</row>').join('') + '</sheetData></worksheet>')
  })
  return z.end()
}
const safeName = s => String(s || 'ImpactGeo').normalize('NFKD').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60) || 'ImpactGeo'

window.Exporter = { Native, b64, saveFile, zipStream, buildGPX, buildGeoJSON, buildKML, shapefiles, photoRow, markRow, trackRow, csv, xlsx, pointShp, polyShp, lineShp, crc32, TZ, safeName, segments, isoLocal }
})()
