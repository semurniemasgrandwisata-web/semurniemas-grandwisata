import { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  FileDown,
  Pencil,
  Plus,
  Receipt,
  Tag,
  Trash2,
} from 'lucide-react';
import {
  AsumsiConfig,
  CatatanMasak,
  ExpenseEntry,
  FilterCriteria,
  GoldPurchase,
  ModalRequest,
  StockItem,
  StockKind,
} from '../types/ledger';
import {
  computeAsumsiMasak,
  computeBekasiSummary,
  computeCashBalanceSummary,
  computeStockSummary,
  filterByDateAndQuery,
  isCashTopUp,
  normalizeBekasiCategory,
} from '../utils/calculations';
import {
  buildCSVContent,
  downloadTextFile,
  formatDateID,
  formatGram,
  formatPercent,
  formatRupiah,
} from '../utils/formatters';
import { FilterToolbar } from './FilterToolbar';
import { MagneticButton } from './MagneticButton';
import { ScrollReveal } from './ScrollReveal';

const EMPTY_FILTER: FilterCriteria = { tanggalMulai: '', tanggalAkhir: '', query: '' };
const PAGE_SIZE = 15;

function useSheetFilter() {
  const [draft, setDraftState] = useState<FilterCriteria>(EMPTY_FILTER);
  const [applied, setApplied] = useState<FilterCriteria>(EMPTY_FILTER);
  const [page, setPage] = useState(1);

  const setDraft = (next: FilterCriteria) => {
    setDraftState(next);
    setApplied(next);
    setPage(1);
  };

  const apply = () => {
    setApplied({ ...draft });
    setPage(1);
  };

  const reset = () => {
    setDraftState(EMPTY_FILTER);
    setApplied(EMPTY_FILTER);
    setPage(1);
  };

  return { draft, setDraft, applied, apply, reset, page, setPage };
}

