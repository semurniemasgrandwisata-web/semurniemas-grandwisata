import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialLedgerState, SEED_PURCHASES, SEED_STOCK_LM } from '../data/seedData.ts';
import {
  applyAdminToPurchase,
  applyInlineStockFieldUpdate,
  buildLMStockEntryFromPurchase,
  computeAsumsiMasak,
  computeBekasiSummary,
  computeCashBalanceSummary,
  computeDashboardMetrics,
  computeDateRangePreset,
  computeKasMasukDetails,
  computeMonthlyFinancialReport,
  computeStockSalePreview,
  computeStockSummary,
  extractBankAccountDirectory,
  filterByDateAndQuery,
  generateNotaNumber,
  getCatatanPaymentMethod,
  getExpensePaymentMethod,
  getPurchaseAdminFee,
  getPurchasePaymentMethod,
  getStockPaymentMethod,
  isLMPurchaseCategory,
  normalizeBekasiCategory,
  parseCSVToCatatanMasak,
  parseCSVToExpenses,
  parseCSVToPurchases,
  parseCSVToStockItems,
  parseExpenseSheetRows,
  repairCashExpenseEntries,
  repairShiftedBekasiEntry,
  repairStockItem,
  resolveStockStatusAndBuyer,
  sliceLedgerStateByPeriod,
  sortRowsByDateAsc,
  syncBankAccountAcrossPurchases,
  syncLMPurchasesToStockLM,
} from './calculations.ts';
import {
  buildInheritFromAboveRequests,
  columnIndexToA1,
  groupWritesIntoRanges,
  parseStockRows,
  planNonDestructiveTabPush,
} from '../services/googleSheetsSync.ts';
import {
  ddmmyyyyToISO,
  formatDateID,
  formatShortDateID,
  parseIndonesianNumber,
  parseKadarPurityPercent,
} from './formatters.ts';

test('parseIndonesianNumber handles Rupiah currency, commas, and dots', () => {
  assert.equal(parseIndonesianNumber('Rp3.067.350,00'), 3067350);
  assert.equal(parseIndonesianNumber('1,650 '), 1.65);
  assert.equal(parseIndonesianNumber('Rp0,00'), 0);
  assert.equal(parseIndonesianNumber('-'), 0);
});

test('ddmmyyyyToISO converts valid Indonesian dates', () => {
  assert.equal(ddmmyyyyToISO('03/12/2026'), '2026-12-03');
  assert.equal(ddmmyyyyToISO('24/12/2026'), '2026-12-24');
  assert.equal(ddmmyyyyToISO(''), '');
});

test('parseKadarPurityPercent maps karat and 99,99% bullion accurately', () => {
  assert.equal(parseKadarPurityPercent('99,99(2023-2024)'), 99.99);
  assert.equal(parseKadarPurityPercent('24*'), 100);
  assert.equal(parseKadarPurityPercent('18'), 75);
  assert.equal(Math.round(parseKadarPurityPercent('12')), 50);
});

test('seed data reflects exact totals from uploaded CSV', () => {
  assert.equal(SEED_PURCHASES.length, 35);
  assert.equal(SEED_STOCK_LM.length, 7);

  const state = createInitialLedgerState();
  const metrics = computeDashboardMetrics(state);
  assert.equal(metrics.totalTransaksiEmas, 35);
  assert.equal(metrics.totalNominalBeli, 214214690);
  assert.equal(metrics.totalCashBeli, 492000);
  assert.equal(metrics.totalTransferAdminBeli, 213751690);
  assert.equal(metrics.totalBiayaAdminBank, 29000);
  assert.equal(Number(metrics.totalBeratKotor.toFixed(3)), 141.31);
  assert.equal(Number(metrics.totalBeratBersih.toFixed(3)), 131.42);
  assert.equal(Number(metrics.totalSelisihBatu.toFixed(3)), 9.89);
  assert.equal(metrics.stockLM.tersediaPcs, 7);
  assert.equal(Number(metrics.stockLM.tersediaGram.toFixed(3)), 40);
  assert.equal(metrics.stockLM.modalAktif, 87580000);
  assert.equal(metrics.weightBreakdown.perhiasanCount, 26);
  assert.equal(metrics.weightBreakdown.tembakanCount, 2);
  assert.equal(metrics.weightBreakdown.lmCount, 7);
  assert.equal(Number(metrics.weightBreakdown.perhiasanBersih.toFixed(3)), 91.17);
  assert.equal(Number(metrics.weightBreakdown.tembakanBersih.toFixed(3)), 0.25);
  assert.equal(Number(metrics.weightBreakdown.totalBersihNonLM.toFixed(3)), 91.42);
  assert.equal(Number(metrics.weightBreakdown.lmBersih.toFixed(3)), 40);
  assert.equal(
    Number(
      (
        metrics.weightBreakdown.perhiasanBersih +
        metrics.weightBreakdown.tembakanBersih +
        metrics.weightBreakdown.lmBersih
      ).toFixed(3)
    ),
    Number(metrics.totalBeratBersih.toFixed(3))
  );
  assert.equal(metrics.asumsiTanpaTembakan.totalModalPlusBiayaPlusAdmin, 128363950);
  assert.equal(metrics.asumsi.totalModalPlusBiayaPlusAdmin, 128940190);
});

test('computeAsumsiMasak excludes LOGAM MULIA completely and simulates non-LM items uniformly', () => {
  const result = computeAsumsiMasak(SEED_PURCHASES, {
    hargaEmas24kPerGram: 2200000,
    biayaMasakPerGram: 25000,
    susutMasakPersen: 1.5,
  });

  // 35 total purchases - 7 LOGAM MULIA = 28 non-LM items (26 non-TEMBAKAN + 2 TEMBAKAN)
  assert.equal(result.items.length, 28);
  assert.ok(result.items.every((i) => !i.kategori.toUpperCase().includes('LOGAM MULIA')));
  assert.equal(result.batches.length, 1);
  assert.equal(result.batches[0].kodeMasak, '1');
  assert.ok(result.items.every((i) => i.biayaMasak > 0));
  assert.ok(result.totals.totalEstimasiGram24k > 40);
  assert.ok(result.totals.totalBiayaMasak > 0);
  assert.equal(Number(result.totals.totalBeratBersih.toFixed(3)), 91.42);
  assert.equal(result.totalsTanpaTembakan.jumlahItem, 26);
  assert.equal(result.totalsTembakan.jumlahItem, 2);
  assert.equal(Number(result.totalsTanpaTembakan.totalBeratBersih.toFixed(3)), 91.17);
  assert.equal(Number(result.totalsTembakan.totalBeratBersih.toFixed(3)), 0.25);
  assert.equal(result.totals.totalModalPembelian + result.totals.totalBiayaMasak, 128920190);
  assert.equal(result.totals.totalBiayaAdmin, 20000);
  assert.equal(result.totals.totalModalPlusAdmin, 126654690);
  assert.equal(result.totals.totalModalPlusBiayaPlusAdmin, 128940190);
  assert.equal(result.totalsTanpaTembakan.totalModalPlusBiaya, 128343950);
  assert.equal(result.totalsTanpaTembakan.totalBiayaAdmin, 20000);
  assert.equal(result.totalsTanpaTembakan.totalModalPlusAdmin, 126084700);
  assert.equal(result.totalsTanpaTembakan.totalModalPlusBiayaPlusAdmin, 128363950);
  assert.equal(result.totalsTembakan.totalModalPlusBiaya, 576240);
  assert.equal(result.totalsTembakan.totalBiayaAdmin, 0);
  assert.equal(result.totalsTembakan.totalModalPlusBiayaPlusAdmin, 576240);
  assert.equal(
    Number(result.batches[0].totalBeratBersihTanpaTembakan.toFixed(3)),
    91.17
  );
  assert.equal(
    result.batches[0].totalModalPembelianTanpaTembakan +
      result.batches[0].totalBiayaMasakTanpaTembakan,
    128343950
  );
  assert.equal(result.batches[0].totalModalPlusBiayaPlusAdminTanpaTembakan, 128363950);
});

test('computeStockSalePreview and computeStockSummary calculate profit & margin accurately', () => {
  const preview = computeStockSalePreview({ beratGram: 10, nominalBeli: 22300000 }, 2350000);
  assert.equal(preview.nominalJual, 23500000);
  assert.equal(preview.laba, 1200000);
  assert.ok(preview.marginPersen > 5.3 && preview.marginPersen < 5.4);

  const summary = computeStockSummary([
    { ...SEED_STOCK_LM[0] },
    {
      ...SEED_STOCK_LM[1],
      status: 'TERJUAL',
      hargaJualPerGram: 2300000,
      nominalJual: 11500000,
      namaPembeli: 'Budi Santoso',
      laba: 11500000 - SEED_STOCK_LM[1].nominalBeli,
    },
  ]);
  assert.equal(summary.tersediaPcs, 1);
  assert.equal(summary.terjualPcs, 1);
  assert.equal(summary.totalGram, summary.tersediaGram + summary.terjualGram);
  assert.equal(summary.totalModalPembelian, summary.modalAktif + summary.modalTerjual);
  assert.equal(summary.totalModalPembelian, SEED_STOCK_LM[0].nominalBeli + SEED_STOCK_LM[1].nominalBeli);
  assert.equal(summary.omzetTerjual, 11500000);
  assert.equal(summary.realisasiLaba, 300000);
});

