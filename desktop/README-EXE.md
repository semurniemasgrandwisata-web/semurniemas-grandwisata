# Semurni Grand Wisata — Aplikasi Desktop Windows (.exe)

Paket ini membuat dua file aplikasi Windows asli (64-bit) lengkap dengan ikon tetesan emas Semurni Emas:

- `Semurni-Grand-Wisata-Setup-1.0.0.exe` — Installer Windows (otomatis buat shortcut di Desktop & Start Menu)
- `Semurni-Grand-Wisata-Portable-1.0.0.exe` — Versi portable (langsung jalan tanpa install)

## Fitur Desktop
- Login Google & Firebase Firestore tetap berfungsi normal (popup OAuth aman di dalam aplikasi)
- Sinkronisasi Google Drive/Sheets & fitur AI tetap berjalan penuh
- Layar notifikasi otomatis jika internet terputus (dengan tombol Coba Lagi)
- Menu `Berkas -> Pengaturan URL Server...` jika suatu saat alamat server berubah
- Ikon aplikasi otomatis memakai emblem emas Semurni Grand Wisata (`assets/icon.ico`)

---

## Cara 1: Build Otomatis via GitHub (Paling Mudah, Tanpa Install di PC)
1. Push / sinkronkan proyek ini ke repository GitHub Anda.
2. Buka tab **Actions** di GitHub.
3. Pilih workflow **Build Windows Desktop EXE** → klik **Run workflow**.
4. Tunggu ~2–3 menit, lalu unduh file `.exe` pada bagian **Artifacts** (`Semurni-Grand-Wisata-Windows-EXE`).

## Cara 2: Build Sendiri di Komputer Windows
1. Pastikan **Node.js LTS** sudah terpasang (`https://nodejs.org/`).
2. Buka folder `desktop\`.
3. Klik dua kali file **`build-windows.bat`**.
4. Setelah selesai, folder `desktop\release\` akan terbuka otomatis berisi file Setup `.exe` dan Portable `.exe`.

## Cara 3: Shortcut Desktop Instan (Tanpa Build)
Buka aplikasi di **Google Chrome / Microsoft Edge**, klik menu titik tiga (`⋮`) → **Save and share / Apps** → **Install Semurni Grand Wisata** untuk langsung membuat jendela desktop dan shortcut Windows.