function PaginationBar({
  page,
  totalPages,
  totalRows,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  totalRows: number;
  onPageChange: (p: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EFE8DA] px-5 py-3.5 text-[12px] text-[#6B5F49]">
      <span className="font-num">
        Hal {page}/{Math.max(1, totalPages)} · Total {totalRows} baris
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DED6C5] bg-[#F5F1E8] px-3 text-[12px] font-semibold text-[#3C3325] transition hover:bg-[#EAE2D1] disabled:cursor-not-allowed disabled:opacity-45"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Sebelumnya
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          className="inline-flex h-8 items-center gap-1 rounded-lg border border-[#DED6C5] bg-[#F5F1E8] px-3 text-[12px] font-semibold text-[#3C3325] transition hover:bg-[#EAE2D1] disabled:cursor-not-allowed disabled:opacity-45"
        >
          Berikutnya
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}

/* =========================================================================
   SHEET 1: REKAPAN PEMBELIAN EMAS
   ========================================================================= */

export function RekapanPembelianView({
  purchases,
  onOpenModal,
  onDeletePurchase,
  onImportCSV,
}: {
  purchases: GoldPurchase[];
  onOpenModal: (req: ModalRequest) => void;
  onDeletePurchase: (id: string) => void;
  onImportCSV: (file: File) => void;
}) {
  const f = useSheetFilter();
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [paymentFilter, setPaymentFilter] = useState<'ALL' | 'CASH' | 'TRANSFER' | 'CAMPURAN'>(
    'ALL'
  );

  const searchFiltered = useMemo(
    () =>
      filterByDateAndQuery(
        purchases,
        f.applied,
        (p) => p.tanggal,
        (p) =>
          `${p.no} ${formatDateID(p.tanggal)} ${p.tanggal} ${p.kode} ${p.kadar} ${p.kategori} ${p.kodeMasak} ${p.bank} ${p.namaRekening} ${p.nomorRekening} ${p.rekeningPengirim} ${p.nominal} ${p.pembayaranCash > 0 ? 'cash tunai' : ''} ${p.pembayaranTransferAdmin > 0 ? 'transfer' : ''}`
      ).sort((a, b) => a.no - b.no),
    [purchases, f.applied]
  );

  const categoryOptions = useMemo(() => {
    const preferredOrder = ['PERHIASAN', 'LOGAM MULIA', 'TEMBAKAN', 'LAINNYA'];
    const found = new Set<string>();
    for (const p of purchases) {
      const cat = String(p.kategori || '').trim().toUpperCase();
      if (cat) found.add(cat);
    }
    const ordered: string[] = [];
    for (const cat of preferredOrder) {
      if (found.has(cat)) {
        ordered.push(cat);
        found.delete(cat);
      }
    }
    const extras = Array.from(found).sort((a, b) => a.localeCompare(b, 'id'));
    return [...ordered, ...extras];
  }, [purchases]);

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    for (const p of searchFiltered) {
      const cat = String(p.kategori || '').trim().toUpperCase();
      if (cat) counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [searchFiltered]);

  const paymentCounts = useMemo(() => {
    let cash = 0;
    let transfer = 0;
    let campuran = 0;
    for (const p of searchFiltered) {
      if (categoryFilter !== 'ALL' && String(p.kategori || '').trim().toUpperCase() !== categoryFilter) {
        continue;
      }
      const hasCash = p.pembayaranCash > 0;
      const hasTransfer = p.pembayaranTransferAdmin > 0;
      if (hasCash && hasTransfer) campuran += 1;
      else if (hasCash) cash += 1;
      else if (hasTransfer) transfer += 1;
    }
    return { cash, transfer, campuran };
  }, [searchFiltered, categoryFilter]);

  const filtered = useMemo(
    () =>
      searchFiltered.filter((p) => {
        if (
          categoryFilter !== 'ALL' &&
          String(p.kategori || '').trim().toUpperCase() !== categoryFilter
        ) {
          return false;
        }
        if (paymentFilter !== 'ALL') {
          const hasCash = p.pembayaranCash > 0;
          const hasTransfer = p.pembayaranTransferAdmin > 0;
          if (paymentFilter === 'CASH' && !(hasCash && !hasTransfer)) return false;
          if (paymentFilter === 'TRANSFER' && !(!hasCash && hasTransfer)) return false;
          if (paymentFilter === 'CAMPURAN' && !(hasCash && hasTransfer)) return false;
        }
        return true;
      }),
    [searchFiltered, categoryFilter, paymentFilter]
  );

  const hasQuickFilter = categoryFilter !== 'ALL' || paymentFilter !== 'ALL';

  const handleResetAll = () => {
    f.reset();
    setCategoryFilter('ALL');
    setPaymentFilter('ALL');
  };

  const handleSelectCategory = (cat: string) => {
    setCategoryFilter(cat);
    f.setPage(1);
  };

  const handleSelectPayment = (mode: 'ALL' | 'CASH' | 'TRANSFER' | 'CAMPURAN') => {
    setPaymentFilter(mode);
    f.setPage(1);
  };

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice((f.page - 1) * PAGE_SIZE, f.page * PAGE_SIZE);

  const totals = useMemo(() => {
    const lmRows = filtered.filter((r) =>
      String(r.kategori || '').toUpperCase().includes('LOGAM MULIA')
    );
    const nominal = filtered.reduce((s, r) => s + r.nominal, 0);
    const cash = filtered.reduce((s, r) => s + r.pembayaranCash, 0);
    const transferAdmin = filtered.reduce((s, r) => s + r.pembayaranTransferAdmin, 0);
    return {
      beratKotor: filtered.reduce((s, r) => s + r.beratKotor, 0),
      beratBersih: filtered.reduce((s, r) => s + r.beratBersih, 0),
      selisihBatu: filtered.reduce((s, r) => s + r.selisihBatu, 0),
      nominal,
      cash,
      cashCount: filtered.filter((r) => r.pembayaranCash > 0).length,
      transferAdmin,
      transferCount: filtered.filter((r) => r.pembayaranTransferAdmin > 0).length,
      biayaAdmin: Math.max(0, cash + transferAdmin - nominal),
      jualOP: filtered.reduce((s, r) => s + r.nominalJualOP, 0),
      lmCount: lmRows.length,
      lmBerat: lmRows.reduce((s, r) => s + r.beratBersih, 0),
      lmNominal: lmRows.reduce((s, r) => s + r.nominal, 0),
    };
  }, [filtered]);

  const exportCSV = () => {
    const csv = buildCSVContent(
      [
        'NO',
        'TANGGAL',
        'KODE',
        'KADAR',
        'BERAT KOTOR',
        'BERAT BERSIH',
        'SELISIH BATU',
        'KATEGORI',
        'NOMINAL',
        'CASH',
        'TRANSFER + ADMIN',
        'NOMINAL JUAL +O:P',
        'KODE MASAK',
        'BANK',
        'NAMA REKENING',
        'NOMOR REKENING',
        'REKENING PENGIRIM',
      ],
      filtered.map((p) => [
        p.no,
        formatDateID(p.tanggal),
        p.kode,
        p.kadar,
        p.beratKotor,
        p.beratBersih,
        p.selisihBatu,
        p.kategori,
        p.nominal,
        p.pembayaranCash,
        p.pembayaranTransferAdmin,
        p.nominalJualOP,
        p.kodeMasak,
        p.bank,
        p.namaRekening,
        p.nomorRekening,
        p.rekeningPengirim,
      ])
    );
    downloadTextFile('rekapan-pembelian-emas-semurni.csv', csv);
  };

  const categoryLabel = (cat: string) => {
    if (cat === 'LOGAM MULIA') return 'Logam Mulia';
    return cat
      .toLowerCase()
      .split(/\s+/)
      .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
      .join(' ');
  };

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <FilterToolbar
          draft={f.draft}
          onChangeDraft={f.setDraft}
          onApply={f.apply}
          onReset={handleResetAll}
          onExportCSV={exportCSV}
          onImportCSV={onImportCSV}
          placeholder="Cari tanggal, no. nota, kategori, kadar, bank, nama/no. rekening, metode bayar..."
        />

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6DFD0] bg-white px-4 py-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-bold uppercase tracking-wide text-[#7D7058]">
                Kategori:
              </span>
              <button
                type="button"
                onClick={() => handleSelectCategory('ALL')}
                className={`h-7 rounded-lg px-2.5 text-[11.5px] font-semibold transition ${
                  categoryFilter === 'ALL'
                    ? 'bg-[#16120B] text-[#F4D078]'
                    : 'bg-[#F5F1E8] text-[#5C513D] hover:bg-[#EAE2D1]'
                }`}
              >
                Semua <span className="font-num opacity-80">({searchFiltered.length})</span>
              </button>
              {categoryOptions.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => handleSelectCategory(cat)}
                  className={`h-7 rounded-lg px-2.5 text-[11.5px] font-semibold transition ${
                    categoryFilter === cat
                      ? 'bg-[#16120B] text-[#F4D078]'
                      : 'bg-[#F5F1E8] text-[#5C513D] hover:bg-[#EAE2D1]'
                  }`}
                >
                  {categoryLabel(cat)}{' '}
                  <span className="font-num opacity-80">({categoryCounts[cat] || 0})</span>
                </button>
              ))}
            </div>

            <div className="hidden h-5 w-px bg-[#E6DFD0] md:block" aria-hidden="true" />

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="mr-1 text-[11px] font-bold uppercase tracking-wide text-[#7D7058]">
                Pembayaran:
              </span>
              {(
                [
                  { id: 'ALL', label: 'Semua', activeCls: 'bg-[#16120B] text-[#F4D078]' },
                  {
                    id: 'CASH',
                    label: 'Cash',
                    count: paymentCounts.cash,
                    activeCls: 'bg-[#B88719] text-white',
                  },
                  {
                    id: 'TRANSFER',
                    label: 'Transfer',
                    count: paymentCounts.transfer,
                    activeCls: 'bg-[#1D4ED8] text-white',
                  },
                  {
                    id: 'CAMPURAN',
                    label: 'Campuran',
                    count: paymentCounts.campuran,
                    activeCls: 'bg-[#16794B] text-white',
                  },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => handleSelectPayment(opt.id)}
                  className={`h-7 rounded-lg px-2.5 text-[11.5px] font-semibold transition ${
                    paymentFilter === opt.id
                      ? opt.activeCls
                      : 'bg-[#F5F1E8] text-[#5C513D] hover:bg-[#EAE2D1]'
                  }`}
                >
                  {opt.label}
                  {'count' in opt && (
                    <span className="font-num ml-1 opacity-80">({opt.count})</span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {hasQuickFilter && (
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('ALL');
                setPaymentFilter('ALL');
                f.setPage(1);
              }}
              className="text-[11.5px] font-semibold text-[#9F710F] underline-offset-2 hover:underline"
            >
              Reset Filter Cepat
            </button>
          )}
        </div>
      </div>

      <ScrollReveal>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Total Nominal</p>
            <p className="font-num mt-0.5 text-[20px] font-semibold text-[#1A1610]">
              {formatRupiah(totals.nominal)}
            </p>
            <p className="font-num mt-0.5 text-[11px] text-[#7D7058]">
              {filtered.length} transaksi pembelian
            </p>
          </div>

          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Pembayaran Cash</p>
            <p className="font-num mt-0.5 text-[20px] font-semibold text-[#9F710F]">
              {formatRupiah(totals.cash)}
            </p>
            <p className="font-num mt-0.5 text-[11px] text-[#7D7058]">
              {totals.cashCount} transaksi tunai
            </p>
          </div>

          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Transfer + Admin</p>
            <p className="font-num mt-0.5 text-[20px] font-semibold text-[#1D4ED8]">
              {formatRupiah(totals.transferAdmin)}
            </p>
            <p className="font-num mt-0.5 text-[11px] text-[#7D7058]">
              {totals.transferCount} transaksi
              {totals.biayaAdmin > 0 ? ` · Admin ${formatRupiah(totals.biayaAdmin)}` : ''}
            </p>
          </div>

          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Berat Bersih / Berat Kotor</p>
            <p className="font-num mt-0.5 text-[19px] font-semibold text-[#1A1610]">
              {formatGram(totals.beratBersih)}{' '}
              <span className="text-[13px] font-normal text-[#7D7058]">
                / {formatGram(totals.beratKotor)}
              </span>
            </p>
            <p className="font-num mt-0.5 text-[11px] text-[#7D7058]">
              Rata-rata{' '}
              {formatRupiah(
                totals.beratBersih > 0 ? Math.round(totals.nominal / totals.beratBersih) : 0
              )}
              /g
            </p>
          </div>

          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Selisih Batu</p>
            <p
              className={`font-num mt-0.5 text-[20px] font-semibold ${
                totals.selisihBatu > 0 ? 'text-[#B91C1C]' : 'text-[#1A1610]'
              }`}
            >
              {formatGram(totals.selisihBatu)}
            </p>
            <p className="font-num mt-0.5 text-[11px] text-[#7D7058]">
              {totals.beratKotor > 0
                ? `${((totals.selisihBatu / totals.beratKotor) * 100).toFixed(2).replace('.', ',')}% dari berat kotor`
                : '0,00% dari berat kotor'}
            </p>
          </div>

          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Logam Mulia</p>
            <p className="font-num mt-0.5 text-[20px] font-semibold text-[#16794B]">
              {formatRupiah(totals.lmNominal)}
            </p>
            <p className="font-num mt-0.5 text-[11px] text-[#7D7058]">
              {formatGram(totals.lmBerat)} · {totals.lmCount} item
            </p>
          </div>
        </div>
      </ScrollReveal>

      <ScrollReveal delayMs={60}>
        <section className="overflow-hidden rounded-xl border border-[#E6DFD0] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE8DA] px-5 py-3.5">
            <h2 className="text-[14px] font-bold text-[#1A1610]">
              Rincian: REKAPAN PEMBELIAN EMAS
            </h2>
            <MagneticButton
              onClick={() => onOpenModal({ type: 'add_rekapan' })}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#B88719] px-3 py-1.5 text-[12px] font-bold text-white hover:bg-[#9F710F]"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Pembelian
            </MagneticButton>
          </div>

          {filtered.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-[13.5px] font-medium text-[#5C513D]">
                Tidak ada data pembelian sesuai filter.
              </p>
              <MagneticButton
                onClick={() => onOpenModal({ type: 'add_rekapan' })}
                className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#B88719] px-4 py-2 text-[12.5px] font-bold text-white hover:bg-[#9F710F]"
              >
                <Plus className="h-4 w-4" />
                Catat Pembelian Pertama
              </MagneticButton>
            </div>
          ) : (
            <div className="table-scroll overflow-x-auto">
              <table className="w-full min-w-[1380px] border-collapse text-[12px]">
                <thead>
                  <tr className="border-b border-[#E6DFD0] bg-[#FAF7F0] text-left text-[11px] font-bold text-[#5C513D]">
                    <th className="px-3 py-2.5">NO</th>
                    <th className="px-3 py-2.5">TANGGAL</th>
                    <th className="px-3 py-2.5">KODE</th>
                    <th className="px-3 py-2.5">KADAR</th>
                    <th className="px-3 py-2.5 text-right">BRT KOTOR</th>
                    <th className="px-3 py-2.5 text-right">BRT BERSIH</th>
                    <th className="px-3 py-2.5 text-right">BATU</th>
                    <th className="px-3 py-2.5">KATEGORI</th>
                    <th className="px-3 py-2.5 text-right">NOMINAL</th>
                    <th className="px-3 py-2.5 text-right">CASH</th>
                    <th className="px-3 py-2.5 text-right">TF + ADMIN</th>
                    <th className="px-3 py-2.5 text-right">JUAL +O:P</th>
                    <th className="px-3 py-2.5 text-center">MASAK</th>
                    <th className="px-3 py-2.5">BANK</th>
                    <th className="px-3 py-2.5">NAMA REKENING</th>
                    <th className="px-3 py-2.5">NO. REKENING</th>
                    <th className="px-3 py-2.5 text-right">AKSI</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2ECE0]">
                  {paged.map((p) => (
                    <tr key={p.id} className="transition-colors hover:bg-[#FCF9F2]">
                      <td className="font-num px-3 py-2.5 text-[#6B5F49]">{p.no}</td>
                      <td className="font-num whitespace-nowrap px-3 py-2.5">
                        {formatDateID(p.tanggal)}
                      </td>
                      <td className="font-num whitespace-nowrap px-3 py-2.5 font-semibold text-[#1A1610]">
                        {p.kode}
                      </td>
                      <td className="font-num whitespace-nowrap px-3 py-2.5">{p.kadar}</td>
                      <td className="font-num px-3 py-2.5 text-right">
                        {p.beratKotor.toLocaleString('id-ID', { minimumFractionDigits: 3 })}
                      </td>
                      <td className="font-num px-3 py-2.5 text-right font-semibold text-[#1A1610]">
                        {p.beratBersih.toLocaleString('id-ID', { minimumFractionDigits: 3 })}
                      </td>
                      <td
                        className={`font-num px-3 py-2.5 text-right ${
                          p.selisihBatu > 0 ? 'font-semibold text-[#B91C1C]' : 'text-[#A0947D]'
                        }`}
                      >
                        {p.selisihBatu.toLocaleString('id-ID', { minimumFractionDigits: 3 })}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-[#3C3325]">
                        {p.kategori}
                      </td>
                      <td className="font-num whitespace-nowrap px-3 py-2.5 text-right font-semibold text-[#1A1610]">
                        {formatRupiah(p.nominal)}
                      </td>
                      <td className="font-num whitespace-nowrap px-3 py-2.5 text-right text-[#6B5F49]">
                        {p.pembayaranCash > 0 ? formatRupiah(p.pembayaranCash) : '-'}
                      </td>
                      <td className="font-num whitespace-nowrap px-3 py-2.5 text-right">
                        {p.pembayaranTransferAdmin > 0
                          ? formatRupiah(p.pembayaranTransferAdmin)
                          : '-'}
                      </td>
                      <td className="font-num whitespace-nowrap px-3 py-2.5 text-right text-[#6B5F49]">
                        {p.nominalJualOP > 0 ? formatRupiah(p.nominalJualOP) : '-'}
                      </td>
                      <td className="font-num px-3 py-2.5 text-center font-semibold text-[#7F590C]">
                        {p.kodeMasak}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 font-medium">{p.bank}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {p.namaRekening && p.namaRekening !== '-' ? (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenModal({
                                type: 'sync_rekening',
                                rekeningTarget: {
                                  namaRekening: p.namaRekening,
                                  nomorRekening: p.nomorRekening,
                                  bank: p.bank,
                                },
                              })
                            }
                            title="Klik untuk menyinkronkan Nama & Nomor Rekening ke semua transaksi yang sama"
                            className="font-semibold text-[#7F590C] underline decoration-[#C99B34]/60 underline-offset-2 transition hover:text-[#16120B] hover:decoration-[#B88719]"
                          >
                            {p.namaRekening}
                          </button>
                        ) : (
                          <span className="text-[#A0947D]">-</span>
                        )}
                      </td>
                      <td className="font-num whitespace-nowrap px-3 py-2.5 text-[#5C513D]">
                        {p.nomorRekening}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenModal({
                                type: 'nota_pembelian',
                                notaTarget: { kode: p.kode, tanggal: p.tanggal },
                              })
                            }
                            aria-label={`Lihat nota pembelian ${p.kode}`}
                            title="Lihat nota pembelian"
                            className="rounded p-1 text-[#7F590C] hover:bg-[#FDF4DE] hover:text-[#16120B]"
                          >
                            <Receipt className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenModal({ type: 'edit_rekapan', itemId: p.id })}
                            aria-label={`Edit pembelian ${p.kode}`}
                            title="Edit baris ini"
                            className="inline-flex items-center gap-1 rounded-md border border-[#DED6C5] bg-[#FAF7F0] px-2 py-1 text-[11px] font-semibold text-[#3C3325] hover:border-[#C99B34] hover:bg-[#FCF6E6] hover:text-[#1A1610]"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeletePurchase(p.id)}
                            aria-label={`Hapus pembelian ${p.kode}`}
                            className="rounded p-1 text-[#A0947D] hover:bg-red-50 hover:text-[#B91C1C]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-[#D8CCB2] bg-[#FAF7F0] font-bold text-[#1A1610]">
                    <td colSpan={4} className="px-3 py-2.5">
                      TOTAL ({filtered.length} baris)
                    </td>
                    <td className="font-num px-3 py-2.5 text-right">
                      {totals.beratKotor.toLocaleString('id-ID', { minimumFractionDigits: 3 })}
                    </td>
                    <td className="font-num px-3 py-2.5 text-right">
                      {totals.beratBersih.toLocaleString('id-ID', { minimumFractionDigits: 3 })}
                    </td>
                    <td className="font-num px-3 py-2.5 text-right text-[#B91C1C]">
                      {totals.selisihBatu.toLocaleString('id-ID', { minimumFractionDigits: 3 })}
                    </td>
                    <td className="px-3 py-2.5" />
                    <td className="font-num px-3 py-2.5 text-right">
                      {formatRupiah(totals.nominal)}
                    </td>
                    <td className="font-num px-3 py-2.5 text-right">
                      {formatRupiah(totals.cash)}
                    </td>
                    <td className="font-num px-3 py-2.5 text-right">
                      {formatRupiah(totals.transferAdmin)}
                    </td>
                    <td className="font-num px-3 py-2.5 text-right">
                      {formatRupiah(totals.jualOP)}
                    </td>
                    <td colSpan={5} />
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          <PaginationBar
            page={f.page}
            totalPages={totalPages}
            totalRows={filtered.length}
            onPageChange={f.setPage}
          />
        </section>
      </ScrollReveal>
    </div>
  );
}

