import {
  Banknote,
  BarChart3,
  Calculator,
  Coins,
  FileCode2,
  FileSearch,
  FileSpreadsheet,
  Flame,
  LayoutDashboard,
  MapPin,
  Plus,
  ReceiptText,
  RotateCcw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { ModalRequest, SheetId } from '../types/ledger';
import { MagneticButton } from './MagneticButton';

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

  const rowClass = (id: SheetId) =>
    `group flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 transition-colors ${
      activeSheet === id
        ? 'bg-[#2C2314] text-[#FCF6E6] ring-1 ring-[#C99B34]/45'
        : 'text-[#EAE2D0]/85 hover:bg-[#231D12] hover:text-white'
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
        className={`fixed inset-y-0 left-0 z-50 flex w-[280px] flex-col bg-[#16120B] text-[#F5EFE0] transition-transform duration-200 ease-out lg:static lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand mark */}
        <div className="flex items-start justify-between border-b border-[#F3D999]/15 px-5 py-5">
          <div>
            <p className="text-[15px] font-extrabold tracking-[0.04em] text-[#F4D078]">
              SEMURNI GRAND WISATA
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-[11.5px] text-[#BFB397]">
              <MapPin className="h-3 w-3 shrink-0 text-[#C99B34]" />
              Ruko Rivertown, Grand Wisata
            </p>
          </div>
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Tutup menu navigasi"
            className="rounded-md p-1 text-[#BFB397] hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation list */}
        <nav className="sidebar-scroll flex-1 space-y-1.5 overflow-y-auto px-3 py-4">
          {/* Dashboard */}
          <div className={rowClass('dashboard')}>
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
          <div className={rowClass('laporan')}>
            <button
              type="button"
              onClick={() => go('laporan')}
              className="flex flex-1 items-center gap-2.5 text-left text-[12.5px] font-semibold"
            >
              <BarChart3 className="h-4 w-4 shrink-0 text-[#E6BC5A]" />
              <span>Laporan Laba Rugi</span>
            </button>
          </div>

          {/* Riset Pasar & Analisis Dokumen */}
          <div className={rowClass('riset')}>
            <button
              type="button"
              onClick={() => go('riset')}
              className="flex flex-1 items-center gap-2.5 text-left text-[12.5px] font-semibold"
            >
              <FileSearch className="h-4 w-4 shrink-0 text-[#E6BC5A]" />
              <span>Riset &amp; Dokumen</span>
            </button>
          </div>

          <div className="my-2 border-t border-[#F3D999]/10" />

          {/* 1. Rekapan Pembelian */}
          <div className={rowClass('rekapan')}>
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
          <div className={rowClass('asumsi')}>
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
          <div className={rowClass('catatan')}>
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
          <div className={rowClass('lm')}>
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
          <div className={rowClass('silver')}>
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
          <div className={rowClass('cash')}>
            <button
              type="button"
              onClick={() => go('cash')}
              className="flex min-w-0 flex-1 items-center gap-2 text-left text-[12.5px] font-semibold"
            >
              <Banknote className="h-3.5 w-3.5 shrink-0 text-[#C99B34]" />
              <span className="truncate">6. Pengeluaran Cash</span>
              <span className="font-num ml-auto text-[11px] text-[#A89A7B]">{counts.cash}</span>
            </button>
            <MagneticButton
              aria-label="Tambah Pengeluaran Cash"
              title="Tambah pengeluaran cash"
              onClick={(e) => triggerModal(e, { type: 'add_cash' })}
              className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#B88719] text-[#FFFDF7] hover:bg-[#CF9A22]"
            >
              <Plus className="h-3.5 w-3.5 stroke-[2.6]" />
            </MagneticButton>
          </div>

          {/* 7. Pengeluaran Bekasi */}
          <div className={rowClass('bekasi')}>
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
          <MagneticButton
            onClick={(e) => triggerModal(e, { type: 'gas_export' })}
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[#C99B34]/40 bg-[#241C10] px-3 py-2 text-[12px] font-semibold text-[#F4D078] hover:bg-[#2F2515]"
          >
            <FileCode2 className="h-3.5 w-3.5" />
            Google Script &amp; HTML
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
