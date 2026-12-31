import {
  AsumsiBatchSummary,
  AsumsiConfig,
  AsumsiItemRow,
  BankAccountProfile,
  CatatanMasak,
  ExpenseEntry,
  FilterCriteria,
  GoldPurchase,
  LedgerState,
  StockItem,
  StockKind,
} from '../types/ledger';
import {
  ddmmyyyyToISO,
  parseCSVLine,
  parseIndonesianNumber,
  parseKadarPurityPercent,
} from './formatters';

export function getPurchaseAdminFee(
  p: Pick<GoldPurchase, 'nominal' | 'pembayaranCash' | 'pembayaranTransferAdmin'>
): number {
  return Math.max(
    0,
    (Number(p.pembayaranCash) || 0) +
      (Number(p.pembayaranTransferAdmin) || 0) -
      (Number(p.nominal) || 0)
  );
}

/**
 * Matches purchases categorized as Logam Mulia ("LOGAM MULIA" or "LM").
 */
export function isLMPurchaseCategory(kategori?: string): boolean {
  const kat = String(kategori || '').trim().toUpperCase();
  return kat.includes('LOGAM MULIA') || kat === 'LM';
}

/**
 * Compares two YYYY-MM-DD date strings chronologically ascending,
 * pushing empty/missing dates to the bottom.
 */
export function compareISODateAsc(a: string, b: string): number {
  const da = String(a || '').trim();
  const db = String(b || '').trim();
  if (!da && !db) return 0;
  if (!da) return 1;
  if (!db) return -1;
  return da.localeCompare(db);
}

/**
 * Sorts records chronologically ascending by date (tie-broken by existing `no` ascending),
 * and re-assigns sequential `no: 1..N` for clean Google Sheets & ledger ordering.
 */
export function sortRowsByDateAsc<T extends { no: number }>(
  items: T[],
  getDate: (item: T) => string
): T[] {
  return [...items]
    .sort((a, b) => compareISODateAsc(getDate(a), getDate(b)) || a.no - b.no)
    .map((item, idx) => ({ ...item, no: idx + 1 }));
}

export type DateRangePreset = 'ALL' | 'TODAY' | '7D' | 'THIS_MONTH' | 'LAST_MONTH';
export type PaymentFilterKey =
  | 'ALL'
  | 'CASH'
  | 'TRANSFER'
  | 'CAMPURAN'
  | 'EWALLET'
  | 'TAMBAH_SALDO';

function formatLocalISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function computeDateRangePreset(
  preset: DateRangePreset,
  todayISO: string = formatLocalISO(new Date())
): { tanggalMulai: string; tanggalAkhir: string } {
  if (preset === 'ALL') return { tanggalMulai: '', tanggalAkhir: '' };
  const [y, m, d] = todayISO.split('-').map((n) => Number.parseInt(n, 10));
  if (!y || !m || !d) return { tanggalMulai: '', tanggalAkhir: '' };

  if (preset === 'TODAY') {
    return { tanggalMulai: todayISO, tanggalAkhir: todayISO };
  }
  if (preset === '7D') {
    const start = new Date(y, m - 1, d - 6);
    return { tanggalMulai: formatLocalISO(start), tanggalAkhir: todayISO };
  }
  if (preset === 'THIS_MONTH') {
    const start = new Date(y, m - 1, 1);
    const end = new Date(y, m, 0);
    return { tanggalMulai: formatLocalISO(start), tanggalAkhir: formatLocalISO(end) };
  }
  // LAST_MONTH
  const start = new Date(y, m - 2, 1);
  const end = new Date(y, m - 1, 0);
  return { tanggalMulai: formatLocalISO(start), tanggalAkhir: formatLocalISO(end) };
}

export function getPurchasePaymentMethod(
  p: Pick<GoldPurchase, 'pembayaranCash' | 'pembayaranTransferAdmin'>
): 'CASH' | 'TRANSFER' | 'CAMPURAN' | 'OTHER' {
  const hasCash = (Number(p.pembayaranCash) || 0) > 0;
  const hasTransfer = (Number(p.pembayaranTransferAdmin) || 0) > 0;
  if (hasCash && hasTransfer) return 'CAMPURAN';
  if (hasCash) return 'CASH';
  if (hasTransfer) return 'TRANSFER';
  return 'OTHER';
}

export function getStockPaymentMethod(
  item: Pick<StockItem, 'metodeBayarJual' | 'sourcePurchaseId'>,
  purchaseById?: Map<string, GoldPurchase>
): 'CASH' | 'TRANSFER' | 'EWALLET' | 'CAMPURAN' | 'OTHER' {
  const raw = String(item.metodeBayarJual || '').trim().toUpperCase();
  if (raw) {
    const hasCash = /\b(CASH|TUNAI)\b/.test(raw);
    const hasTransfer = /\b(TRANSFER|TRANFER|TF|BCA|MANDIRI|BRI|BNI|BSI|CIMB|PERMATA)\b/.test(raw);
    const hasEwallet = /\b(QRIS|E-?WALLET|OVO|GOPAY|DANA|SHOPEE|LINKAJA)\b/.test(raw);
    if ((hasCash && hasTransfer) || (hasCash && hasEwallet) || (hasTransfer && hasEwallet)) {
      return 'CAMPURAN';
    }
    if (hasEwallet) return 'EWALLET';
    if (hasCash) return 'CASH';
    if (hasTransfer) return 'TRANSFER';
  }
  if (item.sourcePurchaseId && purchaseById) {
    const linked = purchaseById.get(item.sourcePurchaseId);
    if (linked) return getPurchasePaymentMethod(linked);
  }
  return 'OTHER';
}

export function getExpensePaymentMethod(
  entry: Pick<ExpenseEntry, 'kategori' | 'tipe'>,
  target: 'CASH' | 'BEKASI'
): 'CASH' | 'TRANSFER' | 'TAMBAH_SALDO' {
  if (target === 'CASH') {
    return isCashTopUp(entry) ? 'TAMBAH_SALDO' : 'CASH';
  }
  return normalizeBekasiCategory(entry.kategori);
}

export function getCatatanPaymentMethod(
  entry: Pick<CatatanMasak, 'kodeMasak' | 'keterangan' | 'pembeli'>,
  batchMethodsByKode?: Map<string, Set<'CASH' | 'TRANSFER' | 'CAMPURAN'>>
): 'CASH' | 'TRANSFER' | 'CAMPURAN' | 'OTHER' {
  const text = `${entry.keterangan || ''} ${entry.pembeli || ''}`.toUpperCase();
  const hasCashText = /\b(CASH|TUNAI)\b/.test(text);
  const hasTransferText = /\b(TRANSFER|TRANFER|TF|BCA|MANDIRI|BRI|BNI|BSI)\b/.test(text);
  if (hasCashText && hasTransferText) return 'CAMPURAN';
  if (hasCashText) return 'CASH';
  if (hasTransferText) return 'TRANSFER';

  const kode = String(entry.kodeMasak || '').trim();
  if (kode && batchMethodsByKode) {
    const set = batchMethodsByKode.get(kode);
    if (set && set.size > 0) {
      const hasCash = set.has('CASH');
      const hasTransfer = set.has('TRANSFER');
      const hasCampuran = set.has('CAMPURAN');
      if (hasCampuran || (hasCash && hasTransfer)) return 'CAMPURAN';
      if (hasCash) return 'CASH';
      if (hasTransfer) return 'TRANSFER';
    }
  }
  return 'OTHER';
}

export interface AsumsiResult {
  items: AsumsiItemRow[];
  batches: AsumsiBatchSummary[];
  totals: {
    jumlahItem: number;
    totalBeratKotor: number;
    totalBeratBersih: number;
    totalSelisihBatu: number;
    totalEstimasiGram24k: number;
    totalModalPembelian: number;
    totalBiayaAdmin: number;
    totalModalPlusAdmin: number;
    totalBiayaMasak: number;
    totalModalPlusBiaya: number;
    totalModalPlusBiayaPlusAdmin: number;
    totalEstimasiNilaiJual: number;
    totalEstimasiLaba: number;
    totalEstimasiLabaSetelahAdmin: number;
    marginPersen: number;
  };
  totalsTanpaTembakan: {
    jumlahItem: number;
    totalBeratKotor: number;
    totalBeratBersih: number;
    totalSelisihBatu: number;
    totalEstimasiGram24k: number;
    totalModalPembelian: number;
    totalBiayaAdmin: number;
    totalModalPlusAdmin: number;
    totalBiayaMasak: number;
    totalModalPlusBiaya: number;
    totalModalPlusBiayaPlusAdmin: number;
    totalEstimasiNilaiJual: number;
    totalEstimasiLaba: number;
    totalEstimasiLabaSetelahAdmin: number;
    marginPersen: number;
  };
  totalsTembakan: {
    jumlahItem: number;
    totalBeratBersih: number;
    totalEstimasiGram24k: number;
    totalModalPembelian: number;
    totalBiayaAdmin: number;
    totalModalPlusAdmin: number;
    totalBiayaMasak: number;
    totalModalPlusBiaya: number;
    totalModalPlusBiayaPlusAdmin: number;
    totalEstimasiNilaiJual: number;
    totalEstimasiLaba: number;
    totalEstimasiLabaSetelahAdmin: number;
  };
}

function isTembakanCategory(kategori?: string): boolean {
  return String(kategori || '').toUpperCase().includes('TEMBAKAN');
}

