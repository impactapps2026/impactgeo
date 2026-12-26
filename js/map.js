// Mesin peta: basemap tile (OSM / Satelit / Hibrida), lapisan peta PDF, kanvas data lapangan.
// Geser, cubit-zoom, roda mouse, ketuk dua kali. Tile yang diunduh untuk offline dipakai saat jaringan gagal.
'use strict'
;(() => {
const BASEMAPS = {
  osm: { name: 'OpenStreetMap', layers: [{ id: 'osm', url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19, fallback: ['https://{s}.tile.openstreetmap.fr/osmfr/{z}/{x}/{y}.png', 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png'] }], attr: '© Kontributor OpenStreetMap' },
  sat: { name: 'Satelit', layers: [{ id: 'sat', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', max: 19, native: 18 }], attr: 'Citra © Esri, Maxar, Earthstar Geographics' },
  hyb: { name: 'Satelit + Label', layers: [
    { id: 'sat', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', max: 19, native: 18 },
    { id: 'lbl', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', max: 19, native: 18 },
    { id: 'trn', url: 'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', max: 19, native: 18 }], attr: 'Citra & label © Esri, Maxar, Earthstar Geographics' },
  none: { name: 'Tanpa basemap', layers: [], attr: '' }
}
const TILE = 256
const clampLat = l => Math.max(-85.0511, Math.min(85.0511, l))
function project (lat, lon) { const s = Math.sin(clampLat(lat) * Math.PI / 180); return { x: (lon + 180) / 360, y: 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI) } }
function unproject (x, y) { const n = Math.PI - 2 * Math.PI * y; return { lat: 180 / Math.PI * Math.atan(Math.sinh(n)), lon: x * 360 - 180 } }
const tileUrl = (t, z, x, y) => t.replace('{s}', 'abc'[(x + y) % 3]).replace('{z}', z).replace('{x}', x).replace('{y}', y)

// Tile offline: disimpan di IndexedDB 'tiles' dengan kunci layerId/z/x/y
const TileStore = {
  urls: new Map(),
  async get (k) { if (this.urls.has(k)) return this.urls.get(k); const r = await DB.get('tiles', k).catch(() => null); if (!r) return null; const u = URL.createObjectURL(r.blob); this.urls.set(k, u); return u }
}

class TileMap {
  constructor (host, opts = {}) {
    this.host = host
    this.lat = opts.lat ?? -1.4; this.lon = opts.lon ?? 120.75; this.zoom = opts.zoom ?? 5
    this.minZoom = 2; this.maxZoom = 22; this.base = 'osm'; this.pdf = null; this.bearing = 0; this.onRotate = null
    host.classList.add('tilemap')
    this.tilesEl = document.createElement('div'); this.tilesEl.className = 'tm-tiles'
    this.pdfCanvas = document.createElement('canvas'); this.pdfCanvas.className = 'tm-pdfc'
    this.canvas = document.createElement('canvas'); this.canvas.className = 'tm-overlay'
    host.append(this.tilesEl, this.pdfCanvas, this.canvas)
    this.tiles = new Map(); this.overlays = []; this.pointers = new Map()
    this.onMove = this.onTap = this.onUserMove = this.onLongPress = null
    this.centerOffset = 0
    this._bind(); new ResizeObserver(() => this.resize()).observe(host); this.resize()
  }
  setBase (key) { if (!BASEMAPS[key] || key === this.base) return; this.base = key; for (const t of this.tiles.values()) t.remove(); this.tiles.clear(); this.render() }
  setPdf (layer) {
    if (this.pdf && this.pdf !== layer && this.pdf.dispose) this.pdf.dispose()
    this.pdf = layer
    if (layer) { layer.rev = 0; layer.onUpdate = () => { layer.rev++; this.render() } }
    this.render()
  }
  get attribution () { return BASEMAPS[this.base].attr }
  resize () {
    const r = this.host.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 3)
    this.w = r.width; this.h = r.height; this.dpr = dpr
    for (const c of [this.canvas, this.pdfCanvas]) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr) }
    this._pdfKey = null
    this.render()
  }
  worldSize (z = this.zoom) { return TILE * Math.pow(2, z) }
  _rot (x, y, deg) { if (!deg) return { x, y }; const a = deg * Math.PI / 180, cx = this.w / 2, cy = this.cy(), dx = x - cx, dy = y - cy; return { x: cx + dx * Math.cos(a) - dy * Math.sin(a), y: cy + dx * Math.sin(a) + dy * Math.cos(a) } }
  setBearing (b, sx = this.w / 2, sy = this.cy()) {
    b = ((b % 360) + 540) % 360 - 180
    const before = this.screenToMerc(sx, sy); this.bearing = b
    const after = this.screenToMerc(sx, sy), c = project(this.lat, this.lon)
    this.setMercView(c.x + before.x - after.x, c.y + before.y - after.y)
    this.onRotate && this.onRotate(this.bearing)
  }
  animateBearing (to) {
    const from = this.bearing, d = ((to - from + 540) % 360) - 180, t0 = performance.now()
    const step = now => { const k = Math.min(1, (now - t0) / 300), e = 1 - Math.pow(1 - k, 3); this.setBearing(from + d * e); if (k < 1) requestAnimationFrame(step) }
    requestAnimationFrame(step)
  }
  cy () { return this.h / 2 + this.centerOffset }
  toScreen (lat, lon) {
    const ws = this.worldSize(), c = project(this.lat, this.lon), p = project(lat, lon)
    let dx = (p.x - c.x) * ws; if (dx > ws / 2) dx -= ws; if (dx < -ws / 2) dx += ws
    return this._rot(this.w / 2 + dx, this.cy() + (p.y - c.y) * ws, -this.bearing)
  }
  mercToScreen (mx, my) { const ws = this.worldSize(), c = project(this.lat, this.lon); return this._rot(this.w / 2 + (mx - c.x) * ws, this.cy() + (my - c.y) * ws, -this.bearing) }
  toLatLon (sx, sy) { const m = this.screenToMerc(sx, sy); return unproject(m.x, m.y) }
  screenToMerc (sx, sy) { const u = this._rot(sx, sy, this.bearing), ws = this.worldSize(), c = project(this.lat, this.lon); return { x: c.x + (u.x - this.w / 2) / ws, y: c.y + (u.y - this.cy()) / ws } }
  metersPerPixel () { return 156543.03392 * Math.cos(this.lat * Math.PI / 180) / Math.pow(2, this.zoom) }
  setView (lat, lon, zoom) { this.lat = clampLat(lat); this.lon = ((lon + 540) % 360) - 180; if (zoom != null) this.zoom = Math.max(this.minZoom, Math.min(this.maxZoom, zoom)); this.render() }
  setMercView (mx, my, zoom) { const p = unproject(mx, my); this.setView(p.lat, p.lon, zoom) }
  panBy (dx, dy) { const m = this.screenToMerc(this.w / 2 + dx, this.cy() + dy); this.setMercView(m.x, m.y) }
  zoomAround (sx, sy, nz) {
    nz = Math.max(this.minZoom, Math.min(this.maxZoom, nz))
    const before = this.screenToMerc(sx, sy); this.zoom = nz
    const after = this.screenToMerc(sx, sy), c = project(this.lat, this.lon)
    this.setMercView(c.x + before.x - after.x, c.y + before.y - after.y)
  }
  animateZoom (delta, sx = this.w / 2, sy = this.cy()) {
    // ketukan beruntun menambah tujuan zoom; animasi lama dihentikan agar tidak saling tarik
    const from = this.zoom, to = Math.max(this.minZoom, Math.min(this.maxZoom, Math.round((this._zoomTo ?? from) + delta))), t0 = performance.now(), id = this._zoomId = (this._zoomId || 0) + 1
    this._zoomTo = to
    const step = now => { if (id !== this._zoomId) return; const k = Math.max(0, Math.min(1, (now - t0) / 220)), e = 1 - Math.pow(1 - k, 3); this.zoomAround(sx, sy, from + (to - from) * e); if (k < 1) requestAnimationFrame(step); else this._zoomTo = null }
    requestAnimationFrame(step)
  }
  fitMerc (x0, y0, x1, y1, pad = 40) {
    const availW = Math.max(60, this.w - 2 * pad), availH = Math.max(60, this.h - 2 * pad - 230)
    const z = Math.log2(Math.min(availW / Math.max(1e-12, (x1 - x0) * TILE), availH / Math.max(1e-12, (y1 - y0) * TILE)))
    this.setMercView((x0 + x1) / 2, (y0 + y1) / 2, Math.min(19, z))
  }
  fitBounds (pts, pad) {
    if (!pts.length) return
    let a = Infinity, b = -Infinity, c = Infinity, d = -Infinity
    for (const p of pts) { const q = project(p.lat, p.lon); a = Math.min(a, q.x); b = Math.max(b, q.x); c = Math.min(c, q.y); d = Math.max(d, q.y) }
    if (b - a < 1e-7) { a -= 2e-6; b += 2e-6; c -= 2e-6; d += 2e-6 }
    this.fitMerc(a, c, b, d, pad)
  }
  render () { if (this._raf) return; this._raf = requestAnimationFrame(() => { this._raf = 0; this._draw() }) }
  _draw () {
    if (!this.w) return
    const rt = this.bearing ? 'rotate(' + (-this.bearing).toFixed(2) + 'deg)' : ''
    this.tilesEl.style.transformOrigin = (this.w / 2) + 'px ' + this.cy() + 'px'; this.tilesEl.style.transform = rt
    this._drawTiles()
    this._drawPdf()
    const g = this.canvas.getContext('2d')
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); g.clearRect(0, 0, this.w, this.h)
    for (const f of this.overlays) { g.save(); try { f(g, this) } catch (e) { console.error(e) } g.restore() }
    this.onMove && this.onMove(this)
  }
  _drawTiles () {
    const spec = BASEMAPS[this.base], want = new Set()
    spec.layers.forEach((L, li) => {
      const tz = Math.max(0, Math.min(L.native || L.max, Math.round(this.zoom)))
      for (const z of [tz - 2, tz]) if (z >= 0) this._layerTiles(L, li, z, z === tz ? 2 : 1, want)
    })
    // ubin zoom sebelumnya dipertahankan sampai ubin baru selesai dimuat, agar peta tidak kosong saat zoom
    let pending = false; for (const k of want) { const t = this.tiles.get(k); if (t && !t._done) { pending = true; break } }
    const ranges = {}
    for (const [k, img] of this.tiles) {
      if (want.has(k)) continue
      if (pending && img.classList.contains('ok') && this.tiles.size < 260 && Math.abs(img._z - this.zoom) < 4.5) {
        const R = ranges[img._z] || (ranges[img._z] = this._range(img._z))
        if (img._x >= R.x0 && img._x <= R.x1 && img._y >= R.y0 && img._y <= R.y1) { img.style.zIndex = img._li * 10; this._place(img, img._x, img._y, R); continue }
      }
      img.remove(); this.tiles.delete(k)
    }
  }
  _range (z) {
    const scale = Math.pow(2, this.zoom - z), size = TILE * scale, n = Math.pow(2, z)
    const c = project(this.lat, this.lon), cx = c.x * n, cy = c.y * n
    if (this.bearing) { const R = Math.hypot(this.w, this.h) / 2 + Math.abs(this.centerOffset); return { scale, size, n, cx, cy, x0: Math.floor(cx - R / size), x1: Math.floor(cx + R / size), y0: Math.max(0, Math.floor(cy - R / size)), y1: Math.min(n - 1, Math.floor(cy + R / size)) } }
    return { scale, size, n, cx, cy, x0: Math.floor(cx - this.w / 2 / size), x1: Math.floor(cx + this.w / 2 / size), y0: Math.max(0, Math.floor(cy - this.cy() / size)), y1: Math.min(n - 1, Math.floor(cy + (this.h - this.cy()) / size)) }
  }
  _place (el, tx, ty, R) {
    const left = this.w / 2 + (tx - R.cx) * R.size, top = this.cy() + (ty - R.cy) * R.size
    el.style.transform = 'translate(' + left.toFixed(1) + 'px,' + top.toFixed(1) + 'px) scale(' + (R.scale * 1.003) + ')'
  }
  _layerTiles (L, li, z, depth, want) {
    const R = this._range(z)
    for (let ty = R.y0; ty <= R.y1; ty++) for (let tx = R.x0; tx <= R.x1; tx++) {
      const wx = ((tx % R.n) + R.n) % R.n, key = li + '/' + z + '/' + wx + '/' + ty + '/' + tx
      want.add(key)
      let img = this.tiles.get(key)
      if (!img) {
        img = new Image(); img.className = 'tm-tile'; img.draggable = false; img.decoding = 'async'
        img._z = z; img._x = tx; img._y = ty; img._li = li
        const urls = [tileUrl(L.url, z, wx, ty), ...(L.fallback || []).map(u => tileUrl(u, z, wx, ty))]
        const storeKey = L.id + '/' + z + '/' + wx + '/' + ty
        let step = 0, triedStore = false
        const done = () => { img._done = true; clearTimeout(this._sweep); this._sweep = setTimeout(() => this.render(), 260) }
        img.onload = () => { img.classList.add('ok'); done() }
        img.onerror = async () => {
          if (!triedStore) { triedStore = true; const u = await TileStore.get(storeKey); if (u) { img.src = u; return } }
          if (++step < urls.length) img.src = urls[step]; else { img.style.visibility = 'hidden'; done() }
        }
        img.src = urls[0]
        this.tilesEl.append(img); this.tiles.set(key, img)
      }
      img.style.zIndex = li * 10 + depth; this._place(img, tx, ty, R)
    }
  }
  // Peta PDF digambar ke satu kanvas seukuran layar: gambar ringkas seluruh halaman + gambar tajam
  // area yang sedang dilihat (dibuat ulang saat peta diam). Tidak ada elemen raksasa, tidak berkedip.
  _drawPdf () {
    const g = this.pdfCanvas.getContext('2d'), P = this.pdf
    const key = P ? [this.lat, this.lon, this.zoom, this.bearing, this.w, this.h, this.centerOffset, P.opacity, P.rev].join() : ''
    if (P && this._pdfKey === key && this._pdfDrawn === P) return // GPS/kompas bergerak: PDF tidak perlu digambar ulang
    this._pdfKey = key; this._pdfDrawn = P
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, this.pdfCanvas.width, this.pdfCanvas.height)
    if (!P) return
    const ws = this.worldSize(), c = project(this.lat, this.lon), r = -this.bearing * Math.PI / 180, co = Math.cos(r), si = Math.sin(r)
    const a = ws * co, b = ws * si, cc = -ws * si, d = ws * co, cy = this.cy()
    const S = [a, b, cc, d, this.w / 2 - (a * c.x + cc * c.y), cy - (b * c.x + d * c.y)] // merkator → layar
    const mul = (A, B) => [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]]
    g.globalAlpha = P.opacity ?? 1; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high'
    // Hanya bagian raster yang tampak di layar yang digambar. Menggambar seluruh halaman pada zoom besar
    // membuat tujuan gambar jutaan piksel; di Android kanvas lalu gagal menggambar dan PDF hilang-muncul.
    const k = this.dpr, W = this.pdfCanvas.width, H = this.pdfCanvas.height
    for (const R of P.rasters()) {
      const cw = R.canvas.width, ch = R.canvas.height
      if (!cw || !ch) continue
      const M = mul(S, R.matrix), D = [M[0] * k, M[1] * k, M[2] * k, M[3] * k, M[4] * k, M[5] * k] // piksel raster → piksel layar
      const det = D[0] * D[3] - D[1] * D[2]
      if (!isFinite(det) || Math.abs(det) < 1e-12) continue
      const I = [D[3] / det, -D[1] / det, -D[2] / det, D[0] / det, (D[2] * D[5] - D[3] * D[4]) / det, (D[1] * D[4] - D[0] * D[5]) / det]
      const ps = [[0, 0], [W, 0], [0, H], [W, H]].map(([x, y]) => [I[0] * x + I[2] * y + I[4], I[1] * x + I[3] * y + I[5]])
      const sx = Math.max(0, Math.floor(Math.min(...ps.map(q => q[0]))) - 2), sy = Math.max(0, Math.floor(Math.min(...ps.map(q => q[1]))) - 2)
      const ex = Math.min(cw, Math.ceil(Math.max(...ps.map(q => q[0]))) + 2), ey = Math.min(ch, Math.ceil(Math.max(...ps.map(q => q[1]))) + 2)
      if (ex <= sx || ey <= sy) continue
      if (R.clip) { // batas halaman dihitung langsung di koordinat layar agar angka tetap kecil
        g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.beginPath()
        R.clip.forEach(([x, y], i) => { const X = D[0] * x + D[2] * y + D[4], Y = D[1] * x + D[3] * y + D[5]; i ? g.lineTo(X, Y) : g.moveTo(X, Y) })
        g.closePath(); g.clip()
      }
      g.setTransform(D[0], D[1], D[2], D[3], D[4] + D[0] * sx + D[2] * sy, D[5] + D[1] * sx + D[3] * sy)
      g.drawImage(R.canvas, sx, sy, ex - sx, ey - sy, 0, 0, ex - sx, ey - sy)
      if (R.clip) g.restore()
    }
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1
    const cs = [[0, 0], [this.w, 0], [0, this.h], [this.w, this.h]].map(([x, y]) => this.screenToMerc(x, y))
    P.request({ x0: Math.min(...cs.map(q => q.x)), y0: Math.min(...cs.map(q => q.y)), x1: Math.max(...cs.map(q => q.x)), y1: Math.max(...cs.map(q => q.y)), ws, k: Math.min(2, this.dpr) })
  }
  _bind () {
    const el = this.host
    let start = null, moved = false, lastTap = 0, pinch = null, lp = 0
    el.addEventListener('pointerdown', e => {
      el.setPointerCapture(e.pointerId); this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      moved = false; this._zoomId = (this._zoomId || 0) + 1; this._zoomTo = null // sentuhan menghentikan animasi zoom
      if (this.pointers.size === 1) {
        start = { x: e.clientX, y: e.clientY }
        clearTimeout(lp); lp = setTimeout(() => { if (!moved && this.pointers.size === 1 && this.onLongPress) { const r = el.getBoundingClientRect(); moved = true; this.onLongPress(start.x - r.left, start.y - r.top, this.toLatLon(start.x - r.left, start.y - r.top)) } }, 650)
      }
      if (this.pointers.size === 2) { pinch = this._pinchState(); clearTimeout(lp) }
    })
    el.addEventListener('pointermove', e => {
      const p = this.pointers.get(e.pointerId); if (!p) return
      const r = el.getBoundingClientRect()
      if (this.pointers.size === 1) {
        if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 7) { moved = true; clearTimeout(lp) }
        if (moved) { this.panBy(-(e.clientX - p.x), -(e.clientY - p.y)); this.onUserMove && this.onUserMove() }
      }
      p.x = e.clientX; p.y = e.clientY
      if (this.pointers.size === 2 && pinch) {
        moved = true
        const now = this._pinchState()
        let da = ((now.a - pinch.a) * 180 / Math.PI + 540) % 360 - 180
        if (!pinch.rotating && Math.abs(da) > 12 && this.rotatable !== false) { pinch.rotating = true; pinch.a = now.a; pinch.bearing = this.bearing; da = 0; this.onUserRotate && this.onUserRotate() }
        if (pinch.rotating) { let b = pinch.bearing - da; if (Math.abs(((b + 540) % 360) - 180) < 4) b = 0; this.setBearing(b, now.x - r.left, now.y - r.top) }
        this.zoomAround(now.x - r.left, now.y - r.top, pinch.zoom + Math.log2(now.d / pinch.d))
        this.panBy(-(now.x - pinch.x), -(now.y - pinch.y)); pinch.x = now.x; pinch.y = now.y
        this.onUserMove && this.onUserMove()
      }
    })
    const up = e => {
      if (!this.pointers.has(e.pointerId)) return
      this.pointers.delete(e.pointerId); clearTimeout(lp)
      if (this.pointers.size < 2) pinch = null
      if (this.pointers.size === 1) moved = true
      if (this.pointers.size === 0 && !moved && start) {
        const r = el.getBoundingClientRect(), now = performance.now(), sx = e.clientX - r.left, sy = e.clientY - r.top
        if (now - lastTap < 300) { this.animateZoom(1, sx, sy); lastTap = 0 } else { lastTap = now; setTimeout(() => { if (lastTap === now) this.onTap && this.onTap(sx, sy, this.toLatLon(sx, sy)) }, 260) }
      }
    }
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', e => { e.preventDefault(); const r = el.getBoundingClientRect(); this.zoomAround(e.clientX - r.left, e.clientY - r.top, this.zoom - e.deltaY * 0.0025); this.onUserMove && this.onUserMove() }, { passive: false })
  }
  _pinchState () { const [a, b] = [...this.pointers.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), a: Math.atan2(b.y - a.y, b.x - a.x), zoom: this.zoom, bearing: this.bearing } }
}

// Unduh tile area terlihat untuk dipakai offline
function areaJobs (map, maxExtra) {
  const spec = BASEMAPS[map.base], jobs = new Map()
  const z0 = Math.max(1, Math.floor(map.zoom)), z1 = Math.min(18, z0 + maxExtra)
  const cs = [[0, 0], [map.w, 0], [0, map.h], [map.w, map.h]].map(([x, y]) => map.screenToMerc(x, y))
  const a = { x: Math.min(...cs.map(c => c.x)), y: Math.min(...cs.map(c => c.y)) }, b = { x: Math.max(...cs.map(c => c.x)), y: Math.max(...cs.map(c => c.y)) }
  for (const L of spec.layers) for (let z = z0; z <= z1; z++) {
    const zz = Math.min(z, L.native || L.max), n = Math.pow(2, zz)
    for (let x = Math.floor(a.x * n); x <= Math.floor(b.x * n); x++) for (let y = Math.max(0, Math.floor(a.y * n)); y <= Math.min(n - 1, Math.floor(b.y * n)); y++) {
      const wx = ((x % n) + n) % n; jobs.set(L.id + '/' + zz + '/' + wx + '/' + y, [L, zz, wx, y])
    }
  }
  return [...jobs.entries()]
}
async function downloadArea (map, maxExtra, onProgress, signal) {
  const jobs = areaJobs(map, maxExtra)
  if (jobs.length > 6000) throw new Error('Area terlalu luas (' + jobs.length + ' tile). Perbesar peta dulu.')
  let done = 0, saved = 0; const total = jobs.length
  const worker = async () => {
    while (jobs.length) {
      if (signal && signal.aborted) return
      const [k, [L, z, x, y]] = jobs.pop()
      try { const r = await fetch(tileUrl(L.url, z, x, y), { mode: 'cors' }); if (r.ok) { await DB.put('tiles', { k, blob: await r.blob(), t: Date.now() }); saved++ } } catch {}
      onProgress && onProgress(++done, total)
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()])
  return saved
}
const countArea = (map, maxExtra) => areaJobs(map, maxExtra).length

window.TileMap = TileMap
window.BASEMAPS = BASEMAPS
window.Merc = { project, unproject, TILE }
window.Offline = { downloadArea, countArea }
})()
