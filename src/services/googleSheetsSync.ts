import {
  CatatanMasak,
  ExpenseEntry,
  GoldPurchase,
  LedgerState,
  StockItem,
  StockKind,
} from '../types/ledger';
import {
  ddmmyyyyToISO,
  formatDateID,
  parseIndonesianNumber,
} from '../utils/formatters';

export interface DriveSpreadsheetFile {
  id: string;
  name: string;
  modifiedTime?: string;
}

export interface SpreadsheetMeta {
  spreadsheetId: string;
  title: string;
  sheetTitles: string[];
}

export class AuthExpiredError extends Error {
  constructor(message = 'Sesi Google berakhir. Silakan masuk ulang dengan Google.') {
    super(message);
    this.name = 'AuthExpiredError';
  }
}

async function apiFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  if (res.status === 401) {
    throw new AuthExpiredError();
  }
  if (!res.ok) {
    let detail = '';
    try {
      const errBody = (await res.json()) as { error?: { message?: string } };
      detail = errBody?.error?.message || '';
    } catch {
      detail = await res.text();
    }
    throw new Error(detail || `Permintaan Google API gagal (${res.status}).`);
  }
  return (await res.json()) as T;
}

export async function listUserSpreadsheets(
  accessToken: string,
  searchTerm = ''
): Promise<DriveSpreadsheetFile[]> {
  const escaped = searchTerm.trim().replace(/'/g, "\\'");
  const q = escaped
    ? `mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and name contains '${escaped}'`
    : `mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`;
  const params = new URLSearchParams({
    q,
    pageSize: '25',
    orderBy: 'modifiedTime desc',
    fields: 'files(id,name,modifiedTime)',
  });
  const data = await apiFetch<{ files?: DriveSpreadsheetFile[] }>(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken
  );
  return data.files || [];
}

export async function fetchSpreadsheetMetadata(
  accessToken: string,
  spreadsheetId: string
): Promise<SpreadsheetMeta> {
  const data = await apiFetch<{
    spreadsheetId: string;
    properties?: { title?: string };
    sheets?: Array<{ properties?: { title?: string } }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}?fields=spreadsheetId,properties.title,sheets.properties.title`,
    accessToken
  );
  return {
    spreadsheetId: data.spreadsheetId,
    title: data.properties?.title || 'Spreadsheet Tanpa Judul',
    sheetTitles: (data.sheets || [])
      .map((s) => s.properties?.title || '')
      .filter(Boolean),
  };
}

function findMatchingSheet(sheetTitles: string[], candidates: string[]): string | null {
  const norm = (s: string) => s.trim().toUpperCase();
  for (const c of candidates) {
    const exact = sheetTitles.find((t) => norm(t) === norm(c));
    if (exact) return exact;
  }
  for (const c of candidates) {
    const partial = sheetTitles.find((t) => norm(t).includes(norm(c)));
    if (partial) return partial;
  }
  return null;
}

export interface SheetTabMapping {
  rekapan: string | null;
  asumsi: string | null;
  catatan: string | null;
  stockLM: string | null;
  stockSilver: string | null;
  cash: string | null;
  bekasi: string | null;
}

export function resolveSemurniSheetMapping(sheetTitles: string[]): SheetTabMapping {
  return {
    rekapan: findMatchingSheet(sheetTitles, ['REKAPAN PEMBELIAN EMAS', 'REKAPAN PEMBELIAN', 'REKAPAN']),
    asumsi: findMatchingSheet(sheetTitles, ['ASUMSI MASAK', 'ASUMSI']),
    catatan: findMatchingSheet(sheetTitles, ['CATATAN MASAK']),
    stockLM: findMatchingSheet(sheetTitles, ['STOCK LM', 'STOK LM']),
    stockSilver: findMatchingSheet(sheetTitles, ['STOCK SILVER KING', 'STOK SILVER', 'SILVER KING']),
    cash: findMatchingSheet(sheetTitles, ['PENGELUARAN CASH', 'CASH']),
    bekasi: findMatchingSheet(sheetTitles, ['PENGELUARAN BEKASI', 'BEKASI']),
  };
}

function toISO(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  return ddmmyyyyToISO(trimmed);
}

function parsePurchasesRows(rows: string[][]): GoldPurchase[] {
  const out: GoldPurchase[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const cols = rows[i] || [];
    const tanggalISO = toISO(cols[1] || '');
    if (!tanggalISO) continue;
    const rawKadar = (cols[3] || '').trim();
    const cleanedKadar =
      rawKadar.includes('(') && !rawKadar.includes(')') ? `${rawKadar})` : rawKadar;
    const noVal = Number.parseInt(cols[0] || '', 10) || out.length + 1;
    const beratKotor = parseIndonesianNumber(cols[4]);
    const beratBersih = parseIndonesianNumber(cols[5]);
    const selisihBatuRaw = parseIndonesianNumber(cols[6]);
    const selisihBatu = selisihBatuRaw > 0 ? selisihBatuRaw : Math.max(0, beratKotor - beratBersih);
    out.push({
      id: `gs-rp-${noVal}-${tanggalISO}-${cols[2] || i}`,
      no: noVal,
      tanggal: tanggalISO,
      kode: (cols[2] || '').trim(),
      kadar: cleanedKadar,
      beratKotor,
      beratBersih,
      selisihBatu: Number(selisihBatu.toFixed(3)),
      kategori: (cols[7] || 'PERHIASAN').trim().toUpperCase(),
      nominal: parseIndonesianNumber(cols[8]),
      pembayaranCash: parseIndonesianNumber(cols[9]),
      pembayaranTransferAdmin: parseIndonesianNumber(cols[10]),
      nominalJualOP: parseIndonesianNumber(cols[11]),
      kodeMasak: (cols[12] || '1').trim(),
      bank: (cols[13] || '-').trim(),
      namaRekening: (cols[14] || '-').trim(),
      nomorRekening: (cols[15] || '-').trim(),
      rekeningPengirim: (cols[16] || '').trim(),
    });
  }
  return out;
}

function parseCatatanRows(rows: string[][]): CatatanMasak[] {
  const out: CatatanMasak[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const cols = rows[i] || [];
    const tanggal = toISO(cols[1] || '');
    if (!tanggal && !cols[2]) continue;
    const no = Number.parseInt(cols[0] || '', 10) || out.length + 1;
    const beratMasuk = parseIndonesianNumber(cols[3]);
    const beratHasil24k = parseIndonesianNumber(cols[4]);
    const susutGram = cols[5]
      ? parseIndonesianNumber(cols[5])
      : Math.max(0, beratMasuk - beratHasil24k);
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

    out.push({
      id: `gs-cm-${no}-${i}`,
      no,
      tanggal: tanggal || new Date().toISOString().slice(0, 10),
      kodeMasak: (cols[2] || '1').trim(),
      beratMasuk,
      beratHasil24k,
      susutGram: Number(susutGram.toFixed(3)),
      susutPersen,
      modalEmas,
      biayaMasak,
      hargaJualPerGram,
      totalPenjualan,
      labaBersih,
      pembeli: (cols[12] || '').trim(),
      keterangan: (cols[13] || '').trim(),
    });
  }
  return out;
}

function parseStockRows(rows: string[][], kind: StockKind): StockItem[] {
  const out: StockItem[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const cols = rows[i] || [];
    const tanggalBeli = toISO(cols[1] || '');
    if (!tanggalBeli && !cols[2]) continue;
    const no = Number.parseInt(cols[0] || '', 10) || out.length + 1;
    const beratGram = parseIndonesianNumber(cols[5]);
    const nominalBeli = parseIndonesianNumber(cols[8]);
    const hargaBeliPerGram = cols[7]
      ? parseIndonesianNumber(cols[7])
      : beratGram > 0
      ? Math.round(nominalBeli / beratGram)
      : nominalBeli;
    const rawStatus = (cols[10] || 'TERSEDIA').toUpperCase();
    const status = rawStatus.includes('TERJUAL') ? 'TERJUAL' : 'TERSEDIA';
    const tanggalJual = toISO(cols[11] || '') || undefined;
    const hargaJualPerGram = cols[12] ? parseIndonesianNumber(cols[12]) : undefined;
    const nominalJual = cols[13]
      ? parseIndonesianNumber(cols[13])
      : status === 'TERJUAL' && hargaJualPerGram
      ? Math.round(beratGram * hargaJualPerGram)
      : undefined;
    const laba = cols[15]
      ? parseIndonesianNumber(cols[15])
      : status === 'TERJUAL' && nominalJual !== undefined
      ? nominalJual - nominalBeli
      : undefined;

    out.push({
      id: `gs-${kind.toLowerCase()}-${no}-${i}`,
      no,
      kind,
      tanggalBeli: tanggalBeli || new Date().toISOString().slice(0, 10),
      kode: (cols[2] || `${kind}-${no}`).trim(),
      brand: (cols[3] || (kind === 'LM' ? 'Antam LM' : 'Silver King')).trim(),
      tahunSeri: (cols[4] || '').trim(),
      beratGram,
      kadar: (cols[6] || (kind === 'LM' ? '99,99%' : '99,9%')).trim(),
      hargaBeliPerGram,
      nominalBeli,
      supplier: (cols[9] || '-').trim(),
      status,
      tanggalJual,
      hargaJualPerGram,
      nominalJual,
      namaPembeli: (cols[14] || '').trim() || undefined,
      laba,
      metodeBayarJual: (cols[16] || '').trim() || undefined,
      nomorNotaJual: (cols[17] || '').trim() || undefined,
    });
  }
  return out;
}

function parseExpenseRows(rows: string[][], target: 'CASH' | 'BEKASI'): ExpenseEntry[] {
  const out: ExpenseEntry[] = [];
  for (let i = 1; i < rows.length; i += 1) {
    const cols = rows[i] || [];
    const tanggal = toISO(cols[1] || '');
    const nominal = parseIndonesianNumber(cols[6]);
    if (!tanggal && !cols[4] && nominal <= 0) continue;
    const no = Number.parseInt(cols[0] || '', 10) || out.length + 1;
    out.push({
      id: `gs-${target.toLowerCase()}-${no}-${i}`,
      no,
      tanggal: tanggal || new Date().toISOString().slice(0, 10),
      kodeNota: (cols[2] || '-').trim(),
      kategori: (cols[3] || 'Operasional').trim(),
      keterangan: (cols[4] || 'Pengeluaran').trim(),
      penerima: (cols[5] || '-').trim(),
      nominal,
      catatan: (cols[7] || '').trim(),
    });
  }
  return out;
}

export interface PullSyncResult {
  mapping: SheetTabMapping;
  purchases?: GoldPurchase[];
  catatanMasak?: CatatanMasak[];
  stockLM?: StockItem[];
  stockSilver?: StockItem[];
  pengeluaranCash?: ExpenseEntry[];
  pengeluaranBekasi?: ExpenseEntry[];
  summary: string[];
}

export async function pullLedgerFromSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTitles: string[]
): Promise<PullSyncResult> {
  const mapping = resolveSemurniSheetMapping(sheetTitles);
  const keysToFetch: Array<{ key: keyof SheetTabMapping; title: string }> = [];
  if (mapping.rekapan) keysToFetch.push({ key: 'rekapan', title: mapping.rekapan });
  if (mapping.catatan) keysToFetch.push({ key: 'catatan', title: mapping.catatan });
  if (mapping.stockLM) keysToFetch.push({ key: 'stockLM', title: mapping.stockLM });
  if (mapping.stockSilver) keysToFetch.push({ key: 'stockSilver', title: mapping.stockSilver });
  if (mapping.cash) keysToFetch.push({ key: 'cash', title: mapping.cash });
  if (mapping.bekasi) keysToFetch.push({ key: 'bekasi', title: mapping.bekasi });

  if (keysToFetch.length === 0) {
    throw new Error(
      'Tidak ditemukan tab spreadsheet yang cocok (REKAPAN PEMBELIAN EMAS, CATATAN MASAK, STOCK LM, STOCK SILVER KING, PENGELUARAN CASH, atau PENGELUARAN BEKASI).'
    );
  }

  const params = new URLSearchParams({ valueRenderOption: 'FORMATTED_VALUE' });
  for (const item of keysToFetch) {
    const safeRange = `'${item.title.replace(/'/g, "''")}'!A1:R5000`;
    params.append('ranges', safeRange);
  }

  const res = await apiFetch<{
    valueRanges?: Array<{ range?: string; values?: string[][] }>;
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchGet?${params.toString()}`,
    accessToken
  );

  const result: PullSyncResult = { mapping, summary: [] };
  keysToFetch.forEach((item, idx) => {
    const rows = res.valueRanges?.[idx]?.values || [];
    if (item.key === 'rekapan') {
      result.purchases = parsePurchasesRows(rows);
      result.summary.push(`${item.title}: ${result.purchases.length} baris`);
    } else if (item.key === 'catatan') {
      result.catatanMasak = parseCatatanRows(rows);
      result.summary.push(`${item.title}: ${result.catatanMasak.length} baris`);
    } else if (item.key === 'stockLM') {
      result.stockLM = parseStockRows(rows, 'LM');
      result.summary.push(`${item.title}: ${result.stockLM.length} baris`);
    } else if (item.key === 'stockSilver') {
      result.stockSilver = parseStockRows(rows, 'SILVER');
      result.summary.push(`${item.title}: ${result.stockSilver.length} baris`);
    } else if (item.key === 'cash') {
      result.pengeluaranCash = parseExpenseRows(rows, 'CASH');
      result.summary.push(`${item.title}: ${result.pengeluaranCash.length} baris`);
    } else if (item.key === 'bekasi') {
      result.pengeluaranBekasi = parseExpenseRows(rows, 'BEKASI');
      result.summary.push(`${item.title}: ${result.pengeluaranBekasi.length} baris`);
    }
  });

  return result;
}

export async function pushLedgerToSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTitles: string[],
  state: LedgerState
): Promise<string[]> {
  const mapping = resolveSemurniSheetMapping(sheetTitles);
  const dataToWrite: Array<{ range: string; values: Array<Array<string | number>> }> = [];
  const rangesToClear: string[] = [];
  const summary: string[] = [];

  const qTitle = (t: string) => `'${t.replace(/'/g, "''")}'`;

  if (mapping.rekapan) {
    rangesToClear.push(`${qTitle(mapping.rekapan)}!A1:Q5000`);
    dataToWrite.push({
      range: `${qTitle(mapping.rekapan)}!A1`,
      values: [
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
          'NOMINAL PEMBAYAYAN CASH',
          'NOMINAL PEMBAYAYARAN TRANSFER +ADMIN',
          'NOMINAL JUAL +O:P',
          'KODE MASAK',
          'BANK',
          'NAMA REKENING',
          'NOMOR REKENING',
          'REKENING PENGIRIM',
        ],
        ...state.purchases.map((p) => [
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
        ]),
      ],
    });
    summary.push(`${mapping.rekapan}: ${state.purchases.length} baris`);
  }

  if (mapping.catatan) {
    rangesToClear.push(`${qTitle(mapping.catatan)}!A1:N5000`);
    dataToWrite.push({
      range: `${qTitle(mapping.catatan)}!A1`,
      values: [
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
        ...state.catatanMasak.map((c) => [
          c.no,
          formatDateID(c.tanggal),
          c.kodeMasak,
          c.beratMasuk,
          c.beratHasil24k,
          c.susutGram,
          Number(c.susutPersen.toFixed(2)),
          c.modalEmas,
          c.biayaMasak,
          c.hargaJualPerGram,
          c.totalPenjualan,
          c.labaBersih,
          c.pembeli,
          c.keterangan,
        ]),
      ],
    });
    summary.push(`${mapping.catatan}: ${state.catatanMasak.length} baris`);
  }

  const pushStock = (title: string | null, items: StockItem[]) => {
    if (!title) return;
    rangesToClear.push(`${qTitle(title)}!A1:R5000`);
    dataToWrite.push({
      range: `${qTitle(title)}!A1`,
      values: [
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
        ...items.map((s) => [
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
        ]),
      ],
    });
    summary.push(`${title}: ${items.length} baris`);
  };

  pushStock(mapping.stockLM, state.stockLM);
  pushStock(mapping.stockSilver, state.stockSilver);

  const pushExpense = (title: string | null, items: ExpenseEntry[]) => {
    if (!title) return;
    rangesToClear.push(`${qTitle(title)}!A1:H5000`);
    dataToWrite.push({
      range: `${qTitle(title)}!A1`,
      values: [
        ['NO', 'TANGGAL', 'KODE NOTA', 'KATEGORI', 'KETERANGAN', 'PENERIMA', 'NOMINAL', 'CATATAN'],
        ...items.map((e) => [
          e.no,
          formatDateID(e.tanggal),
          e.kodeNota,
          e.kategori,
          e.keterangan,
          e.penerima,
          e.nominal,
          e.catatan,
        ]),
      ],
    });
    summary.push(`${title}: ${items.length} baris`);
  };

  pushExpense(mapping.cash, state.pengeluaranCash);
  pushExpense(mapping.bekasi, state.pengeluaranBekasi);

  if (dataToWrite.length === 0) {
    throw new Error('Tidak ditemukan tab spreadsheet yang cocok untuk disinkronkan.');
  }

  // Clear old rows first so deleted records don't linger
  await apiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchClear`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({ ranges: rangesToClear }),
    }
  );

  await apiFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
      spreadsheetId
    )}/values:batchUpdate`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        valueInputOption: 'USER_ENTERED',
        data: dataToWrite,
      }),
    }
  );

  return summary;
}
