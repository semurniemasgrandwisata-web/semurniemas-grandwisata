/**
 * Complete ready-to-deploy Google Apps Script bundle for Semurni Grand Wisata:
 * - Code.gs (backend connected to all 7 spreadsheet tabs + Cash Tambah Saldo & Bekasi CASH/TRANSFER)
 * - Index.html (self-contained web app UI calling google.script.run)
 */

export const GOOGLE_APPS_SCRIPT_CODE = `/**
 * ============================================================
 * SEMURNI GRAND WISATA — Google Apps Script Backend (Code.gs)
 * Ruko Rivertown, Grand Wisata
 * ============================================================
 * Cara Deploy:
 * 1. Buka Google Spreadsheet Anda (7 sheet di bawah).
 * 2. Klik Extensions -> Apps Script.
 * 3. Tempel file ini ke Code.gs.
 * 4. Tambah file HTML baru bernama "Index" (tanpa .html), lalu tempel Index.html.
 * 5. Klik Deploy -> New deployment -> Web app -> Execute as: Me -> Anyone.
 */

const SHEETS = {
  REKAPAN: 'REKAPAN PEMBELIAN EMAS',
  ASUMSI: 'ASUMSI MASAK',
  CATATAN: 'CATATAN MASAK',
  STOCK_LM: 'STOCK LM',
  STOCK_SILVER: 'STOCK SILVER KING',
  CASH: 'PENGELUARAN CASH',
  BEKASI: 'PENGELUARAN BEKASI',
};

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Semurni Grand Wisata — Ledger & Dashboard')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

function getAllLedgerData() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const rekapan = readSheetObjects_(ss, SHEETS.REKAPAN);
  const catatan = readSheetObjects_(ss, SHEETS.CATATAN);
  const stockLM = readSheetObjects_(ss, SHEETS.STOCK_LM);
  const stockSilver = readSheetObjects_(ss, SHEETS.STOCK_SILVER);
  const cash = readSheetObjects_(ss, SHEETS.CASH);
  const bekasi = readSheetObjects_(ss, SHEETS.BEKASI);

  return {
    updatedAt: new Date().toISOString(),
    rekapan: rekapan,
    asumsiMasak: computeAsumsiMasak_(rekapan, 2200000, 25000, 1.5),
    catatanMasak: catatan,
    stockLM: stockLM,
    stockSilver: stockSilver,
    pengeluaranCash: cash,
    pengeluaranBekasi: bekasi,
  };
}

function addRekapanPembelian(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = getOrCreateSheet_(ss, SHEETS.REKAPAN, [
    'NO', 'TANGGAL', 'KODE', 'KADAR', 'BERAT KOTOR', 'BERAT BERSIH',
    'SELISIH BATU', 'KATEGORI', 'NOMINAL', 'NOMINAL PEMBAYAYAN CASH',
    'NOMINAL PEMBAYAYARAN TRANSFER +ADMIN', 'NOMINAL JUAL +O:P',
    'KODE MASAK', 'BANK', 'NAMA REKENING', 'NOMOR REKENING', 'REKENING PENGIRIM'
  ]);
  const nextNo = getNextRowNumber_(sheet);
  const selisih = Math.max(0, Number(payload.beratKotor || 0) - Number(payload.beratBersih || 0));

  sheet.appendRow([
    nextNo, payload.tanggal, payload.kode, payload.kadar,
    Number(payload.beratKotor || 0), Number(payload.beratBersih || 0), selisih,
    String(payload.kategori || 'PERHIASAN').toUpperCase(),
    Number(payload.nominal || 0), Number(payload.pembayaranCash || 0),
    Number(payload.pembayaranTransferAdmin || 0), Number(payload.nominalJualOP || 0),
    payload.kodeMasak || '1', payload.bank || '-', payload.namaRekening || '-',
    payload.nomorRekening || '-', payload.rekeningPengirim || ''
  ]);

  if (String(payload.kategori || '').toUpperCase().indexOf('LOGAM MULIA') !== -1) {
    addStockBeli('LM', {
      tanggalBeli: payload.tanggal,
      kode: payload.kode,
      brand: 'Antam LM',
      tahunSeri: payload.kadar,
      beratGram: Number(payload.beratBersih || 0),
      kadar: '99,99%',
      nominalBeli: Number(payload.nominal || 0),
      supplier: payload.namaRekening || 'Tunai',
    });
  }
  return { ok: true, no: nextNo, kode: payload.kode, tanggal: payload.tanggal };
}

function addCatatanMasak(payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheet = getOrCreateSheet_(ss, SHEETS.CATATAN, [
    'NO', 'TANGGAL', 'KODE MASAK', 'BERAT MASUK', 'BERAT HASIL 24K',
    'SUSUT GRAM', 'SUSUT %', 'MODAL EMAS', 'BIAYA MASAK',
    'HARGA JUAL / GRAM', 'TOTAL PENJUALAN', 'LABA BERSIH', 'PEMBELI', 'KETERANGAN'
  ]);
  const nextNo = getNextRowNumber_(sheet);
  const masuk = Number(payload.beratMasuk || 0);
  const hasil = Number(payload.beratHasil24k || 0);
  const susutG = Math.max(0, masuk - hasil);
  const susutP = masuk > 0 ? (susutG / masuk) * 100 : 0;
  const totalJual = Math.round(hasil * Number(payload.hargaJualPerGram || 0));
  const laba = totalJual - Number(payload.modalEmas || 0) - Number(payload.biayaMasak || 0);

  sheet.appendRow([
    nextNo, payload.tanggal, payload.kodeMasak || '1', masuk, hasil,
    susutG, susutP, Number(payload.modalEmas || 0), Number(payload.biayaMasak || 0),
    Number(payload.hargaJualPerGram || 0), totalJual, laba, payload.pembeli || '', payload.keterangan || ''
  ]);
  return { ok: true, no: nextNo };
}

function addStockBeli(kind, payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetName = kind === 'SILVER' ? SHEETS.STOCK_SILVER : SHEETS.STOCK_LM;
  const sheet = getOrCreateSheet_(ss, sheetName, [
    'NO', 'TANGGAL BELI', 'KODE', 'BRAND', 'TAHUN/SERI', 'BERAT GRAM', 'KADAR',
    'HARGA BELI / GRAM', 'NOMINAL BELI', 'SUPPLIER', 'STATUS',
    'TANGGAL JUAL', 'HARGA JUAL / GRAM', 'NOMINAL JUAL', 'NAMA PEMBELI', 'LABA',
    'METODE BAYAR', 'NOMOR NOTA'
  ]);
  const nextNo = getNextRowNumber_(sheet);
  const berat = Number(payload.beratGram || 0);
  const nominalBeli = Number(payload.nominalBeli || (berat * Number(payload.hargaBeliPerGram || 0)));
  const hargaPerGram = berat > 0 ? Math.round(nominalBeli / berat) : Number(payload.hargaBeliPerGram || 0);

  sheet.appendRow([
    nextNo, payload.tanggalBeli, payload.kode, payload.brand || (kind === 'SILVER' ? 'Silver King' : 'Antam LM'),
    payload.tahunSeri || '', berat, payload.kadar || (kind === 'SILVER' ? '99,9%' : '99,99%'),
    hargaPerGram, nominalBeli, payload.supplier || '-', 'TERSEDIA',
    '', '', '', '', '', '', ''
  ]);
  return { ok: true, no: nextNo };
}

/**
 * +Jual: pilih item berdasarkan NO, isi hargaJualPerGram, namaPembeli, & metodeBayar.
 * Otomatis membuat nomor nota pembeli.
 */
function sellStockItem(kind, rowNo, hargaJualPerGram, namaPembeli, metodeBayar, tanggalJual) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sheetName = kind === 'SILVER' ? SHEETS.STOCK_SILVER : SHEETS.STOCK_LM;
  const sheet = ss.getSheetByName(sheetName);
  if (!sheet) throw new Error('Sheet ' + sheetName + ' tidak ditemukan.');

  const data = sheet.getDataRange().getValues();
  const nowStr = Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyyMMdd');
  const prefix = kind === 'SILVER' ? 'SK' : 'LM';
  const notaNo = 'NOTA-' + prefix + '-' + nowStr + '-' + String(rowNo).padStart(3, '0');

  for (let r = 1; r < data.length; r++) {
    if (String(data[r][0]) === String(rowNo)) {
      const berat = Number(data[r][5] || 0);
      const modalBeli = Number(data[r][8] || 0);
      const nominalJual = Math.round(berat * Number(hargaJualPerGram || 0));
      const laba = nominalJual - modalBeli;
      const tgl = tanggalJual || Utilities.formatDate(new Date(), 'Asia/Jakarta', 'dd/MM/yyyy');

      sheet.getRange(r + 1, 11, 1, 8).setValues([[
        'TERJUAL', tgl, Number(hargaJualPerGram || 0), nominalJual,
        namaPembeli, laba, metodeBayar || 'Transfer BCA', notaNo
      ]]);
      return {
        ok: true,
        nomorNota: notaNo,
        tanggalJual: tgl,
        beratGram: berat,
        nominalJual: nominalJual,
        laba: laba,
        metodeBayar: metodeBayar || 'Transfer BCA'
      };
    }
  }
  throw new Error('Item stok NO ' + rowNo + ' tidak ditemukan.');
}

/**
 * Sheet 6 (CASH): tanpa KATEGORI, menggunakan TIPE ('TAMBAH SALDO' atau 'KELUAR').
 * Sheet 7 (BEKASI): KATEGORI hanya 'CASH' atau 'TRANSFER'.
 */
function addPengeluaran(target, payload) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (target === 'CASH') {
    const sheet = getOrCreateSheet_(ss, SHEETS.CASH, [
      'NO', 'TANGGAL', 'KODE NOTA', 'TIPE', 'KETERANGAN', 'SUMBER', 'NOMINAL', 'CATATAN'
    ]);
    const nextNo = getNextRowNumber_(sheet);
    const tipeRaw = String(payload.tipe || 'KELUAR').toUpperCase();
    const tipe = tipeRaw.indexOf('SALDO') !== -1 ? 'TAMBAH SALDO' : 'KELUAR';
    sheet.appendRow([
      nextNo, payload.tanggal, payload.kodeNota || '-', tipe,
      payload.keterangan || '', payload.penerima || '-', Number(payload.nominal || 0), payload.catatan || ''
    ]);
    return { ok: true, no: nextNo, tipe: tipe };
  }

  const sheet = getOrCreateSheet_(ss, SHEETS.BEKASI, [
    'NO', 'TANGGAL', 'KODE NOTA', 'KATEGORI', 'KETERANGAN', 'BANYAKNYA', 'HARGA SATUAN', 'NOMINAL', 'CATATAN'
  ]);
  const nextNo = getNextRowNumber_(sheet);
  const kat = String(payload.kategori || 'CASH').toUpperCase().indexOf('TRAN') !== -1 ? 'TRANSFER' : 'CASH';
  sheet.appendRow([
    nextNo, payload.tanggal, payload.kodeNota || '-', kat,
    payload.keterangan || '', payload.banyaknya || '-', Number(payload.hargaSatuan || 0), Number(payload.nominal || 0), payload.catatan || ''
  ]);
  return { ok: true, no: nextNo, kategori: kat };
}

function getOrCreateSheet_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    sheet.appendRow(headers);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

function getNextRowNumber_(sheet) {
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) return 1;
  const values = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  let maxNo = 0;
  for (let i = 0; i < values.length; i++) {
    const n = Number(values[i][0] || 0);
    if (n > maxNo) maxNo = n;
  }
  return maxNo + 1;
}

function readSheetObjects_(ss, name) {
  const sheet = ss.getSheetByName(name);
  if (!sheet) return [];
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  const values = sheet.getRange(1, 1, lastRow, sheet.getLastColumn()).getValues();
  const headers = values[0].map(String);
  const rows = [];
  for (let r = 1; r < values.length; r++) {
    if (!values[r][1] && !values[r][2] && !values[r][4]) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      const val = values[r][c];
      obj[headers[c]] = val instanceof Date
        ? Utilities.formatDate(val, 'Asia/Jakarta', 'yyyy-MM-dd')
        : val;
    }
    rows.push(obj);
  }
  return rows;
}

/**
 * Asumsi Masak mengecualikan item LOGAM MULIA (hanya simulasi perhiasan/emas lebur).
 */
function computeAsumsiMasak_(rekapan, harga24k, biayaPerGram, susutPersen) {
  return rekapan.filter(function (row) {
    return String(row['KATEGORI'] || '').toUpperCase().indexOf('LOGAM MULIA') === -1;
  }).map(function (row) {
    const kadarStr = String(row['KADAR'] || '');
    const purity = kadarStr.indexOf('99,99') !== -1 ? 99.99 : Math.min(100, (parseFloat(kadarStr) || 0) / 24 * 100);
    const beratBersih = Number(String(row['BERAT BERSIH'] || 0).replace(',', '.')) || 0;
    const gram24k = beratBersih * (purity / 100) * (1 - susutPersen / 100);
    const biaya = beratBersih * biayaPerGram;
    const modal = Number(row['NOMINAL'] || 0);
    const estimasiJual = gram24k * harga24k;
    return {
      NO: row['NO'],
      TANGGAL: row['TANGGAL'],
      KODE: row['KODE'],
      'KODE MASAK': row['KODE MASAK'] || '1',
      KATEGORI: row['KATEGORI'],
      KADAR: kadarStr,
      'BERAT BERSIH': beratBersih,
      'EST. 24K': Number(gram24k.toFixed(3)),
      'BIAYA MASAK': Math.round(biaya),
      'EST. JUAL': Math.round(estimasiJual),
      'EST. LABA': Math.round(estimasiJual - modal - biaya),
    };
  });
}
`;

