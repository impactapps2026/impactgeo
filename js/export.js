// Ekspor data: simpan file (APK & browser), GPX, GeoJSON, Shapefile, CSV.
;(() => {
'use strict'

const Native = {
  get on () { return !!(window.Capacitor && Capacitor.isNativePlatform && Capacitor.isNativePlatform()) },
  plugin (name) {
    if (!this.on) return null
    return (Capacitor.Plugins && Capacitor.Plugins[name]) || (Capacitor.registerPlugin ? Capacitor.registerPlugin(name) : null)
  }
}

function toBase64 (data) {
  const blob = data instanceof Blob ? data : new Blob([data])
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1])
    r.onerror = () => reject(r.error)
    r.readAsDataURL(blob)
  })
}

// Simpan file. Di APK: tulis ke Documents/ImpactGeo lalu buka menu Bagikan.
// Di browser: unduh biasa.
async function saveFile (name, data, mime = 'application/octet-stream') {
  if (Native.on) {
    const FS = Native.plugin('Filesystem'), Share = Native.plugin('Share')
    const b64 = await toBase64(data instanceof Blob ? data : new Blob([data], { type: mime }))
    let uri = null, where = ''
    try {
      const r = await FS.writeFile({ path: 'ImpactGeo/' + name, data: b64, directory: 'DOCUMENTS', recursive: true })
      uri = r.uri; where = 'Documents/ImpactGeo/' + name
    } catch (e) {
      const r = await FS.writeFile({ path: name, data: b64, directory: 'CACHE', recursive: true })
      uri = r.uri
    }
    if (where) toast('Tersimpan di ' + where)
    try { if (Share) await Share.share({ title: name, files: [uri], dialogTitle: 'Kirim atau simpan ' + name }) } catch (e) { /* dibatalkan pengguna */ }
    return
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type: mime }))
  a.download = name; document.body.append(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
  toast('Mengunduh ' + name)
}

const esc = s => String(s ?? '').replace(/[<>&"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' }[c]))
const iso = t => new Date(t).toISOString()

function buildGPX ({ name, track, photos }) {
  const ll = p => ' lat="' + p.lat.toFixed(7) + '" lon="' + p.lon.toFixed(7) + '"'
  const ele = p => p.alt != null ? '<ele>' + p.alt.toFixed(1) + '</ele>' : ''
  return '<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="ImpactGeo Studio" xmlns="http://www.topografix.com/GPX/1/1">\n' +
    '<metadata><name>' + esc(name) + '</name><time>' + iso(Date.now()) + '</time></metadata>\n' +
    photos.map(p => '<wpt' + ll(p) + '>' + ele(p) + '<time>' + iso(p.epoch) + '</time><name>' + esc(p.code) + '</name><desc>' + esc(p.cat) + '</desc></wpt>').join('\n') +
    '\n<trk><name>' + esc(name) + '</name>' + segments(track).map(seg => '<trkseg>' + seg.map(p => '<trkpt' + ll(p) + '>' + ele(p) + '<time>' + iso(p.t) + '</time></trkpt>').join('') + '</trkseg>').join('') + '</trk>\n</gpx>\n'
}

// Pisahkan jalur saat dijeda (penanda seg)
function segments (track) {
  const out = []; let cur = []
  for (const p of track) { if (p.seg && cur.length) { out.push(cur); cur = [] } cur.push(p) }
  if (cur.length) out.push(cur)
  return out
}

function buildGeoJSON ({ name, track, photos, session }) {
  const features = photos.map(p => ({
    type: 'Feature', geometry: { type: 'Point', coordinates: [+p.lon.toFixed(7), +p.lat.toFixed(7)] },
    properties: { id_foto: p.code, jenis: p.cat, proyek: session.project, blok: session.block, waktu: new Date(p.epoch).toLocaleString('id-ID'), akurasi_m: Math.round(p.acc), elevasi_m: p.alt != null ? Math.round(p.alt) : null, foto: p.code + '.jpg' }
  }))
  const segs = segments(track).filter(s => s.length > 1)
  if (segs.length) features.unshift({
    type: 'Feature',
    geometry: { type: 'MultiLineString', coordinates: segs.map(s => s.map(p => [+p.lon.toFixed(7), +p.lat.toFixed(7)])) },
    properties: { nama: name, jarak_m: Math.round(session.distance), durasi: Geo.fmtDur(session.activeMs), mulai: track[0] && iso(track[0].t), selesai: track.length && iso(track[track.length - 1].t) }
  })
  return JSON.stringify({ type: 'FeatureCollection', name, features }, null, 1)
}

// ---------- Shapefile ----------
const PRJ = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137,298.257223563]],PRIMEM["Greenwich",0],UNIT["Degree",0.0174532925199433]]'
const enc = s => new TextEncoder().encode(String(s ?? ''))

