// Peta tile ringan tanpa dependensi: OSM, Satelit Esri, Satelit + label.
// Mendukung geser, pinch-zoom, roda mouse, ketuk dua kali, dan lapisan kanvas untuk jalur/titik.
;(() => {
'use strict'

const BASEMAPS = {
  osm: {
    name: 'OpenStreetMap',
    layers: [{ url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19,
      fallback: 'https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png' }],
    attr: '© Kontributor OpenStreetMap'
  },
  sat: {
    name: 'Satelit',
    layers: [{ url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', max: 19, native: 18 }],
    attr: 'Citra © Esri, Maxar, Earthstar Geographics'
  },
  hyb: {
    name: 'Satelit + Label',
    layers: [
      { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', max: 19, native: 18 },
      { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', max: 19, native: 18 },
      { url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', max: 19, native: 18 }
    ],
    attr: 'Citra & label © Esri, Maxar, Earthstar Geographics'
  }
}

const TILE = 256
const clampLat = l => Math.max(-85.0511, Math.min(85.0511, l))
function project (lat, lon) { // ke koordinat dunia 0..1
  const s = Math.sin(clampLat(lat) * Math.PI / 180)
  return { x: (lon + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) }
}
function unproject (x, y) {
  const n = Math.PI - 2 * Math.PI * y
  return { lat: 180 / Math.PI * Math.atan(Math.sinh(n)), lon: x * 360 - 180 }
}

class TileMap {
  constructor (host, opts = {}) {
    this.host = host
    this.lat = opts.lat ?? -1.4; this.lon = opts.lon ?? 120.75; this.zoom = opts.zoom ?? 5
    this.minZoom = 3; this.maxZoom = 21
    this.base = 'osm'
    host.classList.add('tilemap')
    this.tilesEl = document.createElement('div'); this.tilesEl.className = 'tm-tiles'
    this.canvas = document.createElement('canvas'); this.canvas.className = 'tm-overlay'
    host.append(this.tilesEl, this.canvas)
    this.tiles = new Map(); this.overlays = []; this.pointers = new Map()
    this.onMove = null; this.onTap = null; this.onUserMove = null
    this._bind()
    new ResizeObserver(() => this.resize()).observe(host)
    this.resize()
  }

  setBase (key) { if (!BASEMAPS[key] || key === this.base) return; this.base = key; for (const t of this.tiles.values()) t.remove(); this.tiles.clear(); this.render() }
  get attribution () { return BASEMAPS[this.base].attr }

  resize () {
    const r = this.host.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 3)
    this.w = r.width; this.h = r.height; this.dpr = dpr
    this.canvas.width = Math.round(r.width * dpr); this.canvas.height = Math.round(r.height * dpr)
    this.render()
  }

  // konversi koordinat
  worldSize (z = this.zoom) { return TILE * Math.pow(2, z) }
  toScreen (lat, lon) {
    const ws = this.worldSize(), c = project(this.lat, this.lon), p = project(lat, lon)
    let dx = (p.x - c.x) * ws
    if (dx > ws / 2) dx -= ws; if (dx < -ws / 2) dx += ws
    return { x: this.w / 2 + dx, y: this.cy() + (p.y - c.y) * ws }
  }
  toLatLon (sx, sy) {
    const ws = this.worldSize(), c = project(this.lat, this.lon)
    return unproject(c.x + (sx - this.w / 2) / ws, c.y + (sy - this.cy()) / ws)
  }
  cy () { return this.h / 2 + (this.centerOffset || 0) }
  metersPerPixel () { return 156543.03392 * Math.cos(this.lat * Math.PI / 180) / Math.pow(2, this.zoom) }

  setView (lat, lon, zoom) { this.lat = clampLat(lat); this.lon = ((lon + 540) % 360) - 180; if (zoom != null) this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, zoom)); this.render() }
  panBy (dx, dy) { const c = this.toLatLon(this.w / 2 + dx, this.cy() + dy); this.setView(c.lat, c.lon) }
  zoomAround (sx, sy, nz) {
    nz = Math.max(this.minZoom, Math.min(this.maxZoom, nz))
    const before = this.toLatLon(sx, sy); this.zoom = nz
    const after = this.toLatLon(sx, sy)
    this.setView(this.lat + (before.lat - after.lat), this.lon + (before.lon - after.lon))
  }
  animateZoom (delta, sx = this.w / 2, sy = this.cy()) {
    const from = this.zoom, to = Math.round(from + delta), t0 = performance.now()
    const step = now => { const k = Math.min(1, (now - t0) / 220), e = 1 - Math.pow(1 - k, 3); this.zoomAround(sx, sy, from + (to - from) * e); if (k < 1) requestAnimationFrame(step) }
    requestAnimationFrame(step)
  }
  fitBounds (pts, pad = 60) {
    if (!pts.length) return
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity
    for (const p of pts) { const q = project(p.lat, p.lon); a = Math.min(a, q.x); b = Math.max(b, q.x); c = Math.min(c, q.y); d = Math.max(d, q.y) }
    const span = Math.max((b - a) * TILE / Math.max(1, this.w - 2 * pad), (d - c) * TILE / Math.max(1, this.h - 2 * pad - 200), 1e-9)
    const z = Math.min(18, Math.log2(1 / span))
    const ctr = unproject((a + b) / 2, (c + d) / 2)
    this.setView(ctr.lat, ctr.lon, z)
  }

  render () {
    if (this._raf) return
    this._raf = requestAnimationFrame(() => { this._raf = 0; this._draw() })
  }
  _draw () {
    if (!this.w) return
    this._drawTiles()
    const g = this.canvas.getContext('2d')
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    g.clearRect(0, 0, this.w, this.h)
    for (const f of this.overlays) { g.save(); try { f(g, this) } catch (e) { console.error(e) } g.restore() }
    this.onMove && this.onMove(this)
  }
  _drawTiles () {
    const spec = BASEMAPS[this.base]
    const want = new Set()
    spec.layers.forEach((L, li) => {
      // lapisan zoom kasar di bawah agar tidak kosong saat tile baru dimuat
      const tz = Math.max(0, Math.min(L.native || L.max, Math.round(this.zoom)))
      for (const z of [tz - 2, tz]) if (z >= 0) this._layerTiles(L, li, z, z === tz ? 2 : 1, want)
    })
    for (const [k, img] of this.tiles) if (!want.has(k)) { img.remove(); this.tiles.delete(k) }
  }
  _layerTiles (L, li, z, depth, want) {
    const scale = Math.pow(2, this.zoom - z), size = TILE * scale, n = Math.pow(2, z)
    const c = project(this.lat, this.lon), cx = c.x * n, cy = c.y * n
    const x0 = Math.floor(cx - this.w / 2 / size), x1 = Math.floor(cx + this.w / 2 / size)
    const y0 = Math.max(0, Math.floor(cy - this.cy() / size)), y1 = Math.min(n - 1, Math.floor(cy + (this.h - this.cy()) / size))
    for (let ty = y0; ty <= y1; ty++) for (let tx = x0; tx <= x1; tx++) {
      const wx = ((tx % n) + n) % n, key = li + '/' + z + '/' + wx + '/' + ty + '/' + tx
      want.add(key)
      let img = this.tiles.get(key)
      if (!img) {
        img = new Image(); img.className = 'tm-tile'; img.draggable = false; img.decoding = 'async'
        img.style.zIndex = li * 10 + depth
        img.onload = () => img.classList.add('ok')
        img.onerror = () => { // coba server cadangan sekali, lalu sembunyikan
          if (L.fallback && !img.dataset.fb) { img.dataset.fb = 1; img.src = tileUrl(L.fallback, z, wx, ty) } else img.style.visibility = 'hidden'
        }
        img.src = tileUrl(L.url, z, wx, ty)
        this.tilesEl.append(img); this.tiles.set(key, img)
      }
      const left = this.w / 2 + (tx - cx) * size, top = this.cy() + (ty - cy) * size
      img.style.transform = 'translate(' + left.toFixed(1) + 'px,' + top.toFixed(1) + 'px) scale(' + (scale * 1.002) + ')'
    }
  }

  _bind () {
    const el = this.host
    let start = null, moved = false, lastTap = 0, pinch = null
    el.addEventListener('pointerdown', e => {
      el.setPointerCapture(e.pointerId)
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      moved = false
      if (this.pointers.size === 1) start = { x: e.clientX, y: e.clientY, t: performance.now() }
      if (this.pointers.size === 2) pinch = this._pinchState()
    })
    el.addEventListener('pointermove', e => {
      const p = this.pointers.get(e.pointerId); if (!p) return
      const r = el.getBoundingClientRect()
      if (this.pointers.size === 1) {
        const dx = e.clientX - p.x, dy = e.clientY - p.y
        if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) moved = true
        if (moved) { this.panBy(-dx, -dy); this.onUserMove && this.onUserMove() }
      }
      p.x = e.clientX; p.y = e.clientY
      if (this.pointers.size === 2 && pinch) {
        moved = true
        const now = this._pinchState()
        this.zoomAround(now.x - r.left, now.y - r.top, pinch.zoom + Math.log2(now.d / pinch.d))
        this.panBy(-(now.x - pinch.x), -(now.y - pinch.y))
        pinch.x = now.x; pinch.y = now.y
        this.onUserMove && this.onUserMove()
      }
    })
    const up = e => {
      if (!this.pointers.has(e.pointerId)) return
      this.pointers.delete(e.pointerId)
      if (this.pointers.size < 2) pinch = null
      if (this.pointers.size === 1) { const [q] = this.pointers.values(); start = { x: q.x, y: q.y, t: 0 }; moved = true }
      if (this.pointers.size === 0 && !moved && start) {
        const r = el.getBoundingClientRect(), now = performance.now()
        if (now - lastTap < 300) { this.animateZoom(1, e.clientX - r.left, e.clientY - r.top); lastTap = 0 } else {
          lastTap = now
          const sx = e.clientX - r.left, sy = e.clientY - r.top
          setTimeout(() => { if (lastTap === now) this.onTap && this.onTap(sx, sy, this.toLatLon(sx, sy)) }, 260)
        }
      }
    }
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', e => {
      e.preventDefault(); const r = el.getBoundingClientRect()
      this.zoomAround(e.clientX - r.left, e.clientY - r.top, this.zoom - e.deltaY * 0.0025)
      this.onUserMove && this.onUserMove()
    }, { passive: false })
  }
  _pinchState () {
    const [a, b] = [...this.pointers.values()]
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), zoom: this.zoom }
  }
}

function tileUrl (t, z, x, y) { return t.replace('{s}', 'abc'[(x + y) % 3]).replace('{z}', z).replace('{x}', x).replace('{y}', y) }

window.TileMap = TileMap
window.BASEMAPS = BASEMAPS
})()
