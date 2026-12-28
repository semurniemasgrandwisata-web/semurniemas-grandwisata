# Semurni Grand Wisata — Ledger & Dashboard

Aplikasi manajemen pembelian emas, asumsi masak, catatan masak, stok Logam Mulia (LM) & Silver King, pengeluaran operasional (Cash & Bekasi), serta laporan laba rugi & arus kas **Semurni Grand Wisata**.

## 1. Jalankan di Semua Perangkat via GitHub Pages (PWA)
Cocok untuk **Laptop (Windows / macOS / Linux / Chromebook), HP Android, iPhone, dan iPad**:
1. Push / sinkronkan proyek ini ke repositori GitHub.
2. Buka **Settings → Pages** di repositori GitHub → pada **Source**, pilih **GitHub Actions**.
3. Workflow `Deploy PWA to GitHub Pages (All Devices)` (`.github/workflows/deploy-pages.yml`) akan otomatis membangun dan mempublikasikan link HTTPS.
4. Buka link tersebut di browser perangkat mana pun → klik tombol **Install App** (atau di Safari iPhone/iPad: **Bagikan → Tambahkan ke Layar Utama**).

## 2. Build Aplikasi Desktop Windows (.EXE) via GitHub Actions
1. Buka tab **Actions** di repositori GitHub → pilih **Windows EXE Packaging Engine — Cloud Build Edition**.
2. Klik **Run workflow** (pilih Installer NSIS dan/atau Portable EXE).
3. Setelah selesai, unduh artifact **WINDOWS-EXE-PACKAGE** dari halaman run.

## 3. Build Web / Desktop Lokal (Opsional)
```bash
npm install
npm run build
npm run electron:build
```

Packaging Engine BY: semurni emas grand wisata