/* =========================================================================
   SHEET 2: ASUMSI MASAK (computed automatically from Sheet 1 — NO + button!)
   ========================================================================= */

export function AsumsiMasakView({
  purchases,
  config,
  onChangeConfig,
  onOpenModal,
}: {
  purchases: GoldPurchase[];
  config: AsumsiConfig;
  onChangeConfig: (next: AsumsiConfig) => void;
  onOpenModal?: (req: ModalRequest) => void;
}) {
  const f = useSheetFilter();

  const filteredPurchases = useMemo(
    () =>
      filterByDateAndQuery(
        purchases,
        f.applied,
        (p) => p.tanggal,
        (p) =>
          `${formatDateID(p.tanggal)} ${p.tanggal} ${p.kode} ${p.kadar} ${p.kategori} ${p.kodeMasak} ${p.namaRekening} ${p.bank}`
      ),
    [purchases, f.applied]
  );

  const result = useMemo(
    () => computeAsumsiMasak(filteredPurchases, config),
    [filteredPurchases, config]
  );

  const totalPages = Math.max(1, Math.ceil(result.items.length / PAGE_SIZE));
  const paged = result.items.slice((f.page - 1) * PAGE_SIZE, f.page * PAGE_SIZE);

  const exportCSV = () => {
    const csv = buildCSVContent(
      [
        'NO',
        'TANGGAL',
        'KODE',
        'KODE MASAK',
        'KATEGORI',
        'KADAR',
        'PURITY %',
        'BERAT BERSIH (G)',
        'ESTIMASI 24K (G)',
        'MODAL PEMBELIAN',
        'BIAYA MASAK',
        'ESTIMASI NILAI JUAL',
        'ESTIMASI LABA',
        'MARGIN %',
      ],
      result.items.map((r) => [
        r.no,
        formatDateID(r.tanggal),
        r.kode,
        r.kodeMasak,
        r.kategori,
        r.kadarRaw,
        r.kadarPersen.toFixed(2),
        r.beratBersih.toFixed(3),
        r.estimasiGram24kSetelahSusut.toFixed(3),
        Math.round(r.modalPembelian),
        Math.round(r.biayaMasak),
        Math.round(r.estimasiNilaiJual),
        Math.round(r.estimasiLaba),
        r.marginPersen.toFixed(2),
      ])
    );
    downloadTextFile('asumsi-masak-semurni.csv', csv);
  };

  return (
    <div className="space-y-4">
      <FilterToolbar
        draft={f.draft}
        onChangeDraft={f.setDraft}
        onApply={f.apply}
        onReset={f.reset}
        onExportCSV={exportCSV}
        placeholder="Cari tanggal, no. nota, kode masak, kadar, kategori..."
      />

      {/* Interactive Asumsi Parameters */}
      <ScrollReveal>
        <div className="rounded-xl border border-[#E6DFD0] bg-white p-4">
          <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-[13.5px] font-bold text-[#1A1610]">
                Parameter Simulasi Asumsi Masak
              </h2>
              <p className="text-[12px] text-[#7D7058]">
                Khusus emas perhiasan &amp; leburan dari Sheet 1 — Logam Mulia (LM) tidak dimasukkan.
              </p>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="asumsi-harga-24k"
                className="mb-1 block text-[11.5px] font-semibold text-[#5C513D]"
              >
                Harga Jual Emas 24K / Gram (Rp)
              </label>
              <input
                id="asumsi-harga-24k"
                type="number"
                step={5000}
                min={0}
                value={config.hargaEmas24kPerGram}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    hargaEmas24kPerGram: Number(e.target.value) || 0,
                  })
                }
                className="font-num h-9 w-full rounded-lg border border-[#DED6C5] bg-[#FDFBF7] px-3 text-[13px] font-semibold text-[#1A1610] focus:border-[#B88719] focus:outline-none focus:ring-2 focus:ring-[#B88719]/20"
              />
            </div>
            <div>
              <label
                htmlFor="asumsi-biaya-masak"
                className="mb-1 block text-[11.5px] font-semibold text-[#5C513D]"
              >
                Biaya Masak / Gram (Rp)
              </label>
              <input
                id="asumsi-biaya-masak"
                type="number"
                step={1000}
                min={0}
                value={config.biayaMasakPerGram}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    biayaMasakPerGram: Number(e.target.value) || 0,
                  })
                }
                className="font-num h-9 w-full rounded-lg border border-[#DED6C5] bg-[#FDFBF7] px-3 text-[13px] font-semibold text-[#1A1610] focus:border-[#B88719] focus:outline-none focus:ring-2 focus:ring-[#B88719]/20"
              />
            </div>
            <div>
              <label
                htmlFor="asumsi-susut-persen"
                className="mb-1 block text-[11.5px] font-semibold text-[#5C513D]"
              >
                Asumsi Susut Masak (%)
              </label>
              <input
                id="asumsi-susut-persen"
                type="number"
                step={0.1}
                min={0}
                max={30}
                value={config.susutMasakPersen}
                onChange={(e) =>
                  onChangeConfig({
                    ...config,
                    susutMasakPersen: Number(e.target.value) || 0,
                  })
                }
                className="font-num h-9 w-full rounded-lg border border-[#DED6C5] bg-[#FDFBF7] px-3 text-[13px] font-semibold text-[#1A1610] focus:border-[#B88719] focus:outline-none focus:ring-2 focus:ring-[#B88719]/20"
              />
            </div>
          </div>
        </div>
      </ScrollReveal>

      {/* Per-Batch Summary */}
      <ScrollReveal delayMs={40}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Estimasi Murni 24K</p>
            <p className="font-num mt-0.5 text-[20px] font-semibold text-[#1A1610]">
              {formatGram(result.totals.totalEstimasiGram24k)}
            </p>
            <p className="font-num text-[11px] text-[#7D7058]">
              dari {formatGram(result.totals.totalBeratBersih)} bersih
            </p>
          </div>
          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Modal + Biaya Masak</p>
            <p className="font-num mt-0.5 text-[20px] font-semibold text-[#1A1610]">
              {formatRupiah(result.totals.totalModalPembelian + result.totals.totalBiayaMasak)}
            </p>
            <p className="font-num text-[11px] text-[#7D7058]">
              Biaya masak: {formatRupiah(result.totals.totalBiayaMasak)}
            </p>
          </div>
          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Estimasi Nilai Jual</p>
            <p className="font-num mt-0.5 text-[20px] font-semibold text-[#1A1610]">
              {formatRupiah(result.totals.totalEstimasiNilaiJual)}
            </p>
            <p className="font-num text-[11px] text-[#7D7058]">
              @{formatRupiah(config.hargaEmas24kPerGram)}/g
            </p>
          </div>
          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Proyeksi Laba / Margin</p>
            <p
              className={`font-num mt-0.5 text-[20px] font-semibold ${
                result.totals.totalEstimasiLaba >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'
              }`}
            >
              {result.totals.totalEstimasiLaba >= 0 ? '+' : ''}
              {formatRupiah(result.totals.totalEstimasiLaba)}
            </p>
            <p className="font-num text-[11px] text-[#7D7058]">
              Margin: {formatPercent(result.totals.marginPersen)}
            </p>
          </div>
        </div>
      </ScrollReveal>

      {/* Batch Table */}
      {result.batches.length > 0 && (
        <ScrollReveal delayMs={70}>
          <section className="overflow-hidden rounded-xl border border-[#E6DFD0] bg-white">
            <div className="border-b border-[#EFE8DA] px-5 py-3">
              <h2 className="text-[13.5px] font-bold text-[#1A1610]">
                Ringkasan per Kode Masak
              </h2>
            </div>
            <div className="table-scroll overflow-x-auto">
              <table className="w-full min-w-[780px] text-[12px]">
                <thead>
                  <tr className="border-b border-[#E6DFD0] bg-[#FAF7F0] text-left text-[11px] font-bold text-[#5C513D]">
                    <th className="px-4 py-2.5">KODE MASAK</th>
                    <th className="px-4 py-2.5 text-right">ITEM</th>
                    <th className="px-4 py-2.5 text-right">RATA KADAR</th>
                    <th className="px-4 py-2.5 text-right">BRT BERSIH</th>
                    <th className="px-4 py-2.5 text-right">EST. 24K</th>
                    <th className="px-4 py-2.5 text-right">MODAL + MASAK</th>
                    <th className="px-4 py-2.5 text-right">EST. JUAL</th>
                    <th className="px-4 py-2.5 text-right">EST. LABA</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2ECE0]">
                  {result.batches.map((b) => (
                    <tr key={b.kodeMasak} className="hover:bg-[#FCF9F2]">
                      <td className="font-num px-4 py-2.5 font-bold text-[#7F590C]">
                        Batch #{b.kodeMasak}
                      </td>
                      <td className="font-num px-4 py-2.5 text-right">{b.jumlahItem}</td>
                      <td className="font-num px-4 py-2.5 text-right">
                        {formatPercent(b.rataKadarPersen)}
                      </td>
                      <td className="font-num px-4 py-2.5 text-right">
                        {formatGram(b.totalBeratBersih)}
                      </td>
                      <td className="font-num px-4 py-2.5 text-right font-semibold text-[#1A1610]">
                        {formatGram(b.totalEstimasiGram24k)}
                      </td>
                      <td className="font-num px-4 py-2.5 text-right">
                        {formatRupiah(b.totalModalPembelian + b.totalBiayaMasak)}
                      </td>
                      <td className="font-num px-4 py-2.5 text-right">
                        {formatRupiah(b.totalEstimasiNilaiJual)}
                      </td>
                      <td
                        className={`font-num px-4 py-2.5 text-right font-semibold ${
                          b.totalEstimasiLaba >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'
                        }`}
                      >
                        {b.totalEstimasiLaba >= 0 ? '+' : ''}
                        {formatRupiah(b.totalEstimasiLaba)} ({formatPercent(b.marginPersen, 1)})
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </ScrollReveal>
      )}

      {/* Detailed Asumsi Table */}
      <ScrollReveal delayMs={100}>
        <section className="overflow-hidden rounded-xl border border-[#E6DFD0] bg-white">
          <div className="border-b border-[#EFE8DA] px-5 py-3.5">
            <h2 className="text-[14px] font-bold text-[#1A1610]">Rincian: ASUMSI MASAK</h2>
          </div>

          {result.items.length === 0 ? (
            <div className="px-5 py-10 text-center text-[13.5px] text-[#5C513D]">
              Tidak ada data sesuai filter.
            </div>
          ) : (
            <div className="table-scroll overflow-x-auto">
              <table className="w-full min-w-[960px] text-[11.5px]">
                <thead>
                  <tr className="border-b border-[#E6DFD0] bg-[#FAF7F0] text-left text-[10.5px] font-bold text-[#5C513D]">
                    <th className="px-2.5 py-2.5">NO</th>
                    <th className="px-2.5 py-2.5">TGL</th>
                    <th className="px-2.5 py-2.5">KODE</th>
                    <th className="px-2 py-2.5 text-center">MSK</th>
                    <th className="px-2.5 py-2.5">KATEGORI</th>
                    <th className="px-2.5 py-2.5">KADAR</th>
                    <th className="px-2 py-2.5 text-right">MURNI</th>
                    <th className="px-2.5 py-2.5 text-right">BERSIH</th>
                    <th className="px-2.5 py-2.5 text-right">EST. 24K</th>
                    <th className="px-2.5 py-2.5 text-right">MODAL</th>
                    <th className="px-2.5 py-2.5 text-right">BIAYA</th>
                    <th className="px-2.5 py-2.5 text-right">EST. JUAL</th>
                    <th className="px-2.5 py-2.5 text-right">EST. LABA</th>
                    {onOpenModal && <th className="px-2.5 py-2.5 text-right">AKSI</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2ECE0]">
                  {paged.map((row) => (
                    <tr key={row.purchaseId} className="hover:bg-[#FCF9F2]">
                      <td className="font-num px-2.5 py-2 text-[#6B5F49]">{row.no}</td>
                      <td className="font-num whitespace-nowrap px-2.5 py-2">
                        {formatDateID(row.tanggal)}
                      </td>
                      <td className="font-num whitespace-nowrap px-2.5 py-2 font-semibold text-[#1A1610]">
                        {row.kode}
                      </td>
                      <td className="font-num px-2 py-2 text-center font-semibold text-[#7F590C]">
                        {row.kodeMasak}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2">{row.kategori}</td>
                      <td className="font-num max-w-[115px] truncate px-2.5 py-2" title={row.kadarRaw}>
                        {row.kadarRaw}
                      </td>
                      <td className="font-num whitespace-nowrap px-2.5 py-2 text-right">
                        {formatPercent(row.kadarPersen, 1)}
                      </td>
                      <td className="font-num whitespace-nowrap px-2.5 py-2 text-right">
                        {row.beratBersih.toFixed(3)}
                      </td>
                      <td className="font-num whitespace-nowrap px-2.5 py-2 text-right font-semibold text-[#1A1610]">
                        {row.estimasiGram24kSetelahSusut.toFixed(3)}
                      </td>
                      <td className="font-num whitespace-nowrap px-2.5 py-2 text-right">
                        {formatRupiah(row.modalPembelian)}
                      </td>
                      <td className="font-num whitespace-nowrap px-2.5 py-2 text-right text-[#6B5F49]">
                        {row.biayaMasak > 0 ? formatRupiah(row.biayaMasak) : '-'}
                      </td>
                      <td className="font-num whitespace-nowrap px-2.5 py-2 text-right">
                        {formatRupiah(row.estimasiNilaiJual)}
                      </td>
                      <td
                        className={`font-num whitespace-nowrap px-2.5 py-2 text-right font-semibold ${
                          row.estimasiLaba >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'
                        }`}
                      >
                        {row.estimasiLaba >= 0 ? '+' : ''}
                        {formatRupiah(row.estimasiLaba)}
                      </td>
                      {onOpenModal && (
                        <td className="whitespace-nowrap px-2.5 py-2 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              onOpenModal({ type: 'edit_rekapan', itemId: row.purchaseId })
                            }
                            aria-label={`Edit data pembelian ${row.kode}`}
                            title="Edit data sumber di 1. Rekapan Pembelian"
                            className="inline-flex items-center gap-1 rounded-md border border-[#DED6C5] bg-[#FAF7F0] px-2 py-1 text-[11px] font-semibold text-[#3C3325] hover:border-[#C99B34] hover:bg-[#FCF6E6] hover:text-[#1A1610]"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <PaginationBar
            page={f.page}
            totalPages={totalPages}
            totalRows={result.items.length}
            onPageChange={f.setPage}
          />
        </section>
      </ScrollReveal>
    </div>
  );
}

/* =========================================================================
   SHEET 3: CATATAN MASAK
   ========================================================================= */

export function CatatanMasakView({
  entries,
  onOpenModal,
  onDeleteEntry,
  onImportCSV,
}: {
  entries: CatatanMasak[];
  onOpenModal: (req: ModalRequest) => void;
  onDeleteEntry: (id: string) => void;
  onImportCSV?: (file: File) => void;
}) {
  const f = useSheetFilter();
  const filtered = useMemo(
    () =>
      filterByDateAndQuery(
        entries,
        f.applied,
        (c) => c.tanggal,
        (c) =>
          `${formatDateID(c.tanggal)} ${c.tanggal} ${c.kodeMasak} ${c.pembeli} ${c.keterangan} ${c.totalPenjualan}`
      ).sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.no - a.no),
    [entries, f.applied]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice((f.page - 1) * PAGE_SIZE, f.page * PAGE_SIZE);

  const totals = {
    hasil24k: filtered.reduce((s, r) => s + r.beratHasil24k, 0),
    penjualan: filtered.reduce((s, r) => s + r.totalPenjualan, 0),
    laba: filtered.reduce((s, r) => s + r.labaBersih, 0),
  };

  const exportCSV = () => {
    const csv = buildCSVContent(
      [
        'NO',
        'TANGGAL',
        'KODE MASAK',
        'BERAT MASUK',
        'HASIL 24K',
        'SUSUT G',
        'SUSUT %',
        'MODAL EMAS',
        'BIAYA MASAK',
        'HARGA JUAL/G',
        'TOTAL PENJUALAN',
        'LABA BERSIH',
        'PEMBELI',
        'KETERANGAN',
      ],
      filtered.map((c) => [
        c.no,
        formatDateID(c.tanggal),
        c.kodeMasak,
        c.beratMasuk,
        c.beratHasil24k,
        c.susutGram,
        c.susutPersen.toFixed(2),
        c.modalEmas,
        c.biayaMasak,
        c.hargaJualPerGram,
        c.totalPenjualan,
        c.labaBersih,
        c.pembeli,
        c.keterangan,
      ])
    );
    downloadTextFile('catatan-masak-semurni.csv', csv);
  };

  const downloadTemplate = () => {
    const csv = buildCSVContent(
      [
        'NO',
        'TANGGAL',
        'KODE MASAK',
        'BERAT MASUK',
        'HASIL 24K',
        'SUSUT G',
        'SUSUT %',
        'MODAL EMAS',
        'BIAYA MASAK',
        'HARGA JUAL/G',
        'TOTAL PENJUALAN',
        'LABA BERSIH',
        'PEMBELI',
        'KETERANGAN',
      ],
      [
        [
          1,
          '26/12/2026',
          '1',
          '25.50',
          '18.20',
          '7.30',
          '28.63',
          '32000000',
          '250000',
          '2250000',
          '40950000',
          '8700000',
          'Contoh Pembeli',
          'Batch lebur contoh',
        ],
      ]
    );
    downloadTextFile('template-catatan-masak.csv', csv);
  };

  return (
    <div className="space-y-4">
      <FilterToolbar
        draft={f.draft}
        onChangeDraft={f.setDraft}
        onApply={f.apply}
        onReset={f.reset}
        onExportCSV={exportCSV}
        onImportCSV={onImportCSV}
        placeholder="Cari tanggal, kode masak, pembeli, keterangan..."
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3">
          <p className="text-[11px] font-semibold text-[#7D7058]">Total Hasil Emas 24K</p>
          <p className="font-num mt-0.5 text-[18px] font-semibold text-[#1A1610]">
            {formatGram(totals.hasil24k)}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3">
          <p className="text-[11px] font-semibold text-[#7D7058]">Total Penjualan</p>
          <p className="font-num mt-0.5 text-[18px] font-semibold text-[#1A1610]">
            {formatRupiah(totals.penjualan)}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3">
          <p className="text-[11px] font-semibold text-[#7D7058]">Realisasi Laba Bersih</p>
          <p
            className={`font-num mt-0.5 text-[18px] font-semibold ${
              totals.laba >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'
            }`}
          >
            {formatRupiah(totals.laba)}
          </p>
        </div>
      </div>

      <section className="overflow-hidden rounded-xl border border-[#E6DFD0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE8DA] px-5 py-3.5">
          <h2 className="text-[14px] font-bold text-[#1A1610]">Rincian: CATATAN MASAK</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={downloadTemplate}
              className="inline-flex items-center gap-1 rounded-lg border border-[#DED6C5] bg-[#FAF7F0] px-2.5 py-1.5 text-[11.5px] font-semibold text-[#5C513D] hover:bg-[#EFE8DA]"
            >
              <FileDown className="h-3.5 w-3.5" />
              Template CSV
            </button>
            <MagneticButton
              onClick={() => onOpenModal({ type: 'add_catatan' })}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#B88719] px-3 py-1.5 text-[12px] font-bold text-white hover:bg-[#9F710F]"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Catatan Masak
            </MagneticButton>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-[14px] font-semibold text-[#3C3325]">
              Belum ada catatan realisasi masak.
            </p>
            <p className="mt-1 text-[12.5px] text-[#7D7058]">
              Catat hasil leburan 24K, susut aktual, pembeli, dan laba bersih setiap batch masak.
            </p>
            <MagneticButton
              onClick={() => onOpenModal({ type: 'add_catatan' })}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#B88719] px-4 py-2 text-[12.5px] font-bold text-white hover:bg-[#9F710F]"
            >
              <Plus className="h-4 w-4" />
              Catat Batch Pertama
            </MagneticButton>
          </div>
        ) : (
          <div className="table-scroll overflow-x-auto">
            <table className="w-full min-w-[1050px] text-[12px]">
              <thead>
                <tr className="border-b border-[#E6DFD0] bg-[#FAF7F0] text-left text-[11px] font-bold text-[#5C513D]">
                  <th className="px-3 py-2.5">NO</th>
                  <th className="px-3 py-2.5">TANGGAL</th>
                  <th className="px-3 py-2.5">KODE MASAK</th>
                  <th className="px-3 py-2.5 text-right">MASUK</th>
                  <th className="px-3 py-2.5 text-right">HASIL 24K</th>
                  <th className="px-3 py-2.5 text-right">SUSUT</th>
                  <th className="px-3 py-2.5 text-right">MODAL</th>
                  <th className="px-3 py-2.5 text-right">BIAYA</th>
                  <th className="px-3 py-2.5 text-right">PENJUALAN</th>
                  <th className="px-3 py-2.5 text-right">LABA</th>
                  <th className="px-3 py-2.5">PEMBELI</th>
                  <th className="px-3 py-2.5 text-right">AKSI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2ECE0]">
                {paged.map((c) => (
                  <tr key={c.id} className="hover:bg-[#FCF9F2]">
                    <td className="font-num px-3 py-2.5">{c.no}</td>
                    <td className="font-num whitespace-nowrap px-3 py-2.5">
                      {formatDateID(c.tanggal)}
                    </td>
                    <td className="font-num px-3 py-2.5 font-bold text-[#7F590C]">
                      {c.kodeMasak}
                    </td>
                    <td className="font-num px-3 py-2.5 text-right">{formatGram(c.beratMasuk)}</td>
                    <td className="font-num px-3 py-2.5 text-right font-semibold">
                      {formatGram(c.beratHasil24k)}
                    </td>
                    <td className="font-num px-3 py-2.5 text-right text-[#B91C1C]">
                      {formatGram(c.susutGram, 2)} ({formatPercent(c.susutPersen, 1)})
                    </td>
                    <td className="font-num px-3 py-2.5 text-right">{formatRupiah(c.modalEmas)}</td>
                    <td className="font-num px-3 py-2.5 text-right">
                      {formatRupiah(c.biayaMasak)}
                    </td>
                    <td className="font-num px-3 py-2.5 text-right">
                      {formatRupiah(c.totalPenjualan)}
                    </td>
                    <td
                      className={`font-num px-3 py-2.5 text-right font-semibold ${
                        c.labaBersih >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {formatRupiah(c.labaBersih)}
                    </td>
                    <td className="px-3 py-2.5">{c.pembeli || '-'}</td>
                    <td className="whitespace-nowrap px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenModal({ type: 'edit_catatan', itemId: c.id })}
                          aria-label={`Edit catatan masak ${c.kodeMasak}`}
                          title="Edit baris ini"
                          className="inline-flex items-center gap-1 rounded-md border border-[#DED6C5] bg-[#FAF7F0] px-2 py-1 text-[11px] font-semibold text-[#3C3325] hover:border-[#C99B34] hover:bg-[#FCF6E6] hover:text-[#1A1610]"
                        >
                          <Pencil className="h-3 w-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteEntry(c.id)}
                          aria-label={`Hapus catatan masak ${c.kodeMasak}`}
                          className="rounded p-1 text-[#A0947D] hover:bg-red-50 hover:text-[#B91C1C]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <PaginationBar
          page={f.page}
          totalPages={totalPages}
          totalRows={filtered.length}
          onPageChange={f.setPage}
        />
      </section>
    </div>
  );
}

/* =========================================================================
   SHEET 4 & 5: STOCK LM & STOCK SILVER KING
   ========================================================================= */

export function StockView({
  kind,
  items,
  onOpenModal,
  onDeleteItem,
  onImportCSV,
}: {
  kind: StockKind;
  items: StockItem[];
  onOpenModal: (req: ModalRequest) => void;
  onDeleteItem: (id: string) => void;
  onImportCSV?: (file: File) => void;
}) {
  const f = useSheetFilter();
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'TERSEDIA' | 'TERJUAL'>('ALL');
  const label = kind === 'LM' ? 'STOCK LM' : 'STOCK SILVER KING';
  const buyType = kind === 'LM' ? 'buy_lm' : 'buy_silver';
  const editType = kind === 'LM' ? 'edit_lm' : 'edit_silver';
  const sellType = kind === 'LM' ? 'sell_lm' : 'sell_silver';

  const summary = useMemo(() => computeStockSummary(items), [items]);

  const filtered = useMemo(() => {
    const base = filterByDateAndQuery(
      items,
      f.applied,
      (s) => s.tanggalBeli,
      (s) =>
        `${formatDateID(s.tanggalBeli)} ${s.tanggalBeli} ${s.tanggalJual ? `${formatDateID(s.tanggalJual)} ${s.tanggalJual}` : ''} ${s.kode} ${s.brand} ${s.tahunSeri} ${s.kadar} ${s.supplier} ${s.namaPembeli || ''} ${s.metodeBayarJual || ''} ${s.nomorNotaJual || ''} ${s.status} ${s.nominalBeli} ${s.hargaJualPerGram || ''} ${s.nominalJual || ''}`
    );
    const byStatus =
      statusFilter === 'ALL' ? base : base.filter((s) => s.status === statusFilter);
    return byStatus.sort((a, b) => a.status.localeCompare(b.status) || b.no - a.no);
  }, [items, f.applied, statusFilter]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice((f.page - 1) * PAGE_SIZE, f.page * PAGE_SIZE);

  const exportCSV = () => {
    const csv = buildCSVContent(
      [
        'NO',
        'TANGGAL BELI',
        'KODE',
        'BRAND',
        'TAHUN/SERI',
        'BERAT (G)',
        'KADAR',
        'HARGA BELI/G',
        'NOMINAL BELI',
        'SUPPLIER',
        'STATUS',
        'TANGGAL JUAL',
        'HARGA JUAL/G',
        'NOMINAL JUAL',
        'PEMBELI',
        'LABA',
        'METODE BAYAR',
        'NOMOR NOTA',
      ],
      filtered.map((s) => [
        s.no,
        formatDateID(s.tanggalBeli),
        s.kode,
        s.brand,
        s.tahunSeri,
        s.beratGram,
        s.kadar,
        s.hargaBeliPerGram,
        s.nominalBeli,
        s.supplier,
        s.status,
        s.tanggalJual ? formatDateID(s.tanggalJual) : '',
        s.hargaJualPerGram ?? '',
        s.nominalJual ?? '',
        s.namaPembeli ?? '',
        s.laba ?? '',
        s.metodeBayarJual ?? '',
        s.nomorNotaJual ?? '',
      ])
    );
    downloadTextFile(`${kind === 'LM' ? 'stock-lm' : 'stock-silver-king'}-semurni.csv`, csv);
  };

  const downloadTemplate = () => {
    const isLM = kind === 'LM';
    const csv = buildCSVContent(
      [
        'NO',
        'TANGGAL BELI',
        'KODE',
        'BRAND',
        'TAHUN/SERI',
        'BERAT (G)',
        'KADAR',
        'HARGA BELI/G',
        'NOMINAL BELI',
        'SUPPLIER',
        'STATUS',
        'TANGGAL JUAL',
        'HARGA JUAL/G',
        'NOMINAL JUAL',
        'PEMBELI',
        'LABA',
        'METODE BAYAR',
        'NOMOR NOTA',
      ],
      [
        [
          1,
          '26/12/2026',
          isLM ? 'LM-CTH-01' : 'SK-CTH-01',
          isLM ? 'Antam LM' : 'Silver King',
          '2026',
          isLM ? '5' : '100',
          isLM ? '99,99%' : '99,9%',
          isLM ? '2200000' : '25000',
          isLM ? '11000000' : '2500000',
          'Supplier Contoh',
          'TERSEDIA',
          '',
          '',
          '',
          '',
          '',
          '',
          '',
        ],
      ]
    );
    downloadTextFile(`template-${isLM ? 'stock-lm' : 'stock-silver-king'}.csv`, csv);
  };

  return (
    <div className="space-y-4">
      <FilterToolbar
        draft={f.draft}
        onChangeDraft={f.setDraft}
        onApply={f.apply}
        onReset={f.reset}
        onExportCSV={exportCSV}
        onImportCSV={onImportCSV}
        placeholder="Cari tanggal, kode, no. nota, brand, supplier, pembeli, metode bayar..."
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <div className="rounded-xl border border-[#2C2314] bg-[#16120B] px-4 py-3.5 text-[#FCF6E6]">
          <p className="text-[11px] font-semibold text-[#D8C59B]">
            Modal Semua Pembelian {kind === 'LM' ? 'LM' : 'Silver'}
          </p>
          <p className="font-num mt-0.5 text-[21px] font-semibold text-white">
            {formatRupiah(summary.totalModalPembelian)}
          </p>
          <p className="font-num text-[11px] text-[#BFB397]">
            {summary.totalPcs} item · {formatGram(summary.totalGram, 2)} (aktif + terjual)
          </p>
        </div>
        <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
          <p className="text-[11px] font-semibold text-[#7D7058]">
            Total Penjualan {kind === 'LM' ? 'LM' : 'Silver'}
          </p>
          <p className="font-num mt-0.5 text-[21px] font-semibold text-[#1D4ED8]">
            {formatRupiah(summary.omzetTerjual)}
          </p>
          <p className="font-num text-[11px] text-[#7D7058]">
            {summary.terjualPcs} item terjual · {formatGram(summary.terjualGram, 2)}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
          <p className="text-[11px] font-semibold text-[#7D7058]">
            Laba Jual {kind === 'LM' ? 'LM' : 'Silver'}
          </p>
          <p
            className={`font-num mt-0.5 text-[21px] font-semibold ${
              summary.realisasiLaba >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'
            }`}
          >
            {summary.realisasiLaba >= 0 ? '+' : ''}
            {formatRupiah(summary.realisasiLaba)}
          </p>
          <p className="font-num text-[11px] text-[#7D7058]">
            {summary.modalTerjual > 0
              ? `Margin ${formatPercent((summary.realisasiLaba / summary.modalTerjual) * 100, 1)} dari modal terjual`
              : 'Selisih jual terhadap modal terjual'}
          </p>
        </div>
        <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
          <p className="text-[11px] font-semibold text-[#7D7058]">Stok Tersedia</p>
          <p className="font-num mt-0.5 text-[19px] font-semibold text-[#1A1610]">
            {formatGram(summary.tersediaGram, 2)}
          </p>
          <p className="font-num text-[11px] text-[#7D7058]">{summary.tersediaPcs} item aktif</p>
        </div>
        <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
          <p className="text-[11px] font-semibold text-[#7D7058]">Modal Aktif (Tersedia)</p>
          <p className="font-num mt-0.5 text-[19px] font-semibold text-[#1A1610]">
            {formatRupiah(summary.modalAktif)}
          </p>
          <p className="text-[11px] text-[#7D7058]">Nilai perolehan belum terjual</p>
        </div>
        <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
          <p className="text-[11px] font-semibold text-[#7D7058]">Modal Terjual (HPP)</p>
          <p className="font-num mt-0.5 text-[19px] font-semibold text-[#5C513D]">
            {formatRupiah(summary.modalTerjual)}
          </p>
          <p className="font-num text-[11px] text-[#7D7058]">
            {summary.terjualPcs} dari {summary.totalPcs} item telah terjual
          </p>
        </div>
      </div>

      <section className="overflow-hidden rounded-xl border border-[#E6DFD0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#EFE8DA] px-5 py-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-[14px] font-bold text-[#1A1610]">Rincian: {label}</h2>
            <div className="inline-flex rounded-lg border border-[#E6DFD0] bg-[#FAF7F0] p-0.5 text-[11.5px] font-semibold">
              {(['ALL', 'TERSEDIA', 'TERJUAL'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => {
                    setStatusFilter(st);
                    f.setPage(1);
                  }}
                  className={`rounded-md px-2.5 py-1 transition ${
                    statusFilter === st
                      ? 'bg-[#16120B] text-[#FCF6E6]'
                      : 'text-[#6B5F49] hover:text-[#1A1610]'
                  }`}
                >
                  {st === 'ALL' ? 'Semua' : st === 'TERSEDIA' ? 'Tersedia' : 'Terjual'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={downloadTemplate}
              className="inline-flex items-center gap-1 rounded-lg border border-[#DED6C5] bg-[#FAF7F0] px-2.5 py-1.5 text-[11.5px] font-semibold text-[#5C513D] hover:bg-[#EFE8DA]"
            >
              <FileDown className="h-3.5 w-3.5" />
              Template CSV
            </button>
            <MagneticButton
              onClick={() => onOpenModal({ type: buyType })}
              className="inline-flex items-center gap-1 rounded-lg bg-[#16794B] px-3 py-1.5 text-[12px] font-bold text-white hover:bg-[#146A42]"
            >
              <Plus className="h-3.5 w-3.5" />
              Beli
            </MagneticButton>
            <MagneticButton
              onClick={() => onOpenModal({ type: sellType })}
              className="inline-flex items-center gap-1 rounded-lg bg-[#B88719] px-3 py-1.5 text-[12px] font-bold text-white hover:bg-[#9F710F]"
            >
              <Tag className="h-3.5 w-3.5" />
              Jual
            </MagneticButton>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-[14px] font-semibold text-[#3C3325]">
              Belum ada data {label.toLowerCase()} sesuai filter.
            </p>
            <p className="mt-1 text-[12.5px] text-[#7D7058]">
              Klik tombol +Beli untuk mencatat stok baru. Setelah tersedia, cukup klik item atau tombol +Jual.
            </p>
            <MagneticButton
              onClick={() => onOpenModal({ type: buyType })}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#16794B] px-4 py-2 text-[12.5px] font-bold text-white hover:bg-[#146A42]"
            >
              <Plus className="h-4 w-4" />
              +Beli {kind === 'LM' ? 'Stock LM' : 'Silver King'} Pertama
            </MagneticButton>
          </div>
        ) : (
          <div className="table-scroll overflow-x-auto">
            <table className="w-full min-w-[980px] text-[11.5px]">
              <thead>
                <tr className="border-b border-[#E6DFD0] bg-[#FAF7F0] text-left text-[10.5px] font-bold text-[#5C513D]">
                  <th className="px-2.5 py-2.5">NO</th>
                  <th className="px-2.5 py-2.5">TGL BELI</th>
                  <th className="px-2.5 py-2.5">KODE / SERI</th>
                  <th className="px-2.5 py-2.5">BRAND</th>
                  <th className="px-2.5 py-2.5 text-right">BERAT</th>
                  <th className="px-2.5 py-2.5 text-right">MODAL</th>
                  <th className="px-2.5 py-2.5 text-right">BELI/G</th>
                  <th className="px-2.5 py-2.5">STATUS</th>
                  <th className="px-2.5 py-2.5 text-right">JUAL/G</th>
                  <th className="px-2.5 py-2.5 text-right">TOTAL JUAL</th>
                  <th className="px-2.5 py-2.5">PEMBELI</th>
                  <th className="px-2.5 py-2.5 text-right">LABA</th>
                  <th className="px-2.5 py-2.5 text-right">AKSI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2ECE0]">
                {paged.map((item) => {
                  const isAvailable = item.status === 'TERSEDIA';
                  return (
                    <tr
                      key={item.id}
                      onClick={() => {
                        if (isAvailable) onOpenModal({ type: sellType, itemId: item.id });
                      }}
                      className={`transition-colors ${
                        isAvailable
                          ? 'cursor-pointer hover:bg-[#FCF6E6]'
                          : 'bg-[#FAF9F6] text-[#6B5F49]'
                      }`}
                      title={
                        isAvailable
                          ? 'Klik baris ini untuk langsung menjual item'
                          : 'Item sudah terjual'
                      }
                    >
                      <td className="font-num px-2.5 py-2">{item.no}</td>
                      <td className="font-num whitespace-nowrap px-2.5 py-2">
                        {formatDateID(item.tanggalBeli)}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2">
                        <span className="font-num block font-semibold leading-tight text-[#1A1610]">
                          {item.kode}
                        </span>
                        <span className="block text-[10.5px] leading-tight text-[#7D7058]">
                          {item.tahunSeri}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 font-medium text-[#1A1610]">
                        {item.brand}
                      </td>
                      <td className="font-num whitespace-nowrap px-2.5 py-2 text-right font-semibold text-[#1A1610]">
                        {formatGram(item.beratGram, 2)}
                      </td>
                      <td className="font-num whitespace-nowrap px-2.5 py-2 text-right">
                        {formatRupiah(item.nominalBeli)}
                      </td>
                      <td className="font-num whitespace-nowrap px-2.5 py-2 text-right text-[#6B5F49]">
                        {formatRupiah(item.hargaBeliPerGram)}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2 font-bold">
                        {isAvailable ? (
                          <span className="text-[#16794B]">TERSEDIA</span>
                        ) : (
                          <span className="text-[#7F590C]">TERJUAL</span>
                        )}
                      </td>
                      <td className="font-num whitespace-nowrap px-2.5 py-2 text-right">
                        {item.hargaJualPerGram ? formatRupiah(item.hargaJualPerGram) : '-'}
                      </td>
                      <td className="font-num whitespace-nowrap px-2.5 py-2 text-right font-semibold text-[#1A1610]">
                        {item.nominalJual ? formatRupiah(item.nominalJual) : '-'}
                      </td>
                      <td className="whitespace-nowrap px-2.5 py-2">
                        {item.namaPembeli ? (
                          <div>
                            <span className="block font-medium text-[#1A1610]">
                              {item.namaPembeli}
                            </span>
                            {item.metodeBayarJual && (
                              <span className="block text-[10px] text-[#7D7058]">
                                {item.metodeBayarJual}
                              </span>
                            )}
                          </div>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td
                        className={`font-num whitespace-nowrap px-2.5 py-2 text-right font-semibold ${
                          (item.laba ?? 0) >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'
                        }`}
                      >
                        {item.laba !== undefined
                          ? `${item.laba >= 0 ? '+' : ''}${formatRupiah(item.laba)}`
                          : '-'}
                      </td>
                      <td
                        className="whitespace-nowrap px-2.5 py-2 text-right"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          {isAvailable ? (
                            <button
                              type="button"
                              onClick={() => onOpenModal({ type: sellType, itemId: item.id })}
                              className="rounded-md bg-[#B88719] px-2 py-1 text-[11px] font-bold text-white hover:bg-[#9F710F]"
                            >
                              Jual
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() =>
                                onOpenModal({
                                  type: 'nota_jual',
                                  stockKind: kind,
                                  itemId: item.id,
                                })
                              }
                              title="Lihat & cetak nota pembeli"
                              className="inline-flex items-center gap-1 rounded-md border border-[#C99B34]/50 bg-[#FCF6E6] px-2 py-1 text-[11px] font-bold text-[#7F590C] hover:bg-[#F5EBD2]"
                            >
                              <Receipt className="h-3 w-3" />
                              Nota
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onOpenModal({ type: editType, itemId: item.id })}
                            aria-label={`Edit ${item.kode}`}
                            title="Edit data & status item ini"
                            className="inline-flex items-center gap-1 rounded-md border border-[#DED6C5] bg-[#FAF7F0] px-2 py-1 text-[11px] font-semibold text-[#3C3325] hover:border-[#C99B34] hover:bg-[#FCF6E6] hover:text-[#1A1610]"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteItem(item.id)}
                            aria-label={`Hapus ${item.kode}`}
                            className="rounded p-1 text-[#A0947D] hover:bg-red-50 hover:text-[#B91C1C]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <PaginationBar
          page={f.page}
          totalPages={totalPages}
          totalRows={filtered.length}
          onPageChange={f.setPage}
        />
      </section>
    </div>
  );
}

/* =========================================================================
   SHEET 6 & 7: PENGELUARAN CASH & PENGELUARAN BEKASI
   ========================================================================= */

export function ExpenseView({
  target,
  entries,
  onOpenModal,
  onDeleteEntry,
  onImportCSV,
}: {
  target: 'CASH' | 'BEKASI';
  entries: ExpenseEntry[];
  onOpenModal: (req: ModalRequest) => void;
  onDeleteEntry: (id: string) => void;
  onImportCSV?: (file: File) => void;
}) {
  const f = useSheetFilter();
  const isCash = target === 'CASH';
  const title = isCash ? 'PENGELUARAN CASH' : 'PENGELUARAN BEKASI';
  const addType = isCash ? 'add_cash' : 'add_bekasi';
  const editType = isCash ? 'edit_cash' : 'edit_bekasi';

  const filtered = useMemo(
    () =>
      filterByDateAndQuery(
        entries,
        f.applied,
        (e) => e.tanggal,
        (e) =>
          isCash
            ? `${formatDateID(e.tanggal)} ${e.tanggal} ${e.kodeNota} ${
                isCashTopUp(e) ? 'TAMBAH SALDO' : 'KELUAR PENGELUARAN'
              } ${e.keterangan} ${e.penerima} ${e.catatan} ${e.nominal}`
            : `${formatDateID(e.tanggal)} ${e.tanggal} ${e.kodeNota} ${normalizeBekasiCategory(
                e.kategori
              )} ${e.keterangan} ${e.banyaknya || e.penerima} ${e.hargaSatuan ?? ''} ${e.catatan} ${e.nominal}`
      ).sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.no - a.no),
    [entries, f.applied, isCash]
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const paged = filtered.slice((f.page - 1) * PAGE_SIZE, f.page * PAGE_SIZE);
  const cashSum = useMemo(() => computeCashBalanceSummary(entries), [entries]);
  const bekasiSum = useMemo(() => computeBekasiSummary(filtered), [filtered]);

  const exportCSV = () => {
    const csvRows = [...filtered].sort((a, b) => a.no - b.no || a.tanggal.localeCompare(b.tanggal));
    const csv = isCash
      ? buildCSVContent(
          ['NO', 'TANGGAL', 'KODE NOTA', 'TIPE', 'KETERANGAN', 'SUMBER', 'NOMINAL', 'CATATAN'],
          csvRows.map((e) => [
            e.no,
            formatDateID(e.tanggal),
            e.kodeNota,
            isCashTopUp(e) ? 'TAMBAH SALDO' : 'KELUAR',
            e.keterangan,
            e.penerima,
            e.nominal,
            e.catatan,
          ])
        )
      : buildCSVContent(
          [
            'NO',
            'TANGGAL',
            'KODE NOTA',
            'KATEGORI',
            'KETERANGAN',
            'BANYAKNYA',
            'HARGA SATUAN',
            'NOMINAL',
            'CATATAN',
          ],
          csvRows.map((e) => [
            e.no,
            formatDateID(e.tanggal),
            e.kodeNota,
            normalizeBekasiCategory(e.kategori),
            e.keterangan,
            e.banyaknya || (e.penerima && e.penerima !== '-' ? e.penerima : '-'),
            e.hargaSatuan && e.hargaSatuan > 0 ? e.hargaSatuan : 0,
            e.nominal,
            e.catatan,
          ])
        );
    downloadTextFile(`${isCash ? 'pengeluaran-cash' : 'pengeluaran-bekasi'}-semurni.csv`, csv);
  };

  const downloadTemplate = () => {
    const csv = isCash
      ? buildCSVContent(
          ['NO', 'TANGGAL', 'KODE NOTA', 'TIPE', 'KETERANGAN', 'SUMBER', 'NOMINAL', 'CATATAN'],
          [
            [1, '26/12/2026', 'SLD-01', 'TAMBAH SALDO', 'Modal awal kas toko', 'Owner', '5000000', ''],
            [2, '26/12/2026', 'CSH-01', 'KELUAR', 'Contoh pengeluaran cash', '-', '150000', ''],
          ]
        )
      : buildCSVContent(
          [
            'NO',
            'TANGGAL',
            'KODE NOTA',
            'KATEGORI',
            'KETERANGAN',
            'BANYAKNYA',
            'HARGA SATUAN',
            'NOMINAL',
            'CATATAN',
          ],
          [
            [1, '26/12/2026', 'BKS-01', 'CASH', 'Air galon', '2 galon', '25000', '50000', ''],
            [2, '26/12/2026', 'BKS-02', 'TRANSFER', 'Listrik toko', '1 bulan', '300000', '300000', ''],
          ]
        );
    downloadTextFile(
      `template-${isCash ? 'pengeluaran-cash' : 'pengeluaran-bekasi'}.csv`,
      csv
    );
  };

  return (
    <div className="space-y-4">
      <FilterToolbar
        draft={f.draft}
        onChangeDraft={f.setDraft}
        onApply={f.apply}
        onReset={f.reset}
        onExportCSV={exportCSV}
        onImportCSV={onImportCSV}
        placeholder={
          isCash
            ? 'Cari tanggal, no. nota, tipe (saldo/keluar), keterangan, catatan...'
            : 'Cari tanggal, no. nota, CASH / TRANSFER, keterangan, banyaknya, harga satuan...'
        }
      />

      {isCash ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Sisa Saldo Cash</p>
            <p
              className={`font-num mt-0.5 text-[22px] font-semibold ${
                cashSum.sisaSaldo >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'
              }`}
            >
              {formatRupiah(cashSum.sisaSaldo)}
            </p>
            <p className="mt-0.5 text-[10.5px] text-[#7D7058]">Total Saldo − Saldo Keluar</p>
          </div>
          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Total Saldo Masuk</p>
            <p className="font-num mt-0.5 text-[22px] font-semibold text-[#16794B]">
              {formatRupiah(cashSum.totalTambahSaldo)}
            </p>
            <p className="font-num mt-0.5 text-[10.5px] text-[#7D7058]">
              {cashSum.countTambahSaldo} transaksi masuk
            </p>
          </div>
          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Total Saldo Keluar</p>
            <p className="font-num mt-0.5 text-[22px] font-semibold text-[#B91C1C]">
              {formatRupiah(cashSum.totalPengeluaran)}
            </p>
            <p className="font-num mt-0.5 text-[10.5px] text-[#7D7058]">
              {cashSum.countPengeluaran} transaksi keluar
            </p>
          </div>
          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Jumlah Transaksi</p>
            <p className="font-num mt-0.5 text-[22px] font-semibold text-[#1A1610]">
              {filtered.length} baris
            </p>
            {filtered.length !== entries.length && (
              <p className="font-num mt-0.5 text-[10.5px] text-[#7D7058]">
                dari total {entries.length} baris
              </p>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Total Pengeluaran Bekasi</p>
            <p className="font-num mt-0.5 text-[22px] font-semibold text-[#B91C1C]">
              {formatRupiah(bekasiSum.totalPengeluaran)}
            </p>
          </div>
          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Total CASH</p>
            <p className="font-num mt-0.5 text-[22px] font-semibold text-[#9F710F]">
              {formatRupiah(bekasiSum.totalCash)}
            </p>
          </div>
          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Total TRANSFER</p>
            <p className="font-num mt-0.5 text-[22px] font-semibold text-[#1D4ED8]">
              {formatRupiah(bekasiSum.totalTransfer)}
            </p>
          </div>
          <div className="rounded-xl border border-[#E6DFD0] bg-white px-4 py-3.5">
            <p className="text-[11px] font-semibold text-[#7D7058]">Jumlah Transaksi</p>
            <p className="font-num mt-0.5 text-[22px] font-semibold text-[#1A1610]">
              {filtered.length} baris
            </p>
          </div>
        </div>
      )}

      <section className="overflow-hidden rounded-xl border border-[#E6DFD0] bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE8DA] px-5 py-3.5">
          <h2 className="text-[14px] font-bold text-[#1A1610]">Rincian: {title}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={downloadTemplate}
              className="inline-flex items-center gap-1 rounded-lg border border-[#DED6C5] bg-[#FAF7F0] px-2.5 py-1.5 text-[11.5px] font-semibold text-[#5C513D] hover:bg-[#EFE8DA]"
            >
              <FileDown className="h-3.5 w-3.5" />
              Template CSV
            </button>
            {isCash && (
              <MagneticButton
                onClick={() => onOpenModal({ type: 'add_cash_saldo' })}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#16794B] px-3 py-1.5 text-[12px] font-bold text-white hover:bg-[#12633D]"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Saldo
              </MagneticButton>
            )}
            <MagneticButton
              onClick={() => onOpenModal({ type: addType })}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#B88719] px-3 py-1.5 text-[12px] font-bold text-white hover:bg-[#9F710F]"
            >
              <Plus className="h-3.5 w-3.5" />
              Tambah Pengeluaran
            </MagneticButton>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <p className="text-[14px] font-semibold text-[#3C3325]">
              Belum ada catatan {title.toLowerCase()}.
            </p>
            <p className="mt-1 text-[12.5px] text-[#7D7058]">
              {isCash
                ? 'Klik + Tambah Saldo untuk mencatat kas masuk atau + Tambah Pengeluaran untuk mencatat biaya.'
                : 'Klik tombol + di sidebar kiri atau tombol di bawah untuk menambah pengeluaran baru (CASH / TRANSFER).'}
            </p>
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {isCash && (
                <MagneticButton
                  onClick={() => onOpenModal({ type: 'add_cash_saldo' })}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#16794B] px-4 py-2 text-[12.5px] font-bold text-white hover:bg-[#12633D]"
                >
                  <Plus className="h-4 w-4" />
                  Tambah Saldo
                </MagneticButton>
              )}
              <MagneticButton
                onClick={() => onOpenModal({ type: addType })}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#B88719] px-4 py-2 text-[12.5px] font-bold text-white hover:bg-[#9F710F]"
              >
                <Plus className="h-4 w-4" />
                Tambah Pengeluaran Pertama
              </MagneticButton>
            </div>
          </div>
        ) : (
          <div className="table-scroll overflow-x-auto">
            <table className={`w-full ${isCash ? 'min-w-[820px]' : 'min-w-[940px]'} text-[12px]`}>
              <thead>
                <tr className="border-b border-[#E6DFD0] bg-[#FAF7F0] text-left text-[11px] font-bold text-[#5C513D]">
                  <th className="px-3 py-2.5">NO</th>
                  <th className="px-3 py-2.5">TANGGAL</th>
                  <th className="px-3 py-2.5">KODE NOTA</th>
                  <th className="px-3 py-2.5">{isCash ? 'TIPE' : 'KATEGORI'}</th>
                  <th className="px-3 py-2.5">KETERANGAN</th>
                  <th className="px-3 py-2.5">{isCash ? 'SUMBER' : 'BANYAKNYA'}</th>
                  {!isCash && <th className="px-3 py-2.5 text-right">HARGA SATUAN</th>}
                  <th className="px-3 py-2.5 text-right">NOMINAL</th>
                  <th className="px-3 py-2.5 text-right">AKSI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2ECE0]">
                {paged.map((e) => {
                  const topUp = isCash && isCashTopUp(e);
                  const bekasiKat = normalizeBekasiCategory(e.kategori);
                  const bekasiBanyaknya =
                    e.banyaknya || (e.penerima && e.penerima !== '-' ? e.penerima : '-');
                  return (
                    <tr key={e.id} className="hover:bg-[#FCF9F2]">
                      <td className="font-num px-3 py-2.5">{e.no}</td>
                      <td className="font-num whitespace-nowrap px-3 py-2.5">
                        {formatDateID(e.tanggal)}
                      </td>
                      <td className="font-num whitespace-nowrap px-3 py-2.5 font-semibold">
                        {e.kodeNota || '-'}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {isCash ? (
                          <span
                            className={`inline-flex rounded-md px-2 py-0.5 text-[10.5px] font-bold ${
                              topUp
                                ? 'bg-[#ECFDF3] text-[#16794B]'
                                : 'bg-[#FEF2F2] text-[#B91C1C]'
                            }`}
                          >
                            {topUp ? '+ SALDO' : 'KELUAR'}
                          </span>
                        ) : (
                          <span
                            className={`inline-flex rounded-md px-2 py-0.5 text-[10.5px] font-bold ${
                              bekasiKat === 'TRANSFER'
                                ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                                : 'bg-[#FDF4DE] text-[#9F710F]'
                            }`}
                          >
                            {bekasiKat}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5">{e.keterangan}</td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        {isCash ? e.penerima || '-' : bekasiBanyaknya}
                      </td>
                      {!isCash && (
                        <td className="font-num whitespace-nowrap px-3 py-2.5 text-right text-[#5C513D]">
                          {typeof e.hargaSatuan === 'number' && e.hargaSatuan > 0
                            ? formatRupiah(e.hargaSatuan)
                            : '-'}
                        </td>
                      )}
                      <td
                        className={`font-num whitespace-nowrap px-3 py-2.5 text-right font-semibold ${
                          topUp ? 'text-[#16794B]' : 'text-[#B91C1C]'
                        }`}
                      >
                        {topUp ? `+${formatRupiah(e.nominal)}` : formatRupiah(e.nominal)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onOpenModal({ type: editType, itemId: e.id })}
                            aria-label={`Edit ${e.keterangan}`}
                            title="Edit baris ini"
                            className="inline-flex items-center gap-1 rounded-md border border-[#DED6C5] bg-[#FAF7F0] px-2 py-1 text-[11px] font-semibold text-[#3C3325] hover:border-[#C99B34] hover:bg-[#FCF6E6] hover:text-[#1A1610]"
                          >
                            <Pencil className="h-3 w-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteEntry(e.id)}
                            aria-label={`Hapus ${e.keterangan}`}
                            className="rounded p-1 text-[#A0947D] hover:bg-red-50 hover:text-[#B91C1C]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <PaginationBar
          page={f.page}
          totalPages={totalPages}
          totalRows={filtered.length}
          onPageChange={f.setPage}
        />
      </section>
    </div>
  );
}