test('filterByDateAndQuery filters accurately across date ranges and keywords', () => {
  const filtered = filterByDateAndQuery(
    SEED_PURCHASES,
    { tanggalMulai: '2026-12-15', tanggalAkhir: '2026-12-20', query: 'LOGAM MULIA' },
    (p) => p.tanggal,
    (p) => `${p.kode} ${p.kategori} ${p.namaRekening}`
  );
  assert.equal(filtered.length, 4);
  assert.ok(filtered.every((p) => p.kategori === 'LOGAM MULIA'));
});

test('parseCSVToPurchases skips blank pre-numbered rows and fixes unclosed paren', () => {
  const sample = [
    'NO,TANGGAL,KODE,KADAR,BERAT KOTOR,BERAT BERSIH,SELISIH BATU,KATEGORI,NOMINAL,NOMINAL PEMBAYAYAN CASH,NOMINAL PEMBAYAYARAN TRANSFER +ADMIN,NOMINAL JUAL +O:P,KODE MASAK,BANK,NAMA REKENING,NOMOR REKENING,REKENING PENGIRIM',
    '1,18/12/2026,XIII-12-2026,"99,99(2023-2024","1,000 ","1,000","0,000",LOGAM MULIA,"Rp2.180.000,00","Rp0,00","Rp2.180.000,00","Rp0,00",1,BCA,FAKHRI,8421845484,',
    '2,,,,,,"0,000",,,,,,,,,,',
  ].join('\n');
  const parsed = parseCSVToPurchases(sample);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].kadar, '99,99(2023-2024)');
  assert.equal(parsed[0].nominal, 2180000);
});

test('generateNotaNumber increments sequentially per date and kind', () => {
  const first = generateNotaNumber('LM', '2026-12-26', []);
  assert.equal(first, 'NOTA-LM-20261226-001');
  const second = generateNotaNumber('LM', '2026-12-26', [
    { ...SEED_STOCK_LM[0], nomorNotaJual: 'NOTA-LM-20261226-001' },
  ]);
  assert.equal(second, 'NOTA-LM-20261226-002');
  const silver = generateNotaNumber('SILVER', '2026-12-26', []);
  assert.equal(silver, 'NOTA-SK-20261226-001');
});

test('sliceLedgerStateByPeriod slices purchases accurately for quick Dashboard filters', () => {
  const state = createInitialLedgerState();
  const sliced = sliceLedgerStateByPeriod(state, '2026-12-20', '2026-12-26');
  assert.ok(sliced.purchases.length > 0 && sliced.purchases.length < 35);
  assert.ok(sliced.purchases.every((p) => p.tanggal >= '2026-12-20' && p.tanggal <= '2026-12-26'));
});

test('computeMonthlyFinancialReport calculates P&L and cashflow accurately', () => {
  const state = createInitialLedgerState();
  state.stockLM[0] = {
    ...state.stockLM[0],
    status: 'TERJUAL',
    tanggalJual: '2026-12-26',
    hargaJualPerGram: 2350000,
    nominalJual: 23500000,
    namaPembeli: 'Budi Santoso',
    metodeBayarJual: 'Transfer BCA',
    nomorNotaJual: 'NOTA-LM-20261226-001',
    laba: 1200000,
  };
  state.pengeluaranCash.push({
    id: 'ex-1',
    no: 1,
    tanggal: '2026-12-26',
    kodeNota: 'OPS-1',
    kategori: 'Operasional',
    keterangan: 'Plastik nota',
    penerima: 'Toko ATK',
    nominal: 100000,
    catatan: '',
  });

  const report = computeMonthlyFinancialReport(state);
  assert.equal(report.rows.length, 1);
  assert.equal(report.totals.penjualanLM, 23500000);
  assert.equal(report.totals.hppLM, 22300000);
  assert.equal(report.totals.labaKotor, 1200000);
  assert.equal(report.totals.pengeluaranCash, 100000);
  assert.equal(report.totals.biayaAdminBank, 29000);
  assert.equal(report.totals.labaBersih, 1200000 - 100000 - 29000);
});

test('CSV parsers for Catatan Masak, Stock Silver, and Expenses parse Indonesian formats', () => {
  const cm = parseCSVToCatatanMasak(
    'NO,TANGGAL,KODE MASAK,BERAT MASUK,HASIL 24K,SUSUT G,SUSUT %,MODAL EMAS,BIAYA MASAK,HARGA JUAL/G,TOTAL PENJUALAN,LABA BERSIH,PEMBELI,KETERANGAN\n' +
    '1,20/12/2026,1,"10,000","8,500","1,500",15,"Rp15.000.000","Rp250.000","Rp2.200.000","","","PT Lebur","Batch 1"'
  );
  assert.equal(cm.length, 1);
  assert.equal(cm[0].totalPenjualan, 18700000);
  assert.equal(cm[0].labaBersih, 3450000);

  const sk = parseCSVToStockItems(
    'NO,TANGGAL BELI,KODE,BRAND,TAHUN/SERI,BERAT,KADAR,HARGA BELI/G,NOMINAL BELI,SUPPLIER,STATUS,TGL JUAL,HARGA JUAL/G,NOMINAL JUAL,PEMBELI,LABA,METODE BAYAR,NO NOTA\n' +
    '1,21/12/2026,SK-01,Silver King,2026,"100,000","99,9%","Rp22.000","Rp2.200.000",Supplier A,TERJUAL,26/12/2026,"Rp25.000","Rp2.500.000",Ani,"Rp300.000",Transfer BCA,NOTA-SK-20261226-001',
    'SILVER'
  );
  assert.equal(sk.length, 1);
  assert.equal(sk[0].status, 'TERJUAL');
  assert.equal(sk[0].metodeBayarJual, 'Transfer BCA');
  assert.equal(sk[0].laba, 300000);

  const ex = parseCSVToExpenses(
    'NO,TANGGAL,KODE NOTA,KATEGORI,KETERANGAN,PENERIMA,NOMINAL,CATATAN\n' +
    '1,22/12/2026,CASH-01,Konsumsi,Air galon,Warung,"Rp45.000",Rutin'
  );
  assert.equal(ex.length, 1);
  assert.equal(ex[0].nominal, 45000);
});

test('extractBankAccountDirectory and syncBankAccountAcrossPurchases synchronize matching accounts', () => {
  const dir = extractBankAccountDirectory(SEED_PURCHASES);
  assert.ok(dir.length > 0);
  const fakhri = dir.find((d) => d.namaRekening.toUpperCase().includes('FAKHRI'));
  assert.ok(fakhri);

  const sample = [
    { ...SEED_PURCHASES[0], namaRekening: 'BUDI SANTOSO', nomorRekening: '123456', bank: 'BCA' },
    { ...SEED_PURCHASES[1], namaRekening: 'BUDI SANTOSO', nomorRekening: '123456', bank: 'BCA' },
    { ...SEED_PURCHASES[2], namaRekening: 'LAINNYA', nomorRekening: '999999', bank: 'BRI' },
  ];
  const synced = syncBankAccountAcrossPurchases(
    sample,
    { namaRekening: 'BUDI SANTOSO', nomorRekening: '123456' },
    { namaRekening: 'BUDI SANTOSO H.', nomorRekening: '123456789', bank: 'MANDIRI' }
  );
  assert.equal(synced.affectedCount, 2);
  assert.equal(synced.updated[0].namaRekening, 'BUDI SANTOSO H.');
  assert.equal(synced.updated[0].nomorRekening, '123456789');
  assert.equal(synced.updated[0].bank, 'MANDIRI');
  assert.equal(synced.updated[1].namaRekening, 'BUDI SANTOSO H.');
  assert.equal(synced.updated[2].namaRekening, 'LAINNYA');
});

