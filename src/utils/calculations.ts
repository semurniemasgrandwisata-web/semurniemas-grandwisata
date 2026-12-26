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
    totalBiayaMasak: number;
    totalEstimasiNilaiJual: number;
    totalEstimasiLaba: number;
    marginPersen: number;
  };
}

export function computeAsumsiMasak(
  purchases: GoldPurchase[],
  config: AsumsiConfig
): AsumsiResult {
  const safeHarga = Math.max(0, Number(config.hargaEmas24kPerGram) || 0);
  const safeBiaya = Math.max(0, Number(config.biayaMasakPerGram) || 0);
  const safeSusut = Math.max(0, Math.min(50, Number(config.susutMasakPersen) || 0));

  // Exclude LOGAM MULIA (LM) completely so Asumsi Masak only simulates smelted/non-LM gold
  const eligible = purchases.filter(
    (p) => !String(p.kategori || '').toUpperCase().includes('LOGAM MULIA')
  );

  const items: AsumsiItemRow[] = eligible.map((p) => {
    const kadarPersen = parseKadarPurityPercent(p.kadar);
    const estimasiGram24kKotor = (p.beratBersih * kadarPersen) / 100;
    const susutFactor = 1 - safeSusut / 100;
    const estimasiGram24kSetelahSusut = estimasiGram24kKotor * susutFactor;
    const biayaMasak = p.beratBersih * safeBiaya;
    const estimasiNilaiJual = estimasiGram24kSetelahSusut * safeHarga;
    const totalModal = p.nominal + biayaMasak;
    const estimasiLaba = estimasiNilaiJual - totalModal;
    const marginPersen = totalModal > 0 ? (estimasiLaba / totalModal) * 100 : 0;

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
      biayaMasak,
      estimasiNilaiJual,
      estimasiLaba,
      marginPersen,
    };
  });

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
      const totalBeratKotor = rows.reduce((s, r) => s + r.beratKotor, 0);
      const totalBeratBersih = rows.reduce((s, r) => s + r.beratBersih, 0);
      const totalSelisihBatu = rows.reduce((s, r) => s + r.selisihBatu, 0);
      const totalEstimasiGram24k = rows.reduce((s, r) => s + r.estimasiGram24kSetelahSusut, 0);
      const totalModalPembelian = rows.reduce((s, r) => s + r.modalPembelian, 0);
      const totalBiayaMasak = rows.reduce((s, r) => s + r.biayaMasak, 0);
      const totalEstimasiNilaiJual = rows.reduce((s, r) => s + r.estimasiNilaiJual, 0);
      const totalEstimasiLaba = rows.reduce((s, r) => s + r.estimasiLaba, 0);
      const totalModal = totalModalPembelian + totalBiayaMasak;
      const weightedKadar =
        totalBeratBersih > 0
          ? rows.reduce((s, r) => s + r.kadarPersen * r.beratBersih, 0) / totalBeratBersih
          : 0;

      return {
        kodeMasak,
        jumlahItem: rows.length,
        totalBeratKotor,
        totalBeratBersih,
        totalSelisihBatu,
        totalEstimasiGram24k,
        totalModalPembelian,
        totalBiayaMasak,
        totalEstimasiNilaiJual,
        totalEstimasiLaba,
        marginPersen: totalModal > 0 ? (totalEstimasiLaba / totalModal) * 100 : 0,
        rataKadarPersen: weightedKadar,
      };
    });

  const totalModalPembelian = items.reduce((s, r) => s + r.modalPembelian, 0);
  const totalBiayaMasak = items.reduce((s, r) => s + r.biayaMasak, 0);
  const totalEstimasiLaba = items.reduce((s, r) => s + r.estimasiLaba, 0);
  const totalModal = totalModalPembelian + totalBiayaMasak;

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
      totalBiayaMasak,
      totalEstimasiNilaiJual: items.reduce((s, r) => s + r.estimasiNilaiJual, 0),
      totalEstimasiLaba,
      marginPersen: totalModal > 0 ? (totalEstimasiLaba / totalModal) * 100 : 0,
    },
  };
}

