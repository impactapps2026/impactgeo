// EXIF: menulis GPS + waktu + keterangan ke JPEG, dan membaca GPS/waktu dari foto galeri.
// Hasilnya terbaca di QGIS (Import Geotagged Photos), ArcGIS (GeoTagged Photos To Points), Google Earth/Foto.
'use strict'
;(() => {
const enc = new TextEncoder()

// ---------- Tulis ----------
// tags: {lat, lon, alt, heading, epoch, desc, artist, make}
function buildApp1 (t) {
  const ifd0 = [], exif = [], gps = []
  const ascii = s => { const b = enc.encode(String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u00B7\u2022\u2013\u2014]/g, '-').replace(/\u00B0/g, ' deg').replace(/[^\x20-\x7E]/g, '?')); const a = new Uint8Array(b.length + 1); a.set(b); return a }
  const rat = (n, d = 1) => [Math.round(n * d), d]
  const dmsR = v => { v = Math.abs(v); const d = Math.floor(v), m = Math.floor((v - d) * 60), s = ((v - d) * 60 - m) * 60; return [[d, 1], [m, 1], [Math.round(s * 10000), 10000]] }
  const tz = t.tz ?? -new Date(t.epoch).getTimezoneOffset() / 60
  const dt = new Date(t.epoch + tz * 3600000), p = n => String(n).padStart(2, '0')
  const dtStr = dt.getUTCFullYear() + ':' + p(dt.getUTCMonth() + 1) + ':' + p(dt.getUTCDate()) + ' ' + p(dt.getUTCHours()) + ':' + p(dt.getUTCMinutes()) + ':' + p(dt.getUTCSeconds())
  const off = (tz >= 0 ? '+' : '-') + p(Math.floor(Math.abs(tz))) + ':' + p(Math.round(Math.abs(tz) % 1 * 60))
  if (t.desc) ifd0.push([0x010E, 2, ascii(t.desc)])
  ifd0.push([0x010F, 2, ascii(t.make || 'ImpactGeo')], [0x0110, 2, ascii('ImpactGeo Studio')])
  // Tag wajib standar EXIF 2.3 agar pembaca ketat (ArcGIS, Windows) menerima berkas
  ifd0.push([0x0112, 3, [1]], [0x011A, 5, [[72, 1]]], [0x011B, 5, [[72, 1]]], [0x0128, 3, [2]], [0x0213, 3, [1]])
  ifd0.push([0x0131, 2, ascii('ImpactGeo Studio 3.1')])
  ifd0.push([0x0132, 2, ascii(dtStr)])
  if (t.artist) ifd0.push([0x013B, 2, ascii(t.artist)])
  exif.push([0x9000, 7, enc.encode('0230')], [0x9003, 2, ascii(dtStr)], [0x9004, 2, ascii(dtStr)], [0x9010, 2, ascii(off)], [0x9011, 2, ascii(off)], [0x9101, 7, new Uint8Array([1, 2, 3, 0])], [0xA000, 7, enc.encode('0100')], [0xA001, 3, [1]])
  if (t.w && t.h) exif.push([0xA002, 4, [t.w]], [0xA003, 4, [t.h]])
  if (t.lat != null && t.lon != null) {
    const g = new Date(t.epoch)
    gps.push([0x0000, 1, new Uint8Array([2, 3, 0, 0])])
    gps.push([0x0001, 2, ascii(t.lat < 0 ? 'S' : 'N')], [0x0002, 5, dmsR(t.lat)])
    gps.push([0x0003, 2, ascii(t.lon < 0 ? 'W' : 'E')], [0x0004, 5, dmsR(t.lon)])
    if (t.alt != null && isFinite(t.alt)) gps.push([0x0005, 1, new Uint8Array([t.alt < 0 ? 1 : 0])], [0x0006, 5, [rat(Math.abs(t.alt), 100)]])
    gps.push([0x0007, 5, [[g.getUTCHours(), 1], [g.getUTCMinutes(), 1], [g.getUTCSeconds(), 1]]])
    gps.push([0x0012, 2, ascii('WGS-84')])
    if (t.heading != null && isFinite(t.heading)) gps.push([0x0010, 2, ascii('T')], [0x0011, 5, [rat(t.heading, 100)]])
    if (t.acc != null && isFinite(t.acc)) gps.push([0x001F, 5, [rat(t.acc, 100)]])
    gps.push([0x001D, 2, ascii(g.getUTCFullYear() + ':' + p(g.getUTCMonth() + 1) + ':' + p(g.getUTCDate()))])
  }
  // susun TIFF (little-endian)
  const ifds = [{ entries: ifd0 }, { entries: exif }, gps.length ? { entries: gps } : null].filter(Boolean)
  ifd0.push([0x8769, 4, [0]]); if (gps.length) ifd0.push([0x8825, 4, [0]])
  for (const f of ifds) f.entries.sort((a, b) => a[0] - b[0])
  const size = (type, val) => type === 1 || type === 2 || type === 7 ? val.length : type === 3 ? val.length * 2 : type === 4 ? val.length * 4 : val.length * 8
  let pos = 8
  for (const f of ifds) {
    f.off = pos; pos += 2 + f.entries.length * 12 + 4
    for (const e of f.entries) { const s = size(e[1], e[2]); if (s > 4) { e.data = pos; pos += s + (s & 1) } }
  }
  const buf = new ArrayBuffer(pos), v = new DataView(buf), u8 = new Uint8Array(buf)
  v.setUint16(0, 0x4949); v.setUint16(2, 42, true); v.setUint32(4, 8, true)
  ifd0.find(e => e[0] === 0x8769)[2] = [ifds[1].off]
  if (gps.length) ifd0.find(e => e[0] === 0x8825)[2] = [ifds[2].off]
  const writeVal = (o, type, val) => {
    if (type === 1 || type === 2 || type === 7) u8.set(val, o)
    else if (type === 3) val.forEach((x, i) => v.setUint16(o + 2 * i, x, true))
    else if (type === 4) val.forEach((x, i) => v.setUint32(o + 4 * i, x, true))
    else if (type === 5) val.forEach(([n, d], i) => { v.setUint32(o + 8 * i, n, true); v.setUint32(o + 8 * i + 4, d, true) })
  }
  for (const f of ifds) {
    let o = f.off; v.setUint16(o, f.entries.length, true); o += 2
    for (const [tag, type, val, ] of f.entries) {
      const e = f.entries.find(x => x[0] === tag)
      const count = type === 5 ? val.length : type === 4 ? val.length : type === 3 ? val.length : val.length
      v.setUint16(o, tag, true); v.setUint16(o + 2, type, true); v.setUint32(o + 4, count, true)
      if (e.data != null) { v.setUint32(o + 8, e.data, true); writeVal(e.data, type, val) } else writeVal(o + 8, type, val)
      o += 12
    }
    v.setUint32(o, 0, true)
  }
  const hdr = enc.encode('Exif\0\0'), len = 2 + hdr.length + u8.length
  const seg = new Uint8Array(2 + len); seg[0] = 0xFF; seg[1] = 0xE1; seg[2] = len >> 8; seg[3] = len & 255
  seg.set(hdr, 4); seg.set(u8, 4 + hdr.length)
  return seg
}

