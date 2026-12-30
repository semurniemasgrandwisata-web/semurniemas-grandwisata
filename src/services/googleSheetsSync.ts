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
import {
  isCashTopUp,
  normalizeBekasiCategory,
  parseExpenseSheetRows,
  repairStockItem,
  resolveStockStatusAndBuyer,
  sortRowsByDateAsc,
} from '../utils/calculations';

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
    cash: findMatchingSheet(sheetTitles, ['PENGELUARAN CASH', 'KAS CASH', 'CASH']),
    bekasi: findMatchingSheet(sheetTitles, ['PENGELUARAN BEKASI', 'KAS BEKASI', 'BEKASI']),
  };
}

function toISO(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  return ddmmyyyyToISO(trimmed);
}

function normHdr(raw: string | undefined): string {
  return String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9\s/+:]+/g, ' ')
    .replace(/\s+/g, ' ');
}

function findHeaderRow(
  rows: string[][],
  scoreFn: (headerNorm: string[]) => number
): { rowIndex: number; score: number } {
  const limit = Math.min(rows.length, 12);
  let best = { rowIndex: 0, score: 0 };
  for (let r = 0; r < limit; r += 1) {
    const score = scoreFn((rows[r] || []).map(normHdr));
    if (score > best.score) {
      best = { rowIndex: r, score };
    }
  }
  return best;
}

function findIdx(
  norm: string[],
  predicates: Array<(h: string) => boolean>,
  exclude: number[] = []
): number {
  for (const pred of predicates) {
    const idx = norm.findIndex((h, i) => h.length > 0 && !exclude.includes(i) && pred(h));
    if (idx !== -1) return idx;
  }
  return -1;
}

function isFooterSummary(text: string): boolean {
  const upper = String(text || '').trim().toUpperCase();
  if (!upper) return false;
  return /^(TOTAL|SUB\s*TOTAL|SUBTOTAL|GRAND\s*TOTAL|JUMLAH|SALDO\s*AKHIR|SISA\s*SALDO|RINGKASAN)\b/.test(
    upper
  );
}

function nonNegNum(val: string | undefined): number {
  const n = parseIndonesianNumber(val);
  return Number.isFinite(n) && n >= 0 ? n : Math.abs(n || 0);
}