test('Cash Tambah Saldo increases sisaSaldoCash without inflating expense totals', () => {
  const state = createInitialLedgerState();
  state.pengeluaranCash = [
    {
      id: 'cs-1',
      no: 1,
      tanggal: '2026-12-26',
      kodeNota: 'SLD-01',
      kategori: 'SALDO',
      tipe: 'TAMBAH_SALDO',
      keterangan: 'Modal awal kas',
      penerima: 'Kas Toko',
      nominal: 5000000,
      catatan: '',
    },
    {
      id: 'cs-2',
      no: 2,
      tanggal: '2026-12-26',
      kodeNota: 'CSH-01',
      kategori: '-',
      tipe: 'KELUAR',
      keterangan: 'Beli air galon',
      penerima: 'Warung',
      nominal: 350000,
      catatan: '',
    },
  ];
  state.pengeluaranBekasi = [
    {
      id: 'bk-1',
      no: 1,
      tanggal: '2026-12-26',
      kodeNota: 'BKS-01',
      kategori: 'CASH',
      keterangan: 'Parkir kurir',
      penerima: 'Kurir',
      nominal: 50000,
      catatan: '',
    },
    {
      id: 'bk-2',
      no: 2,
      tanggal: '2026-12-26',
      kodeNota: 'BKS-02',
      kategori: 'TRANSFER',
      keterangan: 'Listrik toko',
      penerima: 'PLN',
      nominal: 200000,
      catatan: '',
    },
  ];

  const cashSum = computeCashBalanceSummary(state.pengeluaranCash);
  assert.equal(cashSum.totalTambahSaldo, 5000000);
  assert.equal(cashSum.totalPengeluaran, 350000);
  assert.equal(cashSum.sisaSaldo, 4650000);

  const metrics = computeDashboardMetrics(state);
  assert.equal(metrics.totalPengeluaranCash, 350000);
  assert.equal(metrics.totalTambahSaldoCash, 5000000);
  assert.equal(metrics.sisaSaldoCash, 4650000);
  assert.equal(metrics.totalPengeluaranBekasi, 250000);
  assert.equal(metrics.totalPengeluaranOperasional, 600000);

  const report = computeMonthlyFinancialReport(state);
  assert.equal(report.totals.pengeluaranCash, 350000);
  assert.equal(report.totals.pengeluaranBekasi, 250000);

  const bekasiSum = computeBekasiSummary(state.pengeluaranBekasi);
  assert.equal(bekasiSum.totalCash, 50000);
  assert.equal(bekasiSum.totalTransfer, 200000);
  assert.equal(bekasiSum.totalPengeluaran, 250000);
  assert.equal(normalizeBekasiCategory('tranfer'), 'TRANSFER');
  assert.equal(normalizeBekasiCategory('Transfer BCA'), 'TRANSFER');
  assert.equal(normalizeBekasiCategory('Operasional'), 'CASH');

  const parsedCash = parseCSVToExpenses(
    'NO,TANGGAL,KODE NOTA,TIPE,KETERANGAN,PENERIMA,NOMINAL,CATATAN\n' +
    '1,26/12/2026,SLD-01,TAMBAH SALDO,Top up kas,Owner,"Rp2.000.000",\n' +
    '2,26/12/2026,CSH-01,KELUAR,Kertas nota,Toko,"Rp50.000",',
    'CASH'
  );
  assert.equal(parsedCash.length, 2);
  assert.equal(parsedCash[0].tipe, 'TAMBAH_SALDO');
  assert.equal(parsedCash[1].tipe, 'KELUAR');

  const parsedBekasi = parseCSVToExpenses(
    'NO,TANGGAL,KODE NOTA,KATEGORI,KETERANGAN,PENERIMA,NOMINAL,CATATAN\n' +
    '1,26/12/2026,BKS-01,TRANSFER,Internet,Biznet,"Rp300.000",\n' +
    '2,26/12/2026,BKS-02,CASH,Konsumsi,Warung,"Rp40.000",',
    'BEKASI'
  );
  assert.equal(parsedBekasi[0].kategori, 'TRANSFER');
  assert.equal(parsedBekasi[1].kategori, 'CASH');

  // Header-shifted Bekasi CSV (extra column before KATEGORI)
  const parsedBekasiShiftedHeader = parseCSVToExpenses(
    'NO,TANGGAL,KODE NOTA,CABANG,KATEGORI,KETERANGAN,PENERIMA,NOMINAL,CATATAN\n' +
    '1,26/12/2026,BKS-10,Bekasi,TRANSFER,Bayar listrik toko,PLN,"Rp450.000",ok\n' +
    '2,26/12/2026,BKS-11,Bekasi,CASH,Beli galon,Warung,"Rp25.000",',
    'BEKASI'
  );
  assert.equal(parsedBekasiShiftedHeader[0].kategori, 'TRANSFER');
  assert.equal(parsedBekasiShiftedHeader[0].keterangan, 'Bayar listrik toko');
  assert.equal(parsedBekasiShiftedHeader[0].penerima, 'PLN');
  assert.equal(parsedBekasiShiftedHeader[0].nominal, 450000);
  assert.equal(parsedBekasiShiftedHeader[1].kategori, 'CASH');
  assert.equal(parsedBekasiShiftedHeader[1].keterangan, 'Beli galon');
  assert.equal(parsedBekasiShiftedHeader[1].penerima, 'Warung');

  // Already-saved shifted Bekasi row (Kategori in Keterangan, Keterangan in Penerima)
  const repaired = repairShiftedBekasiEntry({
    id: 'b-shift-1',
    no: 1,
    tanggal: '2026-12-26',
    kodeNota: 'BKS-12',
    kategori: 'CASH',
    keterangan: 'TRANSFER',
    penerima: 'Ongkir kurir Bekasi',
    nominal: 35000,
    catatan: '',
  });
  assert.equal(repaired.kategori, 'TRANSFER');
  assert.equal(repaired.keterangan, 'Ongkir kurir Bekasi');
  assert.equal(repaired.penerima, '-');

  // Normal Bekasi row remains intact
  const untouched = repairShiftedBekasiEntry({
    id: 'b-ok-1',
    no: 2,
    tanggal: '2026-12-26',
    kodeNota: 'BKS-13',
    kategori: 'TRANSFER',
    keterangan: 'Listrik ruko',
    penerima: 'PLN',
    nominal: 200000,
    catatan: '',
  });
  assert.equal(untouched.kategori, 'TRANSFER');
  assert.equal(untouched.keterangan, 'Listrik ruko');
  assert.equal(untouched.penerima, 'PLN');
});

test('parseExpenseSheetRows handles banner headers, summary rows, KEPERLUAN header, 2-col Cash, and Indonesian dates', () => {
  // Bekasi sheet with title banner, blank line, KEPERLUAN column (contains "RP"), shifted extra col, and TOTAL footer
  const bekasiRows = [
    ['LAPORAN PENGELUARAN BEKASI DESEMBER 2026'],
    [],
    ['NO', 'TANGGAL', 'KODE NOTA', 'CABANG', 'METODE BAYAR', 'KEPERLUAN', 'PENERIMA', 'NOMINAL', 'CATATAN'],
    ['1', '26 Des 2026', 'BKS-01', 'Bekasi', 'TRANSFER', 'Listrik toko', 'PLN', 'Rp450.000', 'Bulanan'],
    ['2', '', 'BKS-02', 'Bekasi', 'CASH', 'Air galon', 'Warung', '25.000', ''],
    ['', '', '', '', '', 'TOTAL', '', 'Rp475.000', ''],
    ['3', '27.12.2026 10:15:00', 'BKS-03', 'Bekasi', 'TF', 'Kurir paket', 'JNE', '-Rp30.000', ''],
  ];
  const bekasi = parseExpenseSheetRows(bekasiRows, 'BEKASI', 'gs-bekasi');
  assert.equal(bekasi.length, 3);
  assert.equal(bekasi[0].tanggal, '2026-12-26');
  assert.equal(bekasi[0].kategori, 'TRANSFER');
  assert.equal(bekasi[0].keterangan, 'Listrik toko');
  assert.equal(bekasi[0].penerima, 'PLN');
  assert.equal(bekasi[0].nominal, 450000);
  // Blank grouped date inherits previous valid date
  assert.equal(bekasi[1].tanggal, '2026-12-26');
  assert.equal(bekasi[1].kategori, 'CASH');
  assert.equal(bekasi[1].nominal, 25000);
  // Negative formatted amount becomes positive for Firestore non-neg rule; dot date w/ time parsed cleanly
  assert.equal(bekasi[2].tanggal, '2026-12-27');
  assert.equal(bekasi[2].kategori, 'TRANSFER');
  assert.equal(bekasi[2].nominal, 30000);

  // Cash sheet with 2-column Masuk / Keluar and banner + Saldo Akhir footer
  const cashRows = [
    ['SEMURNI GRAND WISATA - KAS HARIAN'],
    ['NO', 'TANGGAL', 'KODE NOTA', 'KETERANGAN', 'PENERIMA', 'MASUK', 'KELUAR', 'CATATAN'],
    ['1', '26 Desember 2026', 'SLD-01', 'Setor modal awal', 'Owner', 'Rp5.000.000', '', ''],
    ['2', '27/12/26', 'CSH-01', 'Beli plastik klip', 'Toko A', '', 'Rp75.000', ''],
    ['', '', '', 'SISA SALDO', '', '', 'Rp4.925.000', ''],
  ];
  const cash = parseExpenseSheetRows(cashRows, 'CASH', 'gs-cash');
  assert.equal(cash.length, 2);
  assert.equal(cash[0].tipe, 'TAMBAH_SALDO');
  assert.equal(cash[0].tanggal, '2026-12-26');
  assert.equal(cash[0].nominal, 5000000);
  assert.equal(cash[1].tipe, 'KELUAR');
  assert.equal(cash[1].tanggal, '2026-12-27');
  assert.equal(cash[1].nominal, 75000);
});

