// Stempel foto: teks saja (tanpa kotak latar, peta kecil, kompas, logo).
// Huruf putih dengan garis tepi gelap tipis agar terbaca di atas daun terang maupun langit.
'use strict'
;(() => {
const BASE = { jenis: true, coord: true, acc: true, time: true, project: true, note: true, fmt: 'dd', pos: 'bl', size: 'm' }
let pref = { ...BASE, ...Prefs.get('stamp3', {}) }

function lines (p, o, ctx) {
  const L = []
  if (o.jenis) L.push(p.cat + ' · ' + p.code)
  if (o.coord && p.lat != null) {
    if (o.fmt === 'utm') L.push(Geo.utm(p.lat, p.lon).text)
    else if (o.fmt === 'dms') L.push(Geo.dms(p.lat, true) + '  ' + Geo.dms(p.lon, false))
    else L.push(p.lat.toFixed(6) + '  ' + p.lon.toFixed(6) + (o.acc && p.acc != null ? '  ±' + Math.round(p.acc) + ' m' : ''))
    if (o.acc && p.acc != null && o.fmt !== 'dd') L[L.length - 1] += '  ±' + Math.round(p.acc) + ' m'
  }
  if (o.time) { const d = new Date(p.epoch); L.push(d.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Makassar' }) + '  ' + d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Asia/Makassar' }).replace(/\./g, ':') + ' WITA') }
  if (o.project) { const t = [ctx.project, ctx.block].filter(Boolean).join(' · '); if (t) L.push(t) }
  if (o.note && p.note) L.push(p.note)
  return L
}

// gambar foto + stempel ke kanvas; lebar keluaran = lebar asli (maks 4000 px)
function paint (img, p, o, ctx, canvas, maxW = 4000) {
  const s = Math.min(1, maxW / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height))
  const W = Math.round((img.naturalWidth || img.width) * s), H = Math.round((img.naturalHeight || img.height) * s)
  canvas.width = W; canvas.height = H
  const g = canvas.getContext('2d'); g.drawImage(img, 0, 0, W, H)
  const L = lines(p, o, ctx); if (!L.length) return canvas
  const fs = Math.round(Math.min(W, H) * ({ s: 0.028, m: 0.036, l: 0.046 }[o.size] || 0.036)), lh = fs * 1.3, m = Math.round(fs * 0.9)
  g.textBaseline = 'alphabetic'; g.lineJoin = 'round'
  const right = o.pos === 'br'
  g.textAlign = right ? 'right' : 'left'
  const x = right ? W - m : m
  L.forEach((t, i) => {
    const y = H - m - (L.length - 1 - i) * lh
    g.font = (i === 0 && o.jenis ? '700 ' : '500 ') + fs + 'px Roboto, "Segoe UI", sans-serif'
    g.lineWidth = Math.max(2, fs * 0.16); g.strokeStyle = 'rgba(0,0,0,0.75)'; g.strokeText(t, x, y)
    g.fillStyle = '#ffffff'; g.fillText(t, x, y)
  })
  return canvas
}

function settings (onSave) {
  const sw = (k, t) => '<label class="row line">' + t + '<input type=checkbox data-k="' + k + '"' + (pref[k] ? ' checked' : '') + '></label>'
  const sel = (k, t, opts) => '<label class="row line">' + t + '<select data-k="' + k + '">' + Object.entries(opts).map(([v, n]) => '<option value="' + v + '"' + (pref[k] === v ? ' selected' : '') + '>' + n + '</option>').join('') + '</select></label>'
  sheet('Stempel foto', '<p class=muted>Teks putih di pojok foto, tanpa latar. Dipasang pada foto saat diekspor; foto asli tetap tersimpan.</p>' +
    sw('jenis', 'Jenis & ID') + sw('coord', 'Koordinat') + sw('acc', 'Akurasi GPS') + sw('time', 'Tanggal & jam') + sw('project', 'Proyek & blok') + sw('note', 'Catatan') +
    sel('fmt', 'Format koordinat', { dd: 'Desimal', dms: 'Derajat-menit-detik', utm: 'UTM' }) + sel('pos', 'Posisi', { bl: 'Kiri bawah', br: 'Kanan bawah' }) + sel('size', 'Ukuran huruf', { s: 'Kecil', m: 'Sedang', l: 'Besar' }) +
    '<button class="primary wide" data-act="closeSheet" id=stampSave>Simpan</button>')
  $('sheet').querySelectorAll('[data-k]').forEach(el => { el.onchange = () => { pref[el.dataset.k] = el.type === 'checkbox' ? el.checked : el.value; Prefs.set('stamp3', pref); onSave && onSave() } })
}

window.Stamp = { paint, lines, settings, get pref () { return pref } }
})()