export const GOOGLE_APPS_SCRIPT_INDEX_HTML = `<!doctype html>
<html lang="id">
<head>
  <meta charset="UTF-8" />
  <title>Semurni Grand Wisata — Ledger & Dashboard</title>
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <style>
    :root { --obs:#16120b; --obs2:#261e12; --gold:#b88719; --gold-soft:#fcf6e6; --ivory:#f8f5ee; --line:#e6dfd0; --green:#16794b; --red:#b91c1c; --blue:#1d4ed8; }
    * { box-sizing:border-box; margin:0; padding:0; }
    body { font-family: system-ui, -apple-system, sans-serif; background:var(--ivory); color:#1a1610; display:flex; min-height:100vh; }
    aside { width:276px; background:var(--obs); color:#f5efe0; display:flex; flex-direction:column; padding:18px 12px; gap:6px; position:sticky; top:0; height:100vh; overflow-y:auto; }
    .brand { padding:6px 10px 16px; border-bottom:1px solid rgba(243,217,153,.15); margin-bottom:8px; }
    .brand h1 { font-size:14px; font-weight:800; color:#f4d078; letter-spacing:.04em; }
    .brand p { font-size:11px; color:#bfb397; margin-top:4px; }
    .nav-row { display:flex; align-items:center; justify-content:space-between; gap:6px; padding:8px 10px; border-radius:8px; cursor:pointer; font-size:12.5px; font-weight:600; color:#eae2d0; }
    .nav-row:hover { background:var(--obs2); }
    .nav-row.active { background:#2c2314; box-shadow:inset 0 0 0 1px rgba(201,155,52,.45); color:#fff; }
    .btn-plus { background:var(--gold); color:#fff; border:none; border-radius:6px; width:22px; height:22px; font-weight:800; cursor:pointer; }
    .btn-beli, .btn-saldo { background:var(--green); color:#fff; border:none; border-radius:6px; padding:4px 7px; font-size:10.5px; font-weight:700; cursor:pointer; }
    .btn-jual { background:var(--gold); color:#fff; border:none; border-radius:6px; padding:4px 7px; font-size:10.5px; font-weight:700; cursor:pointer; }
    main { flex:1; min-width:0; display:flex; flex-direction:column; }
    header { position:sticky; top:0; z-index:20; background:rgba(255,255,255,.95); backdrop-filter:blur(6px); border-bottom:1px solid var(--line); padding:14px 22px; display:flex; justify-content:space-between; align-items:center; }
    header h2 { font-size:18px; font-weight:800; }
    header span { font-size:11.5px; color:#7d7058; font-variant-numeric:tabular-nums; }
    .content { padding:20px 22px; max-width:1360px; width:100%; display:flex; flex-direction:column; gap:16px; }
    .bento { display:grid; grid-template-columns:repeat(auto-fit,minmax(220px,1fr)); gap:14px; }
    .bento-3 { display:grid; grid-template-columns:repeat(3,minmax(0,1fr)); gap:12px; }
    .card { background:#fff; border:1px solid var(--line); border-radius:14px; padding:15px; }
    .card.dark { background:var(--obs); color:#fcf6e6; border-color:#2c2314; }
    .card small { font-size:11px; color:#7d7058; font-weight:600; display:block; }
    .card.dark small { color:#d8c59b; }
    .card strong { font-size:20px; font-variant-numeric:tabular-nums; display:block; margin-top:4px; }
    .card .sub { font-size:11px; color:#7d7058; margin-top:3px; display:block; }
    .toolbar { display:flex; gap:8px; flex-wrap:wrap; align-items:center; background:#fff; border:1px solid var(--line); border-radius:12px; padding:10px 14px; }
    .toolbar input { flex:1; min-width:220px; height:36px; border:1px solid #ded6c5; border-radius:8px; padding:0 12px; font-size:13px; background:#fdfbf7; }
    .period-btn { border:1px solid var(--line); background:#faf7f0; color:#3c3325; border-radius:7px; padding:5px 11px; font-size:12px; font-weight:600; cursor:pointer; }
    .period-btn.active { background:var(--obs); color:#f4d078; border-color:var(--obs); }
    .table-wrap { overflow-x:auto; background:#fff; border:1px solid var(--line); border-radius:14px; }
    table { width:100%; border-collapse:collapse; font-size:12px; min-width:760px; }
    th { background:#faf7f0; text-align:left; padding:10px; font-size:11px; color:#5c513d; border-bottom:1px solid var(--line); }
    td { padding:9px 10px; border-bottom:1px solid #f2ece0; font-variant-numeric:tabular-nums; }
    tr:hover td { background:#fcf9f2; }
    .badge { display:inline-block; padding:2px 7px; border-radius:5px; font-size:10.5px; font-weight:700; }
    .badge.green { background:#ecfdf3; color:var(--green); }
    .badge.red { background:#fef2f2; color:var(--red); }
    .badge.gold { background:#fdf4de; color:#9f710f; }
    .badge.blue { background:#eff6ff; color:var(--blue); }
    .modal-bg { position:fixed; inset:0; background:rgba(22,18,11,.6); display:none; align-items:center; justify-content:center; padding:16px; z-index:50; }
    .modal-bg.open { display:flex; }
    .modal { background:#fff; border-radius:16px; max-width:560px; width:100%; max-height:90vh; overflow-y:auto; padding:20px; border:1px solid var(--line); }
    .field { margin-bottom:10px; }
    .field label { display:block; font-size:11.5px; font-weight:600; color:#5c513d; margin-bottom:4px; }
    .field input, .field select { width:100%; height:36px; border:1px solid #ded6c5; border-radius:8px; padding:0 10px; font-size:13px; background:#fdfbf7; }
    .stock-pick { border:1px solid var(--line); border-radius:10px; padding:10px; margin-bottom:6px; cursor:pointer; display:flex; justify-content:space-between; }
    .stock-pick.selected { border-color:var(--gold); background:var(--gold-soft); }
    .nota-box { border:1px solid #ded6c5; background:#fdfbf7; border-radius:12px; padding:16px; }
    .nota-total { display:flex; justify-content:space-between; align-items:center; background:var(--obs); color:#fcf6e6; padding:10px 14px; border-radius:8px; margin-top:12px; font-weight:800; }
    .actions { display:flex; justify-content:flex-end; gap:8px; margin-top:14px; }
    .btn { height:36px; padding:0 14px; border-radius:8px; font-weight:700; font-size:12.5px; cursor:pointer; border:1px solid #ded6c5; background:#f5f1e8; }
    .btn.primary { background:var(--gold); color:#fff; border:none; }
    .btn.green { background:var(--green); color:#fff; border:none; }
    .btn.dark { background:var(--obs); color:#f4d078; border:none; }
    .toggle-row { display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:12px; }
    @media (max-width:960px) { .bento-3 { grid-template-columns:repeat(2,1fr); } }
    @media (max-width:860px) { body { flex-direction:column; } aside { width:100%; height:auto; position:static; } .bento-3 { grid-template-columns:1fr; } }
    @media print { aside, header, .no-print { display:none !important; } body { background:#fff; } }
  </style>
</head>
<body>
  <aside>
    <div class="brand">
      <h1>SEMURNI GRAND WISATA</h1>
      <p>Ruko Rivertown, Grand Wisata</p>
    </div>
    <div class="nav-row active" data-view="dashboard" onclick="go('dashboard')"><span>Dashboard</span></div>
    <div class="nav-row" data-view="laporan" onclick="go('laporan')"><span>Laporan Laba Rugi</span></div>
    <div class="nav-row" data-view="rekapan" onclick="go('rekapan')"><span>1. Rekapan Pembelian</span><button class="btn-plus" onclick="event.stopPropagation();openForm('rekapan')">+</button></div>
    <div class="nav-row" data-view="asumsi" onclick="go('asumsi')"><span>2. Asumsi Masak</span></div>
    <div class="nav-row" data-view="catatan" onclick="go('catatan')"><span>3. Catatan Masak</span><button class="btn-plus" onclick="event.stopPropagation();openForm('catatan')">+</button></div>
    <div class="nav-row" data-view="lm" onclick="go('lm')"><span>4. Stock LM</span><span><button class="btn-beli" onclick="event.stopPropagation();openBuy('LM')">+Beli</button> <button class="btn-jual" onclick="event.stopPropagation();openSell('LM')">+Jual</button></span></div>
    <div class="nav-row" data-view="silver" onclick="go('silver')"><span>5. Stock Silver King</span><span><button class="btn-beli" onclick="event.stopPropagation();openBuy('SILVER')">+Beli</button> <button class="btn-jual" onclick="event.stopPropagation();openSell('SILVER')">+Jual</button></span></div>
    <div class="nav-row" data-view="cash" onclick="go('cash')"><span>6. Pengeluaran Cash</span><span><button class="btn-saldo" onclick="event.stopPropagation();openCash('TAMBAH SALDO')">+Saldo</button> <button class="btn-plus" onclick="event.stopPropagation();openCash('KELUAR')">+</button></span></div>
    <div class="nav-row" data-view="bekasi" onclick="go('bekasi')"><span>7. Pengeluaran Bekasi</span><button class="btn-plus" onclick="event.stopPropagation();openForm('BEKASI')">+</button></div>
  </aside>
  <main>
    <header>
      <h2 id="page-title">Dashboard Keseluruhan</h2>
      <span id="updated-at">Memuat data...</span>
    </header>
    <div class="content" id="app-content"></div>
  </main>

  <div class="modal-bg" id="modal-bg" onclick="if(event.target===this)closeModal()">
    <div class="modal" id="modal-box"></div>
  </div>

<script>
  let DB = { rekapan:[], asumsiMasak:[], catatanMasak:[], stockLM:[], stockSilver:[], pengeluaranCash:[], pengeluaranBekasi:[] };
  let VIEW = 'dashboard', PERIOD = 'ALL', QUERY = '';

  function rp(v){ return 'Rp ' + Math.round(Number(v)||0).toLocaleString('id-ID'); }
  function gr(v){ return (Number(v)||0).toLocaleString('id-ID',{minimumFractionDigits:3,maximumFractionDigits:3}) + ' g'; }
  function num(v){ return Number(String(v||0).replace(/[^0-9.-]/g,'')) || 0; }
  function isTopUp(r){ return String(r['TIPE'] || r['KATEGORI'] || '').toUpperCase().indexOf('SALDO') !== -1; }
  function bekKat(r){ return String(r['KATEGORI'] || '').toUpperCase().indexOf('TRAN') !== -1 ? 'TRANSFER' : 'CASH'; }

  function refresh(){
    google.script.run.withSuccessHandler(function(data){
      DB = data;
      document.getElementById('updated-at').textContent = 'Update: ' + new Date(data.updatedAt).toLocaleString('id-ID');
      render();
    }).getAllLedgerData();
  }
  function go(v){
    VIEW = v; QUERY = '';
    document.querySelectorAll('.nav-row').forEach(el => el.classList.toggle('active', el.dataset.view === v));
    render();
  }
  function filterPeriod(rows, field){
    if (PERIOD === 'ALL') return rows;
    const today = new Date().toISOString().slice(0,10);
    return rows.filter(r => {
      const d = String(r[field] || '').slice(0,10);
      if (PERIOD === 'TODAY') return d === today;
      if (PERIOD === 'WEEK') {
        const dt = new Date(); dt.setDate(dt.getDate() - 6);
        return d >= dt.toISOString().slice(0,10) && d <= today;
      }
      if (PERIOD === 'MONTH') return d.slice(0,7) === today.slice(0,7);
      return true;
    });
  }
  function filterGlobal(rows){
    const q = QUERY.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(r => Object.values(r).join(' ').toLowerCase().indexOf(q) !== -1);
  }
  function searchBar(ph){
    return '<div class="toolbar"><input placeholder="'+ph+'" value="'+QUERY.replace(/"/g,'&quot;')+'" oninput="QUERY=this.value;renderRowsOnly()">' +
      '<button class="btn" onclick="QUERY=\\'\\';render()">Reset</button></div>';
  }
  function renderRowsOnly(){ render(); }

  function render(){
    const el = document.getElementById('app-content');
    const titles = {
      dashboard:'Dashboard Keseluruhan', laporan:'Laporan Laba Rugi & Arus Kas',
      rekapan:'1. Rekapan Pembelian', asumsi:'2. Asumsi Masak (Non-LM)', catatan:'3. Catatan Masak',
      lm:'4. Stock LM', silver:'5. Stock Silver King', cash:'6. Pengeluaran Cash', bekasi:'7. Pengeluaran Bekasi'
    };
    document.getElementById('page-title').textContent = titles[VIEW] || VIEW;

    if (VIEW === 'dashboard') {
      const rek = filterPeriod(DB.rekapan, 'TANGGAL');
      const totBeli = rek.reduce((s,r)=>s+num(r['NOMINAL']),0);
      const totBersih = rek.reduce((s,r)=>s+(parseFloat(String(r['BERAT BERSIH']||0).replace(',','.'))||0),0);
      const lmAvail = DB.stockLM.filter(r=>r['STATUS']!=='TERJUAL');
      const skAvail = DB.stockSilver.filter(r=>r['STATUS']!=='TERJUAL');
      const cashRows = filterPeriod(DB.pengeluaranCash,'TANGGAL');
      const cashIn = cashRows.filter(isTopUp).reduce((s,r)=>s+num(r['NOMINAL']),0);
      const cashOut = cashRows.filter(r=>!isTopUp(r)).reduce((s,r)=>s+num(r['NOMINAL']),0);
      const totBek = filterPeriod(DB.pengeluaranBekasi,'TANGGAL').reduce((s,r)=>s+num(r['NOMINAL']),0);
      el.innerHTML =
        '<div class="toolbar">' +
        ['ALL:Semua','TODAY:Hari Ini','WEEK:7 Hari','MONTH:Bulan Ini'].map(p=>{
          const [k,l]=p.split(':');
          return '<button class="period-btn '+(PERIOD===k?'active':'')+'" onclick="PERIOD=\\''+k+'\\';render()">'+l+'</button>';
        }).join('') +
        '</div>' +
        '<div class="bento">' +
          '<div class="card dark"><small>Total Pembelian Emas</small><strong>'+rp(totBeli)+'</strong><span class="sub" style="color:#d8c59b">'+rek.length+' transaksi</span></div>' +
          '<div class="card"><small>Total Berat Bersih</small><strong>'+gr(totBersih)+'</strong></div>' +
          '<div class="card"><small>Stock LM Tersedia</small><strong>'+lmAvail.length+' keping</strong></div>' +
          '<div class="card"><small>Stock Silver King</small><strong>'+skAvail.length+' batang</strong></div>' +
          '<div class="card"><small>Pengeluaran Cash + Bekasi</small><strong style="color:var(--red)">'+rp(cashOut+totBek)+'</strong><span class="sub">Cash '+rp(cashOut)+' · Bekasi '+rp(totBek)+'</span></div>' +
          '<div class="card"><small>Sisa Saldo Cash</small><strong style="color:'+(cashIn-cashOut>=0?'var(--green)':'var(--red)')+'">'+rp(cashIn-cashOut)+'</strong><span class="sub">Saldo +'+rp(cashIn)+'</span></div>' +
        '</div>';
      return;
    }

    if (VIEW === 'laporan') {
      const omzetLM = DB.stockLM.filter(r=>r['STATUS']==='TERJUAL').reduce((s,r)=>s+num(r['NOMINAL JUAL']),0);
      const omzetSK = DB.stockSilver.filter(r=>r['STATUS']==='TERJUAL').reduce((s,r)=>s+num(r['NOMINAL JUAL']),0);
      const omzetM = DB.catatanMasak.reduce((s,r)=>s+num(r['TOTAL PENJUALAN']),0);
      const labaLM = DB.stockLM.filter(r=>r['STATUS']==='TERJUAL').reduce((s,r)=>s+num(r['LABA']),0);
      const labaSK = DB.stockSilver.filter(r=>r['STATUS']==='TERJUAL').reduce((s,r)=>s+num(r['LABA']),0);
      const labaM = DB.catatanMasak.reduce((s,r)=>s+num(r['LABA BERSIH']),0);
      const cashOut = DB.pengeluaranCash.filter(r=>!isTopUp(r)).reduce((s,r)=>s+num(r['NOMINAL']),0);
      const bekOut = DB.pengeluaranBekasi.reduce((s,r)=>s+num(r['NOMINAL']),0);
      const ops = cashOut + bekOut;
      el.innerHTML = '<div class="bento">' +
        '<div class="card dark"><small>Total Pendapatan Realisasi</small><strong>'+rp(omzetLM+omzetSK+omzetM)+'</strong></div>' +
        '<div class="card"><small>Total Pengeluaran Operasional</small><strong style="color:var(--red)">'+rp(ops)+'</strong><span class="sub">Cash '+rp(cashOut)+' · Bekasi '+rp(bekOut)+'</span></div>' +
        '<div class="card"><small>Laba Bersih Realisasi</small><strong style="color:var(--green)">'+rp(labaLM+labaSK+labaM-ops)+'</strong></div>' +
      '</div><button class="btn primary no-print" style="align-self:flex-start" onclick="window.print()">Cetak Laporan</button>';
      return;
    }

    if (VIEW === 'rekapan') {
      const rows = filterGlobal(DB.rekapan);
      const totNom = rows.reduce((s,r)=>s+num(r['NOMINAL']),0);
      const totCash = rows.reduce((s,r)=>s+num(r['NOMINAL PEMBAYAYAN CASH']),0);
      const totTf = rows.reduce((s,r)=>s+num(r['NOMINAL PEMBAYAYARAN TRANSFER +ADMIN']),0);
      const totKotor = rows.reduce((s,r)=>s+(parseFloat(String(r['BERAT KOTOR']||0).replace(',','.'))||0),0);
      const totBersih = rows.reduce((s,r)=>s+(parseFloat(String(r['BERAT BERSIH']||0).replace(',','.'))||0),0);
      const totBatu = rows.reduce((s,r)=>s+(parseFloat(String(r['SELISIH BATU']||0).replace(',','.'))||0),0);
      const lmRows = rows.filter(r=>String(r['KATEGORI']||'').toUpperCase().indexOf('LOGAM MULIA')!==-1);
      const lmNom = lmRows.reduce((s,r)=>s+num(r['NOMINAL']),0);
      const lmBerat = lmRows.reduce((s,r)=>s+(parseFloat(String(r['BERAT BERSIH']||0).replace(',','.'))||0),0);
      el.innerHTML = searchBar('Cari tanggal, no. nota, kategori, kadar, bank, nama/no. rekening...') +
        '<div class="bento-3">' +
          '<div class="card"><small>Total Nominal</small><strong>'+rp(totNom)+'</strong><span class="sub">'+rows.length+' transaksi</span></div>' +
          '<div class="card"><small>Pembayaran Cash</small><strong style="color:#9f710f">'+rp(totCash)+'</strong></div>' +
          '<div class="card"><small>Transfer + Admin</small><strong style="color:var(--blue)">'+rp(totTf)+'</strong></div>' +
          '<div class="card"><small>Berat Bersih / Berat Kotor</small><strong>'+gr(totBersih)+' / '+gr(totKotor)+'</strong></div>' +
          '<div class="card"><small>Selisih Batu</small><strong style="color:var(--red)">'+gr(totBatu)+'</strong></div>' +
          '<div class="card"><small>Logam Mulia</small><strong style="color:var(--green)">'+rp(lmNom)+'</strong><span class="sub">'+gr(lmBerat)+' · '+lmRows.length+' item</span></div>' +
        '</div>' +
        '<div class="table-wrap"><table><thead><tr><th>NO</th><th>TANGGAL</th><th>KODE</th><th>KADAR</th><th>BERSIH</th><th>KATEGORI</th><th>NOMINAL</th><th>REKENING</th><th>NOTA</th></tr></thead><tbody>' +
        rows.map(r=>'<tr><td>'+r['NO']+'</td><td>'+r['TANGGAL']+'</td><td><b>'+r['KODE']+'</b></td><td>'+r['KADAR']+'</td><td>'+r['BERAT BERSIH']+'</td><td>'+r['KATEGORI']+'</td><td>'+rp(r['NOMINAL'])+'</td><td>'+(r['NAMA REKENING']||'-')+'</td><td><button class="btn" style="height:26px;padding:0 8px;font-size:11px" onclick="showNotaPembelian(\\''+r['KODE']+'\\',\\''+r['TANGGAL']+'\\')">Nota</button></td></tr>').join('') +
        '</tbody></table></div>';
      return;
    }

    if (VIEW === 'cash') {
      const rows = filterGlobal(DB.pengeluaranCash);
      const totIn = rows.filter(isTopUp).reduce((s,r)=>s+num(r['NOMINAL']),0);
      const totOut = rows.filter(r=>!isTopUp(r)).reduce((s,r)=>s+num(r['NOMINAL']),0);
      el.innerHTML = searchBar('Cari tanggal, no. nota, tipe (saldo/keluar), keterangan, catatan...') +
        '<div class="bento">' +
          '<div class="card"><small>Sisa Saldo Cash</small><strong style="color:'+(totIn-totOut>=0?'var(--green)':'var(--red)')+'">'+rp(totIn-totOut)+'</strong></div>' +
          '<div class="card"><small>Total Tambah Saldo</small><strong style="color:var(--green)">'+rp(totIn)+'</strong></div>' +
          '<div class="card"><small>Total Pengeluaran Cash</small><strong style="color:var(--red)">'+rp(totOut)+'</strong></div>' +
          '<div class="card"><small>Jumlah Transaksi</small><strong>'+rows.length+' baris</strong></div>' +
        '</div>' +
        '<div class="table-wrap"><table><thead><tr><th>NO</th><th>TANGGAL</th><th>KODE NOTA</th><th>TIPE</th><th>KETERANGAN</th><th>SUMBER</th><th>NOMINAL</th></tr></thead><tbody>' +
        rows.map(r=>{ const s = isTopUp(r); return '<tr><td>'+r['NO']+'</td><td>'+r['TANGGAL']+'</td><td>'+(r['KODE NOTA']||'-')+'</td><td><span class="badge '+(s?'green':'red')+'">'+(s?'+ SALDO':'KELUAR')+'</span></td><td>'+r['KETERANGAN']+'</td><td>'+(r['SUMBER']||r['PENERIMA']||'-')+'</td><td style="font-weight:700;color:'+(s?'var(--green)':'var(--red)')+'">'+(s?'+':'')+rp(r['NOMINAL'])+'</td></tr>'; }).join('') +
        '</tbody></table></div>';
      return;
    }

    if (VIEW === 'bekasi') {
      const rows = filterGlobal(DB.pengeluaranBekasi);
      const totCash = rows.filter(r=>bekKat(r)==='CASH').reduce((s,r)=>s+num(r['NOMINAL']),0);
      const totTf = rows.filter(r=>bekKat(r)==='TRANSFER').reduce((s,r)=>s+num(r['NOMINAL']),0);
      el.innerHTML = searchBar('Cari tanggal, no. nota, CASH / TRANSFER, keterangan, banyaknya, harga satuan...') +
        '<div class="bento">' +
          '<div class="card"><small>Total Pengeluaran Bekasi</small><strong style="color:var(--red)">'+rp(totCash+totTf)+'</strong></div>' +
          '<div class="card"><small>Total CASH</small><strong style="color:#9f710f">'+rp(totCash)+'</strong></div>' +
          '<div class="card"><small>Total TRANSFER</small><strong style="color:var(--blue)">'+rp(totTf)+'</strong></div>' +
          '<div class="card"><small>Jumlah Transaksi</small><strong>'+rows.length+' baris</strong></div>' +
        '</div>' +
        '<div class="table-wrap"><table><thead><tr><th>NO</th><th>TANGGAL</th><th>KODE NOTA</th><th>KATEGORI</th><th>KETERANGAN</th><th>BANYAKNYA</th><th>HARGA SATUAN</th><th>NOMINAL</th></tr></thead><tbody>' +
        rows.map(r=>{ const k = bekKat(r); return '<tr><td>'+r['NO']+'</td><td>'+r['TANGGAL']+'</td><td>'+(r['KODE NOTA']||'-')+'</td><td><span class="badge '+(k==='TRANSFER'?'blue':'gold')+'">'+k+'</span></td><td>'+r['KETERANGAN']+'</td><td>'+(r['BANYAKNYA']||r['PENERIMA']||'-')+'</td><td>'+rp(r['HARGA SATUAN']||0)+'</td><td style="font-weight:700;color:var(--red)">'+rp(r['NOMINAL'])+'</td></tr>'; }).join('') +
        '</tbody></table></div>';
      return;
    }

    const mapData = { asumsi: DB.asumsiMasak, catatan: DB.catatanMasak, lm: DB.stockLM, silver: DB.stockSilver };
    const rows = filterGlobal(mapData[VIEW] || []);
    if (!rows.length) {
      el.innerHTML = searchBar('Cari global...') + '<div class="card"><p>Belum ada data pada sheet ini.</p></div>';
      return;
    }
    const cols = Object.keys(rows[0]);
    el.innerHTML = searchBar('Cari global...') + '<div class="table-wrap"><table><thead><tr>' +
      cols.map(c=>'<th>'+c+'</th>').join('') +
      '</tr></thead><tbody>' +
      rows.map(r=>'<tr>'+cols.map(c=>'<td>'+(r[c]??'-')+'</td>').join('')+'</tr>').join('') +
      '</tbody></table></div>';
  }

  function closeModal(){ document.getElementById('modal-bg').classList.remove('open'); }
  function showModal(html){ document.getElementById('modal-box').innerHTML = html; document.getElementById('modal-bg').classList.add('open'); }

  function showNotaPembelian(kode, tanggal){
    const items = DB.rekapan.filter(r => String(r['KODE']) === String(kode) && String(r['TANGGAL']) === String(tanggal));
    if (!items.length) return;
    const f = items[0];
    const totNom = items.reduce((s,r)=>s+num(r['NOMINAL']),0);
    const totCash = items.reduce((s,r)=>s+num(r['NOMINAL PEMBAYAYAN CASH']),0);
    const totTf = items.reduce((s,r)=>s+num(r['NOMINAL PEMBAYAYARAN TRANSFER +ADMIN']),0);
    showModal('<h3 style="margin-bottom:10px">Nota Pembelian Emas</h3>' +
      '<div class="nota-box">' +
        '<div style="display:flex;justify-content:space-between;border-bottom:1px dashed #c9bfa8;padding-bottom:8px;margin-bottom:8px">' +
          '<div><strong>SEMURNI GRAND WISATA</strong><br><small style="color:#6b5f49">Ruko Rivertown · '+items.length+' item</small></div>' +
          '<div style="text-align:right"><span class="badge green">TERCATAT</span><br><small><b>'+kode+'</b> · '+tanggal+'</small></div>' +
        '</div>' +
        items.map(it=>'<div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 0;border-bottom:1px solid #efe8da"><span><b>'+it['KATEGORI']+'</b> · '+it['KADAR']+' · '+it['BERAT BERSIH']+'g</span><strong>'+rp(it['NOMINAL'])+'</strong></div>').join('') +
        '<div style="font-size:12px;margin-top:8px;color:#5c513d">' +
          'Cash: <b>'+rp(totCash)+'</b> · Transfer+Admin: <b>'+rp(totTf)+'</b><br>' +
          'Bank: <b>'+(f['BANK']||'-')+'</b> · '+(f['NAMA REKENING']||'-')+' ('+(f['NOMOR REKENING']||'-')+')' +
        '</div>' +
        '<div class="nota-total"><span>TOTAL NOMINAL</span><span>'+rp(totNom)+'</span></div>' +
      '</div>' +
      '<div class="actions"><button class="btn dark" onclick="closeModal()">Tutup Nota</button></div>');
  }

  let CASH_TIPE = 'KELUAR';
  function openCash(tipe){
    CASH_TIPE = tipe === 'TAMBAH SALDO' ? 'TAMBAH SALDO' : 'KELUAR';
    const isSaldo = CASH_TIPE === 'TAMBAH SALDO';
    showModal('<h3 style="margin-bottom:10px">'+(isSaldo?'Tambah Saldo Cash':'Tambah Pengeluaran Cash')+'</h3>' +
      '<div class="toggle-row">' +
        '<button class="btn '+(isSaldo?'green':'')+'" onclick="openCash(\\'TAMBAH SALDO\\')">+ Tambah Saldo</button>' +
        '<button class="btn '+(!isSaldo?'primary':'')+'" onclick="openCash(\\'KELUAR\\')">− Pengeluaran</button>' +
      '</div>' +
      '<div class="field"><label>Tanggal</label><input id="e-tgl" type="date" value="'+new Date().toISOString().slice(0,10)+'"></div>' +
      '<div class="field"><label>Kode Nota</label><input id="e-nota" placeholder="'+(isSaldo?'SLD-01':'CSH-01')+'"></div>' +
      '<div class="field"><label>Nominal (Rp)</label><input id="e-nom" type="number"></div>' +
      '<div class="field"><label>Keterangan</label><input id="e-ket" placeholder="'+(isSaldo?'Modal awal / top up kas':'Uraian pengeluaran')+'"></div>' +
      (isSaldo ? '<div class="field"><label>Sumber / Disetor Oleh</label><input id="e-pen"></div>' : '<input id="e-pen" type="hidden" value="-">') +
      '<div class="actions"><button class="btn" onclick="closeModal()">Batal</button><button class="btn '+(isSaldo?'green':'primary')+'" onclick="submitCash()">'+(isSaldo?'Simpan Saldo':'Simpan Pengeluaran')+'</button></div>');
  }
  function submitCash(){
    google.script.run.withSuccessHandler(()=>{ closeModal(); refresh(); }).addPengeluaran('CASH',{
      tanggal: document.getElementById('e-tgl').value,
      kodeNota: document.getElementById('e-nota').value || '-',
      tipe: CASH_TIPE,
      nominal: Number(document.getElementById('e-nom').value),
      keterangan: document.getElementById('e-ket').value,
      penerima: document.getElementById('e-pen').value || '-'
    });
  }

  function openBuy(kind){
    showModal('<h3 style="margin-bottom:12px">+Beli Stock '+(kind==='SILVER'?'Silver King':'LM')+'</h3>' +
      '<div class="field"><label>Tanggal Beli</label><input id="f-tgl" type="date" value="'+new Date().toISOString().slice(0,10)+'"></div>' +
      '<div class="field"><label>Kode / Seri</label><input id="f-kode"></div>' +
      '<div class="field"><label>Brand</label><input id="f-brand" value="'+(kind==='SILVER'?'Silver King':'Antam LM')+'"></div>' +
      '<div class="field"><label>Berat (gram)</label><input id="f-berat" type="number" step="0.001"></div>' +
      '<div class="field"><label>Nominal Beli (Rp)</label><input id="f-nom" type="number"></div>' +
      '<div class="actions"><button class="btn" onclick="closeModal()">Batal</button><button class="btn green" onclick="submitBuy(\\''+kind+'\\')">Simpan</button></div>');
  }
  function submitBuy(kind){
    google.script.run.withSuccessHandler(()=>{ closeModal(); refresh(); }).addStockBeli(kind, {
      tanggalBeli: document.getElementById('f-tgl').value,
      kode: document.getElementById('f-kode').value,
      brand: document.getElementById('f-brand').value,
      beratGram: Number(document.getElementById('f-berat').value),
      nominalBeli: Number(document.getElementById('f-nom').value),
    });
  }

  let SELL_NO = null;
  function openSell(kind){
    SELL_NO = null;
    const list = (kind==='SILVER'?DB.stockSilver:DB.stockLM).filter(r=>r['STATUS']!=='TERJUAL');
    showModal('<h3 style="margin-bottom:10px">+Jual Stock '+(kind==='SILVER'?'Silver King':'LM')+'</h3>' +
      list.map(r=>'<div class="stock-pick" onclick="SELL_NO=\\''+r['NO']+'\\';document.querySelectorAll(\\'.stock-pick\\').forEach(x=>x.classList.remove(\\'selected\\'));this.classList.add(\\'selected\\')"><span><strong>'+r['BRAND']+'</strong> · '+r['BERAT GRAM']+'g ('+r['KODE']+')</span><span>'+rp(r['NOMINAL BELI'])+'</span></div>').join('') +
      '<div class="field" style="margin-top:10px"><label>Harga Jual / Gram (Rp)</label><input id="s-harga" type="number"></div>' +
      '<div class="field"><label>Nama Pembeli</label><input id="s-pembeli"></div>' +
      '<div class="field"><label>Metode Bayar</label><select id="s-metode"><option>Transfer BCA</option><option>Transfer Mandiri</option><option>Transfer BRI</option><option>Cash / Tunai</option><option>QRIS</option><option>E-Wallet</option></select></div>' +
      '<div class="actions"><button class="btn" onclick="closeModal()">Batal</button><button class="btn primary" onclick="submitSell(\\''+kind+'\\')">Konfirmasi Jual & Nota</button></div>');
  }
  function submitSell(kind){
    if(!SELL_NO) return alert('Pilih item terlebih dahulu.');
    const h = Number(document.getElementById('s-harga').value);
    const p = document.getElementById('s-pembeli').value;
    const m = document.getElementById('s-metode').value;
    google.script.run.withSuccessHandler(res=>{
      showModal('<h3>NOTA PEMBELI</h3><p style="font-size:12px;color:#7d7058">Semurni Grand Wisata · '+res.nomorNota+'</p>' +
        '<div class="nota-box" style="margin-top:10px">' +
        '<p><strong>Pembeli:</strong> '+p+'</p><p><strong>Metode:</strong> '+res.metodeBayar+'</p><p><strong>Berat:</strong> '+res.beratGram+' g</p>' +
        '<div class="nota-total"><span>TOTAL BAYAR</span><span>'+rp(res.nominalJual)+'</span></div></div>' +
        '<div class="actions"><button class="btn dark" onclick="closeModal();refresh()">Selesai</button></div>');
    }).sellStockItem(kind, SELL_NO, h, p, m);
  }

  function openForm(type){
    if(type==='BEKASI'){
      showModal('<h3 style="margin-bottom:10px">Tambah Pengeluaran Bekasi</h3>' +
        '<div class="field"><label>Tanggal</label><input id="e-tgl" type="date" value="'+new Date().toISOString().slice(0,10)+'"></div>' +
        '<div class="field"><label>Kode Nota</label><input id="e-nota" placeholder="BKS-01"></div>' +
        '<div class="field"><label>Kategori</label><select id="e-kat"><option value="CASH">CASH</option><option value="TRANSFER">TRANSFER</option></select></div>' +
        '<div class="field"><label>Nominal (Rp)</label><input id="e-nom" type="number"></div>' +
        '<div class="field"><label>Keterangan</label><input id="e-ket"></div>' +
        '<div class="field"><label>Banyaknya</label><input id="e-byk" placeholder="2 pcs"></div>' +
        '<div class="field"><label>Harga Satuan (Rp)</label><input id="e-hs" type="number"></div>' +
        '<div class="actions"><button class="btn" onclick="closeModal()">Batal</button><button class="btn primary" onclick="google.script.run.withSuccessHandler(()=>{closeModal();refresh();}).addPengeluaran(\\'BEKASI\\',{tanggal:document.getElementById(\\'e-tgl\\').value,kodeNota:document.getElementById(\\'e-nota\\').value,kategori:document.getElementById(\\'e-kat\\').value,nominal:Number(document.getElementById(\\'e-nom\\').value),keterangan:document.getElementById(\\'e-ket\\').value,banyaknya:document.getElementById(\\'e-byk\\').value,hargaSatuan:Number(document.getElementById(\\'e-hs\\').value)})">Simpan</button></div>');
    } else if(type==='rekapan'){
      showModal('<h3 style="margin-bottom:10px">Tambah Rekapan Pembelian</h3>' +
        '<div class="field"><label>Tanggal</label><input id="r-tgl" type="date" value="'+new Date().toISOString().slice(0,10)+'"></div>' +
        '<div class="field"><label>Kode / No. Nota</label><input id="r-kode"></div>' +
        '<div class="field"><label>Kadar</label><input id="r-kadar" value="17"></div>' +
        '<div class="field"><label>Berat Kotor (g)</label><input id="r-bk" type="number" step="0.001"></div>' +
        '<div class="field"><label>Berat Bersih (g)</label><input id="r-bb" type="number" step="0.001"></div>' +
        '<div class="field"><label>Kategori</label><select id="r-kat"><option>PERHIASAN</option><option>LOGAM MULIA</option><option>TEMBAKAN</option></select></div>' +
        '<div class="field"><label>Nominal (Rp)</label><input id="r-nom" type="number"></div>' +
        '<div class="actions"><button class="btn" onclick="closeModal()">Batal</button><button class="btn primary" onclick="google.script.run.withSuccessHandler(res=>{closeModal();refresh();setTimeout(()=>showNotaPembelian(res.kode,res.tanggal),600);}).addRekapanPembelian({tanggal:document.getElementById(\\'r-tgl\\').value,kode:document.getElementById(\\'r-kode\\').value,kadar:document.getElementById(\\'r-kadar\\').value,beratKotor:Number(document.getElementById(\\'r-bk\\').value||document.getElementById(\\'r-bb\\').value),beratBersih:Number(document.getElementById(\\'r-bb\\').value),kategori:document.getElementById(\\'r-kat\\').value,nominal:Number(document.getElementById(\\'r-nom\\').value),pembayaranTransferAdmin:Number(document.getElementById(\\'r-nom\\').value)})">Simpan & Nota</button></div>');
    } else {
      showModal('<h3 style="margin-bottom:10px">Tambah Catatan Masak</h3>' +
        '<div class="field"><label>Tanggal</label><input id="c-tgl" type="date" value="'+new Date().toISOString().slice(0,10)+'"></div>' +
        '<div class="field"><label>Kode Masak</label><input id="c-kode" value="1"></div>' +
        '<div class="field"><label>Berat Masuk (g)</label><input id="c-in" type="number" step="0.001"></div>' +
        '<div class="field"><label>Berat Hasil 24K (g)</label><input id="c-out" type="number" step="0.001"></div>' +
        '<div class="field"><label>Harga Jual / g</label><input id="c-hj" type="number" value="2200000"></div>' +
        '<div class="actions"><button class="btn" onclick="closeModal()">Batal</button><button class="btn primary" onclick="google.script.run.withSuccessHandler(()=>{closeModal();refresh();}).addCatatanMasak({tanggal:document.getElementById(\\'c-tgl\\').value,kodeMasak:document.getElementById(\\'c-kode\\').value,beratMasuk:Number(document.getElementById(\\'c-in\\').value),beratHasil24k:Number(document.getElementById(\\'c-out\\').value),hargaJualPerGram:Number(document.getElementById(\\'c-hj\\').value)})">Simpan</button></div>');
    }
  }
  refresh();
</script>
</body>
</html>
`;
