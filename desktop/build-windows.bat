@echo off
chcp 65001 >nul
title Build Semurni Grand Wisata Desktop (.exe)

echo ========================================================
echo   Semurni Grand Wisata — Pembuatan Aplikasi Windows EXE
echo ========================================================
echo.

where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js belum terpasang di komputer ini.
  echo Silakan unduh dan pasang Node.js LTS dari https://nodejs.org/
  pause
  exit /b 1
)

cd /d "%~dp0"

echo [1/2] Mengunduh paket Electron dan Electron Builder...
call npm install
if errorlevel 1 (
  echo [ERROR] Gagal menjalankan npm install. Periksa koneksi internet Anda.
  pause
  exit /b 1
)

echo.
echo [2/2] Membuat file installer & portable Windows (.exe)...
call npm run build:win
if errorlevel 1 (
  echo [ERROR] Proses build EXE gagal.
  pause
  exit /b 1
)

echo.
echo ========================================================
echo   SELESAI! File .exe tersedia di folder:
echo   desktop\release\
echo   - Semurni-Grand-Wisata-Setup-1.0.0.exe (Installer)
echo   - Semurni-Grand-Wisata-Portable-1.0.0.exe (Portable)
echo ========================================================
echo.
if exist "release" start "" "release"
pause
