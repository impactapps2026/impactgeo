# ImpactGeo Studio 3.0

Aplikasi survei lapangan dan pemetaan dari CV. Impact Bumi Khatulistiwa. Peta sebagai layar utama, seperti Avenza Maps dan FO Maps.

## Fitur
- **Peta**: OpenStreetMap, Satelit, Satelit + Label; simpan area untuk offline; ukur jarak & luas; kompas
- **Peta PDF / GeoPDF**: impor PDF dari HP; GeoPDF (ISO 32000 dan OGC) langsung menampilkan posisi GPS; PDF biasa bisa diikat ke 2–4 titik koordinat; mendukung JPEG2000 dan file besar (digambar per ubin)
- **Rekam jalur**: tetap merekam saat layar mati (notifikasi tetap); banyak jalur bernama per proyek
- **Titik lapangan**: nama, kategori, catatan, GPS rata-rata 15 detik, navigasi ke titik
- **Foto geotag**: kamera resolusi penuh, senter, zoom; koordinat ditulis di EXIF; impor dari galeri membaca EXIF; stempel teks tanpa latar
- **Ekspor**: Shapefile (20 kolom atribut: lintang/bujur, UTM, DMS, akurasi, elevasi, waktu ISO, petugas, catatan, foto), KMZ dengan foto, GPX, GeoJSON, CSV, laporan PDF, ZIP per jenis
- **Proyek & cadangan**: beberapa proyek, kolom atribut tambahan per proyek, cadangan/pulihkan satu file

## Memasang
Tab **Actions** → **Build APK Android** → run terbaru → **Artifacts** → `ImpactGeo-apk`. Pembaruan dipasang langsung di atas versi lama; data 2.0 dipindahkan otomatis.

## Struktur
| File | Isi |
|---|---|
| `index.html`, `css/app.css` | Tampilan 3 tab |
| `js/app.js` | Logika utama |
| `js/map.js` | Mesin peta tile + lapisan PDF + offline |
| `js/pdfmap.js` | Peta PDF: georeferensi, render per ubin, ikat manual |
| `js/exif.js` | Tulis/baca EXIF GPS |
| `js/export.js` | SHP, KML/KMZ, GPX, GeoJSON, CSV, simpan file |
| `js/stamp.js` | Stempel teks foto |
| `js/store.js` | IndexedDB + migrasi 2.0 |
| `js/geo.js` | Jarak, luas, UTM, DMS, parser koordinat |
| `lib/` | proj4, fflate, pdf-lib, pdf.js 6 (+ JPEG2000/JBIG2 wasm) |
| `android-res/` | Ikon adaptif ImpactGeo, splash, tema |
| `android-signing/` | Kunci tanda tangan APK |
