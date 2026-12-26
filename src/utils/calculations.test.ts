import assert from 'node:assert/strict';
import test from 'node:test';
import { createInitialLedgerState, SEED_PURCHASES, SEED_STOCK_LM } from '../data/seedData.ts';
import {
  computeAsumsiMasak,
  computeDashboardMetrics,
  computeMonthlyFinancialReport,
  computeStockSalePreview,
  computeStockSummary,
  extractBankAccountDirectory,
  filterByDateAndQuery,
  generateNotaNumber,
  parseCSVToCatatanMasak,
  parseCSVToExpenses,
  parseCSVToPurchases,
  parseCSVToStockItems,
  sliceLedgerStateByPeriod,
  syncBankAccountAcrossPurchases,
} from './calculations.ts';
import {
  ddmmyyyyToISO,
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
});

test('computeAsumsiMasak excludes LOGAM MULIA completely and simulates non-LM items uniformly', () => {
  const result = computeAsumsiMasak(SEED_PURCHASES, {
    hargaEmas24kPerGram: 2200000,
    biayaMasakPerGram: 25000,
    susutMasakPersen: 1.5,
  });

  // 35 total purchases - 7 LOGAM MULIA = 28 non-LM items
  assert.equal(result.items.length, 28);
  assert.ok(result.items.every((i) => !i.kategori.toUpperCase().includes('LOGAM MULIA')));
  assert.equal(result.batches.length, 1);
  assert.equal(result.batches[0].kodeMasak, '1');
  assert.ok(result.items.every((i) => i.biayaMasak > 0));
  assert.ok(result.totals.totalEstimasiGram24k > 40);
  assert.ok(result.totals.totalBiayaMasak > 0);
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