function dbf (fields, rows) {
  const h = 33 + 32 * fields.length, r = 1 + fields.reduce((s, f) => s + f[1], 0)
  const db = new Uint8Array(h + rows.length * r + 1), v = new DataView(db.buffer), today = new Date()
  db.set([3, today.getFullYear() - 1900, today.getMonth() + 1, today.getDate()])
  v.setUint32(4, rows.length, true); v.setUint16(8, h, true); v.setUint16(10, r, true)
  fields.forEach(([name, len, dec], j) => { const a = 32 + j * 32; db.set(enc(name).slice(0, 10), a); db[a + 11] = dec != null ? 78 : 67; db[a + 16] = len; db[a + 17] = dec || 0 })
  db[h - 1] = 13; db.fill(32, h); db[db.length - 1] = 26
  rows.forEach((row, i) => {
    let off = h + r * i + 1
    row.forEach((value, j) => {
      const [, len, dec] = fields[j]
      let s = value == null ? '' : dec != null ? (+value).toFixed(dec) : String(value)
      s = dec != null ? s.padStart(len).slice(-len) : s
      db.set(enc(s).slice(0, len), off); off += len
    })
  })
  return db
}

function shpHeader (view, type, sizeBytes, bbox) {
  view.setInt32(0, 9994); view.setInt32(24, sizeBytes / 2); view.setInt32(28, 1000, true); view.setInt32(32, type, true)
  bbox.forEach((b, i) => view.setFloat64(36 + 8 * i, b, true))
}

function pointShp (base, pts, fields, rows) {
  const n = pts.length, xs = pts.map(p => p.lon), ys = pts.map(p => p.lat)
  const bbox = n ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : [0, 0, 0, 0]
  const shp = new DataView(new ArrayBuffer(100 + n * 28)), shx = new DataView(new ArrayBuffer(100 + n * 8))
  shpHeader(shp, 1, 100 + n * 28, bbox); shpHeader(shx, 1, 100 + n * 8, bbox)
  pts.forEach((p, i) => {
    const o = 100 + 28 * i
    shx.setInt32(100 + i * 8, o / 2); shx.setInt32(104 + i * 8, 10)
    shp.setInt32(o, i + 1); shp.setInt32(o + 4, 10); shp.setInt32(o + 8, 1, true)
    shp.setFloat64(o + 12, p.lon, true); shp.setFloat64(o + 20, p.lat, true)
  })
  return { [base + '.shp']: new Uint8Array(shp.buffer), [base + '.shx']: new Uint8Array(shx.buffer), [base + '.dbf']: dbf(fields, rows), [base + '.prj']: enc(PRJ), [base + '.cpg']: enc('UTF-8') }
}