export function computeAsumsiMasak(
  purchases: GoldPurchase[],
  config: AsumsiConfig
): AsumsiResult {
  const safeHarga = Math.max(0, Number(config.hargaEmas24kPerGram) || 0);
  const safeBiaya = Math.max(0, Number(config.biayaMasakPerGram) || 0);
  const safeSusut = Math.max(0, Math.min(50, Number(config.susutMasakPersen) || 0));

  // Exclude LOGAM MULIA (LM) completely so Asumsi Masak only simulates smelted/non-LM gold
  const eligible = purchases.filter((p) => !isLMPurchaseCategory(p.kategori));

  const items: AsumsiItemRow[] = eligible.map((p) => {
    const kadarPersen = parseKadarPurityPercent(p.kadar);
    const estimasiGram24kKotor = (p.beratBersih * kadarPersen) / 100;
    const susutFactor = 1 - safeSusut / 100;
    const estimasiGram24kSetelahSusut = estimasiGram24kKotor * susutFactor;
    const biayaAdmin = getPurchaseAdminFee(p);
    const modalPlusAdmin = p.nominal + biayaAdmin;
    const biayaMasak = p.beratBersih * safeBiaya;
    const modalPlusBiaya = p.nominal + biayaMasak;
    const modalPlusBiayaPlusAdmin = modalPlusBiaya + biayaAdmin;
    const estimasiNilaiJual = estimasiGram24kSetelahSusut * safeHarga;
    const estimasiLaba = estimasiNilaiJual - modalPlusBiaya;
    const estimasiLabaSetelahAdmin = estimasiNilaiJual - modalPlusBiayaPlusAdmin;
    const marginPersen = modalPlusBiaya > 0 ? (estimasiLaba / modalPlusBiaya) * 100 : 0;

    return {
      purchaseId: p.id,
      no: p.no,
      tanggal: p.tanggal,
      kode: p.kode,
      kodeMasak: p.kodeMasak || '-',
      kategori: p.kategori,
      kadarRaw: p.kadar,
      kadarPersen,
      beratKotor: p.beratKotor,
      beratBersih: p.beratBersih,
      selisihBatu: p.selisihBatu,
      estimasiGram24kKotor,
      estimasiGram24kSetelahSusut,
      modalPembelian: p.nominal,
      biayaAdmin,
      modalPlusAdmin,
      biayaMasak,
      modalPlusBiaya,
      modalPlusBiayaPlusAdmin,
      estimasiNilaiJual,
      estimasiLaba,
      estimasiLabaSetelahAdmin,
      marginPersen,
    };
  });
  items.sort((a, b) => compareISODateAsc(a.tanggal, b.tanggal) || a.no - b.no);

  const batchMap = new Map<string, AsumsiItemRow[]>();
  for (const item of items) {
    const key = item.kodeMasak || '-';
    const list = batchMap.get(key) || [];
    list.push(item);
    batchMap.set(key, list);
  }

  const batches: AsumsiBatchSummary[] = Array.from(batchMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0], 'id', { numeric: true }))
    .map(([kodeMasak, rows]) => {
      const rowsTanpaTembakan = rows.filter((r) => !isTembakanCategory(r.kategori));
      const totalBeratKotor = rows.reduce((s, r) => s + r.beratKotor, 0);
      const totalBeratBersih = rows.reduce((s, r) => s + r.beratBersih, 0);
      const totalBeratBersihTanpaTembakan = rowsTanpaTembakan.reduce(
        (s, r) => s + r.beratBersih,
        0
      );
      const totalSelisihBatu = rows.reduce((s, r) => s + r.selisihBatu, 0);
      const totalEstimasiGram24k = rows.reduce((s, r) => s + r.estimasiGram24kSetelahSusut, 0);
      const totalEstimasiGram24kTanpaTembakan = rowsTanpaTembakan.reduce(
        (s, r) => s + r.estimasiGram24kSetelahSusut,
        0
      );
      const totalModalPembelian = rows.reduce((s, r) => s + r.modalPembelian, 0);
      const totalModalPembelianTanpaTembakan = rowsTanpaTembakan.reduce(
        (s, r) => s + r.modalPembelian,
        0
      );
      const totalBiayaAdmin = rows.reduce((s, r) => s + r.biayaAdmin, 0);
      const totalBiayaAdminTanpaTembakan = rowsTanpaTembakan.reduce(
        (s, r) => s + r.biayaAdmin,
        0
      );
      const totalBiayaMasak = rows.reduce((s, r) => s + r.biayaMasak, 0);
      const totalBiayaMasakTanpaTembakan = rowsTanpaTembakan.reduce(
        (s, r) => s + r.biayaMasak,
        0
      );
      const totalModalPlusAdmin = totalModalPembelian + totalBiayaAdmin;
      const totalModalPlusAdminTanpaTembakan =
        totalModalPembelianTanpaTembakan + totalBiayaAdminTanpaTembakan;
      const totalModalPlusBiaya = totalModalPembelian + totalBiayaMasak;
      const totalModalPlusBiayaTanpaTembakan =
        totalModalPembelianTanpaTembakan + totalBiayaMasakTanpaTembakan;
      const totalModalPlusBiayaPlusAdmin = totalModalPlusBiaya + totalBiayaAdmin;
      const totalModalPlusBiayaPlusAdminTanpaTembakan =
        totalModalPlusBiayaTanpaTembakan + totalBiayaAdminTanpaTembakan;
      const totalEstimasiNilaiJual = rows.reduce((s, r) => s + r.estimasiNilaiJual, 0);
      const totalEstimasiNilaiJualTanpaTembakan = rowsTanpaTembakan.reduce(
        (s, r) => s + r.estimasiNilaiJual,
        0
      );
      const totalEstimasiLaba = rows.reduce((s, r) => s + r.estimasiLaba, 0);
      const totalEstimasiLabaTanpaTembakan = rowsTanpaTembakan.reduce(
        (s, r) => s + r.estimasiLaba,
        0
      );
      const totalEstimasiLabaSetelahAdmin = rows.reduce(
        (s, r) => s + r.estimasiLabaSetelahAdmin,
        0
      );
      const totalEstimasiLabaSetelahAdminTanpaTembakan = rowsTanpaTembakan.reduce(
        (s, r) => s + r.estimasiLabaSetelahAdmin,
        0
      );
      const weightedKadar =
        totalBeratBersih > 0
          ? rows.reduce((s, r) => s + r.kadarPersen * r.beratBersih, 0) / totalBeratBersih
          : 0;

      return {
        kodeMasak,
        jumlahItem: rows.length,
        jumlahItemTanpaTembakan: rowsTanpaTembakan.length,
        jumlahItemTembakan: rows.length - rowsTanpaTembakan.length,
        totalBeratKotor,
        totalBeratBersih,
        totalBeratBersihTanpaTembakan,
        totalSelisihBatu,
        totalEstimasiGram24k,
        totalEstimasiGram24kTanpaTembakan,
        totalModalPembelian,
        totalModalPembelianTanpaTembakan,
        totalBiayaAdmin,
        totalBiayaAdminTanpaTembakan,
        totalModalPlusAdmin,
        totalModalPlusAdminTanpaTembakan,
        totalBiayaMasak,
        totalBiayaMasakTanpaTembakan,
        totalModalPlusBiaya,
        totalModalPlusBiayaTanpaTembakan,
        totalModalPlusBiayaPlusAdmin,
        totalModalPlusBiayaPlusAdminTanpaTembakan,
        totalEstimasiNilaiJual,
        totalEstimasiNilaiJualTanpaTembakan,
        totalEstimasiLaba,
        totalEstimasiLabaTanpaTembakan,
        totalEstimasiLabaSetelahAdmin,
        totalEstimasiLabaSetelahAdminTanpaTembakan,
        marginPersen:
          totalModalPlusBiaya > 0 ? (totalEstimasiLaba / totalModalPlusBiaya) * 100 : 0,
        rataKadarPersen: weightedKadar,
      };
    });

  const tanpaTembakanItems = items.filter((r) => !isTembakanCategory(r.kategori));
  const tembakanItems = items.filter((r) => isTembakanCategory(r.kategori));

  const totalModalPembelian = items.reduce((s, r) => s + r.modalPembelian, 0);
  const totalBiayaAdmin = items.reduce((s, r) => s + r.biayaAdmin, 0);
  const totalBiayaMasak = items.reduce((s, r) => s + r.biayaMasak, 0);
  const totalModalPlusBiaya = totalModalPembelian + totalBiayaMasak;
  const totalModalPlusBiayaPlusAdmin = totalModalPlusBiaya + totalBiayaAdmin;
  const totalEstimasiLaba = items.reduce((s, r) => s + r.estimasiLaba, 0);
  const totalEstimasiLabaSetelahAdmin = items.reduce(
    (s, r) => s + r.estimasiLabaSetelahAdmin,
    0
  );

  const ttModalPembelian = tanpaTembakanItems.reduce((s, r) => s + r.modalPembelian, 0);
  const ttBiayaAdmin = tanpaTembakanItems.reduce((s, r) => s + r.biayaAdmin, 0);
  const ttBiayaMasak = tanpaTembakanItems.reduce((s, r) => s + r.biayaMasak, 0);
  const ttModalPlusBiaya = ttModalPembelian + ttBiayaMasak;
  const ttModalPlusBiayaPlusAdmin = ttModalPlusBiaya + ttBiayaAdmin;
  const ttEstimasiLaba = tanpaTembakanItems.reduce((s, r) => s + r.estimasiLaba, 0);
  const ttEstimasiLabaSetelahAdmin = tanpaTembakanItems.reduce(
    (s, r) => s + r.estimasiLabaSetelahAdmin,
    0
  );

  const tbModalPembelian = tembakanItems.reduce((s, r) => s + r.modalPembelian, 0);
  const tbBiayaAdmin = tembakanItems.reduce((s, r) => s + r.biayaAdmin, 0);
  const tbBiayaMasak = tembakanItems.reduce((s, r) => s + r.biayaMasak, 0);
  const tbModalPlusBiaya = tbModalPembelian + tbBiayaMasak;

  return {
    items,
    batches,
    totals: {
      jumlahItem: items.length,
      totalBeratKotor: items.reduce((s, r) => s + r.beratKotor, 0),
      totalBeratBersih: items.reduce((s, r) => s + r.beratBersih, 0),
      totalSelisihBatu: items.reduce((s, r) => s + r.selisihBatu, 0),
      totalEstimasiGram24k: items.reduce((s, r) => s + r.estimasiGram24kSetelahSusut, 0),
      totalModalPembelian,
      totalBiayaAdmin,
      totalModalPlusAdmin: totalModalPembelian + totalBiayaAdmin,
      totalBiayaMasak,
      totalModalPlusBiaya,
      totalModalPlusBiayaPlusAdmin,
      totalEstimasiNilaiJual: items.reduce((s, r) => s + r.estimasiNilaiJual, 0),
      totalEstimasiLaba,
      totalEstimasiLabaSetelahAdmin,
      marginPersen:
        totalModalPlusBiaya > 0 ? (totalEstimasiLaba / totalModalPlusBiaya) * 100 : 0,
    },
    totalsTanpaTembakan: {
      jumlahItem: tanpaTembakanItems.length,
      totalBeratKotor: tanpaTembakanItems.reduce((s, r) => s + r.beratKotor, 0),
      totalBeratBersih: tanpaTembakanItems.reduce((s, r) => s + r.beratBersih, 0),
      totalSelisihBatu: tanpaTembakanItems.reduce((s, r) => s + r.selisihBatu, 0),
      totalEstimasiGram24k: tanpaTembakanItems.reduce(
        (s, r) => s + r.estimasiGram24kSetelahSusut,
        0
      ),
      totalModalPembelian: ttModalPembelian,
      totalBiayaAdmin: ttBiayaAdmin,
      totalModalPlusAdmin: ttModalPembelian + ttBiayaAdmin,
      totalBiayaMasak: ttBiayaMasak,
      totalModalPlusBiaya: ttModalPlusBiaya,
      totalModalPlusBiayaPlusAdmin: ttModalPlusBiayaPlusAdmin,
      totalEstimasiNilaiJual: tanpaTembakanItems.reduce((s, r) => s + r.estimasiNilaiJual, 0),
      totalEstimasiLaba: ttEstimasiLaba,
      totalEstimasiLabaSetelahAdmin: ttEstimasiLabaSetelahAdmin,
      marginPersen: ttModalPlusBiaya > 0 ? (ttEstimasiLaba / ttModalPlusBiaya) * 100 : 0,
    },
    totalsTembakan: {
      jumlahItem: tembakanItems.length,
      totalBeratBersih: tembakanItems.reduce((s, r) => s + r.beratBersih, 0),
      totalEstimasiGram24k: tembakanItems.reduce((s, r) => s + r.estimasiGram24kSetelahSusut, 0),
      totalModalPembelian: tbModalPembelian,
      totalBiayaAdmin: tbBiayaAdmin,
      totalModalPlusAdmin: tbModalPembelian + tbBiayaAdmin,
      totalBiayaMasak: tbBiayaMasak,
      totalModalPlusBiaya: tbModalPlusBiaya,
      totalModalPlusBiayaPlusAdmin: tbModalPlusBiaya + tbBiayaAdmin,
      totalEstimasiNilaiJual: tembakanItems.reduce((s, r) => s + r.estimasiNilaiJual, 0),
      totalEstimasiLaba: tembakanItems.reduce((s, r) => s + r.estimasiLaba, 0),
      totalEstimasiLabaSetelahAdmin: tembakanItems.reduce(
        (s, r) => s + r.estimasiLabaSetelahAdmin,
        0
      ),
    },
  };
}

export interface StockSummary {
  totalPcs: number;
  tersediaPcs: number;
  terjualPcs: number;
  totalGram: number;
  tersediaGram: number;
  terjualGram: number;
  totalModalPembelian: number;
  modalAktif: number;
  modalTerjual: number;
  omzetTerjual: number;
  realisasiLaba: number;
}

export function computeStockSummary(items: StockItem[]): StockSummary {
  const tersedia = items.filter((i) => i.status === 'TERSEDIA');
  const terjual = items.filter((i) => i.status === 'TERJUAL');
  const tersediaGram = tersedia.reduce((s, i) => s + i.beratGram, 0);
  const terjualGram = terjual.reduce((s, i) => s + i.beratGram, 0);
  const modalAktif = tersedia.reduce((s, i) => s + i.nominalBeli, 0);
  const modalTerjual = terjual.reduce((s, i) => s + i.nominalBeli, 0);
  return {
    totalPcs: items.length,
    tersediaPcs: tersedia.length,
    terjualPcs: terjual.length,
    totalGram: tersediaGram + terjualGram,
    tersediaGram,
    terjualGram,
    totalModalPembelian: modalAktif + modalTerjual,
    modalAktif,
    modalTerjual,
    omzetTerjual: terjual.reduce((s, i) => s + (i.nominalJual || 0), 0),
    realisasiLaba: terjual.reduce((s, i) => s + (i.laba || 0), 0),
  };
}

export interface StockSalePreview {
  nominalJual: number;
  modalBeli: number;
  laba: number;
  marginPersen: number;
}

export function computeStockSalePreview(
  item: Pick<StockItem, 'beratGram' | 'nominalBeli'>,
  hargaJualPerGram: number
): StockSalePreview {
  const safePrice = Math.max(0, Number(hargaJualPerGram) || 0);
  const nominalJual = Math.round(item.beratGram * safePrice);
  const modalBeli = item.nominalBeli;
  const laba = nominalJual - modalBeli;
  const marginPersen = modalBeli > 0 ? (laba / modalBeli) * 100 : 0;
  return { nominalJual, modalBeli, laba, marginPersen };
}

export interface DashboardMetrics {
  totalTransaksiEmas: number;
  totalNominalBeli: number;
  totalCashBeli: number;
  totalTransferAdminBeli: number;
  totalBiayaAdminBank: number;
  totalNominalJualOP: number;
  totalBeratKotor: number;
  totalBeratBersih: number;
  totalSelisihBatu: number;
  rataHargaPerGramBersih: number;
  weightBreakdown: {
    perhiasanKotor: number;
    perhiasanBersih: number;
    perhiasanPotBatu: number;
    perhiasanCount: number;
    tembakanKotor: number;
    tembakanBersih: number;
    tembakanCount: number;
    totalBersihNonLM: number;
    lmKotor: number;
    lmBersih: number;
    lmCount: number;
  };
  asumsi: AsumsiResult['totals'];
  asumsiTanpaTembakan: AsumsiResult['totalsTanpaTembakan'];
  asumsiTembakan: AsumsiResult['totalsTembakan'];
  catatanMasakCount: number;
  totalCatatanHasil24k: number;
  totalCatatanPenjualan: number;
  totalCatatanLaba: number;
  stockLM: StockSummary;
  stockSilver: StockSummary;
  totalPengeluaranCash: number;
  totalTambahSaldoCash: number;
  sisaSaldoCash: number;
  totalPengeluaranBekasi: number;
  totalPengeluaranOperasional: number;
  totalModalKeluar: number;
  totalPendapatanRealisasi: number;
  totalLabaRealisasi: number;
  dailyTrend: Array<{
    tanggal: string;
    nominal: number;
    beratBersih: number;
    transaksi: number;
  }>;
  categoryBreakdown: Array<{
    kategori: string;
    nominal: number;
    beratBersih: number;
    count: number;
    sharePersen: number;
  }>;
  bankBreakdown: Array<{
    bank: string;
    nominal: number;
    count: number;
  }>;
  kadarBreakdown: Array<{
    kadar: string;
    beratBersih: number;
    nominal: number;
    count: number;
  }>;
}

