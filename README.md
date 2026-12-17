# ImpactGeo Studio

Aplikasi survei lapangan dan pemetaan dari CV. Impact Bumi Khatulistiwa.

## Fitur
- **GPS asli**: posisi, akurasi, elevasi, arah, kompas HP
- **Tracking jalur**: jarak & durasi nyata, jeda/lanjut, layar tetap menyala saat merekam
- **Peta dasar**: OpenStreetMap, Satelit (Esri), Satelit + Label; geser, cubit-zoom, ukur jarak & luas
- **Foto geotag**: kamera langsung, per jenis tanaman, stempel koordinat yang bisa diatur
- **Ekspor**: Shapefile (titik foto + jalur), GPX, GeoJSON, CSV, laporan PDF, ZIP foto per jenis
- **Peta PDF**: impor & baca peta PDF di perangkat
- **Data aman**: semua tersimpan di perangkat (IndexedDB), tidak hilang saat aplikasi ditutup

## Memasang
**APK Android**: tab **Actions** → **Build APK Android** → run terbaru → unduh **ImpactGeo-apk** (Artifacts). Ekstrak, pasang `ImpactGeo-v2.0.x.apk`.
Pembaruan berikutnya bisa dipasang langsung di atas versi lama tanpa kehilangan data.

**Browser**: https://impactapps2026.github.io/impactgeo/ (aktifkan GitHub Pages: Settings → Pages → Source: GitHub Actions).

## Struktur
| Folder/file | Isi |
|---|---|
| `index.html`, `css/app.css` | Tampilan |
| `js/app.js` | Logika utama: navigasi, GPS, tracking, kamera, ekspor |
| `js/map.js` | Mesin peta tile (OSM / satelit) |
| `js/geo.js` | Perhitungan jarak, luas, UTM |
| `js/export.js` | Simpan file, GPX, GeoJSON, Shapefile, CSV |
| `js/stamp.js` | Stempel foto & Studio Stempel |
| `js/store.js` | Penyimpanan IndexedDB |
| `lib/` | proj4, fflate, pdf-lib, pdf.js |
| `android-signing/` | Kunci tanda tangan APK (agar update tidak perlu hapus aplikasi) |