test('Cash Tarik Tunai is parsed as TAMBAH_SALDO and inverted Cash polarity is repaired automatically', () => {
  // Single-column sheet where TIPE is neutral/expense and KETERANGAN has TARIK TUNAI / POTONG SALDO / BIAYA TARIK TUNAI
  const singleRows = [
    ['NO', 'TANGGAL', 'KODE NOTA', 'TIPE', 'KETERANGAN', 'PENERIMA', 'NOMINAL', 'CATATAN'],
    ['1', '26/12/2026', 'CSH-01', 'KELUAR', 'TARIK TUNAI BCA', 'Kas Toko', 'Rp5.000.000', ''],
    ['2', '26/12/2026', 'CSH-02', 'KELUAR', 'Biaya tarik tunai ATM', 'Bank', 'Rp6.500', ''],
    ['3', '26/12/2026', 'CSH-03', 'POTONG SALDO', 'Beli galon & kopi', 'Warung', 'Rp45.000', ''],
  ];
  const singleParsed = parseExpenseSheetRows(singleRows, 'CASH', 'gs-cash');
  assert.equal(singleParsed[0].tipe, 'TAMBAH_SALDO');
  assert.equal(singleParsed[0].kategori, 'SALDO');
  assert.equal(singleParsed[1].tipe, 'KELUAR');
  assert.equal(singleParsed[2].tipe, 'KELUAR');

  // 2-column sheet where DEBIT was used for expenses and KREDIT for TARIK TUNAI (inverted polarity)
  const invertedTwoCol = [
    ['NO', 'TANGGAL', 'KODE NOTA', 'KETERANGAN', 'PENERIMA', 'DEBIT', 'KREDIT', 'CATATAN'],
    ['1', '26/12/2026', 'SLD-01', 'Tarik Tunai', 'Kasir', '', 'Rp3.000.000', ''],
    ['2', '26/12/2026', 'CSH-01', 'Makan siang karyawan', 'Warung', 'Rp120.000', '', ''],
    ['3', '27/12/2026', 'CSH-02', 'Beli plastik klip', 'Toko A', 'Rp80.000', '', ''],
  ];
  const twoColParsed = parseExpenseSheetRows(invertedTwoCol, 'CASH', 'gs-cash');
  assert.equal(twoColParsed[0].tipe, 'TAMBAH_SALDO');
  assert.equal(twoColParsed[0].nominal, 3000000);
  assert.equal(twoColParsed[1].tipe, 'KELUAR');
  assert.equal(twoColParsed[1].nominal, 120000);
  assert.equal(twoColParsed[2].tipe, 'KELUAR');
  assert.equal(twoColParsed[2].nominal, 80000);

  // Repair already-saved inverted entries while preserving genuine "Modal awal" TAMBAH_SALDO
  const repaired = repairCashExpenseEntries([
    {
      id: 'c1',
      no: 1,
      tanggal: '2026-12-26',
      kodeNota: 'SLD-01',
      kategori: '-',
      tipe: 'KELUAR',
      keterangan: 'Tarik tunai Mandiri',
      penerima: 'Kas Toko',
      nominal: 2000000,
      catatan: '',
    },
    {
      id: 'c2',
      no: 2,
      tanggal: '2026-12-26',
      kodeNota: 'CSH-01',
      kategori: 'SALDO',
      tipe: 'TAMBAH_SALDO',
      keterangan: 'Beli lakban & plastik',
      penerima: 'Toko B',
      nominal: 50000,
      catatan: '',
    },
    {
      id: 'c3',
      no: 3,
      tanggal: '2026-12-26',
      kodeNota: 'SLD-02',
      kategori: 'SALDO',
      tipe: 'TAMBAH_SALDO',
      keterangan: 'Modal awal kas toko',
      penerima: 'Owner',
      nominal: 1000000,
      catatan: '',
    },
  ]);
  assert.equal(repaired[0].tipe, 'TAMBAH_SALDO');
  assert.equal(repaired[0].kategori, 'SALDO');
  assert.equal(repaired[1].tipe, 'KELUAR');
  assert.equal(repaired[1].kategori, '-');
  assert.equal(repaired[2].tipe, 'TAMBAH_SALDO');
  assert.equal(repaired[2].kategori, 'SALDO');
});

test('Cash parser skips blank/dated/zero template rows and sorts ascending from NO 1', () => {
  const rows = [
    ['NO', 'TANGGAL', 'KODE NOTA', 'TIPE', 'KETERANGAN', 'PENERIMA', 'NOMINAL', 'CATATAN'],
    ['3', '28/12/2026', 'CSH-03', 'KELUAR', 'Parkir kurir', 'Tukang parkir', 'Rp10.000', ''],
    ['4', '28/12/2026', '', '', '', '', 'Rp0', ''],
    ['5', '28/12/2026', '-', '', '-', '-', 'Rp50.000', ''],
    ['1', '26/12/2026', 'SLD-01', '', 'Tarik Tunai BCA', 'Kas Toko', 'Rp2.000.000', ''],
    ['6', '29/12/2026', '', '', '', '', '', ''],
    ['2', '27/12/2026', 'CSH-02', 'KELUAR', 'Beli galon', 'Warung', 'Rp25.000', ''],
  ];
  const parsed = parseExpenseSheetRows(rows, 'CASH', 'gs-cash');
  assert.equal(parsed.length, 3);
  assert.deepEqual(
    parsed.map((e) => e.no),
    [1, 2, 3]
  );
  assert.equal(parsed[0].tipe, 'TAMBAH_SALDO');
  assert.equal(parsed[1].tipe, 'KELUAR');
  assert.equal(parsed[2].tipe, 'KELUAR');
});

test('resolveStockStatusAndBuyer handles TERJUAL KE TOTON, buyer in STATUS, SOLD, and stale TERSEDIA', () => {
  assert.deepEqual(
    resolveStockStatusAndBuyer({ rawStatus: 'TERJUAL KE TOTON', rawBuyer: '' }),
    { status: 'TERJUAL', namaPembeli: 'TOTON' }
  );
  assert.deepEqual(
    resolveStockStatusAndBuyer({ rawStatus: 'TERSEDIA', rawBuyer: 'SAID' }),
    { status: 'TERJUAL', namaPembeli: 'SAID' }
  );
  assert.deepEqual(
    resolveStockStatusAndBuyer({ rawStatus: 'TOTON', rawBuyer: '' }),
    { status: 'TERJUAL', namaPembeli: 'TOTON' }
  );
  assert.deepEqual(
    resolveStockStatusAndBuyer({ rawStatus: 'SOLD TO SAID', rawBuyer: '' }),
    { status: 'TERJUAL', namaPembeli: 'SAID' }
  );
  assert.deepEqual(
    resolveStockStatusAndBuyer({ rawStatus: 'TERSEDIA', rawBuyer: '-', nominalJual: 0 }),
    { status: 'TERSEDIA', namaPembeli: undefined }
  );
});

test('Bekasi parser syncs KETERANGAN, BANYAKNYA, HARGA SATUAN without colliding with NOMINAL', () => {
  const rows = [
    ['LAPORAN PENGELUARAN BEKASI'],
    ['NO', 'TANGGAL', 'KODE NOTA', 'KATEGORI', 'KETERANGAN', 'BANYAKNYA', 'HARGA SATUAN', 'TOTAL', 'CATATAN'],
    ['1', '26/12/2026', 'BKS-01', 'CASH', 'Air galon', '2 galon', 'Rp20.000', 'Rp40.000', 'Rutin'],
    ['2', '27/12/2026', 'BKS-02', 'TRANSFER', 'Kertas nota', '3 pack', 'Rp15.000', '', ''],
  ];
  const parsed = parseExpenseSheetRows(rows, 'BEKASI', 'gs-bekasi');
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].keterangan, 'Air galon');
  assert.equal(parsed[0].banyaknya, '2 galon');
  assert.equal(parsed[0].hargaSatuan, 20000);
  assert.equal(parsed[0].nominal, 40000);
  assert.equal(parsed[1].keterangan, 'Kertas nota');
  assert.equal(parsed[1].banyaknya, '3 pack');
  assert.equal(parsed[1].hargaSatuan, 15000);
  // Auto-calculated nominal when TOTAL is blank: 3 * 15000 = 45000
  assert.equal(parsed[1].nominal, 45000);
});