function parsePurchasesRows(rows: string[][]): {
  items: GoldPurchase[];
  headerRowNumber: number;
  skippedRows: number;
  detectedColumns: string[];
  rawHeaderRow: string[];
} {
  const score = (norm: string[]) =>
    [
      findIdx(norm, [(h) => h === 'TANGGAL' || h === 'TGL']),
      findIdx(norm, [(h) => h === 'KODE' || h === 'KODE NOTA']),
      findIdx(norm, [(h) => h.includes('KADAR')]),
      findIdx(norm, [(h) => h.includes('BERSIH')]),
      findIdx(norm, [(h) => h === 'NOMINAL' || /\bNOMINAL\b/.test(h)]),
      findIdx(norm, [(h) => h.includes('KATEGORI')]),
      findIdx(norm, [(h) => /\bBANK\b/.test(h)]),
    ].filter((i) => i !== -1).length;

  const { rowIndex, score: hdrScore } = findHeaderRow(rows, score);
  const matched = hdrScore >= 3;
  const rawHeaderRow = matched ? rows[rowIndex] || [] : rows[0] || [];
  const norm = rawHeaderRow.map(normHdr);

  const idxNo = matched ? findIdx(norm, [(h) => h === 'NO' || h === 'NOMOR']) : 0;
  const idxTgl = matched
    ? findIdx(norm, [(h) => h === 'TANGGAL' || h === 'TGL', (h) => /\bTANGGAL\b/.test(h)])
    : 1;
  const idxKode = matched
    ? findIdx(norm, [(h) => h === 'KODE' || h === 'KODE NOTA', (h) => /\bKODE\b/.test(h) && !h.includes('MASAK')])
    : 2;
  const idxKadar = matched ? findIdx(norm, [(h) => h.includes('KADAR')]) : 3;
  const idxKotor = matched ? findIdx(norm, [(h) => h.includes('KOTOR')]) : 4;
  const idxBersih = matched ? findIdx(norm, [(h) => h.includes('BERSIH')]) : 5;
  const idxBatu = matched ? findIdx(norm, [(h) => h.includes('BATU') || h.includes('SELISIH')]) : 6;
  const idxKat = matched ? findIdx(norm, [(h) => h.includes('KATEGORI') || h.includes('JENIS')]) : 7;
  const idxNom = matched
    ? findIdx(norm, [
        (h) => h === 'NOMINAL' || h === 'NOMINAL BELI',
        (h) => /\bNOMINAL\b/.test(h) && !h.includes('CASH') && !h.includes('TRANSFER') && !h.includes('JUAL') && !h.includes('PEMBAYA'),
      ])
    : 8;
  const idxCash = matched
    ? findIdx(norm, [(h) => h.includes('CASH') || h.includes('TUNAI')])
    : 9;
  const idxTf = matched
    ? findIdx(norm, [(h) => h.includes('TRANSFER') || h.includes('TRANFER') || h.includes('ADMIN')])
    : 10;
  const idxJualOP = matched
    ? findIdx(norm, [(h) => h.includes('JUAL') || h.includes('O:P')])
    : 11;
  const idxKodeMasak = matched ? findIdx(norm, [(h) => h.includes('MASAK')]) : 12;
  const idxBank = matched ? findIdx(norm, [(h) => h === 'BANK', (h) => /\bBANK\b/.test(h)]) : 13;
  const idxNamaRek = matched
    ? findIdx(norm, [(h) => h.includes('NAMA REKENING') || h.includes('NAMA REK'), (h) => h.includes('ATAS NAMA')])
    : 14;
  const idxNoRek = matched
    ? findIdx(norm, [(h) => h.includes('NOMOR REKENING') || h.includes('NO REK') || h.includes('NO. REK')])
    : 15;
  const idxPengirim = matched
    ? findIdx(norm, [(h) => h.includes('PENGIRIM') || h.includes('SUMBER')])
    : 16;

  const detectedColumns = [
    idxTgl >= 0 ? 'TANGGAL' : '',
    idxKode >= 0 ? 'KODE' : '',
    idxKadar >= 0 ? 'KADAR' : '',
    idxKotor >= 0 ? 'BERAT KOTOR' : '',
    idxBersih >= 0 ? 'BERAT BERSIH' : '',
    idxNom >= 0 ? 'NOMINAL' : '',
    idxCash >= 0 ? 'CASH' : '',
    idxTf >= 0 ? 'TRANSFER' : '',
    idxBank >= 0 ? 'BANK' : '',
    idxNamaRek >= 0 ? 'NAMA REK' : '',
  ].filter(Boolean);

  const cell = (cols: string[], idx: number) => (idx >= 0 ? String(cols[idx] ?? '').trim() : '');
  const out: GoldPurchase[] = [];
  let skippedRows = 0;
  let lastTanggal = '';
  const startRow = matched ? rowIndex + 1 : 1;

  for (let i = startRow; i < rows.length; i += 1) {
    const cols = rows[i] || [];
    if (!cols.some((c) => String(c ?? '').trim().length > 0)) continue;
    const rawTgl = cell(cols, idxTgl);
    const rawKode = cell(cols, idxKode);
    const rawKat = cell(cols, idxKat);
    if (isFooterSummary(cell(cols, idxNo)) || isFooterSummary(rawTgl) || isFooterSummary(rawKode) || isFooterSummary(rawKat)) {
      skippedRows += 1;
      continue;
    }
    const parsedTgl = toISO(rawTgl);
    if (parsedTgl) lastTanggal = parsedTgl;

    const beratKotor = nonNegNum(cell(cols, idxKotor));
    const beratBersih = nonNegNum(cell(cols, idxBersih));
    const nominal = Math.round(nonNegNum(cell(cols, idxNom)));
    const pembayaranCash = Math.round(nonNegNum(cell(cols, idxCash)));
    const pembayaranTransferAdmin = Math.round(nonNegNum(cell(cols, idxTf)));

    if (!parsedTgl && !rawKode && beratBersih <= 0 && nominal <= 0) {
      skippedRows += 1;
      continue;
    }
    const tanggalISO = parsedTgl || lastTanggal || new Date().toISOString().slice(0, 10);
    const rawKadar = cell(cols, idxKadar);
    const cleanedKadar =
      rawKadar.includes('(') && !rawKadar.includes(')') ? `${rawKadar})` : rawKadar;
    const noParsed = Number.parseInt(cell(cols, idxNo).replace(/[^0-9]/g, ''), 10);
    const noVal = Number.isFinite(noParsed) && noParsed > 0 ? noParsed : out.length + 1;
    const selisihBatuRaw = nonNegNum(cell(cols, idxBatu));
    const selisihBatu = selisihBatuRaw > 0 ? selisihBatuRaw : Math.max(0, beratKotor - beratBersih);
    const safeKodeKey = (rawKode || `row${i}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || `r${i}`;

    out.push({
      id: `gs-rp-${noVal}-${tanggalISO}-${safeKodeKey}-${i}`,
      no: noVal,
      tanggal: tanggalISO,
      kode: rawKode,
      kadar: cleanedKadar,
      beratKotor: beratKotor || beratBersih,
      beratBersih,
      selisihBatu: Number(selisihBatu.toFixed(3)),
      kategori: (rawKat || 'PERHIASAN').toUpperCase(),
      nominal: nominal || pembayaranCash + pembayaranTransferAdmin,
      pembayaranCash,
      pembayaranTransferAdmin,
      nominalJualOP: Math.round(nonNegNum(cell(cols, idxJualOP))),
      kodeMasak: cell(cols, idxKodeMasak) || '1',
      bank: cell(cols, idxBank) || '-',
      namaRekening: cell(cols, idxNamaRek) || '-',
      nomorRekening: cell(cols, idxNoRek) || '-',
      rekeningPengirim: cell(cols, idxPengirim),
    });
  }
  return {
    items: sortRowsByDateAsc(out, (p) => p.tanggal),
    headerRowNumber: (matched ? rowIndex : 0) + 1,
    skippedRows,
    detectedColumns,
    rawHeaderRow,
  };
}

function parseCatatanRows(rows: string[][]): {
  items: CatatanMasak[];
  headerRowNumber: number;
  skippedRows: number;
  detectedColumns: string[];
} {
  const score = (norm: string[]) =>
    [
      findIdx(norm, [(h) => h === 'TANGGAL' || h === 'TGL']),
      findIdx(norm, [(h) => h.includes('MASAK') && h.includes('KODE')]),
      findIdx(norm, [(h) => h.includes('MASUK')]),
      findIdx(norm, [(h) => h.includes('HASIL') || h.includes('24K')]),
      findIdx(norm, [(h) => h.includes('MODAL')]),
      findIdx(norm, [(h) => h.includes('PENJUALAN')]),
      findIdx(norm, [(h) => h.includes('LABA')]),
    ].filter((i) => i !== -1).length;

  const { rowIndex, score: hdrScore } = findHeaderRow(rows, score);
  const matched = hdrScore >= 3;
  const norm = (matched ? rows[rowIndex] || [] : rows[0] || []).map(normHdr);

  const idxNo = matched ? findIdx(norm, [(h) => h === 'NO' || h === 'NOMOR']) : 0;
  const idxTgl = matched ? findIdx(norm, [(h) => h === 'TANGGAL' || h === 'TGL', (h) => /\bTANGGAL\b/.test(h)]) : 1;
  const idxKode = matched ? findIdx(norm, [(h) => h.includes('KODE')]) : 2;
  const idxMasuk = matched ? findIdx(norm, [(h) => h.includes('MASUK')]) : 3;
  const idxHasil = matched ? findIdx(norm, [(h) => h.includes('HASIL') || h.includes('24K')]) : 4;
  const idxSusutG = matched ? findIdx(norm, [(h) => h.includes('SUSUT') && !h.includes('%')]) : 5;
  const idxModal = matched ? findIdx(norm, [(h) => h.includes('MODAL')]) : 7;
  const idxBiaya = matched ? findIdx(norm, [(h) => h.includes('BIAYA')]) : 8;
  const idxHarga = matched ? findIdx(norm, [(h) => h.includes('HARGA')]) : 9;
  const idxJual = matched ? findIdx(norm, [(h) => h.includes('PENJUALAN') || h.includes('TOTAL JUAL')]) : 10;
  const idxLaba = matched ? findIdx(norm, [(h) => h.includes('LABA')]) : 11;
  const idxPembeli = matched ? findIdx(norm, [(h) => h.includes('PEMBELI')]) : 12;
  const idxKet = matched ? findIdx(norm, [(h) => h.includes('KETERANGAN') || h.includes('CATATAN')]) : 13;

  const detectedColumns = [
    idxTgl >= 0 ? 'TANGGAL' : '',
    idxKode >= 0 ? 'KODE MASAK' : '',
    idxMasuk >= 0 ? 'BERAT MASUK' : '',
    idxHasil >= 0 ? 'HASIL 24K' : '',
    idxModal >= 0 ? 'MODAL' : '',
    idxJual >= 0 ? 'PENJUALAN' : '',
    idxLaba >= 0 ? 'LABA' : '',
  ].filter(Boolean);

  const cell = (cols: string[], idx: number) => (idx >= 0 ? String(cols[idx] ?? '').trim() : '');
  const out: CatatanMasak[] = [];
  let skippedRows = 0;
  let lastTanggal = '';
  const startRow = matched ? rowIndex + 1 : 1;

  for (let i = startRow; i < rows.length; i += 1) {
    const cols = rows[i] || [];
    if (!cols.some((c) => String(c ?? '').trim().length > 0)) continue;
    const rawTgl = cell(cols, idxTgl);
    const rawKode = cell(cols, idxKode);
    if (isFooterSummary(cell(cols, idxNo)) || isFooterSummary(rawTgl) || isFooterSummary(rawKode)) {
      skippedRows += 1;
      continue;
    }
    const parsedTgl = toISO(rawTgl);
    if (parsedTgl) lastTanggal = parsedTgl;
    const beratMasuk = nonNegNum(cell(cols, idxMasuk));
    const beratHasil24k = nonNegNum(cell(cols, idxHasil));
    if (!parsedTgl && !rawKode && beratMasuk <= 0 && beratHasil24k <= 0) {
      skippedRows += 1;
      continue;
    }
    const noParsed = Number.parseInt(cell(cols, idxNo).replace(/[^0-9]/g, ''), 10);
    const no = Number.isFinite(noParsed) && noParsed > 0 ? noParsed : out.length + 1;
    const susutRaw = cell(cols, idxSusutG);
    const susutGram = susutRaw ? parseIndonesianNumber(susutRaw) : Math.max(0, beratMasuk - beratHasil24k);
    const susutPersen = beratMasuk > 0 ? (susutGram / beratMasuk) * 100 : 0;
    const modalEmas = Math.round(nonNegNum(cell(cols, idxModal)));
    const biayaMasak = Math.round(nonNegNum(cell(cols, idxBiaya)));
    const hargaJualPerGram = Math.round(nonNegNum(cell(cols, idxHarga)));
    const jualRaw = cell(cols, idxJual);
    const totalPenjualan = jualRaw
      ? Math.round(nonNegNum(jualRaw))
      : Math.round(beratHasil24k * hargaJualPerGram);
    const labaRaw = cell(cols, idxLaba);
    const labaBersih = labaRaw
      ? Math.round(parseIndonesianNumber(labaRaw))
      : totalPenjualan - modalEmas - biayaMasak;

    out.push({
      id: `gs-cm-${no}-${i}`,
      no,
      tanggal: parsedTgl || lastTanggal || new Date().toISOString().slice(0, 10),
      kodeMasak: rawKode || '1',
      beratMasuk,
      beratHasil24k,
      susutGram: Number(susutGram.toFixed(3)),
      susutPersen,
      modalEmas,
      biayaMasak,
      hargaJualPerGram,
      totalPenjualan,
      labaBersih,
      pembeli: cell(cols, idxPembeli),
      keterangan: cell(cols, idxKet),
    });
  }
  return {
    items: sortRowsByDateAsc(out, (c) => c.tanggal),
    headerRowNumber: (matched ? rowIndex : 0) + 1,
    skippedRows,
    detectedColumns,
  };
}

export function parseStockRows(
  rows: string[][],
  kind: StockKind
): {
  items: StockItem[];
  headerRowNumber: number;
  skippedRows: number;
  detectedColumns: string[];
} {
  const isPerGramHeader = (h: string) =>
    /(\/\s*G(?:R|RAM)?\b|\bPER\s*G(?:R|RAM)?\b|\bG(?:R|RAM)\b)/.test(h);

  const score = (norm: string[]) =>
    [
      findIdx(norm, [(h) => h.includes('TANGGAL') || h.includes('TGL')]),
      findIdx(norm, [(h) => h.includes('BRAND') || h.includes('MERK')]),
      findIdx(norm, [(h) => h.includes('BERAT')]),
      findIdx(norm, [(h) => h.includes('NOMINAL BELI') || h.includes('BELI')]),
      findIdx(norm, [(h) => h.includes('STATUS') || h.includes('KONDISI')]),
      findIdx(norm, [(h) => h.includes('KODE')]),
      findIdx(norm, [(h) => h.includes('JUAL') && isPerGramHeader(h)]),
      findIdx(norm, [(h) => h.includes('PEMBELI') || h.includes('BUYER')]),
    ].filter((i) => i !== -1).length;

  const { rowIndex, score: hdrScore } = findHeaderRow(rows, score);
  const matched = hdrScore >= 3;
  const norm = (matched ? rows[rowIndex] || [] : rows[0] || []).map(normHdr);

  const idxNo = matched ? findIdx(norm, [(h) => h === 'NO' || h === 'NOMOR']) : 0;
  const idxTglBeli = matched
    ? findIdx(norm, [
        (h) => h.includes('BELI') && (h.includes('TANGGAL') || h.includes('TGL')),
        (h) => /\b(TANGGAL|TGL)\b/.test(h) && !h.includes('JUAL') && !h.includes('TERJUAL'),
      ])
    : 1;
  const idxKode = matched ? findIdx(norm, [(h) => h.includes('KODE') && !h.includes('NOTA')]) : 2;
  const idxBrand = matched ? findIdx(norm, [(h) => h.includes('BRAND') || h.includes('MERK')]) : 3;
  const idxTahun = matched ? findIdx(norm, [(h) => h.includes('TAHUN') || h.includes('SERI')]) : 4;
  const idxBerat = matched
    ? findIdx(norm, [(h) => h.includes('BERAT') && !h.includes('HARGA') && !h.includes('JUAL') && !h.includes('BELI')])
    : 5;
  const idxKadar = matched ? findIdx(norm, [(h) => h.includes('KADAR')]) : 6;
  const idxHBeli = matched
    ? findIdx(norm, [
        (h) => (h.includes('BELI') || h === 'HB' || h.startsWith('HB ')) && isPerGramHeader(h),
        (h) => (h.includes('HARGA BELI') || h.includes('HRG BELI')) && !h.includes('TOTAL'),
        (h) => (h.includes('BELI') && !h.includes('NOMINAL') && !h.includes('TOTAL') && !h.includes('TGL') && !h.includes('TANGGAL')) && !h.includes('JUAL'),
      ])
    : 7;
  const idxNomBeli = matched
    ? findIdx(norm, [
        (h) => h.includes('NOMINAL BELI') || h.includes('TOTAL BELI') || h.includes('HARGA BELI TOTAL'),
        (h) => h === 'MODAL' || h === 'TOTAL MODAL',
      ], [idxHBeli].filter((x) => x !== -1))
    : 8;
  const idxSupplier = matched
    ? findIdx(norm, [(h) => h.includes('SUPPLIER') || h.includes('SUPLIER') || h.includes('TOKO')])
    : 9;
  const idxStatus = matched
    ? findIdx(norm, [
        (h) => h === 'STATUS' || h.includes('STATUS'),
        (h) => h.includes('KETERSEDIAAN') || h.includes('KONDISI') || h === 'STOK' || h === 'SOLD' || h.includes('TERJUAL / TERSEDIA') || h.includes('TERJUAL/TERSEDIA'),
      ])
    : 10;
  const idxTglJual = matched
    ? findIdx(norm, [
        (h) => (h.includes('TANGGAL') || h.includes('TGL') || h.includes('DATE')) && (h.includes('JUAL') || h.includes('SOLD')),
      ], [idxTglBeli].filter((x) => x !== -1))
    : 11;
  const idxHJual = matched
    ? findIdx(norm, [
        (h) => (h.includes('JUAL') || h === 'HJ' || h.startsWith('HJ ')) && isPerGramHeader(h) && !h.includes('TOTAL'),
        (h) => (h.includes('HARGA JUAL') || h.includes('HRG JUAL') || h.includes('NOMINAL JUAL')) && !h.includes('TOTAL') && isPerGramHeader(h),
        (h) => (h.includes('HARGA JUAL') || h.includes('HRG JUAL')) && !h.includes('TOTAL'),
        (h) => /^HJ(\s*\/\s*G(?:R|RAM)?)?$/.test(h) || /^JUAL\s*\/\s*G(?:R|RAM)?$/.test(h) || /^JUAL\s+PER\s+G(?:R|RAM)?$/.test(h),
      ], [idxHBeli, idxTglJual, idxStatus, idxNomBeli].filter((x) => x !== -1))
    : 12;
  const idxNomJual = matched
    ? findIdx(norm, [
        (h) =>
          (h.includes('NOMINAL JUAL') ||
            h.includes('NOMINAL TERJUAL') ||
            h.includes('TOTAL JUAL') ||
            h.includes('TOTAL PENJUALAN') ||
            h.includes('HARGA JUAL TOTAL') ||
            h.includes('TOTAL HARGA JUAL')) &&
          !isPerGramHeader(h),
        (h) =>
          (h.includes('PENJUALAN') || h.includes('OMSET') || h === 'TERJUAL' || h === 'JUAL') &&
          !isPerGramHeader(h),
      ], [idxNomBeli, idxHJual, idxTglJual, idxStatus].filter((x) => x !== -1))
    : 13;
  const idxPembeli = matched
    ? findIdx(norm, [
        (h) => h.includes('PEMBELI') || h.includes('BUYER') || h.includes('CUSTOMER') || h.includes('CLIENT'),
        (h) => h.includes('DIJUAL KE') || h.includes('JUAL KE') || h.includes('PENERIMA') || h.includes('TUJUAN') || h.includes('ATAS NAMA'),
        (h) => h === 'KETERANGAN' || h === 'KET' || h === 'NAMA',
      ], [idxSupplier, idxStatus, idxBrand].filter((x) => x !== -1))
    : 14;
  const idxLaba = matched ? findIdx(norm, [(h) => h.includes('LABA') || h.includes('PROFIT') || h.includes('UNTUNG')]) : 15;
  const idxMetode = matched ? findIdx(norm, [(h) => h.includes('METODE') || h.includes('BAYAR')]) : 16;
  const idxNota = matched ? findIdx(norm, [(h) => h.includes('NOTA')]) : 17;

  const detectedColumns = [
    idxTglBeli >= 0 ? 'TGL BELI' : '',
    idxKode >= 0 ? 'KODE' : '',
    idxBrand >= 0 ? 'BRAND' : '',
    idxBerat >= 0 ? 'BERAT' : '',
    idxNomBeli >= 0 ? 'NOMINAL BELI' : '',
    idxStatus >= 0 ? 'STATUS' : '',
    idxTglJual >= 0 ? 'TGL JUAL' : '',
    idxHJual >= 0 ? 'JUAL/G' : '',
    idxNomJual >= 0 ? 'NOMINAL JUAL' : '',
    idxPembeli >= 0 ? 'PEMBELI' : '',
    idxLaba >= 0 ? 'LABA' : '',
  ].filter(Boolean);

  const cell = (cols: string[], idx: number) => (idx >= 0 ? String(cols[idx] ?? '').trim() : '');
  const out: StockItem[] = [];
  let skippedRows = 0;
  let lastTanggal = '';
  const startRow = matched ? rowIndex + 1 : 1;

  for (let i = startRow; i < rows.length; i += 1) {
    const cols = rows[i] || [];
    if (!cols.some((c) => String(c ?? '').trim().length > 0)) continue;
    const rawTglBeli = cell(cols, idxTglBeli);
    const rawKode = cell(cols, idxKode);
    const rawBrand = cell(cols, idxBrand);
    if (isFooterSummary(cell(cols, idxNo)) || isFooterSummary(rawTglBeli) || isFooterSummary(rawKode) || isFooterSummary(rawBrand)) {
      skippedRows += 1;
      continue;
    }
    const parsedTglBeli = toISO(rawTglBeli);
    if (parsedTglBeli) lastTanggal = parsedTglBeli;
    const beratGram = nonNegNum(cell(cols, idxBerat));
    if (!parsedTglBeli && !rawKode && !rawBrand && beratGram <= 0) {
      skippedRows += 1;
      continue;
    }
    const noParsed = Number.parseInt(cell(cols, idxNo).replace(/[^0-9]/g, ''), 10);
    const no = Number.isFinite(noParsed) && noParsed > 0 ? noParsed : out.length + 1;
    const nominalBeli = Math.round(nonNegNum(cell(cols, idxNomBeli)));
    const hargaBeliRaw = cell(cols, idxHBeli);
    const hargaBeliPerGram = hargaBeliRaw
      ? Math.round(nonNegNum(hargaBeliRaw))
      : beratGram > 0
      ? Math.round(nominalBeli / beratGram)
      : nominalBeli;
    const tanggalJual = toISO(cell(cols, idxTglJual)) || undefined;
    const hargaJualRaw = cell(cols, idxHJual);
    const parsedHJNum = hargaJualRaw ? Math.round(nonNegNum(hargaJualRaw)) : 0;
    const nomJualRaw = cell(cols, idxNomJual);
    const parsedNJNum = nomJualRaw ? Math.round(nonNegNum(nomJualRaw)) : 0;

    let hargaJualPerGram = parsedHJNum > 0 ? parsedHJNum : undefined;
    let rawNomJualNum = parsedNJNum > 0 ? parsedNJNum : undefined;

    // If only a single "HARGA JUAL" column exists (no separate TOTAL JUAL column),
    // detect whether its value is total nominal or per-gram price for multi-gram bars.
    if (
      idxHJual >= 0 &&
      idxNomJual === -1 &&
      hargaJualPerGram !== undefined &&
      beratGram > 1.05 &&
      nominalBeli > 0 &&
      hargaJualPerGram >= nominalBeli * 0.55
    ) {
      rawNomJualNum = hargaJualPerGram;
      hargaJualPerGram = Math.round(rawNomJualNum / beratGram);
    }

    const { status, namaPembeli } = resolveStockStatusAndBuyer({
      rawStatus: cell(cols, idxStatus),
      rawBuyer: cell(cols, idxPembeli),
      tanggalJual,
      hargaJualPerGram,
      nominalJual: rawNomJualNum,
    });
    const nominalJual =
      rawNomJualNum !== undefined
        ? rawNomJualNum
        : status === 'TERJUAL' && hargaJualPerGram !== undefined && beratGram > 0
        ? Math.round(beratGram * hargaJualPerGram)
        : undefined;
    if (hargaJualPerGram === undefined && nominalJual !== undefined && beratGram > 0) {
      hargaJualPerGram = Math.round(nominalJual / beratGram);
    }
    const labaRaw = cell(cols, idxLaba);
    const laba = labaRaw
      ? Math.round(parseIndonesianNumber(labaRaw))
      : status === 'TERJUAL' && nominalJual !== undefined
      ? nominalJual - nominalBeli
      : undefined;

    out.push(
      repairStockItem({
        id: `gs-${kind.toLowerCase()}-${no}-${i}`,
        no,
        kind,
        tanggalBeli: parsedTglBeli || lastTanggal || new Date().toISOString().slice(0, 10),
        kode: rawKode || `${kind}-${no}`,
        brand: rawBrand || (kind === 'LM' ? 'Antam LM' : 'Silver King'),
        tahunSeri: cell(cols, idxTahun),
        beratGram,
        kadar: cell(cols, idxKadar) || (kind === 'LM' ? '99,99%' : '99,9%'),
        hargaBeliPerGram,
        nominalBeli,
        supplier: cell(cols, idxSupplier) || '-',
        status,
        tanggalJual,
        hargaJualPerGram,
        nominalJual,
        namaPembeli,
        laba,
        metodeBayarJual: cell(cols, idxMetode) || undefined,
        nomorNotaJual: cell(cols, idxNota) || undefined,
      })
    );
  }
  return {
    items: sortRowsByDateAsc(out, (s) => s.tanggalBeli),
    headerRowNumber: (matched ? rowIndex : 0) + 1,
    skippedRows,
    detectedColumns,
  };
}

function parseExpenseRows(rows: string[][], target: 'CASH' | 'BEKASI'): {
  items: ExpenseEntry[];
  nonEmptyDataRows: number;
  detectedColumns: string[];
  headerRowNumber: number;
} {
  const prefix = target === 'CASH' ? 'gs-cash' : 'gs-bekasi';
  const items = parseExpenseSheetRows(rows, target, prefix);
  // Count approximate skipped rows cleanly by scanning non-empty rows after row 0
  const hdrIdx = Math.max(
    0,
    rows.slice(0, 12).findIndex((r) => {
      const joined = (r || []).map(normHdr).join(' ');
      return (
        (joined.includes('TANGGAL') || joined.includes('TGL')) &&
        (joined.includes('KETERANGAN') ||
          joined.includes('URAIAN') ||
          joined.includes('BARANG') ||
          joined.includes('BANYAKNYA') ||
          joined.includes('HARGA SATUAN') ||
          joined.includes('NOMINAL') ||
          joined.includes('KELUAR'))
      );
    })
  );
  const nonEmptyDataRows = rows
    .slice(hdrIdx + 1)
    .filter((r) => (r || []).some((c) => String(c ?? '').trim().length > 0)).length;
  const hdrNorm = (rows[hdrIdx] || []).map(normHdr);
  const detectedColumns = [
    hdrNorm.some((h) => /\b(TANGGAL|TGL)\b/.test(h)) ? 'TANGGAL' : '',
    hdrNorm.some((h) => /\b(KODE|NOTA)\b/.test(h)) ? 'KODE NOTA' : '',
    hdrNorm.some((h) => /\b(KATEGORI|TIPE|METODE|PEMBAYARAN)\b/.test(h))
      ? target === 'CASH'
        ? 'TIPE'
        : 'KATEGORI'
      : '',
    hdrNorm.some((h) => /\b(KETERANGAN|URAIAN|KEPERLUAN|DESKRIPSI|BARANG|ITEM|KEBUTUHAN)\b/.test(h))
      ? 'KETERANGAN'
      : '',
    target === 'BEKASI'
      ? hdrNorm.some((h) => /\b(BANYAKNYA|BANYAK|QTY|QUANTITY|JML)\b/.test(h))
        ? 'BANYAKNYA'
        : ''
      : hdrNorm.some((h) => /\b(PENERIMA|SUMBER|TUJUAN|TOKO)\b/.test(h))
      ? 'SUMBER'
      : '',
    target === 'BEKASI' &&
    hdrNorm.some((h) => /\b(HARGA\s*SATUAN|HRG\s*SATUAN|HARGA\/SATUAN|HARGA\s*PCS|UNIT\s*PRICE)\b/.test(h))
      ? 'HARGA SATUAN'
      : '',
    hdrNorm.some((h) => /\b(MASUK|DEBIT|DEBET)\b/.test(h)) ? 'MASUK' : '',
    hdrNorm.some((h) => /\b(KELUAR|KREDIT)\b/.test(h)) ? 'KELUAR' : '',
    hdrNorm.some((h) => /\b(NOMINAL|JUMLAH|TOTAL)\b/.test(h)) ? 'NOMINAL' : '',
  ].filter(Boolean);
  return {
    items,
    nonEmptyDataRows,
    detectedColumns,
    headerRowNumber: hdrIdx + 1,
  };
}

export type SyncTabKey = 'rekapan' | 'catatan' | 'stockLM' | 'stockSilver' | 'cash' | 'bekasi';

export interface SheetPullDetail {
  key: SyncTabKey;
  label: string;
  sheetTitle: string;
  rowCount: number;
  skippedCount: number;
  headerRowNumber: number;
  detectedColumns: string[];
  headlineMetric: string;
  secondaryMetric: string;
  sampleRows: Array<{ col1: string; col2: string; col3: string; col4: string }>;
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
  details: SheetPullDetail[];
}

const fmtRp = (v: number) => `Rp ${Math.round(v || 0).toLocaleString('id-ID')}`;
const fmtGr = (v: number) =>
  `${(v || 0).toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 3 })} g`;

export async function pullLedgerFromSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTitles: string[]
): Promise<PullSyncResult> {
  const mapping = resolveSemurniSheetMapping(sheetTitles);
  const keysToFetch: Array<{ key: SyncTabKey; title: string }> = [];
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
    const safeRange = `'${item.title.replace(/'/g, "''")}'!A1:Z5000`;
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

  const result: PullSyncResult = { mapping, summary: [], details: [] };
  keysToFetch.forEach((item, idx) => {
    const rows = res.valueRanges?.[idx]?.values || [];
    if (item.key === 'rekapan') {
      const parsed = parsePurchasesRows(rows);
      result.purchases = parsed.items;
      const totNom = parsed.items.reduce((s, p) => s + p.nominal, 0);
      const totBersih = parsed.items.reduce((s, p) => s + p.beratBersih, 0);
      result.summary.push(`${item.title}: ${parsed.items.length} baris`);
      result.details.push({
        key: 'rekapan',
        label: '1. Rekapan Pembelian',
        sheetTitle: item.title,
        rowCount: parsed.items.length,
        skippedCount: parsed.skippedRows,
        headerRowNumber: parsed.headerRowNumber,
        detectedColumns: parsed.detectedColumns,
        headlineMetric: fmtRp(totNom),
        secondaryMetric: `Berat bersih ${fmtGr(totBersih)}`,
        sampleRows: parsed.items.slice(0, 3).map((p) => ({
          col1: formatDateID(p.tanggal),
          col2: `${p.kode || '-'} · ${p.kategori}`,
          col3: `${p.kadar || '-'} · ${fmtGr(p.beratBersih)}`,
          col4: fmtRp(p.nominal),
        })),
      });
    } else if (item.key === 'catatan') {
      const parsed = parseCatatanRows(rows);
      result.catatanMasak = parsed.items;
      const totHasil = parsed.items.reduce((s, c) => s + c.beratHasil24k, 0);
      const totLaba = parsed.items.reduce((s, c) => s + c.labaBersih, 0);
      result.summary.push(`${item.title}: ${parsed.items.length} baris`);
      result.details.push({
        key: 'catatan',
        label: '3. Catatan Masak',
        sheetTitle: item.title,
        rowCount: parsed.items.length,
        skippedCount: parsed.skippedRows,
        headerRowNumber: parsed.headerRowNumber,
        detectedColumns: parsed.detectedColumns,
        headlineMetric: fmtGr(totHasil),
        secondaryMetric: `Laba ${fmtRp(totLaba)}`,
        sampleRows: parsed.items.slice(0, 3).map((c) => ({
          col1: formatDateID(c.tanggal),
          col2: `Masak ${c.kodeMasak}`,
          col3: `${fmtGr(c.beratMasuk)} → ${fmtGr(c.beratHasil24k)}`,
          col4: fmtRp(c.labaBersih),
        })),
      });
    } else if (item.key === 'stockLM' || item.key === 'stockSilver') {
      const kind: StockKind = item.key === 'stockLM' ? 'LM' : 'SILVER';
      const parsed = parseStockRows(rows, kind);
      if (kind === 'LM') result.stockLM = parsed.items;
      else result.stockSilver = parsed.items;
      const avail = parsed.items.filter((s) => s.status === 'TERSEDIA').length;
      const sold = parsed.items.filter((s) => s.status === 'TERJUAL').length;
      const totModal = parsed.items.reduce((s, s2) => s + s2.nominalBeli, 0);
      result.summary.push(`${item.title}: ${parsed.items.length} baris`);
      result.details.push({
        key: item.key,
        label: kind === 'LM' ? '4. Stock LM' : '5. Stock Silver King',
        sheetTitle: item.title,
        rowCount: parsed.items.length,
        skippedCount: parsed.skippedRows,
        headerRowNumber: parsed.headerRowNumber,
        detectedColumns: parsed.detectedColumns,
        headlineMetric: `${avail} tersedia · ${sold} terjual`,
        secondaryMetric: `Modal ${fmtRp(totModal)}`,
        sampleRows: parsed.items.slice(0, 3).map((s) => ({
          col1: formatDateID(s.tanggalBeli),
          col2: `${s.brand} (${s.kode})`,
          col3: `${fmtGr(s.beratGram)} · ${s.status}${s.namaPembeli ? ` (${s.namaPembeli})` : ''}${s.hargaJualPerGram ? ` · ${fmtRp(s.hargaJualPerGram)}/g` : ''}`,
          col4: fmtRp(s.status === 'TERJUAL' && s.nominalJual ? s.nominalJual : s.nominalBeli),
        })),
      });
    } else if (item.key === 'cash') {
      const parsed = parseExpenseRows(rows, 'CASH');
      result.pengeluaranCash = parsed.items;
      const totIn = parsed.items.filter(isCashTopUp).reduce((s, e) => s + e.nominal, 0);
      const totOut = parsed.items.filter((e) => !isCashTopUp(e)).reduce((s, e) => s + e.nominal, 0);
      result.summary.push(`${item.title}: ${parsed.items.length} baris`);
      result.details.push({
        key: 'cash',
        label: '6. Pengeluaran Cash',
        sheetTitle: item.title,
        rowCount: parsed.items.length,
        skippedCount: Math.max(0, parsed.nonEmptyDataRows - parsed.items.length),
        headerRowNumber: parsed.headerRowNumber,
        detectedColumns: parsed.detectedColumns,
        headlineMetric: `Sisa ${fmtRp(totIn - totOut)}`,
        secondaryMetric: `+Saldo ${fmtRp(totIn)} · Keluar ${fmtRp(totOut)}`,
        sampleRows: parsed.items.slice(0, 3).map((e) => ({
          col1: formatDateID(e.tanggal),
          col2: isCashTopUp(e) ? '+ SALDO' : 'KELUAR',
          col3: e.keterangan,
          col4: `${isCashTopUp(e) ? '+' : ''}${fmtRp(e.nominal)}`,
        })),
      });
    } else if (item.key === 'bekasi') {
      const parsed = parseExpenseRows(rows, 'BEKASI');
      result.pengeluaranBekasi = parsed.items;
      const totCash = parsed.items
        .filter((e) => normalizeBekasiCategory(e.kategori) === 'CASH')
        .reduce((s, e) => s + e.nominal, 0);
      const totTf = parsed.items
        .filter((e) => normalizeBekasiCategory(e.kategori) === 'TRANSFER')
        .reduce((s, e) => s + e.nominal, 0);
      result.summary.push(`${item.title}: ${parsed.items.length} baris`);
      result.details.push({
        key: 'bekasi',
        label: '7. Pengeluaran Bekasi',
        sheetTitle: item.title,
        rowCount: parsed.items.length,
        skippedCount: Math.max(0, parsed.nonEmptyDataRows - parsed.items.length),
        headerRowNumber: parsed.headerRowNumber,
        detectedColumns: parsed.detectedColumns,
        headlineMetric: fmtRp(totCash + totTf),
        secondaryMetric: `CASH ${fmtRp(totCash)} · TRANSFER ${fmtRp(totTf)}`,
        sampleRows: parsed.items.slice(0, 3).map((e) => {
          const qtyLabel = e.banyaknya || (e.penerima && e.penerima !== '-' ? e.penerima : '');
          const hsLabel =
            typeof e.hargaSatuan === 'number' && e.hargaSatuan > 0
              ? ` @ ${fmtRp(e.hargaSatuan)}`
              : '';
          return {
            col1: formatDateID(e.tanggal),
            col2: normalizeBekasiCategory(e.kategori),
            col3: `${e.keterangan}${qtyLabel ? ` · ${qtyLabel}` : ''}${hsLabel}`,
            col4: fmtRp(e.nominal),
          };
        }),
      });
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
    const sortedPurchases = sortRowsByDateAsc(state.purchases, (p) => p.tanggal);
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
        ...sortedPurchases.map((p) => [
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
    summary.push(`${mapping.rekapan}: ${sortedPurchases.length} baris`);
  }

  if (mapping.catatan) {
    const sortedCatatan = sortRowsByDateAsc(state.catatanMasak, (c) => c.tanggal);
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
        ...sortedCatatan.map((c) => [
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
    summary.push(`${mapping.catatan}: ${sortedCatatan.length} baris`);
  }

  const pushStock = (title: string | null, items: StockItem[]) => {
    if (!title) return;
    const sortedItems = sortRowsByDateAsc(items, (s) => s.tanggalBeli);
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
        ...sortedItems.map((s) => [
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
    summary.push(`${title}: ${sortedItems.length} baris`);
  };

  pushStock(mapping.stockLM, state.stockLM);
  pushStock(mapping.stockSilver, state.stockSilver);

  const pushExpense = (title: string | null, items: ExpenseEntry[], target: 'CASH' | 'BEKASI') => {
    if (!title) return;
    const sortedItems = sortRowsByDateAsc(items, (e) => e.tanggal);
    if (target === 'CASH') {
      rangesToClear.push(`${qTitle(title)}!A1:H5000`);
      dataToWrite.push({
        range: `${qTitle(title)}!A1`,
        values: [
          ['NO', 'TANGGAL', 'KODE NOTA', 'TIPE', 'KETERANGAN', 'SUMBER', 'NOMINAL', 'CATATAN'],
          ...sortedItems.map((e) => [
            e.no,
            formatDateID(e.tanggal),
            e.kodeNota,
            e.tipe === 'TAMBAH_SALDO' ? 'TAMBAH SALDO' : 'KELUAR',
            e.keterangan,
            e.penerima,
            e.nominal,
            e.catatan,
          ]),
        ],
      });
    } else {
      rangesToClear.push(`${qTitle(title)}!A1:I5000`);
      dataToWrite.push({
        range: `${qTitle(title)}!A1`,
        values: [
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
          ...sortedItems.map((e) => [
            e.no,
            formatDateID(e.tanggal),
            e.kodeNota,
            String(e.kategori || '').toUpperCase().includes('TRAN') ? 'TRANSFER' : 'CASH',
            e.keterangan,
            e.banyaknya ?? (e.penerima && e.penerima !== '-' ? e.penerima : '-'),
            e.hargaSatuan && e.hargaSatuan > 0 ? e.hargaSatuan : '',
            e.nominal,
            e.catatan,
          ]),
        ],
      });
    }
    summary.push(`${title}: ${sortedItems.length} baris`);
  };

  pushExpense(mapping.cash, state.pengeluaranCash, 'CASH');
  pushExpense(mapping.bekasi, state.pengeluaranBekasi, 'BEKASI');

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
