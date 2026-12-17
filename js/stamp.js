// Stempel foto geotag dan Studio Stempel.
;(() => {
'use strict'

const STAMP_BASE = { gps: true, clock: true, plant: true, project: true, accuracy: true, elev: false, bearing: false, speed: false, progress: false, day: false, map: false, compass: false, showlogo: true, display: 'dd', fmt: '0', zone: '8', hour: '24', pos: 'bl', dock: 'tr', size: 30, alpha: 76, ink: 100, badge: 155, zoom: 2, fade: 95, font: 'sans-serif', color: '#ffffff', bg: '#11132f', accent: '#b999ff', note: '', staff: '', village: '', phase: '', org: '', team: '', extra: '', logo: '' }
let stampPref = { ...STAMP_BASE, ...Prefs.get('stamp', {}) }
let stampLogo = new Image()
if (stampPref.logo) stampLogo.src = stampPref.logo

const STAMP_TITLES = { gps: 'Koordinat WGS 84', accuracy: 'Akurasi GPS', elev: 'Elevasi GPS', bearing: 'Arah (azimut)', speed: 'Kecepatan', progress: 'Jarak & durasi tracking', plant: 'Jenis tanaman & ID', project: 'Proyek & blok', clock: 'Tanggal & waktu', day: 'Nama hari', map: 'Peta kecil · jalur & posisi', compass: 'Kompas arah', showlogo: 'Tampilkan logo unggahan' }
const DATE_FMT = ['DD/MM/YYYY', 'DD-MM-YYYY', 'YYYY-MM-DD', 'DD MMM YYYY', 'DD MMMM YYYY', 'MM/DD/YYYY', 'YYYY.MM.DD', 'DD.MM.YY', 'Jam saja', 'Tanggal saja']

function stampTime (p, o) {
  const t = new Date(p.epoch + Number(o.zone) * 3600000), pad = n => String(n).padStart(2, '0'), m = t.getUTCMonth(), y = t.getUTCFullYear(), h = t.getUTCHours(), a = pad(t.getUTCDate()), b = pad(m + 1), nm = 'Januari Februari Maret April Mei Juni Juli Agustus September Oktober November Desember'.split(' ')[m]
  const ds = [a + '/' + b + '/' + y, a + '-' + b + '-' + y, y + '-' + b + '-' + a, a + ' ' + nm.slice(0, 3) + ' ' + y, a + ' ' + nm + ' ' + y, b + '/' + a + '/' + y, y + '.' + b + '.' + a, a + '.' + b + '.' + String(y).slice(2), '', a + ' ' + nm + ' ' + y][o.fmt]
  const tm = pad(o.hour === '12' ? (h % 12 || 12) : h) + ':' + pad(t.getUTCMinutes()) + (o.hour === 'short' ? '' : ':' + pad(t.getUTCSeconds())) + (o.hour === '12' ? (h >= 12 ? ' PM' : ' AM') : '')
  return (o.day ? 'Minggu Senin Selasa Rabu Kamis Jumat Sabtu'.split(' ')[t.getUTCDay()] + ', ' : '') + ds + (o.fmt === '9' ? '' : '  ' + tm + ' ' + ({ 7: 'WIB', 8: 'WITA', 9: 'WIT', 0: 'UTC' })[o.zone])
}

// p: {epoch, lat, lon, acc, alt, heading, speed, dist, dur, i, img, code}
function paintStamp (p, o, c, logo = stampLogo) {
  const im = p.img; if (!im || !im.naturalWidth) return
  c.width = 1080; c.height = Math.max(380, Math.round(1080 * im.naturalHeight / im.naturalWidth))
  const x = c.getContext('2d'), H = c.height, S = App.session
  const lines = [o.plant ? App.cats[p.i] + '   ·   ' + (p.code || App.nextCode(p.i)) : App.title()]
  if (o.project) lines.push([S.project, S.block].filter(Boolean).join(' · ') || App.title())
  if (o.clock) lines.push(stampTime(p, o))
  if (o.gps) {
    if (p.lat == null) lines.push('Koordinat tidak tersedia')
    else {
      if (o.display !== 'utm') lines.push('WGS 84   ' + (o.display === 'dms' ? Geo.dms(p.lat, true) + '   ' + Geo.dms(p.lon, false) : 'Lat ' + p.lat.toFixed(6) + '°   Lon ' + p.lon.toFixed(6) + '°'))
      if (['both', 'utm'].includes(o.display)) lines.push(Geo.utm(p.lat, p.lon).text)
    }
  }
  const extra = [o.accuracy && p.acc != null ? 'Akurasi ± ' + Math.round(p.acc) + ' m' : '', o.elev && p.alt != null ? 'Elevasi ' + Math.round(p.alt) + ' m' : '', o.bearing && p.heading != null ? 'Arah ' + Math.round(p.heading) + '° ' + Geo.dir8(p.heading) : ''].filter(Boolean)
  if (extra.length) lines.push(extra.join(' · '))
  if (o.speed || o.progress) {
    const t = [o.speed && p.speed != null ? (p.speed * 3.6).toFixed(1).replace('.', ',') + ' km/j' : '', o.progress && p.dist ? Geo.fmtDist(p.dist) + ' / ' + Geo.fmtDur(p.dur || 0) : ''].filter(Boolean)
    if (t.length) lines.push(t.join(' · '))
  }
  for (const [k, t] of Object.entries({ village: 'Lokasi', org: 'Instansi', staff: 'Petugas', team: 'Tim', phase: 'Tahap', note: '', extra: '' })) if ((o[k] || '').trim()) lines.push((t ? t + ' · ' : '') + o[k])
  const icons = [o.map && p.lat != null ? 'map' : '', o.compass && p.heading != null ? 'compass' : '', o.showlogo && logo.naturalWidth ? 'logo' : ''].filter(Boolean)
  const size = Math.min(o.badge, Math.floor(H * 0.27)); let dock = o.dock
  if (o.pos[0] === dock[0]) dock = (dock[0] === 't' ? 'b' : 't') + dock[1]
  const space = icons.length ? size + 20 : 0, fs = Math.min(o.size, Math.floor((H - 58 - space) / (1.32 * lines.length)))
  const font = i => { x.font = (i ? '500 ' : 'bold ') + fs + 'px ' + o.font }
  const w = Math.min(1048, 44 + Math.max(...lines.map((t, i) => { font(i); return x.measureText(t).width }))), h = lines.length * fs * 1.32 + 24
  const l = { l: 16, r: 1064 - w, c: (1080 - w) / 2 }[o.pos[1]]
  const top = o.pos[0] === 't' ? 16 + (dock[0] === 't' ? 0 : 0) : o.pos[0] === 'b' ? H - h - 16 : Math.max(16 + (dock[0] === 't' ? space : 0), Math.min((H - h) / 2, H - h - 16 - (dock[0] === 'b' ? space : 0)))
  x.fillStyle = '#12162b'; x.fillRect(0, 0, 1080, H); x.drawImage(im, 0, 0, 1080, Math.round(1080 * im.naturalHeight / im.naturalWidth))
  x.save(); x.globalAlpha = o.alpha / 100; x.fillStyle = o.bg; x.beginPath(); x.roundRect(l, top, w, h, 14); x.fill(); x.globalAlpha = 1; x.fillStyle = o.accent; x.fillRect(l, top + 12, 5, h - 24); x.shadowColor = '#0009'; x.shadowBlur = 3; x.fillStyle = o.color; x.globalAlpha = o.ink / 100
  lines.forEach((t, i) => { font(i); x.fillText(t, l + 22, top + 12 + fs * (1 + i * 1.32), w - 42) }); x.restore()
  icons.forEach((k, i) => {
    x.save(); x.translate(dock[1] === 'r' ? 1064 - size - i * (size + 10) : 16 + i * (size + 10), dock[0] === 't' ? 16 : H - size - 16); x.scale(size / 160, size / 160)
    x.beginPath(); x.roundRect(0, 0, 160, 160, 17); x.clip(); x.globalAlpha = o.fade / 100; x.fillStyle = k === 'compass' ? '#1b1a39' : 'white'; x.fillRect(0, 0, 160, 160)
    if (k === 'logo') { const z = 148 / Math.max(logo.naturalWidth, logo.naturalHeight); x.drawImage(logo, 80 - logo.naturalWidth * z / 2, 80 - logo.naturalHeight * z / 2, logo.naturalWidth * z, logo.naturalHeight * z) }
    if (k === 'compass') { x.translate(80, 80); x.fillStyle = 'white'; x.font = 'bold 18px sans-serif'; x.textAlign = 'center'; ['U', 'T', 'S', 'B'].forEach((t, j) => x.fillText(t, [0, 65, 0, -65][j], [-57, 6, 71, 6][j])); x.rotate(p.heading * Math.PI / 180); for (const color of ['#ff805b', '#b49bff']) { x.fillStyle = color; x.fill(new Path2D('M0 -49L-13 2L0 -2L13 2Z')); x.rotate(Math.PI) } }
    if (k === 'map') miniMap(x, p, o.zoom)
    x.restore()
  })
}

// Peta kecil vektor: jalur tracking + posisi foto, skala meter
function miniMap (x, p, zoom) {
  x.fillStyle = '#e4eedf'; x.fillRect(0, 0, 160, 160)
  const span = 400 / zoom // meter dari tepi ke tepi
  const mx = 160 / span, cos = Math.cos(p.lat * Math.PI / 180)
  const sx = q => 80 + (q.lon - p.lon) * 111320 * cos * mx, sy = q => 80 - (q.lat - p.lat) * 110540 * mx
  x.strokeStyle = '#cfdcc8'; x.lineWidth = 1
  for (let g = 0; g <= 160; g += 40) { x.beginPath(); x.moveTo(g, 0); x.lineTo(g, 160); x.moveTo(0, g); x.lineTo(160, g); x.stroke() }
  const pts = App.track.filter(q => q.t <= p.epoch + 1000)
  x.lineJoin = x.lineCap = 'round'
  for (const [col, wd] of [['#ffffff', 6], ['#6936d0', 3]]) { x.strokeStyle = col; x.lineWidth = wd; x.beginPath(); pts.forEach((q, i) => (i && !q.seg ? x.lineTo : x.moveTo).call(x, sx(q), sy(q))); x.stroke() }
  x.beginPath(); x.arc(80, 80, 8, 0, 7); x.fillStyle = '#e14425'; x.fill(); x.strokeStyle = 'white'; x.lineWidth = 3; x.stroke()
  const bar = 50 * mx
  x.fillStyle = '#171637'; x.font = 'bold 15px sans-serif'; x.fillText('U ↑', 10, 22); x.fillText('50 m', 10, 144); x.fillRect(10, 148, bar, 3)
}

async function stampedJpeg (p) {
  const c = document.createElement('canvas'); paintStamp(p, stampPref, c)
  return new Promise(resolve => c.toBlob(b => b.arrayBuffer().then(a => resolve(new Uint8Array(a))), 'image/jpeg', 0.92))
}

function stampStudio (sample) {
  let draft = { ...stampPref }, picture = stampLogo
  const p = sample
  const opts = (key, name, values) => '<label>' + name + '<select name="' + key + '">' + Object.entries(values).map(([k, v]) => '<option value="' + k + '">' + v + '</option>').join('') + '</select></label>'
  const checks = keys => keys.split(' ').map(k => '<label class="row line">' + STAMP_TITLES[k] + '<input type=checkbox name="' + k + '"></label>').join('')
  const range = (k, l, a, b) => '<label>' + l + '<input type=range name="' + k + '" min="' + a + '" max="' + b + '"></label>'
  const txt = (k, l) => '<label>' + l + '<input maxlength=48 name="' + k + '" placeholder="Opsional"></label>'
  const group = (n, t) => '<details><summary>' + n + '</summary>' + t + '</details>'
  sheet('Studio stempel', `<div id=studio><div id=look><canvas id=preview></canvas><small>${p.fromAlbum ? 'Foto terakhir' : 'Pratinjau dari kamera'}</small></div>
<form id=opts><div id=presets>${['Ringkas', 'Survei GIS', 'RHL', 'Dokumentasi'].map((n, i) => '<button type=button data-p="' + i + '">' + n + '</button>').join('')}</div>` +
    group('Lokasi & GPS', checks('gps') + opts('display', 'Format koordinat', { dd: 'Derajat desimal', dms: 'Derajat, menit, detik', utm: 'UTM otomatis', both: 'Desimal + UTM' }) + checks('accuracy elev bearing speed progress') + txt('village', 'Desa / kecamatan')) +
    group('Tanggal & waktu', checks('clock day') + opts('fmt', 'Format tanggal', DATE_FMT) + opts('hour', 'Format jam', { 24: '24 jam · detik', 12: '12 jam · AM / PM', short: '24 jam · menit' }) + opts('zone', 'Zona waktu', { 7: 'WIB', 8: 'WITA', 9: 'WIT', 0: 'UTC' })) +
    group('Survei & tanaman', checks('plant project') + txt('phase', 'Tahap kegiatan · P0, P1, P2') + txt('org', 'Instansi') + txt('staff', 'Petugas') + txt('team', 'Tim / petak') + txt('note', 'Catatan') + txt('extra', 'Teks bebas')) +
    group('Peta, kompas & logo', checks('map compass showlogo') + '<label>Logo instansi · PNG atau JPG<input type=file id=uploadLogo accept="image/png,image/jpeg"></label><button type=button id=removeLogo>Hapus logo</button>' + opts('dock', 'Sudut elemen', { tl: 'Kiri atas', tr: 'Kanan atas', bl: 'Kiri bawah', br: 'Kanan bawah' }) + range('badge', 'Ukuran elemen', 90, 210) + range('zoom', 'Perbesaran peta kecil', 1, 8) + range('fade', 'Kepekatan elemen', 35, 100)) +
    group('Tata letak & warna', opts('pos', 'Posisi teks', { tl: 'Kiri atas', tc: 'Tengah atas', tr: 'Kanan atas', cc: 'Tengah', bl: 'Kiri bawah', bc: 'Tengah bawah', br: 'Kanan bawah' }) + opts('font', 'Huruf', { 'sans-serif': 'Sans', serif: 'Serif', monospace: 'Monospace' }) + range('size', 'Ukuran huruf', 22, 44) + range('alpha', 'Kepekatan latar', 0, 100) + range('ink', 'Kepekatan huruf', 50, 100) + ['color', 'bg', 'accent'].map((k, i) => '<label class=row>' + ['Teks', 'Latar', 'Garis aksen'][i] + '<input type=color name="' + k + '"></label>').join('')) +
    '<small id=msg>Stempel dipasang saat foto diekspor (ZIP & PDF). Foto asli tetap tersimpan tanpa stempel.</small><button type=button id=restore class=wide>Kembalikan pengaturan awal</button></form></div><button id=commit class="primary wide">Simpan stempel</button>', 'studio')
  const form = $('opts'), controls = [...form.elements].filter(e => e.name)
  const paint = () => paintStamp(p, draft, $('preview'), picture)
  const sync = () => { controls.forEach(e => { if (e.type === 'checkbox') e.checked = draft[e.name]; else e.value = draft[e.name] }); paint() }
  form.oninput = e => { const u = e.target; if (!u.name) return; draft[u.name] = u.type === 'checkbox' ? u.checked : u.type === 'range' ? +u.value : u.value; paint() }
  form.onsubmit = e => e.preventDefault()
  $('presets').onclick = e => {
    if (!e.target.dataset.p) return
    const i = Number(e.target.dataset.p)
    draft = { ...draft, ...Object.fromEntries(Object.keys(STAMP_TITLES).map(k => [k, false])), plant: true, gps: true, clock: true, display: 'dd', pos: 'bl', dock: 'tr', size: 29, badge: 138, showlogo: true, ...[{ accuracy: true }, { display: 'both', accuracy: true, compass: true, map: true, bearing: true, elev: true, progress: true }, { project: true, accuracy: true, map: true, phase: draft.phase || 'Monitoring RHL' }, { day: true, project: true, fmt: '4', pos: 'bc', map: true, compass: true }][i] }
    sync()
  }
  $('uploadLogo').onchange = async e => {
    const file = e.target.files[0]; if (!file) return
    try {
      const im = await createImageBitmap(file), c = document.createElement('canvas'), z = Math.min(1, 360 / Math.max(im.width, im.height))
      c.width = Math.max(1, im.width * z); c.height = Math.max(1, im.height * z); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height)
      draft.logo = c.toDataURL(); picture = new Image(); picture.src = draft.logo; await picture.decode(); draft.showlogo = true; sync()
    } catch { toast('Pilih logo PNG atau JPG yang dapat dibaca.') }
  }
  $('removeLogo').onclick = () => { picture = new Image(); draft.logo = ''; $('uploadLogo').value = ''; sync() }
  $('restore').onclick = () => { draft = { ...STAMP_BASE }; picture = new Image(); sync() }
  $('commit').onclick = () => { stampPref = draft; stampLogo = picture; Prefs.set('stamp', stampPref); closeSheet(); toast('Stempel disimpan') }
  sync()
}

window.Stamp = { paintStamp, stampedJpeg, stampStudio, get pref () { return stampPref } }
})()