export function computeDashboardMetrics(state: LedgerState): DashboardMetrics {
  const { purchases, asumsiConfig, catatanMasak, stockLM, stockSilver, pengeluaranCash, pengeluaranBekasi } = state;

  const totalNominalBeli = purchases.reduce((s, p) => s + p.nominal, 0);
  const totalCashBeli = purchases.reduce((s, p) => s + p.pembayaranCash, 0);
  const totalTransferAdminBeli = purchases.reduce((s, p) => s + p.pembayaranTransferAdmin, 0);
  const totalBiayaAdminBank = Math.max(0, totalCashBeli + totalTransferAdminBeli - totalNominalBeli);
  const totalNominalJualOP = purchases.reduce((s, p) => s + p.nominalJualOP, 0);
  const totalBeratKotor = purchases.reduce((s, p) => s + p.beratKotor, 0);
  const totalBeratBersih = purchases.reduce((s, p) => s + p.beratBersih, 0);
  const totalSelisihBatu = purchases.reduce((s, p) => s + p.selisihBatu, 0);

  let perhiasanKotor = 0;
  let perhiasanBersih = 0;
  let perhiasanPotBatu = 0;
  let perhiasanCount = 0;
  let tembakanKotor = 0;
  let tembakanBersih = 0;
  let tembakanCount = 0;
  let lmKotor = 0;
  let lmBersih = 0;
  let lmCount = 0;
  for (const p of purchases) {
    const kat = String(p.kategori || '').trim().toUpperCase();
    if (isLMPurchaseCategory(kat)) {
      lmKotor += p.beratKotor;
      lmBersih += p.beratBersih;
      lmCount += 1;
    } else if (kat.includes('TEMBAKAN')) {
      tembakanKotor += p.beratKotor;
      tembakanBersih += p.beratBersih;
      tembakanCount += 1;
    } else {
      perhiasanKotor += p.beratKotor;
      perhiasanBersih += p.beratBersih;
      perhiasanPotBatu += p.selisihBatu;
      perhiasanCount += 1;
    }
  }
  const weightBreakdown = {
    perhiasanKotor,
    perhiasanBersih,
    perhiasanPotBatu,
    perhiasanCount,
    tembakanKotor,
    tembakanBersih,
    tembakanCount,
    totalBersihNonLM: perhiasanBersih + tembakanBersih,
    lmKotor,
    lmBersih,
    lmCount,
  };

  const asumsiRes = computeAsumsiMasak(purchases, asumsiConfig);
  const lmSummary = computeStockSummary(stockLM);
  const silverSummary = computeStockSummary(stockSilver);

  const totalCatatanHasil24k = catatanMasak.reduce((s, c) => s + c.beratHasil24k, 0);
  const totalCatatanPenjualan = catatanMasak.reduce((s, c) => s + c.totalPenjualan, 0);
  const totalCatatanLaba = catatanMasak.reduce((s, c) => s + c.labaBersih, 0);

  const cashSummary = computeCashBalanceSummary(pengeluaranCash);
  const totalPengeluaranCash = cashSummary.totalPengeluaran;
  const totalTambahSaldoCash = cashSummary.totalTambahSaldo;
  const sisaSaldoCash = cashSummary.sisaSaldo;
  const totalPengeluaranBekasi = pengeluaranBekasi.reduce((s, e) => s + e.nominal, 0);
  const totalPengeluaranOperasional = totalPengeluaranCash + totalPengeluaranBekasi;

  const totalPendapatanRealisasi =
    totalCatatanPenjualan + lmSummary.omzetTerjual + silverSummary.omzetTerjual + totalNominalJualOP;
  const totalLabaRealisasi =
    totalCatatanLaba + lmSummary.realisasiLaba + silverSummary.realisasiLaba - totalPengeluaranOperasional;

  // Daily trend
  const dailyMap = new Map<string, { nominal: number; beratBersih: number; transaksi: number }>();
  for (const p of purchases) {
    if (!p.tanggal) continue;
    const prev = dailyMap.get(p.tanggal) || { nominal: 0, beratBersih: 0, transaksi: 0 };
    prev.nominal += p.nominal;
    prev.beratBersih += p.beratBersih;
    prev.transaksi += 1;
    dailyMap.set(p.tanggal, prev);
  }
  const dailyTrend = Array.from(dailyMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([tanggal, data]) => ({ tanggal, ...data }));

  // Category breakdown
  const catMap = new Map<string, { nominal: number; beratBersih: number; count: number }>();
  for (const p of purchases) {
    const key = (p.kategori || 'LAINNYA').toUpperCase();
    const prev = catMap.get(key) || { nominal: 0, beratBersih: 0, count: 0 };
    prev.nominal += p.nominal;
    prev.beratBersih += p.beratBersih;
    prev.count += 1;
    catMap.set(key, prev);
  }
  const categoryBreakdown = Array.from(catMap.entries())
    .map(([kategori, data]) => ({
      kategori,
      ...data,
      sharePersen: totalNominalBeli > 0 ? (data.nominal / totalNominalBeli) * 100 : 0,
    }))
    .sort((a, b) => b.nominal - a.nominal);

  // Bank breakdown
  const bankMap = new Map<string, { nominal: number; count: number }>();
  for (const p of purchases) {
    const key = !p.bank || p.bank === '-' ? 'TUNAI / CASH' : p.bank.toUpperCase();
    const amt = p.bank === '-' || !p.bank ? p.pembayaranCash || p.nominal : p.pembayaranTransferAdmin || p.nominal;
    const prev = bankMap.get(key) || { nominal: 0, count: 0 };
    prev.nominal += amt;
    prev.count += 1;
    bankMap.set(key, prev);
  }
  const bankBreakdown = Array.from(bankMap.entries())
    .map(([bank, data]) => ({ bank, ...data }))
    .sort((a, b) => b.nominal - a.nominal);

  // Kadar breakdown
  const kadarMap = new Map<string, { beratBersih: number; nominal: number; count: number }>();
  for (const p of purchases) {
    const key = p.kadar.startsWith('99,99') ? 'LM 99,99%' : `${p.kadar}K`;
    const prev = kadarMap.get(key) || { beratBersih: 0, nominal: 0, count: 0 };
    prev.beratBersih += p.beratBersih;
    prev.nominal += p.nominal;
    prev.count += 1;
    kadarMap.set(key, prev);
  }
  const kadarBreakdown = Array.from(kadarMap.entries())
    .map(([kadar, data]) => ({ kadar, ...data }))
    .sort((a, b) => b.nominal - a.nominal);

  return {
    totalTransaksiEmas: purchases.length,
    totalNominalBeli,
    totalCashBeli,
    totalTransferAdminBeli,
    totalBiayaAdminBank,
    totalNominalJualOP,
    totalBeratKotor,
    totalBeratBersih,
    totalSelisihBatu,
    rataHargaPerGramBersih: totalBeratBersih > 0 ? totalNominalBeli / totalBeratBersih : 0,
    weightBreakdown,
    asumsi: asumsiRes.totals,
    asumsiTanpaTembakan: asumsiRes.totalsTanpaTembakan,
    asumsiTembakan: asumsiRes.totalsTembakan,
    catatanMasakCount: catatanMasak.length,
    totalCatatanHasil24k,
    totalCatatanPenjualan,
    totalCatatanLaba,
    stockLM: lmSummary,
    stockSilver: silverSummary,
    totalPengeluaranCash,
    totalTambahSaldoCash,
    sisaSaldoCash,
    totalPengeluaranBekasi,
    totalPengeluaranOperasional,
    totalModalKeluar: totalNominalBeli + totalPengeluaranOperasional,
    totalPendapatanRealisasi,
    totalLabaRealisasi,
    dailyTrend,
    categoryBreakdown,
    bankBreakdown,
    kadarBreakdown,
  };
}