test('Stock LM syncs JUAL / GRAM, flexible STATUS, buyer prefix stripping, and missing pair derivation', () => {
  const rows = [
    ['STOK LOGAM MULIA'],
    [
      'NO',
      'TGL BELI',
      'KODE',
      'BRAND',
      'BERAT (G)',
      'BELI / GRAM',
      'NOMINAL BELI',
      'STATUS',
      'JUAL / GRAM',
      'TOTAL JUAL',
      'KETERANGAN',
    ],
    [
      '1',
      '20/12/2026',
      'LM-01',
      'Antam LM',
      '5',
      'Rp2.200.000',
      'Rp11.000.000',
      'TERJUAL KE TOTON',
      'Rp2.350.000',
      '',
      '',
    ],
    [
      '2',
      '21/12/2026',
      'LM-02',
      'Antam LM',
      '10',
      'Rp2.200.000',
      'Rp22.000.000',
      'BELUM TERJUAL',
      '',
      'Rp23.800.000',
      'TERJUAL KE SAID',
    ],
    [
      '3',
      '22/12/2026',
      'LM-03',
      'Antam LM',
      '2',
      'Rp2.200.000',
      'Rp4.400.000',
      'ETALASE',
      'Rp0',
      'Rp0',
      'STOK TOKO',
    ],
  ];
  const parsed = parseStockRows(rows, 'LM');
  assert.ok(parsed.detectedColumns.includes('JUAL/G'));
  assert.equal(parsed.items.length, 3);

  assert.equal(parsed.items[0].status, 'TERJUAL');
  assert.equal(parsed.items[0].namaPembeli, 'TOTON');
  assert.equal(parsed.items[0].hargaJualPerGram, 2350000);
  assert.equal(parsed.items[0].nominalJual, 11750000);
  assert.equal(parsed.items[0].laba, 750000);

  assert.equal(parsed.items[1].status, 'TERJUAL');
  assert.equal(parsed.items[1].namaPembeli, 'SAID');
  assert.equal(parsed.items[1].nominalJual, 23800000);
  assert.equal(parsed.items[1].hargaJualPerGram, 2380000);
  assert.equal(parsed.items[1].laba, 1800000);

  assert.equal(parsed.items[2].status, 'TERSEDIA');
  assert.equal(parsed.items[2].namaPembeli, undefined);
  assert.equal(parsed.items[2].hargaJualPerGram, undefined);
  assert.equal(parsed.items[2].nominalJual, undefined);

  // Repair already-saved item missing hargaJualPerGram & showing stale TERSEDIA
  const repaired = repairStockItem({
    ...SEED_STOCK_LM[0],
    beratGram: 10,
    nominalBeli: 22300000,
    status: 'TERSEDIA',
    nominalJual: 24000000,
    hargaJualPerGram: undefined,
    namaPembeli: 'TOTON',
  });
  assert.equal(repaired.status, 'TERJUAL');
  assert.equal(repaired.hargaJualPerGram, 2400000);
  assert.equal(repaired.laba, 1700000);
});

test('computeKasMasukDetails breaks down all 4 inflow sources and reconciles to totalPendapatan', () => {
  const base = createInitialLedgerState();
  const state = {
    ...base,
    stockLM: [
      {
        ...SEED_STOCK_LM[0],
        id: 'lm-sold-1',
        kode: 'LM-10',
        brand: 'Antam LM',
        beratGram: 5,
        status: 'TERJUAL' as const,
        tanggalJual: '2026-12-26',
        nominalJual: 12000000,
        namaPembeli: 'TOTON',
      },
      {
        ...SEED_STOCK_LM[0],
        id: 'lm-avail-1',
        status: 'TERSEDIA' as const,
        nominalJual: undefined,
      },
    ],
    stockSilver: [
      {
        ...SEED_STOCK_LM[0],
        id: 'sv-sold-1',
        kode: 'SV-01',
        brand: 'Silver King',
        beratGram: 100,
        status: 'TERJUAL' as const,
        tanggalJual: '2026-12-27',
        nominalJual: 2500000,
        namaPembeli: 'SAID',
      },
    ],
    catatanMasak: [
      {
        id: 'cm-1',
        no: 1,
        tanggal: '2026-12-25',
        kodeMasak: '1',
        beratMasuk: 10,
        beratHasil24k: 8.5,
        susutGram: 1.5,
        susutPersen: 15,
        modalEmas: 15000000,
        biayaMasak: 250000,
        hargaJualPerGram: 2100000,
        totalPenjualan: 17850000,
        labaBersih: 2600000,
        pembeli: 'Budi',
        keterangan: 'Batch 1',
      },
    ],
    purchases: [
      {
        ...SEED_PURCHASES[0],
        id: 'p-op-1',
        tanggal: '2026-12-24',
        kode: 'GP-01',
        nominalJualOP: 3500000,
        namaRekening: 'Sari',
      },
    ],
  };

  const report = computeMonthlyFinancialReport(state);
  const details = computeKasMasukDetails(state);

  assert.equal(details.totalCount, 4);
  assert.equal(details.totalNominal, report.totals.totalPendapatan);
  assert.equal(details.totalNominal, 12000000 + 2500000 + 17850000 + 3500000);
  // Sorted newest first
  assert.equal(details.items[0].source, 'SILVER');
  assert.equal(details.items[0].pihak, 'SAID');
  assert.equal(details.items[1].source, 'LM');
  assert.equal(details.items[1].pihak, 'TOTON');
  assert.equal(details.items[2].source, 'MASAK');
  assert.equal(details.items[3].source, 'OP');

  const byKey = Object.fromEntries(details.bySource.map((s) => [s.key, s]));
  assert.equal(byKey.LM.total, 12000000);
  assert.equal(byKey.SILVER.total, 2500000);
  assert.equal(byKey.MASAK.total, 17850000);
  assert.equal(byKey.OP.total, 3500000);
});

test('sortRowsByDateAsc orders scrambled dates chronologically ascending and renumbers NO 1..N', () => {
  const rows = [
    { no: 1, tanggal: '2026-12-28', label: 'c' },
    { no: 2, tanggal: '', label: 'empty' },
    { no: 5, tanggal: '2026-12-03', label: 'a2' },
    { no: 3, tanggal: '2026-12-03', label: 'a1' },
    { no: 4, tanggal: '2026-12-15', label: 'b' },
  ];
  const sorted = sortRowsByDateAsc(rows, (r) => r.tanggal);
  assert.deepEqual(
    sorted.map((r) => [r.no, r.tanggal, r.label]),
    [
      [1, '2026-12-03', 'a1'],
      [2, '2026-12-03', 'a2'],
      [3, '2026-12-15', 'b'],
      [4, '2026-12-28', 'c'],
      [5, '', 'empty'],
    ]
  );
});

test('isLMPurchaseCategory and syncLMPurchasesToStockLM auto-sync LM rows without duplicating or deleting TERJUAL history', () => {
  assert.equal(isLMPurchaseCategory('LOGAM MULIA'), true);
  assert.equal(isLMPurchaseCategory('logam mulia antam'), true);
  assert.equal(isLMPurchaseCategory('LM'), true);
  assert.equal(isLMPurchaseCategory(' lm '), true);
  assert.equal(isLMPurchaseCategory('PERHIASAN'), false);
  assert.equal(isLMPurchaseCategory('TEMBAKAN'), false);

  const lmPurchase = {
    ...SEED_PURCHASES[0],
    id: 'p-lm-new-1',
    tanggal: '2026-12-29',
    kode: 'LM-AUTO-1',
    kadar: '99,99(2025)',
    beratKotor: 5,
    beratBersih: 5,
    selisihBatu: 0,
    kategori: 'LM',
    nominal: 11250000,
    namaRekening: 'BUDI',
  };
  const perhiasanPurchase = {
    ...SEED_PURCHASES[0],
    id: 'p-perhiasan-1',
    tanggal: '2026-12-29',
    kode: 'PR-1',
    kadar: '16',
    beratKotor: 2,
    beratBersih: 2,
    selisihBatu: 0,
    kategori: 'PERHIASAN',
    nominal: 2800000,
  };

  // Asumsi Masak must exclude both "LOGAM MULIA" and "LM"
  const asumsi = computeAsumsiMasak([lmPurchase, perhiasanPurchase], {
    hargaEmas24kPerGram: 2200000,
    biayaMasakPerGram: 25000,
    susutMasakPersen: 1.5,
  });
  assert.equal(asumsi.items.length, 1);
  assert.equal(asumsi.items[0].purchaseId, 'p-perhiasan-1');

  // Auto-add missing LM purchase into Stock LM
  const firstSync = syncLMPurchasesToStockLM([lmPurchase, perhiasanPurchase], []);
  assert.equal(firstSync.added.length, 1);
  assert.equal(firstSync.stockLM.length, 1);
  assert.equal(firstSync.stockLM[0].sourcePurchaseId, 'p-lm-new-1');
  assert.equal(firstSync.stockLM[0].kode, 'LM-AUTO-1');
  assert.equal(firstSync.stockLM[0].tahunSeri, '2025');
  assert.equal(firstSync.stockLM[0].beratGram, 5);
  assert.equal(firstSync.stockLM[0].nominalBeli, 11250000);
  assert.equal(firstSync.stockLM[0].supplier, 'BUDI');
  assert.equal(firstSync.stockLM[0].status, 'TERSEDIA');

  // Deduplication against matching unlinked imported Stock LM row
  const unlinkedMatching = {
    ...SEED_STOCK_LM[0],
    id: 'unlinked-lm-1',
    sourcePurchaseId: undefined,
    tanggalBeli: '2026-12-29',
    kode: 'LM-AUTO-1',
    beratGram: 5,
    nominalBeli: 11250000,
    status: 'TERSEDIA' as const,
  };
  const dedupSync = syncLMPurchasesToStockLM([lmPurchase], [unlinkedMatching]);
  assert.equal(dedupSync.added.length, 0);
  assert.equal(dedupSync.stockLM.length, 1);

  // Edit purchase updates linked TERSEDIA item while keeping custom brand
  const withCustomBrand = firstSync.stockLM.map((s) => ({ ...s, brand: 'UBS Gold' }));
  const editedPurchase = { ...lmPurchase, nominal: 11500000, beratBersih: 5 };
  const editSync = syncLMPurchasesToStockLM([editedPurchase], withCustomBrand, {
    pruneRemovedLinks: true,
  });
  assert.equal(editSync.updated.length, 1);
  assert.equal(editSync.stockLM[0].nominalBeli, 11500000);
  assert.equal(editSync.stockLM[0].hargaBeliPerGram, 2300000);
  assert.equal(editSync.stockLM[0].brand, 'UBS Gold');

  // Recategorize LM -> PERHIASAN removes linked TERSEDIA item
  const recatSync = syncLMPurchasesToStockLM(
    [{ ...editedPurchase, kategori: 'PERHIASAN' }],
    editSync.stockLM,
    { pruneRemovedLinks: true }
  );
  assert.deepEqual(recatSync.removedIds, [editSync.stockLM[0].id]);
  assert.equal(recatSync.stockLM.length, 0);

  // Delete purchase removes TERSEDIA link but preserves TERJUAL history
  const soldLinked = editSync.stockLM.map((s) => ({
    ...s,
    status: 'TERJUAL' as const,
    nominalJual: 12000000,
    laba: 500000,
  }));
  const deleteSoldSync = syncLMPurchasesToStockLM([], soldLinked, {
    pruneRemovedLinks: true,
  });
  assert.equal(deleteSoldSync.removedIds.length, 0);
  assert.equal(deleteSoldSync.stockLM.length, 1);
  assert.equal(deleteSoldSync.stockLM[0].status, 'TERJUAL');
});

