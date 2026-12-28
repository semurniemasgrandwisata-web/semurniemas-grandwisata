# Semurni Grand Wisata — Ledger & Dashboard

Aplikasi manajemen pembelian emas, asumsi masak, catatan masak, stok Logam Mulia (LM) & Silver King, pengeluaran operasional (Cash & Bekasi), serta laporan laba rugi & arus kas **Semurni Grand Wisata**.

## Build Web
```bash
npm install
npm run build
```

## Build Windows Desktop (.EXE) — Cloud Build (GitHub Actions)
Workflow resmi tersedia di `.github/workflows/build-windows-exe.yml`:
1. Push / sinkronkan proyek ini ke repositori GitHub.
2. Buka tab **Actions** → pilih **Windows EXE Packaging Engine — Cloud Build Edition**.
3. Klik **Run workflow** (pilih Installer NSIS dan/atau Portable EXE).
4. Setelah selesai, unduh artifact **WINDOWS-EXE-PACKAGE** dari halaman run.

## Build Windows Desktop Lokal (Opsional)
```bash
npm run electron:build
```

Packaging Engine BY: semurni emas grand wisata
