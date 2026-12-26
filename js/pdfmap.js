// Peta PDF seperti Avenza: impor, baca georeferensi GeoPDF (ISO 32000 /VP-/GPTS dan OGC /LGIDict),
// gambar per ubin (tile) sesuai zoom, dekoder JPEG2000 & JBIG2 (wasm), ikat manual 2+ titik.
'use strict'
;(() => {
const abs = p => new URL(p, location.href).href
let pdfjs = null
async function lib () {
  if (!pdfjs) {
    pdfjs = await import('../lib/pdfjs/pdf.min.mjs')
    pdfjs.GlobalWorkerOptions.workerSrc = abs('lib/pdfjs/pdf.worker.min.mjs')
  }
  return pdfjs
}
const OPTS = () => ({ wasmUrl: abs('lib/pdfjs/wasm/'), standardFontDataUrl: abs('lib/pdfjs/standard_fonts/'), cMapUrl: abs('lib/pdfjs/cmaps/'), cMapPacked: true, iccUrl: abs('lib/pdfjs/iccs/'), isEvalSupported: false, useSystemFonts: true, enableXfa: false, disableAutoFetch: true, stopAtErrors: false, maxImageSize: -1, canvasMaxAreaInBytes: -1 })

// ---------- matriks 2x3 [a,b,c,d,e,f]: x' = a x + c y + e ; y' = b x + d y + f ----------
const M = {
  mul: (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]],
  inv: m => { const d = m[0] * m[3] - m[1] * m[2]; return [m[3] / d, -m[1] / d, -m[2] / d, m[0] / d, (m[2] * m[5] - m[3] * m[4]) / d, (m[1] * m[4] - m[0] * m[5]) / d] },
  ap: (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
}
// Cocokkan transformasi src→dst. 2 titik: similaritas; ≥3: afin kuadrat terkecil.
function fit (src, dst) {
  const n = src.length
  if (n === 2) {
    const [p, q] = src, [P, Q] = dst
    const sx = q[0] - p[0], sy = q[1] - p[1], dx = Q[0] - P[0], dy = Q[1] - P[1], den = sx * sx + sy * sy
    const a = (sx * dx + sy * dy) / den, b = (sx * dy - sy * dx) / den
    return [a, b, -b, a, P[0] - a * p[0] + b * p[1], P[1] - b * p[0] - a * p[1]]
  }
  let s = [0, 0, 0, 0, 0, 0, 0, 0, 0], rx = [0, 0, 0], ry = [0, 0, 0]
  for (let i = 0; i < n; i++) {
    const v = [src[i][0], src[i][1], 1]
    for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) s[r * 3 + c] += v[r] * v[c]; rx[r] += v[r] * dst[i][0]; ry[r] += v[r] * dst[i][1] }
  }
  const solve = (A, b) => { // Cramer 3x3
    const det = m => m[0] * (m[4] * m[8] - m[5] * m[7]) - m[1] * (m[3] * m[8] - m[5] * m[6]) + m[2] * (m[3] * m[7] - m[4] * m[6])
    const D = det(A); return [0, 1, 2].map(k => { const m = A.slice(); for (let r = 0; r < 3; r++) m[r * 3 + k] = b[r]; return det(m) / D })
  }
  const X = solve(s, rx), Y = solve(s, ry)
  return [X[0], Y[0], X[1], Y[1], X[2], Y[2]]
}
const residual = (T, src, dst) => Math.max(...src.map((p, i) => { const q = M.ap(T, p[0], p[1]); return Math.hypot(q[0] - dst[i][0], q[1] - dst[i][1]) }))

