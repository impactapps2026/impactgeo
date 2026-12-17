# ImpactGeo Studio

Aplikasi survei lapangan dan pemetaan dari CV. Impact Bumi Khatulistiwa: tracking jalur (GPX), foto geotag, impor PDF peta, serta ekspor SHP, PDF, dan GeoJSON.

## Cara memakai

**Lewat browser HP (paling cepat)**
Buka tautan GitHub Pages repositori ini di Chrome Android, lalu menu ⋮ → **Tambahkan ke layar utama / Instal aplikasi**. Setelah dibuka sekali, aplikasi tetap jalan tanpa sinyal.

**Sebagai APK Android**
Buka tab **Actions** → **Build APK Android** → run terbaru → unduh **ImpactGeo-apk** di bagian Artifacts. Ekstrak zip-nya, pindahkan `app-debug.apk` ke HP, lalu pasang (izinkan "instal dari sumber tidak dikenal").

## Struktur
- `index.html`: seluruh aplikasi
- `manifest.webmanifest`, `sw.js`, `icons/`: agar bisa diinstal dan dipakai offline
- `capacitor.config.json`, `package.json`: pembungkus APK Android (Capacitor)
- `.github/workflows/`: publikasi otomatis ke Pages dan build APK setiap ada perubahan