// Sisipkan EXIF ke JPEG (Uint8Array). Sesuai standar: APP1 Exif langsung setelah SOI,
// blok JFIF (APP0) dan EXIF/XMP lama dibuang, ukuran piksel dibaca dari SOF.
function write (jpeg, tags) {
  if (jpeg[0] !== 0xFF || jpeg[1] !== 0xD8) return jpeg
  const keep = []
  let o = 2, w = 0, h = 0
  while (o < jpeg.length - 4 && jpeg[o] === 0xFF) {
    const m = jpeg[o + 1], L = (jpeg[o + 2] << 8) | jpeg[o + 3]
    if (m === 0xDA) break
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) { h = (jpeg[o + 5] << 8) | jpeg[o + 6]; w = (jpeg[o + 7] << 8) | jpeg[o + 8] }
    if (m !== 0xE0 && m !== 0xE1) keep.push(jpeg.subarray(o, o + 2 + L))
    o += 2 + L
  }
  const parts = [jpeg.subarray(0, 2), buildApp1({ ...tags, w, h }), ...keep, jpeg.subarray(o)]
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let k = 0
  for (const p of parts) { out.set(p, k); k += p.length }
  return out
}

// ---------- Baca ----------
function read (buf) {
  const u8 = new Uint8Array(buf), out = {}
  if (u8[0] !== 0xFF || u8[1] !== 0xD8) return out
  let o = 2
  while (o < u8.length - 4) {
    if (u8[o] !== 0xFF) break
    const m = u8[o + 1], L = (u8[o + 2] << 8) | u8[o + 3]
    if (m === 0xE1 && u8[o + 4] === 0x45 && u8[o + 5] === 0x78) { parseTiff(new DataView(buf instanceof ArrayBuffer ? buf : u8.buffer, u8.byteOffset + o + 10, L - 8), out); break }
    if (m === 0xDA) break
    o += 2 + L
  }
  return out
}
function parseTiff (v, out) {
  const le = v.getUint16(0) === 0x4949
  const u16 = o => v.getUint16(o, le), u32 = o => v.getUint32(o, le)
  const val = (type, count, o) => {
    const sz = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }[type] || 1
    const p = count * sz > 4 ? u32(o) : o
    if (type === 2) { let s = ''; for (let i = 0; i < count - 1; i++) s += String.fromCharCode(v.getUint8(p + i)); return s }
    if (type === 5 || type === 10) { const a = []; for (let i = 0; i < count; i++) { const n = type === 5 ? u32(p + 8 * i) : v.getInt32(p + 8 * i, le), d = type === 5 ? u32(p + 8 * i + 4) : v.getInt32(p + 8 * i + 4, le); a.push(d ? n / d : 0) } return a }
    if (type === 3) return u16(p)
    if (type === 4) return u32(p)
    return v.getUint8(p)
  }
  const ifd = (o, cb) => { const n = u16(o); for (let i = 0; i < n; i++) { const e = o + 2 + 12 * i; cb(u16(e), u16(e + 2), u32(e + 4), e + 8) } }
  let exifOff = 0, gpsOff = 0
  ifd(u32(4), (tag, type, count, o) => {
    if (tag === 0x8769) exifOff = val(type, count, o)
    if (tag === 0x8825) gpsOff = val(type, count, o)
    if (tag === 0x0132) out.dateTime = val(type, count, o)
    if (tag === 0x0112) out.orientation = val(type, count, o)
  })
  if (exifOff) ifd(exifOff, (tag, type, count, o) => { if (tag === 0x9003) out.dateTime = val(type, count, o); if (tag === 0x9011) out.offset = val(type, count, o) })
  if (gpsOff) {
    const g = {}
    ifd(gpsOff, (tag, type, count, o) => { g[tag] = val(type, count, o) })
    const dd = a => Array.isArray(a) ? a[0] + (a[1] || 0) / 60 + (a[2] || 0) / 3600 : null
    if (g[2] && g[4]) {
      out.lat = dd(g[2]) * (g[1] === 'S' ? -1 : 1); out.lon = dd(g[4]) * (g[3] === 'W' ? -1 : 1)
      if (g[6]) out.alt = g[6][0] * (g[5] === 1 ? -1 : 1)
      if (g[17]) out.heading = g[17][0]
      if (g[31]) out.acc = g[31][0]
      if (!(out.lat || out.lon)) { delete out.lat; delete out.lon }
    }
  }
  if (out.dateTime) {
    const m = out.dateTime.match(/(\d{4}):(\d\d):(\d\d) (\d\d):(\d\d):(\d\d)/)
    if (m) {
      const o = -new Date().getTimezoneOffset(), tz = out.offset ? out.offset : (o >= 0 ? '+' : '-') + String(Math.floor(Math.abs(o) / 60)).padStart(2, '0') + ':' + String(Math.abs(o) % 60).padStart(2, '0')
      out.epoch = Date.parse(m[1] + '-' + m[2] + '-' + m[3] + 'T' + m[4] + ':' + m[5] + ':' + m[6] + tz)
    }
  }
}

window.Exif = { write, read }
})()