// ---------- baca georeferensi ----------
async function readGeoref (bytes, pageIndex = 0) {
  try {
    const { PDFDocument, PDFName, PDFArray, PDFDict, PDFNumber, PDFString, PDFHexString } = PDFLib
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false, throwOnInvalidObject: false })
    const page = doc.getPage(pageIndex), node = page.node
    const nums = a => a ? a.asArray().map(o => { const v = node.context.lookup(o); return v instanceof PDFNumber ? v.asNumber() : NaN }) : null
    const str = o => o instanceof PDFString || o instanceof PDFHexString ? o.decodeText() : o ? String(o) : ''
    // 1) ISO 32000: /VP → /Measure /GEO
    const vps = node.lookupMaybe(PDFName.of('VP'), PDFArray)
    const cands = []
    if (vps) for (let i = 0; i < vps.size(); i++) {
      const vp = vps.lookupMaybe(i, PDFDict); if (!vp) continue
      const ms = vp.lookupMaybe(PDFName.of('Measure'), PDFDict); if (!ms) continue
      if (String(ms.get(PDFName.of('Subtype'))) !== '/GEO') continue
      const bbox = nums(vp.lookupMaybe(PDFName.of('BBox'), PDFArray)), gpts = nums(ms.lookupMaybe(PDFName.of('GPTS'), PDFArray))
      const lpts = nums(ms.lookupMaybe(PDFName.of('LPTS'), PDFArray)) || nums(ms.lookupMaybe(PDFName.of('Bounds'), PDFArray)) || [0, 0, 0, 1, 1, 1, 1, 0]
      if (!bbox || !gpts || gpts.length < 4) continue
      // BBox dipakai apa adanya: ArcGIS menulisnya [kiri atas kanan bawah], jadi LPTS y=0 berarti tepi ATAS. Mengurutkannya membuat peta terbalik.
      let [x0, y0, x1, y1] = bbox
      const geo = [], pts = () => geo.map((_, i) => [x0 + lpts[2 * i] * (x1 - x0), y0 + lpts[2 * i + 1] * (y1 - y0)])
      for (let k = 0; k + 1 < gpts.length && k + 1 < lpts.length; k += 2) geo.push({ lat: gpts[k], lon: gpts[k + 1] })
      let pagePts = pts()
      // peta yang benar tidak pernah tercermin; bila tercermin berarti pembuat PDF memakai urutan BBox sebaliknya
      if (mirrored(pagePts, geo)) { [y0, y1] = [y1, y0]; pagePts = pts() }
      const gcs = ms.lookupMaybe(PDFName.of('GCS'), PDFDict)
      cands.push({ area: Math.abs((x1 - x0) * (y1 - y0)), pagePts, geo, name: str(vp.lookupMaybe(PDFName.of('Name'), PDFString) || ''), crs: gcs ? str(gcs.lookupMaybe(PDFName.of('WKT'), PDFString)).slice(0, 80) : '' })
    }
    if (cands.length) { cands.sort((a, b) => b.area - a.area); const c = cands[0]; return { source: 'GeoPDF (ISO 32000)', pagePts: c.pagePts, geo: c.geo, frame: c.name, crs: c.crs } }
    // 2) OGC / TerraGo: /LGIDict dengan /CTM + /Projection
    let lgi = node.lookupMaybe(PDFName.of('LGIDict'), PDFDict) || node.lookupMaybe(PDFName.of('LGIDict'), PDFArray)
    if (lgi instanceof PDFArray) lgi = lgi.lookupMaybe(0, PDFDict)
    if (lgi) {
      const ctm = nums(lgi.lookupMaybe(PDFName.of('CTM'), PDFArray))
      const proj = lgi.lookupMaybe(PDFName.of('Projection'), PDFDict)
      const ptype = proj ? str(proj.lookupMaybe(PDFName.of('ProjectionType'), PDFString)) : ''
      if (ctm && ctm.length === 6) {
        let toLL = (x, y) => ({ lat: y, lon: x })
        if (/^UT/.test(ptype)) {
          const zone = proj.lookupMaybe(PDFName.of('Zone'), PDFNumber)?.asNumber(), hemi = str(proj.lookupMaybe(PDFName.of('Hemisphere'), PDFString))
          const def = '+proj=utm +zone=' + zone + (hemi === 'S' ? ' +south' : '') + ' +datum=WGS84 +units=m'
          toLL = (x, y) => { const [lon, lat] = proj4(def, 'EPSG:4326', [x, y]); return { lat, lon } }
        }
        const mb = page.getMediaBox(), pagePts = [[mb.x, mb.y], [mb.x + mb.width, mb.y], [mb.x + mb.width, mb.y + mb.height], [mb.x, mb.y + mb.height]]
        const geo = pagePts.map(([x, y]) => toLL(ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]))
        if (/^(UT|GEOGRAPHIC|$)/.test(ptype)) return { source: 'GeoPDF (OGC)', pagePts, geo, frame: '', crs: ptype || 'GEOGRAPHIC' }
      }
    }
  } catch (e) { console.warn('georef', e) }
  return null
}
// Bangun transformasi halaman↔merkator dari titik ikat
const mirrored = (pagePts, geo) => { if (geo.length < 3) return false; const B = buildTransform(pagePts, geo).B; return B[0] * B[3] - B[1] * B[2] > 0 } // y halaman ke atas, y merkator ke bawah → normalnya negatif
function buildTransform (pagePts, geo) {
  const merc = geo.map(g => { const p = Merc.project(g.lat, g.lon); return [p.x, p.y] })
  // 2 titik memakai similaritas (tanpa cermin): balik dulu y halaman karena y merkator mengarah ke bawah
  const B = pagePts.length === 2 ? M.mul(fit(pagePts.map(([x, y]) => [x, -y]), merc), [1, 0, 0, -1, 0, 0]) : fit(pagePts, merc) // halaman → merkator
  return { B, err: residual(B, pagePts, merc) }
}