export interface StockSummary {
  totalPcs: number;
  tersediaPcs: number;
  terjualPcs: number;
  tersediaGram: number;
  terjualGram: number;
  modalAktif: number;
  modalTerjual: number;
  omzetTerjual: number;
  realisasiLaba: number;
}

export function computeStockSummary(items: StockItem[]): StockSummary {
  const tersedia = items.filter((i) => i.status === 'TERSEDIA');
  const terjual = items.filter((i) => i.status === 'TERJUAL');
  return {
    totalPcs: items.length,
    tersediaPcs: tersedia.length,
    terjualPcs: terjual.length,
    tersediaGram: tersedia.reduce((s, i) => s + i.beratGram, 0),
    terjualGram: terjual.reduce((s, i) => s + i.beratGram, 0),
    modalAktif: tersedia.reduce((s, i) => s + i.nominalBeli, 0),
    modalTerjual: terjual.reduce((s, i) => s + i.nominalBeli, 0),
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
  asumsi: AsumsiResult['totals'];
  catatanMasakCount: number;
  totalCatatanHasil24k: number;
  totalCatatanPenjualan: number;
  totalCatatanLaba: number;
  stockLM: StockSummary;
  stockSilver: StockSummary;
  totalPengeluaranCash: number;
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

  const asumsiRes = computeAsumsiMasak(purchases, asumsiConfig);
  const lmSummary = computeStockSummary(stockLM);
  const silverSummary = computeStockSummary(stockSilver);

  const totalCatatanHasil24k = catatanMasak.reduce((s, c) => s + c.beratHasil24k, 0);
  const totalCatatanPenjualan = catatanMasak.reduce((s, c) => s + c.totalPenjualan, 0);
  const totalCatatanLaba = catatanMasak.reduce((s, c) => s + c.labaBersih, 0);

  const totalPengeluaranCash = pengeluaranCash.reduce((s, e) => s + e.nominal, 0);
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
    asumsi: asumsiRes.totals,
    catatanMasakCount: catatanMasak.length,
    totalCatatanHasil24k,
    totalCatatanPenjualan,
    totalCatatanLaba,
    stockLM: lmSummary,
    stockSilver: silverSummary,
    totalPengeluaranCash,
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
    sourcePurchaseId: purchase.id,
  };
}

export function sumExpenses(entries: ExpenseEntry[]): number {
  return entries.reduce((s, e) => s + e.nominal, 0);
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

const MONTH_NAMES_ID = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

function monthLabelID(monthKey: string): string {
  const [y, m] = monthKey.split('-');
  const idx = Number.parseInt(m || '1', 10) - 1;
  return `${MONTH_NAMES_ID[idx] || m} ${y}`;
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
    const rawStatus = (cols[10] || 'TERSEDIA').toUpperCase();
    const status = rawStatus.includes('TERJUAL') ? 'TERJUAL' : 'TERSEDIA';
    const tanggalJual = ddmmyyyyToISO(cols[11] || '') || undefined;
    const hargaJualPerGram = cols[12] ? parseIndonesianNumber(cols[12]) : undefined;
    const nominalJual =
      cols[13]
        ? parseIndonesianNumber(cols[13])
        : status === 'TERJUAL' && hargaJualPerGram
        ? Math.round(beratGram * hargaJualPerGram)
        : undefined;
    const namaPembeli = cols[14] || undefined;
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
export function parseCSVToExpenses(csvText: string): ExpenseEntry[] {
  const lines = csvText.split(/\r?\n/);
  const result: ExpenseEntry[] = [];

  for (let i = 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    const cols = parseCSVLine(line);
    const tanggal = ddmmyyyyToISO(cols[1] || '');
    const nominal = parseIndonesianNumber(cols[6]);
    if (!tanggal && !cols[4] && nominal <= 0) continue;

    const no = Number.parseInt(cols[0] || '', 10) || result.length + 1;
    result.push({
      id: `imp-ex-${Date.now()}-${no}`,
      no,
      tanggal: tanggal || new Date().toISOString().slice(0, 10),
      kodeNota: cols[2] || '-',
      kategori: cols[3] || 'Operasional',
      keterangan: cols[4] || 'Pengeluaran',
      penerima: cols[5] || '-',
      nominal,
      catatan: cols[7] || '',
    });
  }
  return result;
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