export function filterByDateAndQuery<T extends object>(
  rows: T[],
  criteria: FilterCriteria,
  getDate: (row: T) => string,
  getSearchText: (row: T) => string
): T[] {
  const start = criteria.tanggalMulai.trim();
  const end = criteria.tanggalAkhir.trim();
  const q = criteria.query.trim().toLowerCase();

  return rows.filter((row) => {
    const date = getDate(row);
    if (start && (!date || date < start)) return false;
    if (end && (!date || date > end)) return false;
    if (q) {
      const hay = getSearchText(row).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Parses Sheet 1 CSV export (including Indonesian quoted values and blank formula rows).
 */
export function parseCSVToPurchases(csvText: string): GoldPurchase[] {
  const lines = csvText.split(/\r?\n/);
  const result: GoldPurchase[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = parseCSVLine(line);
    const tanggalISO = ddmmyyyyToISO(cols[1] || '');
    if (!tanggalISO) continue; // skip pre-numbered blank formula rows

    const rawKadar = (cols[3] || '').trim();
    const cleanedKadar =
      rawKadar.includes('(') && !rawKadar.includes(')') ? `${rawKadar})` : rawKadar;
    const noVal = Number.parseInt(cols[0] || '', 10) || result.length + 1;
    const beratKotor = parseIndonesianNumber(cols[4]);
    const beratBersih = parseIndonesianNumber(cols[5]);
    const selisihBatuRaw = parseIndonesianNumber(cols[6]);
    const selisihBatu = selisihBatuRaw > 0 ? selisihBatuRaw : Math.max(0, beratKotor - beratBersih);

    result.push({
      id: `imp-${Date.now()}-${noVal}`,
      no: noVal,
      tanggal: tanggalISO,
      kode: cols[2] || '',
      kadar: cleanedKadar,
      beratKotor,
      beratBersih,
      selisihBatu: Number(selisihBatu.toFixed(3)),
      kategori: (cols[7] || 'PERHIASAN').toUpperCase(),
      nominal: parseIndonesianNumber(cols[8]),
      pembayaranCash: parseIndonesianNumber(cols[9]),
      pembayaranTransferAdmin: parseIndonesianNumber(cols[10]),
      nominalJualOP: parseIndonesianNumber(cols[11]),
      kodeMasak: cols[12] || '1',
      bank: cols[13] || '-',
      namaRekening: cols[14] || '-',
      nomorRekening: cols[15] || '-',
      rekeningPengirim: cols[16] || '',
    });
  }

  return result;
}

/**
 * Ensures any newly added LOGAM MULIA purchase in Sheet 1 also exists inside Stock LM
 * without overriding already-sold records.
 */
export function buildLMStockEntryFromPurchase(
  purchase: GoldPurchase,
  nextNo: number
): StockItem {
  const tahunMatch = String(purchase.kadar).match(/\(([^)]+)\)/);
  const tahunSeri = tahunMatch ? tahunMatch[1] : new Date(purchase.tanggal).getFullYear().toString();
  return {
    id: `lm-src-${purchase.id}`,
    no: nextNo,
    kind: 'LM',
    tanggalBeli: purchase.tanggal,
    kode: purchase.kode,
    brand: 'Antam LM',
    tahunSeri,
    beratGram: purchase.beratBersih,
    kadar: '99,99%',
    hargaBeliPerGram:
      purchase.beratBersih > 0 ? Math.round(purchase.nominal / purchase.beratBersih) : purchase.nominal,
    nominalBeli: purchase.nominal,
    supplier: purchase.namaRekening && purchase.namaRekening !== '-' ? purchase.namaRekening : 'Tunai',
    status: 'TERSEDIA',
    nomorNotaJual: purchase.kode || undefined,
    sourcePurchaseId: purchase.id,
  };
}

export interface SyncLMStockResult {
  stockLM: StockItem[];
  added: StockItem[];
  updated: StockItem[];
  removedIds: string[];
}

/**
 * Automatically synchronizes LOGAM MULIA purchases from Sheet 1 (Rekapan Pembelian)
 * into Sheet 4 (Stock LM) without duplicating imported rows or touching TERJUAL history.
 */
export function syncLMPurchasesToStockLM(
  purchases: GoldPurchase[],
  stockLM: StockItem[],
  options?: { pruneRemovedLinks?: boolean }
): SyncLMStockResult {
  const pruneRemovedLinks = Boolean(options?.pruneRemovedLinks);
  const purchaseById = new Map<string, GoldPurchase>();
  for (const p of purchases) purchaseById.set(p.id, p);

  const normKode = (s: string) => String(s || '').trim().toUpperCase().replace(/\s+/g, '');
  const added: StockItem[] = [];
  const updated: StockItem[] = [];
  const removedIds: string[] = [];
  const linkedPurchaseIds = new Set<string>();
  const usedUnlinkedStockIds = new Set<string>();

  // Pass 1: reconcile existing Stock LM items that already have sourcePurchaseId
  const nextStock: StockItem[] = [];
  for (const item of stockLM) {
    if (!item.sourcePurchaseId) {
      nextStock.push(item);
      continue;
    }
    const p = purchaseById.get(item.sourcePurchaseId);
    if (!p || !isLMPurchaseCategory(p.kategori)) {
      if (pruneRemovedLinks && item.status === 'TERSEDIA') {
        removedIds.push(item.id);
        continue;
      }
      nextStock.push(item);
      continue;
    }

    linkedPurchaseIds.add(p.id);
    if (item.status === 'TERSEDIA') {
      const fresh = buildLMStockEntryFromPurchase(p, item.no);
      const oldAutoBeliPerGram =
        item.beratGram > 0 ? Math.round(item.nominalBeli / item.beratGram) : item.nominalBeli;
      const keepCustomBeliPerGram =
        item.hargaBeliPerGram > 0 && item.hargaBeliPerGram !== oldAutoBeliPerGram;
      const nextHargaBeliPerGram = keepCustomBeliPerGram
        ? item.hargaBeliPerGram
        : fresh.hargaBeliPerGram;
      const kodeChanged = normKode(item.kode) !== normKode(fresh.kode);
      const nextNomorNotaJual =
        !item.nomorNotaJual?.trim() || kodeChanged
          ? fresh.nomorNotaJual || item.nomorNotaJual
          : item.nomorNotaJual;
      const nextTahunSeri = item.tahunSeri?.trim() ? item.tahunSeri : fresh.tahunSeri;
      const changed =
        item.tanggalBeli !== fresh.tanggalBeli ||
        item.kode !== fresh.kode ||
        item.nomorNotaJual !== nextNomorNotaJual ||
        item.tahunSeri !== nextTahunSeri ||
        Math.abs(item.beratGram - fresh.beratGram) > 0.0001 ||
        item.nominalBeli !== fresh.nominalBeli ||
        item.hargaBeliPerGram !== nextHargaBeliPerGram;
      if (changed) {
        const mergedItem: StockItem = {
          ...item,
          tanggalBeli: fresh.tanggalBeli,
          kode: fresh.kode,
          nomorNotaJual: nextNomorNotaJual,
          tahunSeri: nextTahunSeri,
          beratGram: fresh.beratGram,
          nominalBeli: fresh.nominalBeli,
          hargaBeliPerGram: nextHargaBeliPerGram,
        };
        updated.push(mergedItem);
        nextStock.push(mergedItem);
        continue;
      }
    } else if (!item.nomorNotaJual?.trim() && p.kode.trim()) {
      const mergedSold: StockItem = {
        ...item,
        nomorNotaJual: p.kode.trim(),
      };
      updated.push(mergedSold);
      nextStock.push(mergedSold);
      continue;
    }
    nextStock.push(item);
  }

  // Pass 2 & 3: match unlinked rows to avoid duplicates (and backfill blank NO. NOTA), then auto-add missing LM purchases
  let nextNo = nextStock.reduce((m, s) => Math.max(m, s.no), 0);
  for (const p of purchases) {
    if (!isLMPurchaseCategory(p.kategori)) continue;
    if (linkedPurchaseIds.has(p.id)) continue;

    const pKode = normKode(p.kode);
    const matchingUnlinkedIdx = nextStock.findIndex(
      (s) =>
        !s.sourcePurchaseId &&
        !usedUnlinkedStockIds.has(s.id) &&
        s.tanggalBeli === p.tanggal &&
        ((normKode(s.kode) === pKode &&
          Math.abs(s.beratGram - p.beratBersih) < 0.01 &&
          Math.abs(s.nominalBeli - p.nominal) <= 1000) ||
          (Math.abs(s.beratGram - p.beratBersih) < 0.01 &&
            Math.abs(s.nominalBeli - p.nominal) <= 100))
    );
    if (matchingUnlinkedIdx !== -1) {
      const matchingUnlinked = nextStock[matchingUnlinkedIdx];
      usedUnlinkedStockIds.add(matchingUnlinked.id);
      const needsNota = !matchingUnlinked.nomorNotaJual?.trim() && p.kode.trim().length > 0;
      const tahunMatch = String(p.kadar).match(/\(([^)]+)\)/);
      const derivedTahun = tahunMatch ? tahunMatch[1] : '';
      const needsTahun = !matchingUnlinked.tahunSeri?.trim() && derivedTahun.length > 0;
      if (needsNota || needsTahun) {
        const enriched: StockItem = {
          ...matchingUnlinked,
          nomorNotaJual: needsNota ? p.kode.trim() : matchingUnlinked.nomorNotaJual,
          tahunSeri: needsTahun ? derivedTahun : matchingUnlinked.tahunSeri,
        };
        nextStock[matchingUnlinkedIdx] = enriched;
        updated.push(enriched);
      }
      continue;
    }

    nextNo += 1;
    const created = buildLMStockEntryFromPurchase(p, nextNo);
    added.push(created);
    nextStock.push(created);
  }

  return { stockLM: nextStock, added, updated, removedIds };
}

export type EditableStockField =
  | 'tanggalBeli'
  | 'nomorNotaJual'
  | 'kode'
  | 'tahunSeri'
  | 'brand'
  | 'beratGram'
  | 'nominalBeli'
  | 'admin'
  | 'modalPlusAdmin'
  | 'hargaBeliPerGram'
  | 'status'
  | 'hargaJualPerGram'
  | 'nominalJual'
  | 'namaPembeli';

/**
 * Updates a linked GoldPurchase's payment totals so getPurchaseAdminFee(updated)
 * equals the requested non-negative admin amount without altering nominal.
 */
export function applyAdminToPurchase(purchase: GoldPurchase, nextAdminRaw: number): GoldPurchase {
  const nextAdmin = Math.max(0, Math.round(Number.isFinite(nextAdminRaw) ? nextAdminRaw : 0));
  const baseTransfer = Math.max(0, purchase.nominal - purchase.pembayaranCash);
  if (purchase.pembayaranTransferAdmin > 0 || purchase.pembayaranCash <= 0) {
    return {
      ...purchase,
      pembayaranTransferAdmin: baseTransfer + nextAdmin,
    };
  }
  return {
    ...purchase,
    pembayaranTransferAdmin: nextAdmin,
  };
}

/**
 * Applies a single inline cell edit on a Stock LM / Silver King row across all
 * columns from Tanggal through Pembeli.
 */
export function applyInlineStockFieldUpdate(
  item: StockItem,
  field: EditableStockField,
  rawValue: string,
  todayISO: string = new Date().toISOString().slice(0, 10),
  currentAdmin = 0
): StockItem {
  const berat = item.beratGram > 0 ? item.beratGram : 0;
  const parsePosInt = (v: string) => {
    const n = Math.round(parseIndonesianNumber(v));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  const parsePosFloat = (v: string) => {
    const cleaned = String(v || '').trim().replace(',', '.');
    const n = Number.parseFloat(cleaned);
    return Number.isFinite(n) && n > 0 ? n : 0;
  };

  if (field === 'tanggalBeli') {
    const trimmed = rawValue.trim();
    if (!trimmed) return item;
    return {
      ...item,
      tanggalBeli: trimmed,
    };
  }

  if (field === 'nomorNotaJual') {
    const trimmed = rawValue.trim();
    return {
      ...item,
      nomorNotaJual: trimmed || undefined,
    };
  }

  if (field === 'kode') {
    const trimmed = rawValue.trim();
    if (!trimmed) return item;
    return {
      ...item,
      kode: trimmed,
    };
  }

  if (field === 'tahunSeri') {
    return {
      ...item,
      tahunSeri: rawValue.trim(),
    };
  }

  if (field === 'brand') {
    const trimmed = rawValue.trim();
    return {
      ...item,
      brand: trimmed || (item.kind === 'LM' ? 'Antam LM' : 'Silver King'),
    };
  }

  if (field === 'beratGram') {
    const nextBerat = parsePosFloat(rawValue);
    if (nextBerat <= 0) return item;
    const oldAutoBeli = berat > 0 ? Math.round(item.nominalBeli / berat) : item.nominalBeli;
    const keepCustomBeli = item.hargaBeliPerGram > 0 && item.hargaBeliPerGram !== oldAutoBeli;
    const nextBeliPerGram = keepCustomBeli
      ? item.hargaBeliPerGram
      : Math.round(item.nominalBeli / nextBerat);
    const nextNominalJual =
      item.status === 'TERJUAL' && item.hargaJualPerGram && item.hargaJualPerGram > 0
        ? Math.round(nextBerat * item.hargaJualPerGram)
        : item.nominalJual;
    const nextLaba =
      item.status === 'TERJUAL' && nextNominalJual !== undefined
        ? nextNominalJual - item.nominalBeli
        : item.laba;
    return {
      ...item,
      beratGram: nextBerat,
      hargaBeliPerGram: nextBeliPerGram,
      nominalJual: nextNominalJual,
      laba: nextLaba,
    };
  }

  if (field === 'nominalBeli') {
    const nextModal = parsePosInt(rawValue);
    const oldAutoBeli = berat > 0 ? Math.round(item.nominalBeli / berat) : item.nominalBeli;
    const keepCustomBeli = item.hargaBeliPerGram > 0 && item.hargaBeliPerGram !== oldAutoBeli;
    const nextBeliPerGram = keepCustomBeli
      ? item.hargaBeliPerGram
      : berat > 0
      ? Math.round(nextModal / berat)
      : nextModal;
    return {
      ...item,
      nominalBeli: nextModal,
      hargaBeliPerGram: nextBeliPerGram,
      laba: item.nominalJual !== undefined ? item.nominalJual - nextModal : item.laba,
    };
  }

  if (field === 'admin') {
    // Admin is stored on the linked GoldPurchase; caller updates purchase separately.
    return item;
  }

  if (field === 'modalPlusAdmin') {
    const nextTotal = parsePosInt(rawValue);
    const nextModal = Math.max(0, nextTotal - Math.max(0, Math.round(currentAdmin)));
    const oldAutoBeli = berat > 0 ? Math.round(item.nominalBeli / berat) : item.nominalBeli;
    const keepCustomBeli = item.hargaBeliPerGram > 0 && item.hargaBeliPerGram !== oldAutoBeli;
    const nextBeliPerGram = keepCustomBeli
      ? item.hargaBeliPerGram
      : berat > 0
      ? Math.round(nextModal / berat)
      : nextModal;
    return {
      ...item,
      nominalBeli: nextModal,
      hargaBeliPerGram: nextBeliPerGram,
      laba: item.nominalJual !== undefined ? item.nominalJual - nextModal : item.laba,
    };
  }

  if (field === 'hargaBeliPerGram') {
    const nextBeliPerGram = parsePosInt(rawValue);
    const fallbackAuto =
      berat > 0 ? Math.round(item.nominalBeli / berat) : item.nominalBeli;
    return {
      ...item,
      hargaBeliPerGram: nextBeliPerGram > 0 ? nextBeliPerGram : fallbackAuto,
    };
  }

  if (field === 'status') {
    const nextStatus = rawValue.trim().toUpperCase() === 'TERJUAL' ? 'TERJUAL' : 'TERSEDIA';
    if (nextStatus === 'TERSEDIA') {
      return {
        ...item,
        status: 'TERSEDIA',
        tanggalJual: undefined,
        hargaJualPerGram: undefined,
        nominalJual: undefined,
        namaPembeli: undefined,
        metodeBayarJual: undefined,
        laba: undefined,
      };
    }
    const nextNJ = item.nominalJual;
    return {
      ...item,
      status: 'TERJUAL',
      tanggalJual: item.tanggalJual || todayISO,
      laba: nextNJ !== undefined ? nextNJ - item.nominalBeli : item.laba,
    };
  }

  if (field === 'hargaJualPerGram') {
    const nextHJ = parsePosInt(rawValue);
    if (nextHJ <= 0) {
      const stillHasBuyer = Boolean(item.namaPembeli && item.namaPembeli.trim());
      return {
        ...item,
        hargaJualPerGram: undefined,
        nominalJual: undefined,
        laba: undefined,
        status: stillHasBuyer ? item.status : 'TERSEDIA',
        tanggalJual: stillHasBuyer ? item.tanggalJual : undefined,
      };
    }
    const nextNJ = berat > 0 ? Math.round(berat * nextHJ) : item.nominalJual || nextHJ;
    return {
      ...item,
      status: 'TERJUAL',
      tanggalJual: item.tanggalJual || todayISO,
      hargaJualPerGram: nextHJ,
      nominalJual: nextNJ,
      laba: nextNJ - item.nominalBeli,
    };
  }

  if (field === 'nominalJual') {
    const nextNJ = parsePosInt(rawValue);
    if (nextNJ <= 0) {
      const stillHasBuyer = Boolean(item.namaPembeli && item.namaPembeli.trim());
      return {
        ...item,
        hargaJualPerGram: undefined,
        nominalJual: undefined,
        laba: undefined,
        status: stillHasBuyer ? item.status : 'TERSEDIA',
        tanggalJual: stillHasBuyer ? item.tanggalJual : undefined,
      };
    }
    const nextHJ = berat > 0 ? Math.round(nextNJ / berat) : item.hargaJualPerGram;
    return {
      ...item,
      status: 'TERJUAL',
      tanggalJual: item.tanggalJual || todayISO,
      hargaJualPerGram: nextHJ,
      nominalJual: nextNJ,
      laba: nextNJ - item.nominalBeli,
    };
  }

  // namaPembeli
  const buyer = rawValue.trim();
  if (!buyer) {
    const stillHasSalePrice = Boolean(
      (item.nominalJual && item.nominalJual > 0) ||
        (item.hargaJualPerGram && item.hargaJualPerGram > 0)
    );
    return {
      ...item,
      namaPembeli: undefined,
      status: stillHasSalePrice ? 'TERJUAL' : 'TERSEDIA',
      tanggalJual: stillHasSalePrice ? item.tanggalJual : undefined,
      laba: stillHasSalePrice && item.nominalJual ? item.nominalJual - item.nominalBeli : undefined,
    };
  }
  return {
    ...item,
    status: 'TERJUAL',
    tanggalJual: item.tanggalJual || todayISO,
    namaPembeli: buyer,
    laba: item.nominalJual !== undefined ? item.nominalJual - item.nominalBeli : item.laba,
  };
}

export function isCashTopUp(entry: Pick<ExpenseEntry, 'tipe'>): boolean {
  return entry.tipe === 'TAMBAH_SALDO';
}

export function isBekasiCategoryToken(raw: string | undefined): boolean {
  const token = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
  return (
    token === 'CASH' ||
    token === 'TUNAI' ||
    token === 'TRANSFER' ||
    token === 'TRANFER' ||
    token === 'TF'
  );
}

export function normalizeBekasiCategory(raw: string | undefined): 'CASH' | 'TRANSFER' {
  const upper = String(raw || '').trim().toUpperCase();
  return upper.includes('TRAN') || upper === 'TF' ? 'TRANSFER' : 'CASH';
}

/**
 * Repairs Bekasi expense entries whose columns were shifted right by one
 * (where Kategori landed in Keterangan and Keterangan landed in Penerima).
 */
export function repairShiftedBekasiEntry(entry: ExpenseEntry): ExpenseEntry {
  const ketTrim = String(entry.keterangan || '').trim();
  const penTrim = String(entry.penerima || '').trim();
  if (isBekasiCategoryToken(ketTrim) && penTrim && penTrim !== '-') {
    return {
      ...entry,
      kategori: normalizeBekasiCategory(ketTrim),
      keterangan: penTrim,
      penerima: '-',
    };
  }
  return {
    ...entry,
    kategori: normalizeBekasiCategory(entry.kategori),
  };
}

export function parseQuantityFromBanyaknya(raw: string | undefined): number {
  const s = String(raw || '').trim();
  if (!s || s === '-' || /^RP\b/i.test(s)) return 0;
  const match = s.match(/^(\d+(?:[.,]\d+)?)/);
  if (!match) return 0;
  const num = Number(match[1].replace(',', '.'));
  return Number.isFinite(num) && num > 0 ? num : 0;
}

export interface ExpenseColumnIndices {
  headerRowIndex: number;
  no: number;
  tanggal: number;
  kodeNota: number;
  kategori: number;
  keterangan: number;
  penerima: number;
  banyaknya: number;
  hargaSatuan: number;
  nominal: number;
  nominalMasuk: number;
  nominalKeluar: number;
  catatan: number;
  matchedByHeader: boolean;
}

function normalizeHeaderCell(raw: string | undefined): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s/]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function isSummaryOrFooterRow(textJoined: string): boolean {
  const clean = textJoined.trim().toUpperCase();
  if (!clean) return false;
  return (
    /^(TOTAL|SUB\s*TOTAL|SUBTOTAL|GRAND\s*TOTAL|JUMLAH|SALDO\s*AKHIR|SISA\s*SALDO|SALDO\s*AWAL|RINGKASAN|REKAP)\b/.test(
      clean
    ) && !/^REKAP\s+NOTA/.test(clean)
  );
}

function isCashExplicitExpenseText(raw: string | undefined): boolean {
  const upper = String(raw || '').trim().toUpperCase();
  if (!upper) return false;
  return (
    /\b(POTONG\s*SALDO|KURANG\s*SALDO|PAKAI\s*SALDO|AMBIL\s*SALDO|SALDO\s*KELUAR|PEMAKAIAN\s*SALDO|KELUAR|PENGELUARAN|BELANJA|BAYAR|BIAYA|ADMIN|FEE|ONGKIR|OPERASIONAL)\b/.test(
      upper
    )
  );
}

/**
 * Matches unambiguous bank-to-cash-drawer withdrawals ("TARIK TUNAI" etc.),
 * excluding fee/admin charges like "BIAYA TARIK TUNAI" or "ADMIN TARIK TUNAI".
 */
export function isCashTarikTunaiText(raw: string | undefined): boolean {
  const upper = String(raw || '').trim().toUpperCase();
  if (!upper) return false;
  if (/^(BIAYA|ADMIN|FEE|ONGKOS|PAJAK|POTONGAN|BAYAR)\b/.test(upper)) return false;
  return /\b(TARIK\s*TUNAI|TARIK\s*CASH|PENARIKAN\s*TUNAI|PENARIKAN\s*CASH|TARIK\s*ATM|TARIK\s*DANA|TARIK\s*UANG)\b/.test(
    upper
  );
}

function isCashTopUpToken(raw: string | undefined): boolean {
  const upper = String(raw || '').trim().toUpperCase();
  if (!upper) return false;
  // Explicit deduction / expense terms always win over ambiguous "SALDO" or "TARIK" substrings.
  if (isCashExplicitExpenseText(upper)) return false;
  if (isCashTarikTunaiText(upper)) return true;
  return (
    upper === 'SALDO' ||
    upper === '+SALDO' ||
    upper === '+ SALDO' ||
    upper === 'MASUK' ||
    upper === '+MASUK' ||
    upper === '+ MASUK' ||
    upper.includes('TAMBAH SALDO') ||
    upper.includes('ISI SALDO') ||
    upper.includes('SALDO MASUK') ||
    upper.includes('KAS MASUK') ||
    upper.includes('UANG MASUK') ||
    upper.includes('CASH IN') ||
    upper.includes('TOP UP') ||
    upper.includes('TOPUP') ||
    upper.includes('SETOR') ||
    upper.includes('DEBIT') ||
    upper.includes('DEBET') ||
    /\bMODAL\b/.test(upper)
  );
}

function isCashTopUpFromDescription(desc: string | undefined): boolean {
  const upper = String(desc || '').trim().toUpperCase();
  if (!upper) return false;
  if (/^(BIAYA|ADMIN|FEE|ONGKOS|PAJAK|POTONGAN|POTONG\s*SALDO|SALDO\s*KELUAR|BAYAR)\b/.test(upper)) {
    return false;
  }
  if (isCashTarikTunaiText(upper)) return true;
  return (
    /^(TAMBAH\s*SALDO|ISI\s*SALDO|SALDO\s*MASUK|TOP\s*UP|TOPUP|KAS\s*MASUK|UANG\s*MASUK|CASH\s*IN|SETOR\s*(?:MODAL|SALDO|KAS|TUNAI)|MODAL\s*AWAL)\b/.test(
      upper
    )
  );
}

/**
 * Repairs Cash ledger entries whose polarity was inverted (e.g., "TARIK TUNAI" marked
 * as KELUAR while ordinary expenses were marked as "+ SALDO" / TAMBAH_SALDO).
 */
export function repairCashExpenseEntries(entries: ExpenseEntry[]): ExpenseEntry[] {
  if (!Array.isArray(entries) || entries.length === 0) return [];

  const hasInvertedTarikTunai = entries.some(
    (e) =>
      isCashTarikTunaiText(e.keterangan) &&
      e.tipe !== 'TAMBAH_SALDO'
  );
  const hasNonTopUpMarkedAsSaldo = entries.some(
    (e) =>
      e.tipe === 'TAMBAH_SALDO' &&
      !isCashTopUpFromDescription(e.keterangan) &&
      !isCashTarikTunaiText(e.keterangan)
  );
  const invertWholeSheet = hasInvertedTarikTunai && hasNonTopUpMarkedAsSaldo;

  return entries.map((e) => {
    const ket = String(e.keterangan || '').trim();
    const isTarikTunai = isCashTarikTunaiText(ket);
    const isLegitTopUpDesc = isCashTopUpFromDescription(ket);
    const isExplicitExpense =
      /^(BIAYA|ADMIN|FEE|ONGKOS|PAJAK|POTONGAN|POTONG\s*SALDO|SALDO\s*KELUAR|KURANG\s*SALDO|PAKAI\s*SALDO)\b/i.test(
        ket
      );

    let nextTipe: 'KELUAR' | 'TAMBAH_SALDO' =
      e.tipe === 'TAMBAH_SALDO' ? 'TAMBAH_SALDO' : 'KELUAR';

    if (isTarikTunai) {
      nextTipe = 'TAMBAH_SALDO';
    } else if (isExplicitExpense && nextTipe === 'TAMBAH_SALDO') {
      nextTipe = 'KELUAR';
    } else if (invertWholeSheet && nextTipe === 'TAMBAH_SALDO' && !isLegitTopUpDesc) {
      nextTipe = 'KELUAR';
    }

    const nextKategori = nextTipe === 'TAMBAH_SALDO' ? 'SALDO' : '-';
    if (e.tipe === nextTipe && e.kategori === nextKategori) return e;
    return {
      ...e,
      tipe: nextTipe,
      kategori: nextKategori,
    };
  });
}

function matchExpenseHeaderRow(headerRow: string[]): ExpenseColumnIndices & { hitCount: number } {
  const norm = headerRow.map(normalizeHeaderCell);

  const findCol = (predicates: Array<(h: string) => boolean>, exclude: number[] = []): number => {
    for (const pred of predicates) {
      const idx = norm.findIndex(
        (h, i) => h.length > 0 && !exclude.includes(i) && pred(h)
      );
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const no = findCol([(h) => h === 'NO' || h === 'NOMOR' || h === 'NO URUT']);
  const tanggal = findCol([
    (h) => h === 'TANGGAL' || h === 'TGL' || h === 'DATE',
    (h) => /\b(TANGGAL|TGL|DATE)\b/.test(h),
  ]);
  const kodeNota = findCol(
    [
      (h) =>
        h === 'KODE NOTA' ||
        h === 'NO NOTA' ||
        h === 'NOMOR NOTA' ||
        h === 'KODE' ||
        h === 'NO BUKTI' ||
        h === 'REF',
      (h) => /\b(KODE|NOTA|BUKTI|REF)\b/.test(h),
    ],
    [no, tanggal].filter((x) => x !== -1)
  );
  const kategori = findCol(
    [
      (h) =>
        h === 'KATEGORI' ||
        h === 'TIPE' ||
        h === 'TYPE' ||
        h === 'METODE' ||
        h === 'METODE BAYAR' ||
        h === 'CARA BAYAR' ||
        h === 'PEMBAYARAN' ||
        h === 'JENIS' ||
        h === 'VIA' ||
        h === 'CASH/TF' ||
        h === 'CASH/TRANSFER',
      (h) => /\b(KATEGORI|TIPE|METODE|PEMBAYARAN|JENIS|CASH\/TF|CASH\/TRANSFER)\b/.test(h),
    ],
    [no, tanggal, kodeNota].filter((x) => x !== -1)
  );
  const keterangan = findCol(
    [
      (h) =>
        h === 'KETERANGAN' ||
        h === 'URAIAN' ||
        h === 'DESKRIPSI' ||
        h === 'KEPERLUAN' ||
        h === 'PERIHAL' ||
        h === 'RINCIAN' ||
        h === 'DETAIL' ||
        h === 'NAMA BARANG' ||
        h === 'BARANG' ||
        h === 'ITEM' ||
        h === 'KEBUTUHAN',
      (h) => /\b(KETERANGAN|URAIAN|DESKRIPSI|KEPERLUAN|PERIHAL|RINCIAN|NAMA BARANG|KEBUTUHAN)\b/.test(h),
    ],
    [no, tanggal, kodeNota, kategori].filter((x) => x !== -1)
  );
  const hargaSatuan = findCol(
    [
      (h) =>
        h === 'HARGA SATUAN' ||
        h === 'HRG SATUAN' ||
        h === 'HARGA/SATUAN' ||
        h === 'HARGA PCS' ||
        h === 'HARGA/PCS' ||
        h === 'HARGA PER UNIT' ||
        h === 'HARGA UNIT' ||
        h === 'UNIT PRICE' ||
        h === 'TARIF' ||
        h === 'HARGA',
      (h) =>
        /\b(HARGA\s*SATUAN|HRG\s*SATUAN|HARGA\/SATUAN|HARGA\s*PCS|HARGA\/PCS|HARGA\s*UNIT|UNIT\s*PRICE|HARGA\s*PER)\b/.test(
          h
        ),
    ],
    [no, tanggal, kodeNota, kategori, keterangan].filter((x) => x !== -1)
  );
  const banyaknya = findCol(
    [
      (h) =>
        h === 'BANYAKNYA' ||
        h === 'BANYAK' ||
        h === 'QTY' ||
        h === 'QUANTITY' ||
        h === 'JUMLAH BARANG' ||
        h === 'JML BARANG' ||
        h === 'JML' ||
        h === 'VOLUME' ||
        h === 'UNIT',
      (h) =>
        !/\b(HARGA|HRG|PRICE|RP|RUPIAH|NOMINAL|TOTAL)\b/.test(h) &&
        /\b(BANYAKNYA|BANYAK|QTY|QUANTITY|JUMLAH\s*BARANG|JML\s*BARANG|VOLUME)\b/.test(h),
    ],
    [no, tanggal, kodeNota, kategori, keterangan, hargaSatuan].filter((x) => x !== -1)
  );
  const penerima = findCol(
    [
      (h) =>
        h === 'PENERIMA' ||
        h === 'SUMBER / PENERIMA' ||
        h === 'SUMBER/PENERIMA' ||
        h === 'SUMBER' ||
        h === 'DISETOR OLEH' ||
        h === 'TUJUAN' ||
        h === 'VENDOR' ||
        h === 'TOKO' ||
        h === 'NAMA',
      (h) => /\b(PENERIMA|SUMBER|TUJUAN|DISETOR|VENDOR|TOKO)\b/.test(h),
    ],
    [no, tanggal, kodeNota, kategori, keterangan, banyaknya, hargaSatuan].filter((x) => x !== -1)
  );
  const usedBase = [no, tanggal, kodeNota, kategori, keterangan, banyaknya, hargaSatuan, penerima].filter(
    (x) => x !== -1
  );

  const nominalMasuk = findCol(
    [
      (h) =>
        h === 'MASUK' ||
        h === 'DEBIT' ||
        h === 'DEBET' ||
        h === 'KAS MASUK' ||
        h === 'UANG MASUK' ||
        h === 'NOMINAL MASUK' ||
        h === 'SALDO MASUK' ||
        h === 'TAMBAH SALDO',
      (h) => /\b(MASUK|DEBIT|DEBET)\b/.test(h),
    ],
    usedBase
  );
  const nominalKeluar = findCol(
    [
      (h) =>
        h === 'KELUAR' ||
        h === 'KREDIT' ||
        h === 'KAS KELUAR' ||
        h === 'UANG KELUAR' ||
        h === 'NOMINAL KELUAR' ||
        h === 'PENGELUARAN',
      (h) => /\b(KELUAR|KREDIT)\b/.test(h),
    ],
    [...usedBase, nominalMasuk].filter((x) => x !== -1)
  );
  const nominal = findCol(
    [
      (h) =>
        h === 'NOMINAL' ||
        h === 'JUMLAH' ||
        h === 'TOTAL' ||
        h === 'TOTAL HARGA' ||
        h === 'SUBTOTAL' ||
        h === 'NILAI' ||
        h === 'BIAYA',
      (h) =>
        !/\b(SATUAN|BARANG)\b/.test(h) &&
        /\b(NOMINAL|JUMLAH|TOTAL|NILAI|BIAYA|RP|RUPIAH)\b/.test(h),
    ],
    [...usedBase, nominalMasuk, nominalKeluar].filter((x) => x !== -1)
  );
  const catatan = findCol(
    [
      (h) => h === 'CATATAN' || h === 'NOTE' || h === 'NOTES' || h === 'MEMO',
      (h) => /\b(CATATAN|NOTE|NOTES|MEMO|KET TAMBAHAN)\b/.test(h),
    ],
    [...usedBase, nominalMasuk, nominalKeluar, nominal].filter((x) => x !== -1)
  );

  // If a sheet had plain "HARGA" with NO separate NOMINAL/JUMLAH/TOTAL column, treat it as nominal.
  let finalHargaSatuan = hargaSatuan;
  let finalNominal = nominal;
  if (
    finalNominal === -1 &&
    finalHargaSatuan !== -1 &&
    !/\b(SATUAN|UNIT|PCS|PER)\b/.test(norm[finalHargaSatuan] || '')
  ) {
    finalNominal = finalHargaSatuan;
    finalHargaSatuan = -1;
  }

  const hitCount = [
    no,
    tanggal,
    kodeNota,
    kategori,
    keterangan,
    banyaknya,
    finalHargaSatuan,
    penerima,
    finalNominal,
    nominalMasuk,
    nominalKeluar,
  ].filter((i) => i !== -1).length;

  return {
    headerRowIndex: 0,
    no,
    tanggal,
    kodeNota,
    kategori,
    keterangan,
    penerima,
    banyaknya,
    hargaSatuan: finalHargaSatuan,
    nominal: finalNominal,
    nominalMasuk,
    nominalKeluar,
    catatan,
    matchedByHeader: hitCount >= 2,
    hitCount,
  };
}

/**
 * Maps spreadsheet/CSV column positions from the header row for Sheet 6/7
 * (PENGELUARAN CASH / PENGELUARAN BEKASI), falling back to standard indices 0..7.
 */
export function resolveExpenseColumnIndices(headerRow: string[] = []): ExpenseColumnIndices {
  const matched = matchExpenseHeaderRow(headerRow);
  if (!matched.matchedByHeader) {
    return {
      headerRowIndex: 0,
      no: 0,
      tanggal: 1,
      kodeNota: 2,
      kategori: 3,
      keterangan: 4,
      penerima: 5,
      banyaknya: -1,
      hargaSatuan: -1,
      nominal: 6,
      nominalMasuk: -1,
      nominalKeluar: -1,
      catatan: 7,
      matchedByHeader: false,
    };
  }
  return {
    headerRowIndex: 0,
    no: matched.no,
    tanggal: matched.tanggal,
    kodeNota: matched.kodeNota,
    kategori: matched.kategori,
    keterangan: matched.keterangan,
    penerima: matched.penerima,
    banyaknya: matched.banyaknya,
    hargaSatuan: matched.hargaSatuan,
    nominal: matched.nominal,
    nominalMasuk: matched.nominalMasuk,
    nominalKeluar: matched.nominalKeluar,
    catatan: matched.catatan,
    matchedByHeader: true,
  };
}

/**
 * Finds the true header row within the first 12 rows (skips blank & title banner rows).
 */
export function detectExpenseHeader(rows: string[][]): ExpenseColumnIndices {
  const scanLimit = Math.min(rows.length, 12);
  let best: (ExpenseColumnIndices & { hitCount: number }) | null = null;
  for (let r = 0; r < scanLimit; r += 1) {
    const candidate = matchExpenseHeaderRow(rows[r] || []);
    if (candidate.matchedByHeader && (!best || candidate.hitCount > best.hitCount)) {
      best = { ...candidate, headerRowIndex: r };
    }
  }
  if (best) {
    return {
      headerRowIndex: best.headerRowIndex,
      no: best.no,
      tanggal: best.tanggal,
      kodeNota: best.kodeNota,
      kategori: best.kategori,
      keterangan: best.keterangan,
      penerima: best.penerima,
      banyaknya: best.banyaknya,
      hargaSatuan: best.hargaSatuan,
      nominal: best.nominal,
      nominalMasuk: best.nominalMasuk,
      nominalKeluar: best.nominalKeluar,
      catatan: best.catatan,
      matchedByHeader: true,
    };
  }
  return resolveExpenseColumnIndices(rows[0] || []);
}

/**
 * Parses Sheet 6/7 tabular rows (from Google Sheets or CSV) into clean ExpenseEntry records.
 * Handles banner rows, shifted headers, 2-column Cash Masuk/Keluar, summary/total rows,
 * grouped blank dates, negative numbers, and shifted Bekasi rows.
 */
export function parseExpenseSheetRows(
  rows: string[][],
  target: 'CASH' | 'BEKASI' | undefined,
  idPrefix: string
): ExpenseEntry[] {
  const out: ExpenseEntry[] = [];
  if (!rows || rows.length === 0) return out;

  const colIdx = detectExpenseHeader(rows);
  const startRow = colIdx.matchedByHeader ? colIdx.headerRowIndex + 1 : 1;
  const cell = (cols: string[], idx: number) => (idx >= 0 ? String(cols[idx] ?? '').trim() : '');
  const todayISO = new Date().toISOString().slice(0, 10);
  let lastTanggal = '';

  // Pre-scan 2-column Cash sheets to detect inverted MASUK/KELUAR (or DEBIT/KREDIT) polarity.
  let invertTwoColCash = false;
  if (target === 'CASH' && colIdx.nominalMasuk >= 0 && colIdx.nominalKeluar >= 0) {
    let topUpInMasuk = 0;
    let topUpInKeluar = 0;
    for (let i = startRow; i < rows.length; i += 1) {
      const cols = rows[i] || [];
      const ket = cell(cols, colIdx.keterangan);
      const kat = cell(cols, colIdx.kategori);
      if (!isCashTarikTunaiText(ket) && !isCashTarikTunaiText(kat) && !isCashTopUpFromDescription(ket)) {
        continue;
      }
      const mVal = Math.abs(Math.round(parseIndonesianNumber(cell(cols, colIdx.nominalMasuk))));
      const kVal = Math.abs(Math.round(parseIndonesianNumber(cell(cols, colIdx.nominalKeluar))));
      if (mVal > 0 && kVal === 0) topUpInMasuk += 1;
      else if (kVal > 0 && mVal === 0) topUpInKeluar += 1;
    }
    if (topUpInKeluar > 0 && topUpInMasuk === 0) {
      invertTwoColCash = true;
    }
  }

  for (let i = startRow; i < rows.length; i += 1) {
    const cols = rows[i] || [];
    const hasAnyValue = cols.some((c) => String(c ?? '').trim().length > 0);
    if (!hasAnyValue) continue;

    // Skip repeated header rows pasted mid-sheet.
    const rowHeaderCheck = matchExpenseHeaderRow(cols);
    if (rowHeaderCheck.hitCount >= 4) continue;

    const rawNo = cell(cols, colIdx.no);
    const rawTanggal = cell(cols, colIdx.tanggal);
    const rawKodeNota = cell(cols, colIdx.kodeNota);
    const rawKat = cell(cols, colIdx.kategori);
    const rawKet = cell(cols, colIdx.keterangan);
    const rawPen = cell(cols, colIdx.penerima);
    const rawBanyaknya = cell(cols, colIdx.banyaknya);
    const rawHargaSatuan = cell(cols, colIdx.hargaSatuan);
    const rawCatatan = cell(cols, colIdx.catatan);

    // Skip summary / total / saldo akhir footer rows.
    if (
      isSummaryOrFooterRow(rawNo) ||
      isSummaryOrFooterRow(rawTanggal) ||
      isSummaryOrFooterRow(rawKodeNota) ||
      isSummaryOrFooterRow(rawKat) ||
      isSummaryOrFooterRow(rawKet) ||
      isSummaryOrFooterRow(rawPen)
    ) {
      continue;
    }

    const rawMasuk = colIdx.nominalMasuk >= 0 ? Math.abs(Math.round(parseIndonesianNumber(cell(cols, colIdx.nominalMasuk)))) : 0;
    const rawKeluar = colIdx.nominalKeluar >= 0 ? Math.abs(Math.round(parseIndonesianNumber(cell(cols, colIdx.nominalKeluar)))) : 0;
    const parsedMasuk = invertTwoColCash ? rawKeluar : rawMasuk;
    const parsedKeluar = invertTwoColCash ? rawMasuk : rawKeluar;
    const parsedNominal = colIdx.nominal >= 0 ? Math.abs(Math.round(parseIndonesianNumber(cell(cols, colIdx.nominal)))) : 0;
    const parsedHargaSatuan =
      colIdx.hargaSatuan >= 0 && rawHargaSatuan
        ? Math.abs(Math.round(parseIndonesianNumber(rawHargaSatuan)))
        : 0;
    const qtyNum = parseQuantityFromBanyaknya(rawBanyaknya);

    let nominal = parsedNominal;
    let twoColIsTopUp = false;
    if (target === 'CASH' && (colIdx.nominalMasuk >= 0 || colIdx.nominalKeluar >= 0)) {
      if (parsedMasuk > 0 && parsedKeluar === 0) {
        nominal = parsedMasuk;
        twoColIsTopUp = true;
      } else if (parsedKeluar > 0) {
        nominal = parsedKeluar;
        twoColIsTopUp = false;
      } else if (parsedMasuk > 0) {
        nominal = parsedMasuk;
        twoColIsTopUp = true;
      }
    } else if (target === 'BEKASI' && nominal <= 0 && parsedHargaSatuan > 0) {
      nominal = qtyNum > 0 ? Math.round(qtyNum * parsedHargaSatuan) : parsedHargaSatuan;
    }

    const parsedDate = ddmmyyyyToISO(rawTanggal);
    if (parsedDate) {
      lastTanggal = parsedDate;
    }

    const safeNominal = Number.isFinite(nominal) && nominal >= 0 ? nominal : 0;
    const hasRealKeterangan = rawKet.length > 0 && rawKet !== '-';
    const hasBanyaknya = rawBanyaknya.length > 0 && rawBanyaknya !== '-';

    // For Cash: only rekap rows that actually have a real Keterangan and nominal > 0,
    // so pre-numbered/dated/formula template rows (e.g., rows 1..1601) are never pulled.
    if (target === 'CASH') {
      if (!hasRealKeterangan || safeNominal <= 0) continue;
    } else {
      // Ignore completely empty/placeholder lines with no date, no description, and no amount.
      if (!parsedDate && !hasRealKeterangan && !hasBanyaknya && !rawPen && safeNominal <= 0) continue;
      // Ignore pre-numbered blank template rows (only NO / date filled, no keterangan & zero amount).
      if (!hasRealKeterangan && !hasBanyaknya && safeNominal <= 0) continue;
    }

    const tanggal = parsedDate || lastTanggal || todayISO;
    const noParsed = Number.parseInt(rawNo.replace(/[^0-9]/g, ''), 10);
    const no = Number.isFinite(noParsed) && noParsed > 0 ? noParsed : out.length + 1;
    const kodeNota = rawKodeNota || '-';

    if (target === 'CASH') {
      const katUpper = rawKat.trim().toUpperCase();
      const katIsNeutral =
        !katUpper ||
        katUpper === '-' ||
        katUpper === 'CASH' ||
        katUpper === 'TUNAI';
      const isTopUp =
        twoColIsTopUp ||
        isCashTarikTunaiText(rawKet) ||
        isCashTopUpToken(rawKat) ||
        ((colIdx.kategori === -1 || katIsNeutral) && isCashTopUpFromDescription(rawKet));
      out.push({
        id: `${idPrefix}-${no}-${i}`,
        no,
        tanggal,
        kodeNota,
        kategori: isTopUp ? 'SALDO' : '-',
        tipe: isTopUp ? 'TAMBAH_SALDO' : 'KELUAR',
        keterangan: rawKet || (isTopUp ? 'Tambah Saldo Cash' : 'Pengeluaran Cash'),
        penerima: rawPen || '-',
        nominal: safeNominal,
        catatan: rawCatatan,
      });
      continue;
    }

    if (target === 'BEKASI') {
      const rawEntry: ExpenseEntry = {
        id: `${idPrefix}-${no}-${i}`,
        no,
        tanggal,
        kodeNota,
        kategori: normalizeBekasiCategory(rawKat),
        keterangan: rawKet || 'Pengeluaran',
        penerima: rawPen || '-',
        nominal: safeNominal,
        catatan: rawCatatan,
      };
      if (hasBanyaknya) {
        rawEntry.banyaknya = rawBanyaknya;
      } else if (colIdx.banyaknya === -1 && rawPen && rawPen !== '-' && !isBekasiCategoryToken(rawKet)) {
        rawEntry.banyaknya = rawPen;
      }
      if (parsedHargaSatuan > 0) {
        rawEntry.hargaSatuan = parsedHargaSatuan;
      }
      const entry = repairShiftedBekasiEntry(rawEntry);
      out.push(entry);
      continue;
    }

    out.push({
      id: `${idPrefix}-${no}-${i}`,
      no,
      tanggal,
      kodeNota,
      kategori: rawKat || 'Operasional',
      keterangan: rawKet || 'Pengeluaran',
      penerima: rawPen || '-',
      nominal: safeNominal,
      catatan: rawCatatan,
    });
  }
  const sortByNoAsc = (list: ExpenseEntry[]) =>
    sortRowsByDateAsc(list, (e) => e.tanggal);

  if (target === 'CASH') {
    const anyTarikWasTaggedKeluar = rows.slice(startRow).some((cols) => {
      const ket = cell(cols, colIdx.keterangan);
      const kat = cell(cols, colIdx.kategori);
      return isCashTarikTunaiText(ket) && isCashExplicitExpenseText(kat);
    });
    if (anyTarikWasTaggedKeluar) {
      return sortByNoAsc(
        out.map((e) => {
          const isLegitTopUp =
            isCashTarikTunaiText(e.keterangan) || isCashTopUpFromDescription(e.keterangan);
          if (e.tipe === 'TAMBAH_SALDO' && !isLegitTopUp) {
            return { ...e, tipe: 'KELUAR' as const, kategori: '-' };
          }
          return e;
        })
      );
    }
    return sortByNoAsc(repairCashExpenseEntries(out));
  }
  return sortByNoAsc(out);
}

export interface CashBalanceSummary {
  totalTambahSaldo: number;
  totalPengeluaran: number;
  sisaSaldo: number;
  countTambahSaldo: number;
  countPengeluaran: number;
}

export function computeCashBalanceSummary(entries: ExpenseEntry[]): CashBalanceSummary {
  let totalTambahSaldo = 0;
  let totalPengeluaran = 0;
  let countTambahSaldo = 0;
  let countPengeluaran = 0;
  for (const e of entries) {
    const rawAmt = Number(e.nominal);
    const amt = Number.isFinite(rawAmt) && rawAmt > 0 ? rawAmt : 0;
    if (isCashTopUp(e)) {
      totalTambahSaldo += amt;
      countTambahSaldo += 1;
    } else {
      totalPengeluaran += amt;
      countPengeluaran += 1;
    }
  }
  return {
    totalTambahSaldo,
    totalPengeluaran,
    sisaSaldo: totalTambahSaldo - totalPengeluaran,
    countTambahSaldo,
    countPengeluaran,
  };
}

export interface BekasiExpenseSummary {
  totalPengeluaran: number;
  totalCash: number;
  totalTransfer: number;
  countCash: number;
  countTransfer: number;
}

export function computeBekasiSummary(entries: ExpenseEntry[]): BekasiExpenseSummary {
  let totalCash = 0;
  let totalTransfer = 0;
  let countCash = 0;
  let countTransfer = 0;
  for (const e of entries) {
    if (normalizeBekasiCategory(e.kategori) === 'TRANSFER') {
      totalTransfer += e.nominal;
      countTransfer += 1;
    } else {
      totalCash += e.nominal;
      countCash += 1;
    }
  }
  return {
    totalPengeluaran: totalCash + totalTransfer,
    totalCash,
    totalTransfer,
    countCash,
    countTransfer,
  };
}

/**
 * Generates sequential buyer receipt number e.g. NOTA-LM-20261226-001.
 */
export function generateNotaNumber(
  kind: StockKind,
  tanggalJual: string,
  existingItems: StockItem[]
): string {
  const prefix = kind === 'LM' ? 'LM' : 'SK';
  const compactDate = (tanggalJual || new Date().toISOString().slice(0, 10)).replace(/-/g, '');
  const base = `NOTA-${prefix}-${compactDate}-`;
  const used = existingItems
    .filter((i) => i.nomorNotaJual && i.nomorNotaJual.startsWith(base))
    .map((i) => Number.parseInt(i.nomorNotaJual!.slice(base.length), 10) || 0);
  const nextSeq = (used.length > 0 ? Math.max(...used) : 0) + 1;
  return `${base}${String(nextSeq).padStart(3, '0')}`;
}

/**
 * Slices LedgerState cleanly by date range (YYYY-MM-DD inclusive) for Dashboard quick filters.
 */
export function sliceLedgerStateByPeriod(
  state: LedgerState,
  startISO: string,
  endISO: string
): LedgerState {
  const inRange = (d: string | undefined) => {
    if (!startISO && !endISO) return true;
    if (!d) return false;
    if (startISO && d < startISO) return false;
    if (endISO && d > endISO) return false;
    return true;
  };

  return {
    ...state,
    purchases: state.purchases.filter((p) => inRange(p.tanggal)),
    catatanMasak: state.catatanMasak.filter((c) => inRange(c.tanggal)),
    stockLM: state.stockLM.filter((s) =>
      s.status === 'TERJUAL' ? inRange(s.tanggalJual || s.tanggalBeli) : inRange(s.tanggalBeli)
    ),
    stockSilver: state.stockSilver.filter((s) =>
      s.status === 'TERJUAL' ? inRange(s.tanggalJual || s.tanggalBeli) : inRange(s.tanggalBeli)
    ),
    pengeluaranCash: state.pengeluaranCash.filter((e) => inRange(e.tanggal)),
    pengeluaranBekasi: state.pengeluaranBekasi.filter((e) => inRange(e.tanggal)),
  };
}

export interface MonthlyFinancialRow {
  monthKey: string; // YYYY-MM
  label: string; // e.g. Des 2026
  // Pendapatan (Arus Kas Masuk)
  penjualanLM: number;
  penjualanSilver: number;
  penjualanMasak: number;
  penjualanOP: number;
  totalPendapatan: number;
  // HPP / Modal Terjual
  hppLM: number;
  hppSilver: number;
  hppMasak: number;
  totalHPP: number;
  labaKotor: number;
  // Pengeluaran Operasional
  pengeluaranCash: number;
  pengeluaranBekasi: number;
  biayaAdminBank: number;
  totalOperasional: number;
  // Laba Bersih Realisasi
  labaBersih: number;
  marginPersen: number;
  // Arus Kas Keluar (Pembelian + Operasional)
  pembelianEmas: number;
  pembelianStokMandiri: number;
  kasKeluarTotal: number;
  arusKasBersih: number;
}

export interface MonthlyFinancialReport {
  rows: MonthlyFinancialRow[];
  totals: Omit<MonthlyFinancialRow, 'monthKey' | 'label'>;
}

function monthLabelID(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  return `${(m || '').padStart(2, '0')}/${y || ''}`;
}

export function computeMonthlyFinancialReport(state: LedgerState): MonthlyFinancialReport {
  const map = new Map<string, MonthlyFinancialRow>();

  const ensure = (isoDate: string | undefined): MonthlyFinancialRow | null => {
    if (!isoDate || isoDate.length < 7) return null;
    const key = isoDate.slice(0, 7);
    let row = map.get(key);
    if (!row) {
      row = {
        monthKey: key,
        label: monthLabelID(key),
        penjualanLM: 0,
        penjualanSilver: 0,
        penjualanMasak: 0,
        penjualanOP: 0,
        totalPendapatan: 0,
        hppLM: 0,
        hppSilver: 0,
        hppMasak: 0,
        totalHPP: 0,
        labaKotor: 0,
        pengeluaranCash: 0,
        pengeluaranBekasi: 0,
        biayaAdminBank: 0,
        totalOperasional: 0,
        labaBersih: 0,
        marginPersen: 0,
        pembelianEmas: 0,
        pembelianStokMandiri: 0,
        kasKeluarTotal: 0,
        arusKasBersih: 0,
      };
      map.set(key, row);
    }
    return row;
  };

  for (const p of state.purchases) {
    const r = ensure(p.tanggal);
    if (!r) continue;
    r.pembelianEmas += p.nominal;
    r.penjualanOP += p.nominalJualOP;
    const admin = Math.max(0, p.pembayaranCash + p.pembayaranTransferAdmin - p.nominal);
    r.biayaAdminBank += admin;
  }

  for (const c of state.catatanMasak) {
    const r = ensure(c.tanggal);
    if (!r) continue;
    r.penjualanMasak += c.totalPenjualan;
    r.hppMasak += c.modalEmas + c.biayaMasak;
  }

  for (const s of state.stockLM) {
    if (!s.sourcePurchaseId) {
      const buyRow = ensure(s.tanggalBeli);
      if (buyRow) buyRow.pembelianStokMandiri += s.nominalBeli;
    }
    if (s.status === 'TERJUAL') {
      const sellRow = ensure(s.tanggalJual || s.tanggalBeli);
      if (sellRow) {
        sellRow.penjualanLM += s.nominalJual || 0;
        sellRow.hppLM += s.nominalBeli;
      }
    }
  }

  for (const s of state.stockSilver) {
    const buyRow = ensure(s.tanggalBeli);
    if (buyRow) buyRow.pembelianStokMandiri += s.nominalBeli;
    if (s.status === 'TERJUAL') {
      const sellRow = ensure(s.tanggalJual || s.tanggalBeli);
      if (sellRow) {
        sellRow.penjualanSilver += s.nominalJual || 0;
        sellRow.hppSilver += s.nominalBeli;
      }
    }
  }

  for (const e of state.pengeluaranCash) {
    if (isCashTopUp(e)) continue;
    const r = ensure(e.tanggal);
    if (r) r.pengeluaranCash += e.nominal;
  }

  for (const e of state.pengeluaranBekasi) {
    const r = ensure(e.tanggal);
    if (r) r.pengeluaranBekasi += e.nominal;
  }

  const rows = Array.from(map.values())
    .sort((a, b) => b.monthKey.localeCompare(a.monthKey))
    .map((r) => {
      const totalPendapatan = r.penjualanLM + r.penjualanSilver + r.penjualanMasak + r.penjualanOP;
      const totalHPP = r.hppLM + r.hppSilver + r.hppMasak;
      const labaKotor = totalPendapatan - totalHPP;
      const totalOperasional = r.pengeluaranCash + r.pengeluaranBekasi + r.biayaAdminBank;
      const labaBersih = labaKotor - totalOperasional;
      const marginPersen = totalPendapatan > 0 ? (labaBersih / totalPendapatan) * 100 : 0;
      const kasKeluarTotal = r.pembelianEmas + r.pembelianStokMandiri + totalOperasional;
      const arusKasBersih = totalPendapatan - kasKeluarTotal;
      return {
        ...r,
        totalPendapatan,
        totalHPP,
        labaKotor,
        totalOperasional,
        labaBersih,
        marginPersen,
        kasKeluarTotal,
        arusKasBersih,
      };
    });

  const sum = (fn: (r: MonthlyFinancialRow) => number) => rows.reduce((s, r) => s + fn(r), 0);
  const totalPendapatan = sum((r) => r.totalPendapatan);
  const labaBersih = sum((r) => r.labaBersih);

  return {
    rows,
    totals: {
      penjualanLM: sum((r) => r.penjualanLM),
      penjualanSilver: sum((r) => r.penjualanSilver),
      penjualanMasak: sum((r) => r.penjualanMasak),
      penjualanOP: sum((r) => r.penjualanOP),
      totalPendapatan,
      hppLM: sum((r) => r.hppLM),
      hppSilver: sum((r) => r.hppSilver),
      hppMasak: sum((r) => r.hppMasak),
      totalHPP: sum((r) => r.totalHPP),
      labaKotor: sum((r) => r.labaKotor),
      pengeluaranCash: sum((r) => r.pengeluaranCash),
      pengeluaranBekasi: sum((r) => r.pengeluaranBekasi),
      biayaAdminBank: sum((r) => r.biayaAdminBank),
      totalOperasional: sum((r) => r.totalOperasional),
      labaBersih,
      marginPersen: totalPendapatan > 0 ? (labaBersih / totalPendapatan) * 100 : 0,
      pembelianEmas: sum((r) => r.pembelianEmas),
      pembelianStokMandiri: sum((r) => r.pembelianStokMandiri),
      kasKeluarTotal: sum((r) => r.kasKeluarTotal),
      arusKasBersih: sum((r) => r.arusKasBersih),
    },
  };
}

export type KasMasukSourceKey = 'LM' | 'SILVER' | 'MASAK' | 'OP';

export interface KasMasukDetailItem {
  id: string;
  tanggal: string;
  source: KasMasukSourceKey;
  sourceLabel: string;
  kode: string;
  keterangan: string;
  pihak: string;
  nominal: number;
}

export interface KasMasukSourceSummary {
  key: KasMasukSourceKey;
  label: string;
  count: number;
  total: number;
  percent: number;
}

export interface KasMasukBreakdown {
  items: KasMasukDetailItem[];
  bySource: KasMasukSourceSummary[];
  totalNominal: number;
  totalCount: number;
}

/**
 * Extracts itemized cash inflows (Kas Masuk / Pendapatan) matching computeMonthlyFinancialReport.
 */
export function computeKasMasukDetails(state: LedgerState): KasMasukBreakdown {
  const validDate = (d: string | undefined) => Boolean(d && d.length >= 7);
  const items: KasMasukDetailItem[] = [];

  for (const s of state.stockLM) {
    if (s.status !== 'TERJUAL') continue;
    const tanggal = s.tanggalJual || s.tanggalBeli;
    const nominal = s.nominalJual || 0;
    if (!validDate(tanggal) || nominal <= 0) continue;
    const beratLabel = s.beratGram > 0 ? `${s.beratGram}g` : '';
    const detailParts = [s.brand, beratLabel, s.tahunSeri].filter(Boolean).join(' ');
    items.push({
      id: `km-lm-${s.id}`,
      tanggal,
      source: 'LM',
      sourceLabel: 'Stock LM',
      kode: s.kode || '-',
      keterangan: detailParts ? `Penjualan ${detailParts}` : 'Penjualan Stock LM',
      pihak: s.namaPembeli || s.nomorNotaJual || '-',
      nominal,
    });
  }

  for (const s of state.stockSilver) {
    if (s.status !== 'TERJUAL') continue;
    const tanggal = s.tanggalJual || s.tanggalBeli;
    const nominal = s.nominalJual || 0;
    if (!validDate(tanggal) || nominal <= 0) continue;
    const beratLabel = s.beratGram > 0 ? `${s.beratGram}g` : '';
    const detailParts = [s.brand, beratLabel, s.tahunSeri].filter(Boolean).join(' ');
    items.push({
      id: `km-silver-${s.id}`,
      tanggal,
      source: 'SILVER',
      sourceLabel: 'Silver King',
      kode: s.kode || '-',
      keterangan: detailParts ? `Penjualan ${detailParts}` : 'Penjualan Silver King',
      pihak: s.namaPembeli || s.nomorNotaJual || '-',
      nominal,
    });
  }

  for (const c of state.catatanMasak) {
    if (!validDate(c.tanggal) || c.totalPenjualan <= 0) continue;
    const hasilLabel = c.beratHasil24k > 0 ? ` (${c.beratHasil24k}g 24K)` : '';
    items.push({
      id: `km-masak-${c.id}`,
      tanggal: c.tanggal,
      source: 'MASAK',
      sourceLabel: 'Catatan Masak',
      kode: c.kodeMasak ? `Batch ${c.kodeMasak}` : '-',
      keterangan: `Penjualan hasil masak${hasilLabel}${c.keterangan ? ` · ${c.keterangan}` : ''}`,
      pihak: c.pembeli || '-',
      nominal: c.totalPenjualan,
    });
  }

  for (const p of state.purchases) {
    if (!validDate(p.tanggal) || p.nominalJualOP <= 0) continue;
    const info = [p.kategori, p.kadar, p.beratBersih > 0 ? `${p.beratBersih}g` : '']
      .filter(Boolean)
      .join(' · ');
    items.push({
      id: `km-op-${p.id}`,
      tanggal: p.tanggal,
      source: 'OP',
      sourceLabel: 'Jual O:P (Sheet 1)',
      kode: p.kode || '-',
      keterangan: info ? `Jual O:P (${info})` : 'Penjualan O:P (Sheet 1)',
      pihak: p.namaRekening || p.kodeMasak || '-',
      nominal: p.nominalJualOP,
    });
  }

  items.sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.nominal - a.nominal);

  const totalNominal = items.reduce((s, it) => s + it.nominal, 0);
  const meta: Array<{ key: KasMasukSourceKey; label: string }> = [
    { key: 'LM', label: 'Stock LM' },
    { key: 'SILVER', label: 'Silver King' },
    { key: 'MASAK', label: 'Catatan Masak' },
    { key: 'OP', label: 'Jual O:P (Sheet 1)' },
  ];

  const bySource: KasMasukSourceSummary[] = meta.map((m) => {
    const group = items.filter((it) => it.source === m.key);
    const total = group.reduce((s, it) => s + it.nominal, 0);
    return {
      key: m.key,
      label: m.label,
      count: group.length,
      total,
      percent: totalNominal > 0 ? (total / totalNominal) * 100 : 0,
    };
  });

  return {
    items,
    bySource,
    totalNominal,
    totalCount: items.length,
  };
}

/**
 * Parses Sheet 3 CSV (CATATAN MASAK).
 */
export function parseCSVToCatatanMasak(csvText: string): CatatanMasak[] {
  const lines = csvText.split(/\r?\n/);
  const result: CatatanMasak[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = parseCSVLine(line);
    const tanggal = ddmmyyyyToISO(cols[1] || '');
    if (!tanggal && !cols[2]) continue;

    const no = Number.parseInt(cols[0] || '', 10) || result.length + 1;
    const beratMasuk = parseIndonesianNumber(cols[3]);
    const beratHasil24k = parseIndonesianNumber(cols[4]);
    const susutGram = cols[5] ? parseIndonesianNumber(cols[5]) : Math.max(0, beratMasuk - beratHasil24k);
    const susutPersen = beratMasuk > 0 ? (susutGram / beratMasuk) * 100 : 0;
    const modalEmas = parseIndonesianNumber(cols[7]);
    const biayaMasak = parseIndonesianNumber(cols[8]);
    const hargaJualPerGram = parseIndonesianNumber(cols[9]);
    const totalPenjualan = cols[10]
      ? parseIndonesianNumber(cols[10])
      : Math.round(beratHasil24k * hargaJualPerGram);
    const labaBersih = cols[11]
      ? parseIndonesianNumber(cols[11])
      : totalPenjualan - modalEmas - biayaMasak;

    result.push({
      id: `imp-cm-${Date.now()}-${no}`,
      no,
      tanggal: tanggal || new Date().toISOString().slice(0, 10),
      kodeMasak: cols[2] || '1',
      beratMasuk,
      beratHasil24k,
      susutGram: Number(susutGram.toFixed(3)),
      susutPersen,
      modalEmas,
      biayaMasak,
      hargaJualPerGram,
      totalPenjualan,
      labaBersih,
      pembeli: cols[12] || '',
      keterangan: cols[13] || '',
    });
  }
  return result;
}

/**
 * Resolves Stock LM / Silver King sale status and buyer name from flexible spreadsheet text.
 * Handles values like "TERJUAL", "TERJUAL KE TOTON", "SOLD", "LAKU", "DIJUAL", or buyer names
 * placed directly inside the STATUS cell or left with a stale "TERSEDIA" status.
 */
export function resolveStockStatusAndBuyer(params: {
  rawStatus?: string;
  rawBuyer?: string;
  tanggalJual?: string;
  hargaJualPerGram?: number;
  nominalJual?: number;
}): { status: 'TERSEDIA' | 'TERJUAL'; namaPembeli?: string } {
  const statusClean = String(params.rawStatus || '').trim();
  const statusUpper = statusClean.toUpperCase();
  const buyerClean = String(params.rawBuyer || '').trim();
  const buyerUpper = buyerClean.toUpperCase();

  const isNonBuyerToken = (upper: string) =>
    !upper ||
    upper === '-' ||
    upper === 'N/A' ||
    upper === 'NONE' ||
    upper === 'KOSONG' ||
    upper === 'BELUM' ||
    upper === 'TIDAK' ||
    upper === 'NO' ||
    upper === 'STOK' ||
    upper === 'STOCK' ||
    upper === 'STOK TOKO' ||
    upper === 'GUDANG' ||
    upper === 'ETALASE' ||
    upper === 'DISPLAY' ||
    upper === 'ON HAND' ||
    upper === 'MASIH ADA' ||
    /^(TERSEDIA|READY|ADA|AVAILABLE|UNSOLD|BELUM\s*(?:TERJUAL|LAKU|DIJUAL)|OPEN|HOLD)\b/.test(upper);

  const isSoldKeyword = /\b(TERJUAL|DIJUAL|JUAL|SOLD(\s*OUT)?|LAKU|KELUAR|HABIS|LUNAS|CLOSING|DEAL)\b/.test(
    statusUpper
  ) || /^(DONE|OUT|YES)$/.test(statusUpper);

  const buyerHasSoldKeyword = /\b(TERJUAL|DIJUAL|SOLD(\s*OUT)?|LAKU)\b/.test(buyerUpper);

  const isAvailableKeyword =
    !statusUpper ||
    statusUpper === '-' ||
    /^(TERSEDIA|READY|STOK|STOCK|ADA|BELUM(\s*(?:TERJUAL|LAKU|DIJUAL))?|AVAILABLE|UNSOLD|ON\s*HAND|MASIH\s*ADA|TIDAK|NO|OPEN|HOLD|SIMPAN|GUDANG|ETALASE|DISPLAY)\b/.test(
      statusUpper
    );

  const stripSoldPrefix = (raw: string): string => {
    const m = raw.match(/(?:TERJUAL|DIJUAL|JUAL|SOLD(?:\s*OUT)?|LAKU|KELUAR)\s*(?:KE|TO|BY|:|-|\()\s*([^)]+)/i);
    if (m && m[1]) {
      const candidate = m[1].trim().replace(/^[-:\s]+|[-:\s]+$/g, '');
      if (candidate && !isNonBuyerToken(candidate.toUpperCase())) return candidate;
    }
    return '';
  };

  let extractedBuyer = '';
  if (buyerClean && !isNonBuyerToken(buyerUpper)) {
    const stripped = stripSoldPrefix(buyerClean);
    if (stripped) {
      extractedBuyer = stripped;
    } else if (!buyerHasSoldKeyword) {
      extractedBuyer = buyerClean;
    }
  }

  if (!extractedBuyer && isSoldKeyword) {
    extractedBuyer = stripSoldPrefix(statusClean);
  } else if (!extractedBuyer && !isAvailableKeyword && !isSoldKeyword && statusClean.length >= 2) {
    // e.g. user typed buyer name ("TOTON" / "SAID") directly into the STATUS cell
    extractedBuyer = statusClean;
  }

  const hasSaleData =
    Boolean(params.tanggalJual) ||
    (typeof params.nominalJual === 'number' && params.nominalJual > 0) ||
    (typeof params.hargaJualPerGram === 'number' && params.hargaJualPerGram > 0);

  const isSold =
    isSoldKeyword ||
    buyerHasSoldKeyword ||
    Boolean(extractedBuyer) ||
    hasSaleData ||
    (!isAvailableKeyword && statusClean.length > 0);
  return {
    status: isSold ? 'TERJUAL' : 'TERSEDIA',
    namaPembeli: extractedBuyer || undefined,
  };
}

/**
 * Normalizes an existing StockItem (from localStorage, Firestore, or spreadsheet pull)
 * so status, buyer, hargaJualPerGram, nominalJual, and laba stay consistent.
 */
export function repairStockItem(item: StockItem): StockItem {
  const berat = Number.isFinite(item.beratGram) && item.beratGram > 0 ? item.beratGram : 0;
  const rawHJ =
    typeof item.hargaJualPerGram === 'number' && Number.isFinite(item.hargaJualPerGram) && item.hargaJualPerGram > 0
      ? Math.round(item.hargaJualPerGram)
      : undefined;
  const rawNJ =
    typeof item.nominalJual === 'number' && Number.isFinite(item.nominalJual) && item.nominalJual > 0
      ? Math.round(item.nominalJual)
      : undefined;

  const { status, namaPembeli } = resolveStockStatusAndBuyer({
    rawStatus: item.status,
    rawBuyer: item.namaPembeli,
    tanggalJual: item.tanggalJual,
    hargaJualPerGram: rawHJ,
    nominalJual: rawNJ,
  });

  let hargaJualPerGram = rawHJ;
  let nominalJual = rawNJ;
  if (berat > 0) {
    if (nominalJual === undefined && hargaJualPerGram !== undefined) {
      nominalJual = Math.round(berat * hargaJualPerGram);
    } else if (hargaJualPerGram === undefined && nominalJual !== undefined) {
      hargaJualPerGram = Math.round(nominalJual / berat);
    }
  }

  const laba =
    typeof item.laba === 'number' && Number.isFinite(item.laba)
      ? Math.round(item.laba)
      : status === 'TERJUAL' && nominalJual !== undefined
      ? nominalJual - (item.nominalBeli || 0)
      : item.laba;

  if (
    item.status === status &&
    item.namaPembeli === namaPembeli &&
    item.hargaJualPerGram === hargaJualPerGram &&
    item.nominalJual === nominalJual &&
    item.laba === laba
  ) {
    return item;
  }

  return {
    ...item,
    status,
    namaPembeli,
    hargaJualPerGram,
    nominalJual,
    laba,
  };
}

/**
 * Parses Sheet 4/5 CSV (STOCK LM / STOCK SILVER KING).
 */
export function parseCSVToStockItems(csvText: string, kind: StockKind): StockItem[] {
  const lines = csvText.split(/\r?\n/);
  const result: StockItem[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = parseCSVLine(line);
    const tanggalBeli = ddmmyyyyToISO(cols[1] || '');
    if (!tanggalBeli && !cols[2]) continue;

    const no = Number.parseInt(cols[0] || '', 10) || result.length + 1;
    const beratGram = parseIndonesianNumber(cols[5]);
    const nominalBeli = parseIndonesianNumber(cols[8]);
    const hargaBeliPerGram = cols[7]
      ? parseIndonesianNumber(cols[7])
      : beratGram > 0
      ? Math.round(nominalBeli / beratGram)
      : nominalBeli;
    const tanggalJual = ddmmyyyyToISO(cols[11] || '') || undefined;
    const rawHJ = cols[12] ? Math.round(parseIndonesianNumber(cols[12])) : 0;
    const rawNJ = cols[13] ? Math.round(parseIndonesianNumber(cols[13])) : 0;
    const hargaJualInit = rawHJ > 0 ? rawHJ : undefined;
    const nominalJualInit = rawNJ > 0 ? rawNJ : undefined;
    const { status, namaPembeli } = resolveStockStatusAndBuyer({
      rawStatus: cols[10],
      rawBuyer: cols[14],
      tanggalJual,
      hargaJualPerGram: hargaJualInit,
      nominalJual: nominalJualInit,
    });
    const nominalJual =
      nominalJualInit !== undefined
        ? nominalJualInit
        : status === 'TERJUAL' && hargaJualInit !== undefined && beratGram > 0
        ? Math.round(beratGram * hargaJualInit)
        : undefined;
    const hargaJualPerGram =
      hargaJualInit !== undefined
        ? hargaJualInit
        : nominalJual !== undefined && beratGram > 0
        ? Math.round(nominalJual / beratGram)
        : undefined;
    const laba =
      cols[15]
        ? parseIndonesianNumber(cols[15])
        : status === 'TERJUAL' && nominalJual !== undefined
        ? nominalJual - nominalBeli
        : undefined;

    result.push({
      id: `imp-${kind.toLowerCase()}-${Date.now()}-${no}`,
      no,
      kind,
      tanggalBeli: tanggalBeli || new Date().toISOString().slice(0, 10),
      kode: cols[2] || `${kind}-${no}`,
      brand: cols[3] || (kind === 'LM' ? 'Antam LM' : 'Silver King'),
      tahunSeri: cols[4] || '',
      beratGram,
      kadar: cols[6] || (kind === 'LM' ? '99,99%' : '99,9%'),
      hargaBeliPerGram,
      nominalBeli,
      supplier: cols[9] || '-',
      status,
      tanggalJual,
      hargaJualPerGram,
      nominalJual,
      namaPembeli,
      metodeBayarJual: cols[16] || undefined,
      nomorNotaJual: cols[17] || undefined,
      laba,
    });
  }
  return result;
}

/**
 * Parses Sheet 6/7 CSV (PENGELUARAN CASH / PENGELUARAN BEKASI).
 */
export function parseCSVToExpenses(
  csvText: string,
  target?: 'CASH' | 'BEKASI'
): ExpenseEntry[] {
  const rows = csvText
    .split(/\r?\n/)
    .map((line) => (line.trim() ? parseCSVLine(line) : []));
  const stamp = Date.now();
  const prefix =
    target === 'CASH'
      ? `imp-cash-${stamp}`
      : target === 'BEKASI'
      ? `imp-bekasi-${stamp}`
      : `imp-ex-${stamp}`;
  return parseExpenseSheetRows(rows, target, prefix);
}

/**
 * Extracts a deduplicated directory of bank accounts from existing purchases
 * so clicking Nama Rekening auto-fills Nomor Rekening & Bank instantly.
 */
export function extractBankAccountDirectory(purchases: GoldPurchase[]): BankAccountProfile[] {
  const map = new Map<string, BankAccountProfile>();

  for (const p of purchases) {
    const nama = (p.namaRekening || '').trim();
    const nomor = (p.nomorRekening || '').trim();
    const bank = (p.bank || '').trim();
    if ((!nama || nama === '-') && (!nomor || nomor === '-')) continue;

    const key = `${nama.toUpperCase()}||${nomor.toUpperCase()}`;
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
      if (p.tanggal >= existing.lastUsedDate) {
        existing.lastUsedDate = p.tanggal;
        if (bank && bank !== '-') existing.bank = bank;
        if (p.rekeningPengirim) existing.rekeningPengirim = p.rekeningPengirim;
      }
    } else {
      map.set(key, {
        namaRekening: nama === '-' ? '' : nama,
        nomorRekening: nomor === '-' ? '' : nomor,
        bank: bank === '-' ? '' : bank,
        rekeningPengirim: p.rekeningPengirim || '',
        count: 1,
        lastUsedDate: p.tanggal || '',
      });
    }
  }

  return Array.from(map.values()).sort(
    (a, b) => b.count - a.count || b.lastUsedDate.localeCompare(a.lastUsedDate)
  );
}

/**
 * Synchronizes bank account name, account number, and bank name across all
 * purchase rows matching the previous account name/number pair.
 */
export function syncBankAccountAcrossPurchases(
  purchases: GoldPurchase[],
  target: { namaRekening: string; nomorRekening: string },
  next: { namaRekening: string; nomorRekening: string; bank: string }
): { updated: GoldPurchase[]; affectedCount: number } {
  const tNama = (target.namaRekening || '').trim().toUpperCase();
  const tNomor = (target.nomorRekening || '').trim().toUpperCase();
  let affectedCount = 0;

  const updated = purchases.map((p) => {
    const pNama = (p.namaRekening || '').trim().toUpperCase();
    const pNomor = (p.nomorRekening || '').trim().toUpperCase();
    const samePair =
      (tNama && tNama !== '-' && pNama === tNama && tNomor && tNomor !== '-' && pNomor === tNomor) ||
      (tNama && tNama !== '-' && (!tNomor || tNomor === '-') && pNama === tNama) ||
      (tNomor && tNomor !== '-' && (!tNama || tNama === '-') && pNomor === tNomor);

    if (!samePair) return p;
    affectedCount += 1;
    return {
      ...p,
      namaRekening: next.namaRekening.trim() || '-',
      nomorRekening: next.nomorRekening.trim() || '-',
      bank: next.bank.trim() || p.bank || '-',
    };
  });

  return { updated, affectedCount };
}