test('applyInlineStockFieldUpdate edits brand, beli/g, jual/g, total jual, pembeli without altering synced modal/berat and preserves custom beli/g on re-sync', () => {
  const lmPurchase = {
    ...SEED_PURCHASES[0],
    id: 'p-lm-inline-1',
    tanggal: '2026-12-30',
    kode: 'LM-INL-1',
    kadar: '99,99(2026)',
    beratKotor: 5,
    beratBersih: 5,
    selisihBatu: 0,
    kategori: 'LOGAM MULIA',
    nominal: 11000000,
    namaRekening: 'SARI',
  };
  const initial = syncLMPurchasesToStockLM([lmPurchase], []).stockLM[0];
  assert.equal(initial.hargaBeliPerGram, 2200000);

  // Edit NO. NOTA without altering status
  const withNota = applyInlineStockFieldUpdate(initial, 'nomorNotaJual', 'NOTA-LM-20261230-001', '2026-12-30');
  assert.equal(withNota.nomorNotaJual, 'NOTA-LM-20261230-001');
  assert.equal(withNota.status, 'TERSEDIA');

  // Edit BRAND and BELI/G inline
  const withBrand = applyInlineStockFieldUpdate(withNota, 'brand', 'UBS Gold', '2026-12-30');
  const withCustomBeli = applyInlineStockFieldUpdate(withBrand, 'hargaBeliPerGram', '2215000', '2026-12-30');
  assert.equal(withCustomBeli.brand, 'UBS Gold');
  assert.equal(withCustomBeli.hargaBeliPerGram, 2215000);
  assert.equal(withCustomBeli.nominalBeli, 11000000); // synced MODAL untouched
  assert.equal(withCustomBeli.beratGram, 5); // synced BERAT untouched
  assert.equal(withCustomBeli.kode, 'LM-INL-1'); // synced KODE untouched

  // Re-sync after Rekapan nominal update preserves custom BRAND & BELI/G
  const editedPurchase = { ...lmPurchase, nominal: 11100000 };
  const resync = syncLMPurchasesToStockLM([editedPurchase], [withCustomBeli], {
    pruneRemovedLinks: true,
  });
  assert.equal(resync.stockLM[0].nominalBeli, 11100000);
  assert.equal(resync.stockLM[0].brand, 'UBS Gold');
  assert.equal(resync.stockLM[0].hargaBeliPerGram, 2215000);

  // Edit JUAL/G auto-calculates TOTAL JUAL, LABA, and status
  const withJualG = applyInlineStockFieldUpdate(resync.stockLM[0], 'hargaJualPerGram', '2350000', '2026-12-30');
  assert.equal(withJualG.hargaJualPerGram, 2350000);
  assert.equal(withJualG.nominalJual, 11750000);
  assert.equal(withJualG.laba, 650000);
  assert.equal(withJualG.status, 'TERJUAL');

  // Edit TOTAL JUAL auto-updates JUAL/G and LABA
  const withTotalJual = applyInlineStockFieldUpdate(withJualG, 'nominalJual', '12000000', '2026-12-30');
  assert.equal(withTotalJual.nominalJual, 12000000);
  assert.equal(withTotalJual.hargaJualPerGram, 2400000);
  assert.equal(withTotalJual.laba, 900000);

  // Edit PEMBELI
  const withBuyer = applyInlineStockFieldUpdate(withTotalJual, 'namaPembeli', 'TOTON', '2026-12-30');
  assert.equal(withBuyer.namaPembeli, 'TOTON');
  assert.equal(withBuyer.status, 'TERJUAL');
});

test('computeDateRangePreset and payment method classifiers work cleanly across all sheets', () => {
  assert.deepEqual(computeDateRangePreset('ALL', '2026-12-30'), {
    tanggalMulai: '',
    tanggalAkhir: '',
  });
  assert.deepEqual(computeDateRangePreset('TODAY', '2026-12-30'), {
    tanggalMulai: '2026-12-30',
    tanggalAkhir: '2026-12-30',
  });
  assert.deepEqual(computeDateRangePreset('7D', '2026-12-30'), {
    tanggalMulai: '2026-12-24',
    tanggalAkhir: '2026-12-30',
  });
  assert.deepEqual(computeDateRangePreset('THIS_MONTH', '2026-12-30'), {
    tanggalMulai: '2026-12-01',
    tanggalAkhir: '2026-12-31',
  });
  assert.deepEqual(computeDateRangePreset('LAST_MONTH', '2026-12-30'), {
    tanggalMulai: '2026-11-01',
    tanggalAkhir: '2026-11-30',
  });

  // Purchase payment methods
  assert.equal(
    getPurchasePaymentMethod({ pembayaranCash: 500000, pembayaranTransferAdmin: 0 }),
    'CASH'
  );
  assert.equal(
    getPurchasePaymentMethod({ pembayaranCash: 0, pembayaranTransferAdmin: 2000000 }),
    'TRANSFER'
  );
  assert.equal(
    getPurchasePaymentMethod({ pembayaranCash: 500000, pembayaranTransferAdmin: 1500000 }),
    'CAMPURAN'
  );

  // Stock payment methods (sale method takes precedence, otherwise falls back to linked purchase)
  const linkedMap = new Map([
    [
      'p-1',
      {
        ...SEED_PURCHASES[0],
        id: 'p-1',
        pembayaranCash: 0,
        pembayaranTransferAdmin: 11000000,
      },
    ],
  ]);
  assert.equal(getStockPaymentMethod({ metodeBayarJual: 'QRIS' }, linkedMap), 'EWALLET');
  assert.equal(getStockPaymentMethod({ metodeBayarJual: 'Cash / Tunai' }, linkedMap), 'CASH');
  assert.equal(getStockPaymentMethod({ metodeBayarJual: 'Transfer BCA' }, linkedMap), 'TRANSFER');
  assert.equal(getStockPaymentMethod({ sourcePurchaseId: 'p-1' }, linkedMap), 'TRANSFER');

  // Expense payment methods
  assert.equal(
    getExpensePaymentMethod({ kategori: '-', tipe: 'TAMBAH_SALDO' }, 'CASH'),
    'TAMBAH_SALDO'
  );
  assert.equal(getExpensePaymentMethod({ kategori: '-', tipe: 'KELUAR' }, 'CASH'), 'CASH');
  assert.equal(getExpensePaymentMethod({ kategori: 'TRANSFER' }, 'BEKASI'), 'TRANSFER');
  assert.equal(getExpensePaymentMethod({ kategori: 'CASH' }, 'BEKASI'), 'CASH');

  // Catatan Masak payment method (keterangan first, batch fallback)
  const batchMap = new Map([['1', new Set<'CASH' | 'TRANSFER' | 'CAMPURAN'>(['TRANSFER'])]]);
  assert.equal(
    getCatatanPaymentMethod({ kodeMasak: '1', keterangan: 'Bayar cash', pembeli: 'Ani' }, batchMap),
    'CASH'
  );
  assert.equal(
    getCatatanPaymentMethod({ kodeMasak: '1', keterangan: 'Batch 1', pembeli: 'Budi' }, batchMap),
    'TRANSFER'
  );
});