function lineShp (base, lines, fields, rows) { // lines: [[ [ {lat,lon} ] parts ]]
  const recLen = parts => 44 + 4 * parts.length + 16 * parts.reduce((s, p) => s + p.length, 0)
  const all = lines.flat(2), xs = all.map(p => p.lon), ys = all.map(p => p.lat)
  const bb = pts => [Math.min(...pts.map(p => p.lon)), Math.min(...pts.map(p => p.lat)), Math.max(...pts.map(p => p.lon)), Math.max(...pts.map(p => p.lat))]
  const total = 100 + lines.reduce((s, parts) => s + 8 + recLen(parts), 0)
  const shp = new DataView(new ArrayBuffer(total)), shx = new DataView(new ArrayBuffer(100 + 8 * lines.length))
  const bbox = all.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : [0, 0, 0, 0]
  shpHeader(shp, 3, total, bbox); shpHeader(shx, 3, 100 + 8 * lines.length, bbox)
  let o = 100
  lines.forEach((parts, i) => {
    const len = recLen(parts), pts = parts.flat()
    shx.setInt32(100 + i * 8, o / 2); shx.setInt32(104 + i * 8, len / 2)
    shp.setInt32(o, i + 1); shp.setInt32(o + 4, len / 2)
    let q = o + 8
    shp.setInt32(q, 3, true); bb(pts).forEach((b, k) => shp.setFloat64(q + 4 + 8 * k, b, true))
    shp.setInt32(q + 36, parts.length, true); shp.setInt32(q + 40, pts.length, true)
    let idx = 0; parts.forEach((part, k) => { shp.setInt32(q + 44 + 4 * k, idx, true); idx += part.length })
    let pq = q + 44 + 4 * parts.length
    pts.forEach(p => { shp.setFloat64(pq, p.lon, true); shp.setFloat64(pq + 8, p.lat, true); pq += 16 })
    o += 8 + len
  })
  return { [base + '.shp']: new Uint8Array(shp.buffer), [base + '.shx']: new Uint8Array(shx.buffer), [base + '.dbf']: dbf(fields, rows), [base + '.prj']: enc(PRJ), [base + '.cpg']: enc('UTF-8') }
}

const POINT_FIELDS = [['ID_FOTO', 24], ['JENIS', 40], ['PROYEK', 40], ['BLOK', 20], ['WAKTU', 30], ['LON', 14, 7], ['LAT', 14, 7], ['AKURASI_M', 8, 1], ['ELEV_M', 9, 1], ['FOTO', 40]]
function photoRows (photos, session) {
  return photos.map(p => [p.code, p.cat, session.project, session.block, new Date(p.epoch).toLocaleString('id-ID'), p.lon, p.lat, p.acc, p.alt, p.code + '.jpg'])
}
function photosShp (base, photos, session) { return pointShp(base, photos, POINT_FIELDS, photoRows(photos, session)) }
function trackShp (base, track, session) {
  const parts = segments(track).filter(s => s.length > 1)
  if (!parts.length) return {}
  return lineShp(base, [parts], [['NAMA', 40], ['BLOK', 20], ['JARAK_M', 12, 1], ['DURASI', 10], ['MULAI', 30], ['SELESAI', 30], ['N_TITIK', 8, 0]],
    [[session.project, session.block, session.distance, Geo.fmtDur(session.activeMs), new Date(track[0].t).toLocaleString('id-ID'), new Date(track[track.length - 1].t).toLocaleString('id-ID'), track.length]])
}
function photosCSV (photos, session) {
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"'
  return 'ID,Jenis,Proyek,Blok,Waktu,Latitude,Longitude,Akurasi_m,Elevasi_m,Foto\r\n' +
    photos.map(p => [p.code, p.cat, session.project, session.block, new Date(p.epoch).toLocaleString('id-ID'), p.lat.toFixed(7), p.lon.toFixed(7), Math.round(p.acc), p.alt != null ? Math.round(p.alt) : '', p.code + '.jpg'].map(q).join(',')).join('\r\n') + '\r\n'
}

const safeName = s => String(s || 'ImpactGeo').normalize('NFKD').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') || 'ImpactGeo'

window.Exporter = { saveFile, buildGPX, buildGeoJSON, photosShp, trackShp, photosCSV, segments, safeName, Native }
})()
