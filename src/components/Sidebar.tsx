import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Banknote,
  BarChart3,
  Calculator,
  Check,
  Coins,
  FileSpreadsheet,
  Flame,
  LayoutDashboard,
  MapPin,
  Pencil,
  Plus,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ModalRequest, SheetId } from '../types/ledger';
import { MagneticButton } from './MagneticButton';

const STORE_LOCATION_KEY = 'semurni_store_location_v1';
const DEFAULT_STORE_LOCATION = 'Rivertown BA 2 No. 35, Grand Wisata';

function loadStoreLocation(): string {
  try {
    const saved = localStorage.getItem(STORE_LOCATION_KEY);
    return saved && saved.trim() ? saved.trim() : DEFAULT_STORE_LOCATION;
  } catch {
    return DEFAULT_STORE_LOCATION;
  }
}

interface SidebarProps {
  activeSheet: SheetId;
  onSelectSheet: (sheet: SheetId) => void;
  onOpenModal: (req: ModalRequest) => void;
  onRequestReset: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  counts: {
    rekapan: number;
    catatan: number;
    lmTersedia: number;
    silverTersedia: number;
    cash: number;
    bekasi: number;
  };
}

export function Sidebar({
  activeSheet,
  onSelectSheet,
  onOpenModal,
  onRequestReset,
  mobileOpen,
  onCloseMobile,
  counts,
}: SidebarProps) {
  const go = (sheet: SheetId) => {
    onSelectSheet(sheet);
    onCloseMobile();
  };

  const triggerModal = (e: React.MouseEvent, req: ModalRequest) => {
    e.stopPropagation();
    onOpenModal(req);
    onCloseMobile();
  };

  const [location, setLocation] = useState<string>(loadStoreLocation);
  const [editingLocation, setEditingLocation] = useState(false);
  const [locationDraft, setLocationDraft] = useState(location);

  const startEditLocation = () => {
    setLocationDraft(location);
    setEditingLocation(true);
  };

  const cancelEditLocation = () => {
    setLocationDraft(location);
    setEditingLocation(false);
  };

  const saveEditLocation = () => {
    const next = locationDraft.trim() || DEFAULT_STORE_LOCATION;
    setLocation(next);
    setLocationDraft(next);
    setEditingLocation(false);
    try {
      localStorage.setItem(STORE_LOCATION_KEY, next);
    } catch {
      // Ignore storage quota issues safely
    }
  };

  const navRef = useRef<HTMLElement>(null);
  const [pillPos, setPillPos] = useState<{ top: number; height: number; ready: boolean }>({
    top: 0,
    height: 0,
    ready: false,
  });

  const measurePill = () => {
    const nav = navRef.current;
    if (!nav) return;
    const activeEl = nav.querySelector<HTMLElement>(`[data-nav-id="${activeSheet}"]`);
    if (!activeEl) return;
    setPillPos({ top: activeEl.offsetTop, height: activeEl.offsetHeight, ready: true });
  };

  useLayoutEffect(() => {
    measurePill();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSheet]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const ro = new ResizeObserver(measurePill);
    ro.observe(nav);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSheet]);

  const rowClass = (id: SheetId) =>
    `group relative z-10 flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 transition-colors ${
      activeSheet === id
        ? 'text-[#FCF6E6]'
        : 'text-[#EAE2D0]/85 hover:bg-[#231D12]/80 hover:text-white'
    }`;

  return (
    <>
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/55 backdrop-blur-[1px] lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Navigasi utama Semurni Grand Wisata"
        className={`glass-sidebar fixed inset-y-0 left-0 z-50 flex w-[280px] flex-col text-[#F5EFE0] transition-transform duration-200 ease-out lg:sticky lg:top-0 lg:h-screen lg:shrink-0 lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand mark */}
        <div className="flex flex-col gap-2 border-b border-[#E2C27A]/16 px-4 py-4">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0 flex-1">
              <p className="text-[14.5px] font-extrabold leading-tight tracking-[0.06em] text-[#FCF8EE]">
                SEMURNI <span className="text-[#F2CF78]">EMAS</span>
              </p>
              {editingLocation ? (
                <div className="mt-1.5 flex items-center gap-1">
                  <MapPin className="h-3 w-3 shrink-0 text-[#D4A237]" />
                  <input
                    type="text"
                    value={locationDraft}
                    autoFocus
                    aria-label="Edit lokasi toko"
                    placeholder="Masukkan lokasi toko"
                    onChange={(e) => setLocationDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        saveEditLocation();
                      } else if (e.key === 'Escape') {
                        cancelEditLocation();
                      }
                    }}
                    className="h-6 min-w-0 flex-1 rounded border border-[#C99B34]/60 bg-[#1B160D] px-1.5 text-[11px] text-[#FCF8EE] placeholder:text-[#8E8168] focus:border-[#F2CF78] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={saveEditLocation}
                    aria-label="Simpan lokasi"
                    title="Simpan lokasi"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-[#16794B] text-white hover:bg-[#1C915A]"
                  >
                    <Check className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={cancelEditLocation}
                    aria-label="Batal edit lokasi"
                    title="Batal"
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded bg-white/10 text-[#BFB6A4] hover:bg-white/20 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <p className="group mt-1 flex items-center gap-1 text-[10.5px] text-[#BFB6A4]">
                  <MapPin className="h-3 w-3 shrink-0 text-[#D4A237]" />
                  <span
                    onClick={startEditLocation}
                    title="Klik untuk mengedit lokasi"
                    className="cursor-pointer truncate transition-colors hover:text-[#F2CF78]"
                  >
                    {location}
                  </span>
                  <button
                    type="button"
                    onClick={startEditLocation}
                    aria-label="Edit lokasi"
                    title="Edit lokasi"
                    className="shrink-0 rounded p-0.5 text-[#A89A7B] opacity-70 transition hover:bg-white/10 hover:text-[#F2CF78] hover:opacity-100"
                  >
                    <Pencil className="h-2.5 w-2.5" />
                  </button>
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Tutup menu navigasi"
              className="rounded-md p-1 text-[#BFB6A4] hover:bg-white/10 hover:text-white lg:hidden"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Navigation list with gliding liquid pill */}
        <nav
          ref={navRef}
          className="sidebar-scroll relative flex-1 space-y-1.5 overflow-y-auto px-3 py-4"
        >
          <span
            aria-hidden="true"
            className={`liquid-sidebar-pill pointer-events-none absolute inset-x-3 top-0 rounded-xl bg-gradient-to-r from-[#342815] via-[#2C2213] to-[#241B0E] shadow-[0_6px_18px_-4px_rgba(0,0,0,0.55),inset_0_1px_0_rgba(244,208,120,0.3)] ring-1 ring-[#C99B34]/50 ${
              pillPos.ready ? 'opacity-100' : 'opacity-0'
            }`}
            style={{
              transform: `translate3d(0, ${pillPos.top}px, 0)`,
              height: `${pillPos.height}px`,
            }}
          />

          {/* Dashboard */}
          <div data-nav-id="dashboard" className={rowClass('dashboard')}>
            <button
              type="button"
              onClick={() => go('dashboard')}
              className="flex flex-1 items-center gap-2.5 text-left text-[13px] font-semibold"
            >
              <LayoutDashboard className="h-4 w-4 shrink-0 text-[#E6BC5A]" />
              <span>Dashboard</span>
            </button>
          </div>

          {/* Laporan Laba Rugi & Arus Kas */}
          <div data-nav-id="laporan" className={rowClass('laporan')}>
            <button
              type="button"
              onClick={() => go('laporan')}
              className="flex flex-1 items-center gap-2.5 text-left text-[12.5px] font-semibold"
            >
              <BarChart3 className="h-4 w-4 shrink-0 text-[#E6BC5A]" />
              <span>Laporan Laba Rugi</span>
            </button>
          </div>

          <div className="my-2 border-t border-[#F3D999]/10" />

          {/* 1. Rekapan Pembelian */}
          <div data-nav-id="rekapan" className={rowClass('rekapan')}>
            <button
              type="button"
              onClick={() => go('rekapan')}
              className="flex min-w-0 flex-1 items-center gap-2 text-left text-[12.5px] font-semibold"
            >
              <ReceiptText className="h-3.5 w-3.5 shrink-0 text-[#C99B34]" />
              <span className="truncate">1. Rekapan Pembelian</span>
              <span className="font-num ml-auto text-[11px] text-[#A89A7B]">{counts.rekapan}</span>
            </button>
            <MagneticButton
              aria-label="Tambah Rekapan Pembelian"
              title="Tambah transaksi pembelian emas"
              onClick={(e) => triggerModal(e, { type: 'add_rekapan' })}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#B88719] text-[#FFFDF7] hover:bg-[#CF9A22]"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.6]" />
            </MagneticButton>
          </div>

          {/* 2. Asumsi Masak — NO + button explicitly requested */}
          <div data-nav-id="asumsi" className={rowClass('asumsi')}>
            <button
              type="button"
              onClick={() => go('asumsi')}
              className="flex min-w-0 flex-1 items-center gap-2 text-left text-[12.5px] font-semibold"
            >
              <Calculator className="h-3.5 w-3.5 shrink-0 text-[#C99B34]" />
              <span className="truncate">2. Asumsi Masak</span>
            </button>
          </div>

          {/* 3. Catatan Masak */}
          <div data-nav-id="catatan" className={rowClass('catatan')}>
            <button
              type="button"
              onClick={() => go('catatan')}
              className="flex min-w-0 flex-1 items-center gap-2 text-left text-[12.5px] font-semibold"
            >
              <Flame className="h-3.5 w-3.5 shrink-0 text-[#C99B34]" />
              <span className="truncate">3. Catatan Masak</span>
              <span className="font-num ml-auto text-[11px] text-[#A89A7B]">{counts.catatan}</span>
            </button>
            <MagneticButton
              aria-label="Tambah Catatan Masak"
              title="Tambah realisasi catatan masak"
              onClick={(e) => triggerModal(e, { type: 'add_catatan' })}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#B88719] text-[#FFFDF7] hover:bg-[#CF9A22]"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.6]" />
            </MagneticButton>
          </div>

          {/* 4. Stock LM */}
          <div data-nav-id="lm" className={rowClass('lm')}>
            <button
              type="button"
              onClick={() => go('lm')}
              className="flex min-w-0 flex-1 items-center gap-2 text-left text-[12.5px] font-semibold"
            >
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#E6BC5A]" />
              <span className="truncate">4. Stock LM</span>
            </button>
            <div className="flex shrink-0 items-center gap-1">
              <MagneticButton
                aria-label="Beli Stock LM"
                onClick={(e) => triggerModal(e, { type: 'buy_lm' })}
                className="rounded-md bg-[#16794B] px-1.5 py-1 text-[10.5px] font-bold text-white hover:bg-[#1A8F58]"
              >
                +Beli
              </MagneticButton>
              <MagneticButton
                aria-label="Jual Stock LM"
                onClick={(e) => triggerModal(e, { type: 'sell_lm' })}
                className="rounded-md bg-[#B88719] px-1.5 py-1 text-[10.5px] font-bold text-[#FFFDF7] hover:bg-[#CF9A22]"
              >
                +Jual
              </MagneticButton>
            </div>
          </div>

          {/* 5. Stock Silver King */}
          <div data-nav-id="silver" className={rowClass('silver')}>
            <button
              type="button"
              onClick={() => go('silver')}
              className="flex min-w-0 flex-1 items-center gap-2 text-left text-[12.5px] font-semibold"
            >
              <Coins className="h-3.5 w-3.5 shrink-0 text-[#CBD5E1]" />
              <span className="truncate">5. Stock Silver King</span>
            </button>
            <div className="flex shrink-0 items-center gap-1">
              <MagneticButton
                aria-label="Beli Stock Silver King"
                onClick={(e) => triggerModal(e, { type: 'buy_silver' })}
                className="rounded-md bg-[#16794B] px-1.5 py-1 text-[10.5px] font-bold text-white hover:bg-[#1A8F58]"
              >
                +Beli
              </MagneticButton>
              <MagneticButton
                aria-label="Jual Stock Silver King"
                onClick={(e) => triggerModal(e, { type: 'sell_silver' })}
                className="rounded-md bg-[#B88719] px-1.5 py-1 text-[10.5px] font-bold text-[#FFFDF7] hover:bg-[#CF9A22]"
              >
                +Jual
              </MagneticButton>
            </div>
          </div>

          {/* 6. Pengeluaran Cash */}
          <div data-nav-id="cash" className={rowClass('cash')}>
            <button
              type="button"
              onClick={() => go('cash')}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[12.5px] font-semibold"
              title="6. Pengeluaran Cash"
            >
              <Banknote className="h-3.5 w-3.5 shrink-0 text-[#C99B34]" />
              <span className="truncate">6. Pengeluaran Cash</span>
            </button>
            <div className="flex shrink-0 items-center gap-1">
              <MagneticButton
                aria-label="Tambah Saldo Cash"
                title="Tambah saldo cash"
                onClick={(e) => triggerModal(e, { type: 'add_cash_saldo' })}
                className="flex h-6 items-center justify-center rounded-md bg-[#16794B] px-1.5 text-[10.5px] font-bold text-white hover:bg-[#1C915A]"
              >
                +Saldo
              </MagneticButton>
              <MagneticButton
                aria-label="Tambah Pengeluaran Cash"
                title="Tambah pengeluaran cash"
                onClick={(e) => triggerModal(e, { type: 'add_cash' })}
                className="flex h-6 w-6 items-center justify-center rounded-md bg-[#B88719] text-[#FFFDF7] hover:bg-[#CF9A22]"
              >
                <Plus className="h-3.5 w-3.5 stroke-[2.6]" />
              </MagneticButton>
            </div>
          </div>

          {/* 7. Pengeluaran Bekasi */}
          <div data-nav-id="bekasi" className={rowClass('bekasi')}>
            <button
              type="button"
              onClick={() => go('bekasi')}
              className="flex min-w-0 flex-1 items-center gap-2 text-left text-[12.5px] font-semibold"
            >
              <Banknote className="h-3.5 w-3.5 shrink-0 text-[#C99B34]" />
              <span className="truncate">7. Pengeluaran Bekasi</span>
              <span className="font-num ml-auto text-[11px] text-[#A89A7B]">{counts.bekasi}</span>
            </button>
            <MagneticButton
              aria-label="Tambah Pengeluaran Bekasi"
              title="Tambah pengeluaran cabang Bekasi"
              onClick={(e) => triggerModal(e, { type: 'add_bekasi' })}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#B88719] text-[#FFFDF7] hover:bg-[#CF9A22]"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.6]" />
            </MagneticButton>
          </div>

          <div className="px-2 pt-3 text-[11px] leading-relaxed text-[#9C8F73]">
            Stok aktif: <span className="font-num text-[#F4D078]">{counts.lmTersedia} LM</span> ·{' '}
            <span className="font-num text-[#E2E8F0]">{counts.silverTersedia} Silver</span>
          </div>
        </nav>

        {/* Footer utilities */}
        <div className="space-y-2 border-t border-[#F3D999]/15 px-3 py-3.5">
          <MagneticButton
            onClick={(e) => triggerModal(e, { type: 'google_sync' })}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#16794B]/60 bg-[#0F2A1E] px-3 py-2 text-[12px] font-semibold text-[#86EFAC] hover:bg-[#143928]"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Sinkron Google Sheets
          </MagneticButton>
          <button
            type="button"
            onClick={onRequestReset}
            className="flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-[11.5px] font-medium text-[#A89A7B] hover:bg-white/5 hover:text-[#EAE2D0]"
          >
            <RotateCcw className="h-3 w-3" />
            Reset ke Data Spreadsheet Awal
          </button>
        </div>
      </aside>
    </>
  );
}