test('all date formatters and monthly report labels use numeric DD/MM/YYYY and MM/YYYY format', () => {
  assert.equal(formatDateID('2026-12-01'), '01/12/2026');
  assert.equal(formatDateID('2026-12-01T14:30:00Z'), '01/12/2026');
  assert.equal(formatDateID('1 Des 2026'), '01/12/2026');
  assert.equal(formatDateID('1-12-2026'), '01/12/2026');
  assert.equal(formatDateID(''), '-');
  assert.equal(formatShortDateID('2026-12-01'), '01/12/2026');
  assert.equal(formatShortDateID('2026-01-05'), '05/01/2026');
  assert.equal(ddmmyyyyToISO('01/12/2026'), '2026-12-01');

  const base = createInitialLedgerState();
  const report = computeMonthlyFinancialReport({
    ...base,
    purchases: [
      {
        ...SEED_PURCHASES[0],
        id: 'p-fmt-1',
        tanggal: '2026-12-01',
        nominalJualOP: 1000000,
      },
    ],
  });
  assert.ok(report.rows.some((r) => r.monthKey === '2026-12' && r.label === '12/2026'));
});

test('Stock LM supports editing all fields from tanggalBeli through namaPembeli and applyAdminToPurchase preserves nominal', () => {
  const purchase = {
    ...SEED_PURCHASES[0],
    id: 'p-lm-full-edit',
    tanggal: '2026-12-01',
    kode: 'LM-FULL-1',
    beratKotor: 5,
    beratBersih: 5,
    selisihBatu: 0,
    kategori: 'LOGAM MULIA',
    nominal: 10000000,
    pembayaranCash: 0,
    pembayaranTransferAdmin: 10002500,
  };
  assert.equal(getPurchaseAdminFee(purchase), 2500);
  const updatedAdmin = applyAdminToPurchase(purchase, 5000);
  assert.equal(updatedAdmin.nominal, 10000000);
  assert.equal(getPurchaseAdminFee(updatedAdmin), 5000);

  // Pure cash row receiving admin fee
  const cashPurchase = {
    ...purchase,
    pembayaranCash: 10000000,
    pembayaranTransferAdmin: 0,
  };
  const cashWithAdmin = applyAdminToPurchase(cashPurchase, 3000);
  assert.equal(getPurchaseAdminFee(cashWithAdmin), 3000);

  let item = syncLMPurchasesToStockLM([updatedAdmin], []).stockLM[0];
  item = applyInlineStockFieldUpdate(item, 'tanggalBeli', '2026-12-15');
  assert.equal(item.tanggalBeli, '2026-12-15');
  item = applyInlineStockFieldUpdate(item, 'kode', 'LM-FULL-2');
  assert.equal(item.kode, 'LM-FULL-2');
  item = applyInlineStockFieldUpdate(item, 'tahunSeri', '2026');
  assert.equal(item.tahunSeri, '2026');
  item = applyInlineStockFieldUpdate(item, 'beratGram', '2,5');
  assert.equal(item.beratGram, 2.5);
  assert.equal(item.hargaBeliPerGram, 4000000);
  item = applyInlineStockFieldUpdate(item, 'nominalBeli', '11000000');
  assert.equal(item.nominalBeli, 11000000);
  assert.equal(item.hargaBeliPerGram, 4400000);
  item = applyInlineStockFieldUpdate(item, 'modalPlusAdmin', '10505000', '2026-12-15', 5000);
  assert.equal(item.nominalBeli, 10500000);
  item = applyInlineStockFieldUpdate(item, 'status', 'TERJUAL', '2026-12-16');
  assert.equal(item.status, 'TERJUAL');
  assert.equal(item.tanggalJual, '2026-12-16');
  item = applyInlineStockFieldUpdate(item, 'status', 'TERSEDIA', '2026-12-16');
  assert.equal(item.status, 'TERSEDIA');
  assert.equal(item.nominalJual, undefined);
});

test('LM purchases sync NO. NOTA (nomorNotaJual) into Stock LM across linked, edited, sold, and unlinked rows', () => {
  const lmPurchase = {
    ...SEED_PURCHASES[0],
    id: 'p-lm-nota-1',
    tanggal: '2026-12-07',
    kode: 'V-12-2026',
    kadar: '99,99(2023-2024)',
    beratKotor: 10,
    beratBersih: 10,
    selisihBatu: 0,
    kategori: 'LOGAM MULIA',
    nominal: 22300000,
    namaRekening: 'RATIH DWI FITRIANI',
  };

  // Direct builder copies purchase.kode into nomorNotaJual
  const built = buildLMStockEntryFromPurchase(lmPurchase, 1);
  assert.equal(built.nomorNotaJual, 'V-12-2026');
  assert.equal(built.tahunSeri, '2023-2024');

  // Changing purchase.kode updates linked TERSEDIA item's nomorNotaJual
  const renamed = { ...lmPurchase, kode: 'V-12-2026-REV' };
  const afterRename = syncLMPurchasesToStockLM([renamed], [built]);
  assert.equal(afterRename.stockLM[0].kode, 'V-12-2026-REV');
  assert.equal(afterRename.stockLM[0].nomorNotaJual, 'V-12-2026-REV');

  // Unlinked row with blank nomorNotaJual & blank tahunSeri gets backfilled cleanly
  const unlinkedBlank = {
    ...SEED_STOCK_LM[0],
    id: 'lm-unlinked-blank',
    sourcePurchaseId: undefined,
    tanggalBeli: '2026-12-07',
    kode: 'V-12-2026',
    tahunSeri: '',
    beratGram: 10,
    nominalBeli: 22300000,
    nomorNotaJual: undefined,
    status: 'TERSEDIA' as const,
  };
  const backfilled = syncLMPurchasesToStockLM([lmPurchase], [unlinkedBlank]);
  assert.equal(backfilled.added.length, 0);
  assert.equal(backfilled.updated.length, 1);
  assert.equal(backfilled.stockLM[0].nomorNotaJual, 'V-12-2026');
  assert.equal(backfilled.stockLM[0].tahunSeri, '2023-2024');

  // Existing TERJUAL sale receipt number is never overwritten
  const soldWithReceipt = {
    ...built,
    status: 'TERJUAL' as const,
    nomorNotaJual: 'LM-202612-001',
    nominalJual: 24000000,
  };
  const afterSoldSync = syncLMPurchasesToStockLM([renamed], [soldWithReceipt]);
  assert.equal(afterSoldSync.stockLM[0].nomorNotaJual, 'LM-202612-001');
});

