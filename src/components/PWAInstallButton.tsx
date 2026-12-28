import React, { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E6BC5A]/45 bg-[#2A2010]/90 px-3 text-[12px] font-bold text-[#F5D37F] backdrop-blur-md transition hover:bg-[#3A2D17]"
        title="Install aplikasi ke perangkat ini"
      >
        <Download className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#E6BC5A]/45 bg-[#2A2010]/90 px-3 text-[12px] font-bold text-[#F5D37F] backdrop-blur-md transition hover:bg-[#3A2D17]"
        >
          <Download className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Install App</span>
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-[90] flex items-center justify-center bg-[#16120B]/75 p-4 backdrop-blur-[2px]"
            role="dialog"
            aria-modal="true"
            aria-label="Cara Install di iPhone dan iPad"
          >
            <div className="w-full max-w-sm rounded-2xl border border-[#E6DFD0] bg-white p-5 text-[#1A1610] shadow-2xl">
              <div className="flex items-start justify-between gap-2">
                <h3 className="text-[15px] font-bold">Install di iPhone / iPad</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Tutup panduan"
                  className="rounded-lg p-1 text-[#6B5F49] hover:bg-[#F5F1E8]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <ol className="mt-3 space-y-2 text-[12.5px] leading-relaxed text-[#4B4131]">
                <li>
                  1. Ketuk tombol <strong className="inline-flex items-center gap-1"><Share className="inline h-3.5 w-3.5" /> Bagikan (Share)</strong> di Safari.
                </li>
                <li>
                  2. Gulir ke bawah lalu pilih <strong>Tambahkan ke Layar Utama (Add to Home Screen)</strong>.
                </li>
                <li>
                  3. Ketuk <strong>Tambah</strong> untuk menjalankan Semurni Grand Wisata seperti aplikasi.
                </li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 h-9 w-full rounded-lg bg-[#16120B] text-[12.5px] font-bold text-[#F4D078] hover:bg-[#2A2215]"
              >
                Mengerti
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-500 px-3 py-1.5 text-[11.5px] font-semibold text-white shadow-lg">
      <span className="h-2 w-2 animate-pulse rounded-full bg-white" />
      Mode Offline — Menampilkan data tersimpan
    </div>
  );
};
