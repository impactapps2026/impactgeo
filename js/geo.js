// Perhitungan geospasial: jarak, luas, format koordinat, UTM.
;(() => {
'use strict'

const Geo = {
  R: 6371008.8,
  rad: d => d * Math.PI / 180,
  dist (a, b) { // haversine, meter
    const dLat = this.rad(b.lat - a.lat), dLon = this.rad(b.lon - a.lon)
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(this.rad(a.lat)) * Math.cos(this.rad(b.lat)) * Math.sin(dLon / 2) ** 2
    return 2 * this.R * Math.asin(Math.min(1, Math.sqrt(h)))
  },
  bearing (a, b) {
    const y = Math.sin(this.rad(b.lon - a.lon)) * Math.cos(this.rad(b.lat))
    const x = Math.cos(this.rad(a.lat)) * Math.sin(this.rad(b.lat)) - Math.sin(this.rad(a.lat)) * Math.cos(this.rad(b.lat)) * Math.cos(this.rad(b.lon - a.lon))
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360
  },
  length (pts) { let L = 0; for (let i = 1; i < pts.length; i++) L += this.dist(pts[i - 1], pts[i]); return L },
  area (pts) { // luas poligon bola, m²
    if (pts.length < 3) return 0
    let s = 0
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length]
      s += this.rad(q.lon - p.lon) * (2 + Math.sin(this.rad(p.lat)) + Math.sin(this.rad(q.lat)))
    }
    return Math.abs(s * this.R * this.R / 2)
  },
  fmtDist (m) { return m < 1000 ? Math.round(m) + ' m' : (m / 1000).toFixed(m < 10000 ? 2 : 1).replace('.', ',') + ' km' },
  fmtArea (m2) { return m2 < 10000 ? Math.round(m2) + ' m²' : (m2 / 10000).toFixed(3).replace('.', ',') + ' ha' },
  fmtDur (ms) { const s = Math.floor(ms / 1000); return [s / 3600, s % 3600 / 60, s % 60].map(v => String(Math.floor(v)).padStart(2, '0')).join(':') },
  dms (n, lat) {
    const t = Math.round(Math.abs(+n) * 360000)
    return Math.floor(t / 360000) + '°' + Math.floor(t % 360000 / 6000) + '′' + (t % 6000 / 100).toFixed(2) + '″ ' + (lat ? (n < 0 ? 'LS' : 'LU') : (n < 0 ? 'BB' : 'BT'))
  },
  utm (lat, lon) {
    const zone = Math.floor((+lon + 180) / 6) + 1, south = +lat < 0
    const [e, n] = proj4('EPSG:4326', '+proj=utm +zone=' + zone + (south ? ' +south' : '') + ' +datum=WGS84 +units=m', [+lon, +lat])
    return { zone, south, e, n, text: 'UTM ' + zone + (south ? 'S' : 'N') + '   E ' + e.toFixed(1) + '   N ' + n.toFixed(1) + ' m' }
  },
  dir8 (deg) { return ['U', 'TL', 'T', 'TG', 'S', 'BD', 'B', 'BL'][Math.round(deg / 45) % 8] },
  dirName (deg) { return ['Utara', 'Timur Laut', 'Timur', 'Tenggara', 'Selatan', 'Barat Daya', 'Barat', 'Barat Laut'][Math.round(deg / 45) % 8] },
  // Teks koordinat: "-1.388, 120.751" · "1°23'17\" LS 120°45'5\" BT" · "51S 249797 9846456"
  parse (s) {
    s = String(s || '').trim().toUpperCase()
    if (!s.includes('.') && /^-?\d+,\d+[\s;]+-?\d+,\d+$/.test(s)) s = s.replace(/,/g, '.').replace(/[\s;]+/, ' ')
    const utm = s.match(/^(\d{1,2})\s*([NS])\s+([\d.]+)\s+([\d.]+)$/)
    if (utm) { const [lon, lat] = proj4('+proj=utm +zone=' + utm[1] + (utm[2] === 'S' ? ' +south' : '') + ' +datum=WGS84 +units=m', 'EPSG:4326', [+utm[3], +utm[4]]); return { lat, lon } }
    const dms = [...s.matchAll(/(-?\d+(?:\.\d+)?)\s*°\s*(?:(\d+(?:\.\d+)?)\s*['′]\s*)?(?:(\d+(?:\.\d+)?)\s*(?:["″]|'')\s*)?\s*(LU|LS|BT|BB|N|S|E|W|U)?/g)]
    if (dms.length >= 2) {
      const val = m => { let v = Math.abs(+m[1]) + (+m[2] || 0) / 60 + (+m[3] || 0) / 3600; if (+m[1] < 0 || /^(LS|S|BB|W)$/.test(m[4] || '')) v = -v; return v }
      const a = dms[0], b = dms[1], aLon = /^(BT|BB|E|W)$/.test(a[4] || '')
      return aLon ? { lat: val(b), lon: val(a) } : { lat: val(a), lon: val(b) }
    }
    const n = s.replace(/[;\s]+/g, ' ').split(/[ ,]+/).map(Number).filter(v => !isNaN(v))
    if (n.length === 2 && Math.abs(n[0]) <= 90 && Math.abs(n[1]) <= 180) return { lat: n[0], lon: n[1] }
    return null
  }
}

window.Geo = Geo
})()
