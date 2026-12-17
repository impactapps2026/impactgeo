// Mode pratinjau: GPS simulasi + data contoh (hanya untuk halaman pratinjau, tidak ikut ke APK)
'use strict'
;(() => {
  const note = document.createElement('div'); note.id = 'demoNote'; note.textContent = 'PRATINJAU · data & GPS contoh'; document.body.append(note)
  // jalur contoh berkelok di dalam peta GeoPDF contoh
  const path = []
  for (let k = 0; k <= 90; k++) { const t = k / 90; path.push({ lat: -1.3955 + 0.0105 * t + 0.0011 * Math.sin(t * 9), lon: 120.7445 + 0.0108 * t + 0.0009 * Math.cos(t * 7) }) }
  // GPS simulasi berjalan bolak-balik di jalur
  let step = 60, dir = 1
  const watchers = new Map(); let wid = 0
  const tick = () => {
    step += dir; if (step >= path.length - 1 || step <= 0) dir = -dir
    const a = path[step], pos = { coords: { latitude: a.lat + (Math.random() - 0.5) * 0.00002, longitude: a.lon + (Math.random() - 0.5) * 0.00002, accuracy: 3 + Math.random() * 3, altitude: 410 + step * 0.4, speed: 1.2, heading: null }, timestamp: Date.now() }
    for (const cb of watchers.values()) cb(pos)
  }
  setInterval(tick, 1500)
  const geo = { watchPosition (ok) { const id = ++wid; watchers.set(id, ok); setTimeout(tick, 300); return id }, clearWatch (id) { watchers.delete(id) }, getCurrentPosition (ok) { setTimeout(() => ok({ coords: { latitude: path[step].lat, longitude: path[step].lon, accuracy: 4, altitude: 420 }, timestamp: Date.now() }), 200) } }
  try { Object.defineProperty(navigator, 'geolocation', { value: geo, configurable: true }) } catch {}

  async function photo (hue, label) {
    const c = document.createElement('canvas'); c.width = 1600; c.height = 1200; const g = c.getContext('2d')
    const gr = g.createLinearGradient(0, 0, 0, 1200); gr.addColorStop(0, `hsl(${hue},45%,62%)`); gr.addColorStop(1, `hsl(${hue + 20},50%,24%)`); g.fillStyle = gr; g.fillRect(0, 0, 1600, 1200)
    for (let i = 0; i < 26; i++) { g.save(); g.translate(800 + Math.cos(i) * 260, 640 + Math.sin(i * 1.7) * 200); g.rotate(i); g.fillStyle = `hsla(${hue + 10},55%,${30 + (i % 5) * 7}%,.9)`; g.beginPath(); g.ellipse(0, 0, 210, 70, 0, 0, 7); g.fill(); g.restore() }
    g.fillStyle = '#4a3320'; g.fillRect(780, 700, 40, 500)
    g.fillStyle = '#fff8'; g.font = 'bold 60px sans-serif'; g.fillText(label, 60, 110)
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85))
    const t = document.createElement('canvas'); t.width = 320; t.height = 240; t.getContext('2d').drawImage(c, 0, 0, 320, 240)
    return { bytes: new Uint8Array(await blob.arrayBuffer()), thumb: t.toDataURL('image/jpeg', 0.7) }
  }

  window.IG_BEFORE_INIT = async () => {
    if ((await DB.all('projects')).length) return
    const pid = await DB.put('projects', { name: 'Rehab DAS Mayoa', block: 'Blok A · Poso', created: Date.now() - 864e5, fields: [{ name: 'KONDISI', type: 'choice', options: ['Hidup', 'Merana', 'Mati'] }, { name: 'TINGGI_CM', type: 'number', options: [] }] })
    Prefs.set('proj', pid); Prefs.set('set3', { staff: 'Petugas Contoh', coordFmt: 'dd', accLimit: 50, minDist: 3, big: false, stampOn: true })
    const t0 = Date.now() - 3 * 3600e3, pts = path.slice(0, 70).map((p, k) => ({ lat: p.lat, lon: p.lon, acc: 4, alt: 410 + k * 0.4, t: t0 + k * 20000, seg: 0 }))
    let dist = 0; for (let k = 1; k < pts.length; k++) dist += Geo.dist(pts[k - 1], pts[k])
    const tid = await DB.put('tracks', { projectId: pid, name: 'Jalur pagi 17 Des', started: t0, ended: t0 + 70 * 20000, distance: dist, activeMs: 70 * 20000, state: 3 })
    await DB.putMany('points', pts.map(p => ({ ...p, trackId: tid })))
    const marks = [['Patok P1', 'Patok', 12], ['Sumber air', 'Air', 35], ['Batas blok timur', 'Batas', 64]]
    for (const [name, cat, k] of marks) await DB.put('marks', { projectId: pid, name, cat, note: '', lat: path[k].lat + 0.0002, lon: path[k].lon - 0.0002, acc: 3.1, alt: 415, epoch: t0 + k * 20000, nAvg: 12 })
    const ph = [[0, 8, 110, 'Durian'], [0, 20, 100, 'Durian'], [2, 28, 80, 'Mangga'], [3, 40, 140, 'Manggis'], [5, 50, 95, 'Pala'], [7, 58, 125, 'Meranti']]
    let n = 0
    for (const [i, k, hue, lab] of ph) {
      const im = await photo(hue, lab), p = { n: ++n, projectId: pid, i, epoch: t0 + k * 20000, lat: path[k].lat, lon: path[k].lon, acc: 4, alt: 412, heading: 90, note: '', extra: { KONDISI: 'Hidup', TINGGI_CM: 40 + k }, thumb: im.thumb, w: 1600, h: 1200, src: 'kamera' }
      p.blob = new Blob([Exif.write(im.bytes, { ...p, desc: lab + ' | Rehab DAS Mayoa' })], { type: 'image/jpeg' })
      await DB.put('photos', p)
    }
    Prefs.set('maxN', n)
    try {
      const r = await fetch('demo/GeoPDF_Blok_A.pdf'), blob = await r.blob()
      const id = await DB.put('docs', { name: 'GeoPDF Blok A (contoh)', size: blob.size, added: Date.now(), star: true, page: 1, blob, processing: true })
      const r2 = await fetch('demo/Peta_tanpa_georeferensi.pdf'), b2 = await r2.blob()
      await DB.put('docs', { name: 'Peta tanpa georeferensi (contoh)', size: b2.size, added: Date.now() - 1000, star: false, page: 1, blob: b2, processing: true })
      // buka GeoPDF begitu selesai diproses
      const wait = setInterval(() => { const d = S.docs.find(x => x.id === id); if (d && d.georef) { clearInterval(wait); const pg = page; openDoc(id).then(() => go(pg)) } }, 700)
    } catch (e) { console.warn(e) }
  }
})()
