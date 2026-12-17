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
  dirName (deg) { return ['Utara', 'Timur Laut', 'Timur', 'Tenggara', 'Selatan', 'Barat Daya', 'Barat', 'Barat Laut'][Math.round(deg / 45) % 8] }
}

window.Geo = Geo
})()