test('planNonDestructiveTabPush preserves existing numbers, formulas, headers, and inserts new rows before TOTAL footer', () => {
  assert.equal(columnIndexToA1(0), 'A');
  assert.equal(columnIndexToA1(16), 'Q');
  assert.equal(columnIndexToA1(26), 'AA');

  const header = [
    'NO',
    'TANGGAL',
    'KODE NOTA ',
    'BERAT KOTOR',
    'BERAT BERSIH',
    'SELISIH BATU',
    'NOMINAL',
    'NOMINAL PEMBAYAYAN CASH',
    'NOMINAL PEMBAYAYARAN TRANSFER +ADMIN',
  ];

  // Existing row 2 (index 1) has formula in column F (=D2-E2)
  // Pre-numbered template row 3 (index 2) has NO=2 and formula in column F (=D3-E3)
  // Footer row 4 (index 3) is TOTAL with SUM formula
  const formulaRows = [
    header,
    ['1', '03/12/2026', 'I-12-2026', 1.65, 1.65, '=D2-E2', 3067350, 0, 3067350].map(String),
    ['2', '', '', '', '', '=D3-E3', '', '', ''],
    ['TOTAL', '', '', '=SUM(D2:D3)', '=SUM(E2:E3)', '=SUM(F2:F3)', '=SUM(G2:G3)', '', ''],
  ];
  const formattedRows = [
    header,
    ['1', '03/12/2026', 'I-12-2026', '1,650', '1,650', '0,000', 'RP. 3.067.350,00', 'RP. 0,00', 'RP. 3.067.350,00'],
    ['2', '', '', '', '', '0,000', '', '', ''],
    ['TOTAL', '', '', '1,650', '1,650', '0,000', 'RP. 3.067.350,00', '', ''],
  ];

  const existingRow = {
    tanggal: '2026-12-03',
    kode: 'I-12-2026',
    kotor: 1.65,
    bersih: 1.65,
    batu: 0,
    nominal: 3067350,
    cash: 0,
    tf: 3067350,
  };
  const newRow1 = {
    tanggal: '2026-12-07',
    kode: 'V-12-2026',
    kotor: 10,
    bersih: 10,
    batu: 0,
    nominal: 22300000,
    cash: 0,
    tf: 22306500,
  };
  const newRow2 = {
    tanggal: '2026-12-10',
    kode: 'VI-12-2026',
    kotor: 5,
    bersih: 5,
    batu: 0,
    nominal: 11200000,
    cash: 0,
    tf: 11200000,
  };

  const plan = planNonDestructiveTabPush({
    sheetTitle: 'REKAPAN PEMBELIAN EMAS',
    formulaRows,
    formattedRows,
    appRows: [existingRow, newRow1, newRow2],
    minHeaderScore: 3,
    specs: [
      { key: 'no', defaultHeader: 'NO', predicates: [(h) => h === 'NO'], value: (_r, no) => no, preserveExistingNumber: true },
      { key: 'tanggal', defaultHeader: 'TANGGAL', predicates: [(h) => h === 'TANGGAL'], value: (r) => formatDateID(r.tanggal), isCoreDataColumn: true },
      { key: 'kode', defaultHeader: 'KODE NOTA', predicates: [(h) => h === 'KODE NOTA'], value: (r) => r.kode, isCoreDataColumn: true },
      { key: 'kotor', defaultHeader: 'BERAT KOTOR', predicates: [(h) => h.includes('KOTOR')], value: (r) => r.kotor },
      { key: 'bersih', defaultHeader: 'BERAT BERSIH', predicates: [(h) => h.includes('BERSIH')], value: (r) => r.bersih, isCoreDataColumn: true },
      { key: 'batu', defaultHeader: 'SELISIH BATU', predicates: [(h) => h.includes('BATU')], value: (r) => r.batu },
      { key: 'nominal', defaultHeader: 'NOMINAL', predicates: [(h) => h === 'NOMINAL'], value: (r) => r.nominal, isCoreDataColumn: true },
      { key: 'cash', defaultHeader: 'NOMINAL PEMBAYAYAN CASH', predicates: [(h) => h.includes('CASH')], value: (r) => r.cash },
      { key: 'tf', defaultHeader: 'NOMINAL PEMBAYAYARAN TRANSFER +ADMIN', predicates: [(h) => h.includes('TRANSFER')], value: (r) => r.tf },
    ],
    appKeyFn: (r) => `${r.tanggal}|${r.kode}|${r.bersih}|${r.nominal}`,
    sheetKeyFn: (r, cm) => `${ddmmyyyyToISO(r[cm.tanggal])}|${r[cm.kode]}|${parseIndonesianNumber(r[cm.bersih])}|${parseIndonesianNumber(r[cm.nominal])}`,
  });

  // Existing row 2 is untouched; only 2 new rows planned
  assert.equal(plan.existingRowCount, 1);
  assert.equal(plan.newRowCount, 2);
  // Footer is at row index 3 (row 4 in A1), 1 template row reused (row 3), so 1 row inserted before footer!
  assert.equal(plan.footerRowIndex, 3);
  assert.equal(plan.insertAtRowIndex, 3);
  assert.equal(plan.insertRowsBeforeFooter, 1);

  // Header row (index 0) and existing data row (index 1) must NEVER appear in writes
  assert.equal(plan.writes.some((w) => w.rowIndex === 0 || w.rowIndex === 1), false);
  // Template row 3 (index 2): pre-numbered NO (col 0) and formula SELISIH BATU (col 5) must NOT be written
  assert.equal(plan.writes.some((w) => w.rowIndex === 2 && (w.colIndex === 0 || w.colIndex === 5)), false);

  const ranges = groupWritesIntoRanges('REKAPAN PEMBELIAN EMAS', plan.writes);
  assert.deepEqual(
    ranges.map((r) => r.range),
    [
      "'REKAPAN PEMBELIAN EMAS'!B3:E3",
      "'REKAPAN PEMBELIAN EMAS'!G3:I3",
      "'REKAPAN PEMBELIAN EMAS'!A4:E4",
      "'REKAPAN PEMBELIAN EMAS'!G4:I4",
    ]
  );
  assert.deepEqual(ranges[0].values, [['07/12/2026', 'V-12-2026', 10, 10]]);
  assert.deepEqual(ranges[1].values, [[22300000, 0, 22306500]]);
  assert.deepEqual(ranges[2].values, [[3, '10/12/2026', 'VI-12-2026', 5, 5]]);
  assert.deepEqual(ranges[3].values, [[11200000, 0, 11200000]]);

  // Inherit format, validation & formula from row above (index 1)
  assert.equal(plan.referenceRowIndex, 1);
  assert.deepEqual(plan.formulaColumnIndicesFromAbove, [5]);
  assert.deepEqual(plan.copyFormatTargets, [2, 3]);
  // Row 3 (index 2) already has =D3-E3, so only inserted row 4 (index 3) needs PASTE_FORMULA
  assert.deepEqual(plan.copyFormulaTargets, [{ rowIndex: 3, colIndex: 5 }]);

  const reqs = buildInheritFromAboveRequests(123, plan);
  assert.equal(reqs.length, 4);
  assert.ok('insertDimension' in reqs[0]);
  assert.equal((reqs[1] as { copyPaste: { pasteType: string } }).copyPaste.pasteType, 'PASTE_FORMAT');
  assert.equal(
    (reqs[2] as { copyPaste: { pasteType: string } }).copyPaste.pasteType,
    'PASTE_DATA_VALIDATION'
  );
  assert.equal((reqs[3] as { copyPaste: { pasteType: string } }).copyPaste.pasteType, 'PASTE_FORMULA');
  assert.deepEqual(
    (reqs[3] as { copyPaste: { destination: Record<string, number> } }).copyPaste.destination,
    {
      sheetId: 123,
      startRowIndex: 3,
      endRowIndex: 4,
      startColumnIndex: 5,
      endColumnIndex: 6,
    }
  );
});

test('buildInheritFromAboveRequests copies custom formula columns not present in specs from the row above', () => {
  const header = ['NO', 'TANGGAL', 'KODE NOTA', 'NOMINAL', 'RUMUS CUSTOM'];
  const formulaRows = [
    header,
    ['1', '03/12/2026', 'I-12-2026', '1000000', '=D2*0.02'],
  ];
  const formattedRows = [
    header,
    ['1', '03/12/2026', 'I-12-2026', 'Rp1.000.000', 'Rp20.000'],
  ];
  const plan = planNonDestructiveTabPush({
    sheetTitle: 'REKAPAN PEMBELIAN EMAS',
    formulaRows,
    formattedRows,
    appRows: [
      { tanggal: '2026-12-03', kode: 'I-12-2026', nominal: 1000000 },
      { tanggal: '2026-12-04', kode: 'II-12-2026', nominal: 2000000 },
    ],
    minHeaderScore: 2,
    specs: [
      { key: 'no', defaultHeader: 'NO', predicates: [(h) => h === 'NO'], value: (_r, no) => no },
      { key: 'tanggal', defaultHeader: 'TANGGAL', predicates: [(h) => h === 'TANGGAL'], value: (r) => formatDateID(r.tanggal), isCoreDataColumn: true },
      { key: 'kode', defaultHeader: 'KODE NOTA', predicates: [(h) => h === 'KODE NOTA'], value: (r) => r.kode, isCoreDataColumn: true },
      { key: 'nominal', defaultHeader: 'NOMINAL', predicates: [(h) => h === 'NOMINAL'], value: (r) => r.nominal, isCoreDataColumn: true },
    ],
    appKeyFn: (r) => `${r.tanggal}|${r.kode}|${r.nominal}`,
    sheetKeyFn: (r, cm) => `${ddmmyyyyToISO(r[cm.tanggal])}|${r[cm.kode]}|${parseIndonesianNumber(r[cm.nominal])}`,
  });

  assert.equal(plan.referenceRowIndex, 1);
  assert.equal(plan.maxColumnCount, 5);
  assert.deepEqual(plan.formulaColumnIndicesFromAbove, [4]);
  assert.deepEqual(plan.copyFormatTargets, [2]);
  assert.deepEqual(plan.copyFormulaTargets, [{ rowIndex: 2, colIndex: 4 }]);

  const reqs = buildInheritFromAboveRequests(77, plan);
  const formulaReq = reqs.find(
    (r) => (r as { copyPaste?: { pasteType?: string } }).copyPaste?.pasteType === 'PASTE_FORMULA'
  ) as { copyPaste: { source: Record<string, number>; destination: Record<string, number> } };
  assert.ok(formulaReq);
  assert.deepEqual(formulaReq.copyPaste.source, {
    sheetId: 77,
    startRowIndex: 1,
    endRowIndex: 2,
    startColumnIndex: 4,
    endColumnIndex: 5,
  });
  assert.deepEqual(formulaReq.copyPaste.destination, {
    sheetId: 77,
    startRowIndex: 2,
    endRowIndex: 3,
    startColumnIndex: 4,
    endColumnIndex: 5,
  });
});