// ---------- buka PDF sebagai lapisan peta ----------
const cache = new Map() // docId → {pdf, pages}
async function openDoc (doc) {
  if (cache.has(doc.id)) return cache.get(doc.id)
  const P = await lib()
  const data = new Uint8Array(await doc.blob.arrayBuffer())
  const task = P.getDocument({ ...OPTS(), data }), pdf = await task.promise
  const entry = { pdf, task, pages: new Map() }
  for (const [k, v] of cache) { if (k !== doc.id) { v.task.destroy(); cache.delete(k) } } // satu PDF aktif agar memori aman
  cache.set(doc.id, entry)
  return entry
}
async function getPage (entry, n) { if (!entry.pages.has(n)) entry.pages.set(n, await entry.pdf.getPage(n)); return entry.pages.get(n) }

// Transformasi semu untuk PDF tanpa georeferensi: halaman di sekitar (0,0), 1 pt ≈ 1 px pada zoom 18
function pseudoB (page) {
  const [x0, y0, x1, y1] = page.view, u = 1 / (256 * Math.pow(2, 18))
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  return [u, 0, 0, -u, 0.5 - cx * u, 0.5 + cy * u]
}

async function makeLayer (doc, opts = {}) {
  const entry = await openDoc(doc), pageNo = doc.page || 1
  const page = await getPage(entry, pageNo)
  const geo = !!(doc.georef && doc.georef.B)
  const B = geo ? doc.georef.B : pseudoB(page) // halaman (pt) → merkator
  const V1 = page.getViewport({ scale: 1 }) // memperhitungkan /Rotate & MediaBox
  const V1inv = M.inv(V1.transform)
  // batas halaman di merkator
  const [vx0, vy0, vx1, vy1] = page.view
  const corners = [[vx0, vy0], [vx1, vy0], [vx1, vy1], [vx0, vy1]].map(([x, y]) => M.ap(B, x, y))
  const bounds = [Math.min(...corners.map(c => c[0])), Math.min(...corners.map(c => c[1])), Math.max(...corners.map(c => c[0])), Math.max(...corners.map(c => c[1]))]
  // gambar ringkas seluruh halaman (maks ~4 MP)
  const ovScale = Math.min(2048 / Math.max(V1.width, V1.height), Math.sqrt(4e6 / (V1.width * V1.height)))
  const ovVp = page.getViewport({ scale: ovScale })
  const ov = document.createElement('canvas'); ov.width = Math.ceil(ovVp.width); ov.height = Math.ceil(ovVp.height)
  const ovMatrix = M.mul(B, M.inv(ovVp.transform)) // piksel overview → merkator
  const detB = Math.sqrt(Math.abs(B[0] * B[3] - B[1] * B[2])) // merkator per pt
  const ovPxPerPt = ovScale
  const zFor = pxPerPt => Math.log2(pxPerPt / (detB * 256))
  let detail = null, job = null, jobBox = null, timer = 0, lastKey = '', disposed = false
  const pageClip = corners // batas halaman (merkator) agar area di luar halaman tidak tertutup
  async function renderDetail (v) {
    if (disposed) return
    let x0 = Math.max(v.x0, bounds[0]), y0 = Math.max(v.y0, bounds[1]), x1 = Math.min(v.x1, bounds[2]), y1 = Math.min(v.y1, bounds[3])
    if (x1 <= x0 || y1 <= y0) return
    let s = v.ws * v.k // piksel per satuan merkator
    if (s * detB <= ovPxPerPt * 1.2) { if (detail) { detail = null; layer.onUpdate && layer.onUpdate() } return } // gambar ringkas sudah cukup tajam
    s = Math.min(s, 10 / detB) // maks 10 px per pt
    const padX = (x1 - x0) * 0.15, padY = (y1 - y0) * 0.15 // sedikit lebih luas agar geser kecil tetap tajam
    x0 = Math.max(bounds[0], x0 - padX); x1 = Math.min(bounds[2], x1 + padX); y0 = Math.max(bounds[1], y0 - padY); y1 = Math.min(bounds[3], y1 + padY)
    let W = (x1 - x0) * s, H = (y1 - y0) * s
    if (W * H > 5e6) { const f = Math.sqrt(5e6 / (W * H)); s *= f; W *= f; H *= f }
    W = Math.max(1, Math.ceil(W)); H = Math.max(1, Math.ceil(H))
    const c = document.createElement('canvas'); c.width = W; c.height = H
    const T = M.mul(M.mul([s, 0, 0, s, -x0 * s, -y0 * s], B), V1inv)
    const task = page.render({ canvas: c, viewport: V1, transform: T, background: 'white' })
    job = task; jobBox = { x0, y0, x1, y1, s }
    try { await task.promise } catch (e) { c.width = c.height = 0; if (job === task) job = null; return }
    if (job !== task || disposed) { c.width = c.height = 0; return }
    job = null
    if (detail) detail.canvas.width = detail.canvas.height = 0
    detail = { canvas: c, matrix: [1 / s, 0, 0, 1 / s, x0, y0], clip: null, box: { x0, y0, x1, y1, s } }
    layer.onUpdate && layer.onUpdate()
  }
  // apakah kotak gambar b masih cukup untuk tampilan v (mencakup area & ketajamannya)
  const enough = (b, v) => {
    if (!b) return false
    const x0 = Math.max(v.x0, bounds[0]), y0 = Math.max(v.y0, bounds[1]), x1 = Math.min(v.x1, bounds[2]), y1 = Math.min(v.y1, bounds[3])
    if (x1 <= x0 || y1 <= y0) return true
    const e = 1e-12, cap = Math.sqrt(5e6 / ((x1 - x0) * (y1 - y0) * 1.69)) // ketajaman maks yang bisa dicapai untuk area ini
    return b.x0 <= x0 + e && b.y0 <= y0 + e && b.x1 >= x1 - e && b.y1 >= y1 - e && b.s >= Math.min(v.ws * v.k, 10 / detB, cap) * 0.7
  }
  const layer = {
    doc, geo, page, pages: entry.pdf.numPages, bounds, opacity: opts.opacity ?? 1,
    onUpdate: null,
    ready: null,
    maxZoom: Math.floor(zFor(12)),
    pageToMerc: (x, y) => M.ap(B, x, y),
    mercToPage: (mx, my) => M.ap(M.inv(B), mx, my),
    rasters () {
      const out = [{ canvas: ov, matrix: ovMatrix }]
      if (detail) { const inv = M.inv(detail.matrix); detail.clip = pageClip.map(([x, y]) => M.ap(inv, x, y)); out.push(detail) }
      return out
    },
    request (v) {
      const key = [v.x0, v.y0, v.x1, v.y1].map(n => n.toPrecision(8)).join() + v.k
      if (key === lastKey) return
      lastKey = key; clearTimeout(timer)
      if (job ? enough(jobBox, v) : detail && enough(detail.box, v)) return
      if (job) { try { job.cancel() } catch {} job = null }
      timer = setTimeout(() => renderDetail(v), 280)
    },
    dispose () { disposed = true; clearTimeout(timer); if (job) try { job.cancel() } catch {} if (detail) detail.canvas.width = detail.canvas.height = 0; detail = null; ov.width = ov.height = 0 }
  }
  layer.ready = page.render({ canvas: ov, viewport: ovVp, background: 'white' }).promise.then(() => { layer.onUpdate && layer.onUpdate() })
  return layer
}

// Pratinjau kecil + jumlah halaman; dokumen sementara langsung ditutup agar peta aktif tidak terganggu
async function thumbnail (doc) {
  const P = await lib()
  const task = P.getDocument({ ...OPTS(), data: new Uint8Array(await doc.blob.arrayBuffer()) }), pdf = await task.promise
  try {
    const page = await pdf.getPage(doc.page || 1)
    const v = page.getViewport({ scale: 1 }), s = 220 / Math.max(v.width, v.height), vp = page.getViewport({ scale: s })
    const c = document.createElement('canvas'); c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height)
    await page.render({ canvas: c, viewport: vp, background: 'white' }).promise
    return { thumb: c.toDataURL('image/jpeg', 0.75), pages: pdf.numPages, view: page.view }
  } finally { task.destroy() }
}
const forget = id => { const e = cache.get(id); if (e) { e.task.destroy(); cache.delete(id) } }

function closeAll () { for (const v of cache.values()) v.task.destroy(); cache.clear() }

window.PdfMap = { lib, readGeoref, buildTransform, makeLayer, thumbnail, closeAll, forget, M, fit }
})()
