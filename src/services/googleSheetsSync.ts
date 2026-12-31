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
    if (res.status === 403) {
      throw new Error(
        detail.toLowerCase().includes('permission') ||
          detail.toLowerCase().includes('access') ||
          detail.toLowerCase().includes('caller does not have') ||
          !detail
          ? 'Akun Gmail ini belum memiliki izin akses ke file spreadsheet tersebut. Bagikan spreadsheet ke email ini sebagai Editor atau klik Ganti Akun Google.'
          : `${detail} (Pastikan spreadsheet sudah dibagikan ke akun Gmail ini sebagai Editor.)`
      );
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

export function columnIndexToA1(index: number): string {
  let n = index;
  let col = '';
  while (n >= 0) {
    col = String.fromCharCode((n % 26) + 65) + col;
    n = Math.floor(n / 26) - 1;
  }
  return col;
}

function asSheetsTextPreserveLeadingZero(val: string | undefined): string {
  const s = String(val ?? '').trim();
  if (!s) return '';
  if (/^0\d+$/.test(s)) return `'${s}`;
  return s;
}

function isFormulaCell(raw: unknown): boolean {
  return typeof raw === 'string' && raw.trim().startsWith('=');
}

function normKeyPart(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');
}

function normKeyDate(raw: string): string {
  return toISO(raw) || normKeyPart(raw);
}

function normKeyNum(raw: unknown): string {
  if (typeof raw === 'number') return String(Math.round(raw * 1000));
  const n = nonNegNum(String(raw ?? ''));
  return String(Math.round(n * 1000));
}

export interface SheetColumnSpec<T> {
  key: string;
  defaultHeader: string;
  predicates: Array<(h: string) => boolean>;
  excludePredicates?: Array<(h: string) => boolean>;
  value: (row: T, targetNo: number) => string | number;
  preserveExistingNumber?: boolean;
  isCoreDataColumn?: boolean;
}

export interface SheetWriteCell {
  rowIndex: number; // 0-based
  colIndex: number; // 0-based
  value: string | number;
}

export interface NonDestructiveTabPlan {
  sheetTitle: string;
  sheetExistsWithHeaders: boolean;
  headerRowIndex: number;
  footerRowIndex: number; // -1 if no footer/summary row
  referenceRowIndex: number; // last existing data row to inherit format, validation & formulas from (-1 if none)
  maxColumnCount: number; // column width of header/reference row
  formulaColumnIndicesFromAbove: number[]; // columns containing =FORMULA in referenceRowIndex
  existingRowCount: number;
  newRowCount: number;
  insertRowsBeforeFooter: number;
  insertAtRowIndex: number;
  preservedFormulaCount: number;
  skippedUnmatchedColumns: string[];
  copyFormatTargets: number[]; // target 0-based row indices inheriting format & validation from referenceRowIndex
  copyFormulaTargets: Array<{ rowIndex: number; colIndex: number }>; // target cells inheriting =FORMULA from referenceRowIndex
  defaultHeaderWrite?: { rowIndex: number; values: string[] };
  writes: SheetWriteCell[];
}

export function planNonDestructiveTabPush<T>(params: {
  sheetTitle: string;
  formulaRows: string[][];
  formattedRows: string[][];
  specs: Array<SheetColumnSpec<T>>;
  appRows: T[];
  minHeaderScore?: number;
  appKeyFn: (row: T) => string;
  sheetKeyFn: (formattedRow: string[], colMap: Record<string, number>) => string;
  isRowFooterFn?: (formattedRow: string[], colMap: Record<string, number>) => boolean;
}): NonDestructiveTabPlan {
  const {
    sheetTitle,
    formulaRows,
    formattedRows,
    specs,
    appRows,
    minHeaderScore = 2,
    appKeyFn,
    sheetKeyFn,
    isRowFooterFn,
  } = params;

  const maxLen = Math.max(formulaRows.length, formattedRows.length);

  // Completely blank sheet: write default headers + all app rows once
  if (maxLen === 0) {
    const writes: SheetWriteCell[] = [];
    appRows.forEach((row, rIdx) => {
      specs.forEach((spec, cIdx) => {
        const val = spec.value(row, rIdx + 1);
        if (val !== '') {
          writes.push({ rowIndex: rIdx + 1, colIndex: cIdx, value: val });
        }
      });
    });
    return {
      sheetTitle,
      sheetExistsWithHeaders: false,
      headerRowIndex: 0,
      footerRowIndex: -1,
      referenceRowIndex: -1,
      maxColumnCount: specs.length,
      formulaColumnIndicesFromAbove: [],
      existingRowCount: 0,
      newRowCount: appRows.length,
      insertRowsBeforeFooter: 0,
      insertAtRowIndex: -1,
      preservedFormulaCount: 0,
      skippedUnmatchedColumns: [],
      copyFormatTargets: [],
      copyFormulaTargets: [],
      defaultHeaderWrite: {
        rowIndex: 0,
        values: specs.map((s) => s.defaultHeader),
      },
      writes,
    };
  }

  // Locate header row using spec predicates
  const scoreRow = (norm: string[]) => {
    let score = 0;
    const used = new Set<number>();
    for (const spec of specs) {
      const idx = findIdx(
        norm,
        spec.predicates.map((pred) => (h: string) => {
          if (spec.excludePredicates?.some((ex) => ex(h))) return false;
          return pred(h);
        }),
        Array.from(used)
      );
      if (idx !== -1) {
        used.add(idx);
        score += 1;
      }
    }
    return score;
  };

  const { rowIndex: headerRowIndex, score: hdrScore } = findHeaderRow(formattedRows, scoreRow);
  const sheetExistsWithHeaders = hdrScore >= minHeaderScore;
  const headerNorm = (formattedRows[headerRowIndex] || formulaRows[headerRowIndex] || []).map(
    normHdr
  );

  const colMap: Record<string, number> = {};
  const claimedCols = new Set<number>();
  const skippedUnmatchedColumns: string[] = [];

  if (sheetExistsWithHeaders) {
    // Match exact/specific specs first in declared order
    for (const spec of specs) {
      const idx = findIdx(
        headerNorm,
        spec.predicates.map((pred) => (h: string) => {
          if (spec.excludePredicates?.some((ex) => ex(h))) return false;
          return pred(h);
        }),
        Array.from(claimedCols)
      );
      if (idx !== -1) {
        colMap[spec.key] = idx;
        claimedCols.add(idx);
      } else {
        skippedUnmatchedColumns.push(spec.defaultHeader);
      }
    }
  } else {
    // Fallback to positional default mapping only if header row could not be detected
    specs.forEach((spec, idx) => {
      colMap[spec.key] = idx;
    });
  }

  const coreColIndices = specs
    .filter((s) => s.isCoreDataColumn)
    .map((s) => colMap[s.key])
    .filter((i): i is number => typeof i === 'number' && i >= 0);

  let footerRowIndex = -1;
  let lastDataRowIndex = headerRowIndex;
  let preservedFormulaCount = 0;
  let existingRowCount = 0;
  const existingKeyCounts = new Map<string, number>();
  const availableTemplateRows: number[] = [];

  for (let r = headerRowIndex + 1; r < maxLen; r += 1) {
    const fRow = formulaRows[r] || [];
    const dispRow = formattedRows[r] || [];

    // Check summary/footer row (TOTAL / JUMLAH / SALDO AKHIR / etc.)
    const rowLooksFooter = isRowFooterFn
      ? isRowFooterFn(dispRow, colMap)
      : dispRow.slice(0, 4).some((c) => isFooterSummary(String(c ?? '')));

    if (rowLooksFooter) {
      footerRowIndex = r;
      break;
    }

    for (let c = 0; c < fRow.length; c += 1) {
      if (isFormulaCell(fRow[c])) preservedFormulaCount += 1;
    }

    const hasCoreData = coreColIndices.some((cIdx) => {
      const dispVal = String(dispRow[cIdx] ?? '').trim();
      const rawVal = String(fRow[cIdx] ?? '').trim();
      if (!dispVal && !rawVal) return false;
      // Ignore pure formula placeholders evaluating to blank/zero when checking if a row is empty template
      if (isFormulaCell(rawVal) && (!dispVal || /^[-0.,\sRP]+$/i.test(dispVal))) return false;
      return true;
    });

    if (hasCoreData) {
      lastDataRowIndex = r;
      existingRowCount += 1;
      const key = sheetKeyFn(dispRow, colMap);
      if (key) {
        existingKeyCounts.set(key, (existingKeyCounts.get(key) || 0) + 1);
      }
    } else {
      // Pre-numbered or formula-bearing blank row we can safely fill without overwriting formulas
      availableTemplateRows.push(r);
    }
  }

  // Only push genuinely new app rows (multiset difference keeps duplicate-legit rows accurate)
  const remainingExisting = new Map(existingKeyCounts);
  const newAppRows: T[] = [];
  for (const row of appRows) {
    const key = appKeyFn(row);
    const left = remainingExisting.get(key) || 0;
    if (left > 0) {
      remainingExisting.set(key, left - 1);
      continue;
    }
    newAppRows.push(row);
  }

  const writes: SheetWriteCell[] = [];
  let insertRowsBeforeFooter = 0;
  let insertAtRowIndex = -1;

  // Compute max existing NO so appended rows continue cleanly
  const noColIdx = colMap['no'];
  let runningNo = existingRowCount;
  if (typeof noColIdx === 'number' && noColIdx >= 0) {
    for (let r = headerRowIndex + 1; r <= lastDataRowIndex; r += 1) {
      const n = Number.parseInt(
        String(formattedRows[r]?.[noColIdx] ?? '').replace(/[^0-9]/g, ''),
        10
      );
      if (Number.isFinite(n) && n > runningNo) runningNo = n;
    }
  }

  // Split new rows into those filling template rows vs rows appended/inserted
  const templateCandidates = availableTemplateRows.filter((r) => r > lastDataRowIndex);
  const lastTemplateRow =
    templateCandidates.length > 0
      ? templateCandidates[templateCandidates.length - 1]
      : lastDataRowIndex;
  let nextAppendRow =
    footerRowIndex !== -1
      ? footerRowIndex
      : Math.max(lastDataRowIndex + 1, lastTemplateRow + 1);
  const rowsToInsertCount = Math.max(
    0,
    footerRowIndex !== -1 ? newAppRows.length - templateCandidates.length : 0
  );
  if (rowsToInsertCount > 0 && footerRowIndex !== -1) {
    insertRowsBeforeFooter = rowsToInsertCount;
    insertAtRowIndex = footerRowIndex;
  }

  // Inspect the row immediately above newly written rows to inherit its exact column flow, formulas & formatting
  const referenceRowIndex = existingRowCount > 0 ? lastDataRowIndex : -1;
  const referenceFormulaRow = referenceRowIndex >= 0 ? formulaRows[referenceRowIndex] || [] : [];
  const headerLen = Math.max(
    (formattedRows[headerRowIndex] || []).length,
    (formulaRows[headerRowIndex] || []).length
  );
  const maxColumnCount = Math.max(headerLen, referenceFormulaRow.length, specs.length);
  const formulaColsAbove = new Set<number>();
  if (referenceRowIndex >= 0) {
    for (let c = 0; c < referenceFormulaRow.length; c += 1) {
      if (isFormulaCell(referenceFormulaRow[c])) {
        formulaColsAbove.add(c);
      }
    }
  }
  const formulaColumnIndicesFromAbove = Array.from(formulaColsAbove).sort((a, b) => a - b);

  const copyFormatTargets: number[] = [];
  const copyFormulaTargets: Array<{ rowIndex: number; colIndex: number }> = [];

  let usedTemplateCount = 0;
  for (let i = 0; i < newAppRows.length; i += 1) {
    const item = newAppRows[i];
    let targetRowIndex: number;
    let isInsertedRow = false;

    if (usedTemplateCount < templateCandidates.length) {
      targetRowIndex = templateCandidates[usedTemplateCount];
      usedTemplateCount += 1;
    } else {
      targetRowIndex = nextAppendRow;
      nextAppendRow += 1;
      isInsertedRow = insertRowsBeforeFooter > 0 && targetRowIndex >= insertAtRowIndex;
    }

    if (referenceRowIndex >= 0) {
      copyFormatTargets.push(targetRowIndex);
    }

    runningNo += 1;
    const fRow = isInsertedRow ? [] : formulaRows[targetRowIndex] || [];

    // Copy ANY formula column present in the row above (including custom user columns not in specs)
    for (const fColIdx of formulaColumnIndicesFromAbove) {
      const existingCell = fRow[fColIdx];
      if (!isFormulaCell(existingCell)) {
        copyFormulaTargets.push({ rowIndex: targetRowIndex, colIndex: fColIdx });
        preservedFormulaCount += 1;
      }
    }

    for (const spec of specs) {
      const colIdx = colMap[spec.key];
      if (typeof colIdx !== 'number' || colIdx < 0) continue;

      const existingCell = fRow[colIdx];
      // NEVER overwrite formula cells or columns that use a formula in the row above!
      if (isFormulaCell(existingCell) || formulaColsAbove.has(colIdx)) {
        if (isFormulaCell(existingCell)) preservedFormulaCount += 1;
        continue;
      }

      // Preserve pre-numbered NO column values on template rows
      if (spec.preserveExistingNumber && String(existingCell ?? '').trim().length > 0) {
        continue;
      }

      const nextVal = spec.value(item, runningNo);
      if (nextVal === '') continue;

      // Never overwrite an already populated non-empty cell on a template row
      if (!isInsertedRow && String(existingCell ?? '').trim().length > 0) {
        continue;
      }

      writes.push({
        rowIndex: targetRowIndex,
        colIndex: colIdx,
        value: nextVal,
      });
    }
  }

  return {
    sheetTitle,
    sheetExistsWithHeaders,
    headerRowIndex,
    footerRowIndex,
    referenceRowIndex,
    maxColumnCount,
    formulaColumnIndicesFromAbove,
    existingRowCount,
    newRowCount: newAppRows.length,
    insertRowsBeforeFooter,
    insertAtRowIndex,
    preservedFormulaCount,
    skippedUnmatchedColumns,
    copyFormatTargets,
    copyFormulaTargets,
    writes,
  };
}

/**
 * Builds Google Sheets batchUpdate requests that insert rows before any summary footer
 * and copy exact formatting, data validation dropdowns, and formulas from the row above.
 */
export function buildInheritFromAboveRequests(
  sheetId: number,
  plan: NonDestructiveTabPlan
): Array<Record<string, unknown>> {
  const requests: Array<Record<string, unknown>> = [];

  if (plan.insertRowsBeforeFooter > 0 && plan.insertAtRowIndex >= 0) {
    requests.push({
      insertDimension: {
        range: {
          sheetId,
          dimension: 'ROWS',
          startIndex: plan.insertAtRowIndex,
          endIndex: plan.insertAtRowIndex + plan.insertRowsBeforeFooter,
        },
        inheritFromBefore: true,
      },
    });
  }

  if (plan.referenceRowIndex < 0 || plan.maxColumnCount <= 0) {
    return requests;
  }

  // Group contiguous target rows for PASTE_FORMAT & PASTE_DATA_VALIDATION
  const sortedFormatRows = Array.from(new Set(plan.copyFormatTargets)).sort((a, b) => a - b);
  let rStart = -1;
  let rEnd = -1;
  const flushFormatRun = () => {
    if (rStart < 0) return;
    const source = {
      sheetId,
      startRowIndex: plan.referenceRowIndex,
      endRowIndex: plan.referenceRowIndex + 1,
      startColumnIndex: 0,
      endColumnIndex: plan.maxColumnCount,
    };
    const destination = {
      sheetId,
      startRowIndex: rStart,
      endRowIndex: rEnd + 1,
      startColumnIndex: 0,
      endColumnIndex: plan.maxColumnCount,
    };
    requests.push({
      copyPaste: {
        source,
        destination,
        pasteType: 'PASTE_FORMAT',
        pasteOrientation: 'NORMAL',
      },
    });
    requests.push({
      copyPaste: {
        source,
        destination,
        pasteType: 'PASTE_DATA_VALIDATION',
        pasteOrientation: 'NORMAL',
      },
    });
  };
  for (const r of sortedFormatRows) {
    if (rStart < 0) {
      rStart = r;
      rEnd = r;
    } else if (r === rEnd + 1) {
      rEnd = r;
    } else {
      flushFormatRun();
      rStart = r;
      rEnd = r;
    }
  }
  flushFormatRun();

  // Copy exact formulas from referenceRowIndex ONLY into formula columns (auto-shifting relative refs!)
  const fByRow = new Map<number, number[]>();
  for (const item of plan.copyFormulaTargets) {
    const list = fByRow.get(item.rowIndex);
    if (list) list.push(item.colIndex);
    else fByRow.set(item.rowIndex, [item.colIndex]);
  }
  const fRowsSorted = Array.from(fByRow.keys()).sort((a, b) => a - b);
  for (const targetRow of fRowsSorted) {
    const cols = Array.from(new Set(fByRow.get(targetRow) || [])).sort((a, b) => a - b);
    let cStart = -1;
    let cEnd = -1;
    const flushFormulaRun = () => {
      if (cStart < 0) return;
      requests.push({
        copyPaste: {
          source: {
            sheetId,
            startRowIndex: plan.referenceRowIndex,
            endRowIndex: plan.referenceRowIndex + 1,
            startColumnIndex: cStart,
            endColumnIndex: cEnd + 1,
          },
          destination: {
            sheetId,
            startRowIndex: targetRow,
            endRowIndex: targetRow + 1,
            startColumnIndex: cStart,
            endColumnIndex: cEnd + 1,
          },
          pasteType: 'PASTE_FORMULA',
          pasteOrientation: 'NORMAL',
        },
      });
    };
    for (const c of cols) {
      if (cStart < 0) {
        cStart = c;
        cEnd = c;
      } else if (c === cEnd + 1) {
        cEnd = c;
      } else {
        flushFormulaRun();
        cStart = c;
        cEnd = c;
      }
    }
    flushFormulaRun();
  }

  return requests;
}

export function groupWritesIntoRanges(
  sheetTitle: string,
  writes: SheetWriteCell[],
  defaultHeaderWrite?: { rowIndex: number; values: string[] }
): Array<{ range: string; values: Array<Array<string | number>> }> {
  const qTitle = `'${sheetTitle.replace(/'/g, "''")}'`;
  const result: Array<{ range: string; values: Array<Array<string | number>> }> = [];

  if (defaultHeaderWrite && defaultHeaderWrite.values.length > 0) {
    const endCol = columnIndexToA1(defaultHeaderWrite.values.length - 1);
    result.push({
      range: `${qTitle}!A${defaultHeaderWrite.rowIndex + 1}:${endCol}${defaultHeaderWrite.rowIndex + 1}`,
      values: [defaultHeaderWrite.values],
    });
  }

  const byRow = new Map<number, SheetWriteCell[]>();
  for (const w of writes) {
    const list = byRow.get(w.rowIndex);
    if (list) list.push(w);
    else byRow.set(w.rowIndex, [w]);
  }

  const sortedRows = Array.from(byRow.keys()).sort((a, b) => a - b);
  for (const rowIndex of sortedRows) {
    const cells = (byRow.get(rowIndex) || []).sort((a, b) => a.colIndex - b.colIndex);
    if (cells.length === 0) continue;

    let runStart = cells[0].colIndex;
    let runEnd = cells[0].colIndex;
    let runValues: Array<string | number> = [cells[0].value];

    const flush = () => {
      const startCol = columnIndexToA1(runStart);
      const endCol = columnIndexToA1(runEnd);
      const r1 = rowIndex + 1;
      result.push({
        range:
          runStart === runEnd
            ? `${qTitle}!${startCol}${r1}`
            : `${qTitle}!${startCol}${r1}:${endCol}${r1}`,
        values: [runValues],
      });
    };

    for (let i = 1; i < cells.length; i += 1) {
      const c = cells[i];
      if (c.colIndex === runEnd + 1) {
        runEnd = c.colIndex;
        runValues.push(c.value);
      } else {
        flush();
        runStart = c.colIndex;
        runEnd = c.colIndex;
        runValues = [c.value];
      }
    }
    flush();
  }

  return result;
}

const REKAPAN_SPECS: Array<SheetColumnSpec<GoldPurchase>> = [
  {
    key: 'no',
    defaultHeader: 'NO',
    predicates: [(h) => h === 'NO' || h === 'NOMOR'],
    value: (_p, no) => no,
    preserveExistingNumber: true,
  },
  {
    key: 'tanggal',
    defaultHeader: 'TANGGAL',
    predicates: [(h) => h === 'TANGGAL' || h === 'TGL', (h) => /\bTANGGAL\b/.test(h)],
    value: (p) => formatDateID(p.tanggal),
    isCoreDataColumn: true,
  },
  {
    key: 'kode',
    defaultHeader: 'KODE NOTA',
    predicates: [(h) => h === 'KODE NOTA' || h === 'KODE', (h) => /\bKODE\b/.test(h)],
    excludePredicates: [(h) => h.includes('MASAK')],
    value: (p) => p.kode,
    isCoreDataColumn: true,
  },
  {
    key: 'kadar',
    defaultHeader: 'KADAR',
    predicates: [(h) => h.includes('KADAR')],
    value: (p) => p.kadar,
  },
  {
    key: 'beratKotor',
    defaultHeader: 'BERAT KOTOR',
    predicates: [(h) => h.includes('KOTOR')],
    value: (p) => p.beratKotor,
  },
  {
    key: 'beratBersih',
    defaultHeader: 'BERAT BERSIH',
    predicates: [(h) => h.includes('BERSIH')],
    value: (p) => p.beratBersih,
    isCoreDataColumn: true,
  },
  {
    key: 'selisihBatu',
    defaultHeader: 'SELISIH BATU',
    predicates: [(h) => h.includes('BATU') || h.includes('SELISIH')],
    value: (p) => p.selisihBatu,
  },
  {
    key: 'kategori',
    defaultHeader: 'KATEGORI',
    predicates: [(h) => h.includes('KATEGORI') || h.includes('JENIS')],
    value: (p) => String(p.kategori || 'PERHIASAN').trim().toUpperCase(),
  },
  {
    key: 'nominal',
    defaultHeader: 'NOMINAL',
    predicates: [
      (h) => h === 'NOMINAL' || h === 'NOMINAL BELI',
      (h) => /\bNOMINAL\b/.test(h),
    ],
    excludePredicates: [
      (h) => h.includes('CASH') || h.includes('TUNAI') || h.includes('TRANSFER') || h.includes('TRANFER') || h.includes('JUAL') || h.includes('PEMBAYA') || h.includes('PEMBAYAR'),
    ],
    value: (p) => p.nominal,
    isCoreDataColumn: true,
  },
  {
    key: 'pembayaranCash',
    defaultHeader: 'NOMINAL PEMBAYAYAN CASH',
    predicates: [(h) => h.includes('CASH') || h.includes('TUNAI')],
    value: (p) => p.pembayaranCash,
  },
  {
    key: 'pembayaranTransferAdmin',
    defaultHeader: 'NOMINAL PEMBAYAYARAN TRANSFER +ADMIN',
    predicates: [(h) => h.includes('TRANSFER') || h.includes('TRANFER') || h.includes('ADMIN')],
    value: (p) => p.pembayaranTransferAdmin,
  },
  {
    key: 'nominalJualOP',
    defaultHeader: 'NOMINAL JUAL +O:P',
    predicates: [(h) => h.includes('JUAL') || h.includes('O:P')],
    value: (p) => p.nominalJualOP,
  },
  {
    key: 'kodeMasak',
    defaultHeader: 'KODE MASAK',
    predicates: [(h) => h.includes('MASAK')],
    value: (p) => p.kodeMasak,
  },
  {
    key: 'bank',
    defaultHeader: 'BANK',
    predicates: [(h) => h === 'BANK', (h) => /\bBANK\b/.test(h)],
    value: (p) => String(p.bank || '-').trim().toUpperCase() || '-',
  },
  {
    key: 'namaRekening',
    defaultHeader: 'NAMA REKENING',
    predicates: [(h) => h.includes('NAMA REKENING') || h.includes('NAMA REK'), (h) => h.includes('ATAS NAMA')],
    value: (p) => String(p.namaRekening || '-').trim().toUpperCase() || '-',
  },
  {
    key: 'nomorRekening',
    defaultHeader: 'NOMOR REKENING',
    predicates: [(h) => h.includes('NOMOR REKENING') || h.includes('NO REK') || h.includes('NO. REK')],
    value: (p) => asSheetsTextPreserveLeadingZero(p.nomorRekening || '-'),
  },
  {
    key: 'rekeningPengirim',
    defaultHeader: 'REKENING PENGIRIM',
    predicates: [(h) => h.includes('PENGIRIM') || h.includes('SUMBER')],
    value: (p) =>
      asSheetsTextPreserveLeadingZero(String(p.rekeningPengirim || '-').trim().toUpperCase() || '-'),
  },
];

const CATATAN_SPECS: Array<SheetColumnSpec<CatatanMasak>> = [
  {
    key: 'no',
    defaultHeader: 'NO',
    predicates: [(h) => h === 'NO' || h === 'NOMOR'],
    value: (_c, no) => no,
    preserveExistingNumber: true,
  },
  {
    key: 'tanggal',
    defaultHeader: 'TANGGAL',
    predicates: [(h) => h === 'TANGGAL' || h === 'TGL', (h) => /\bTANGGAL\b/.test(h)],
    value: (c) => formatDateID(c.tanggal),
    isCoreDataColumn: true,
  },
  {
    key: 'kodeMasak',
    defaultHeader: 'KODE MASAK',
    predicates: [(h) => h.includes('KODE')],
    value: (c) => c.kodeMasak,
    isCoreDataColumn: true,
  },
  {
    key: 'beratMasuk',
    defaultHeader: 'BERAT MASUK',
    predicates: [(h) => h.includes('MASUK')],
    value: (c) => c.beratMasuk,
    isCoreDataColumn: true,
  },
  {
    key: 'beratHasil24k',
    defaultHeader: 'HASIL 24K',
    predicates: [(h) => h.includes('HASIL') || h.includes('24K')],
    value: (c) => c.beratHasil24k,
    isCoreDataColumn: true,
  },
  {
    key: 'susutGram',
    defaultHeader: 'SUSUT G',
    predicates: [(h) => h.includes('SUSUT') && !h.includes('%')],
    value: (c) => c.susutGram,
  },
  {
    key: 'susutPersen',
    defaultHeader: 'SUSUT %',
    predicates: [(h) => h.includes('SUSUT') && h.includes('%')],
    value: (c) => Number(c.susutPersen.toFixed(2)),
  },
  {
    key: 'modalEmas',
    defaultHeader: 'MODAL EMAS',
    predicates: [(h) => h.includes('MODAL')],
    value: (c) => c.modalEmas,
  },
  {
    key: 'biayaMasak',
    defaultHeader: 'BIAYA MASAK',
    predicates: [(h) => h.includes('BIAYA')],
    value: (c) => c.biayaMasak,
  },
  {
    key: 'hargaJualPerGram',
    defaultHeader: 'HARGA JUAL/G',
    predicates: [(h) => h.includes('HARGA')],
    value: (c) => c.hargaJualPerGram,
  },
  {
    key: 'totalPenjualan',
    defaultHeader: 'TOTAL PENJUALAN',
    predicates: [(h) => h.includes('PENJUALAN') || h.includes('TOTAL JUAL')],
    value: (c) => c.totalPenjualan,
  },
  {
    key: 'labaBersih',
    defaultHeader: 'LABA BERSIH',
    predicates: [(h) => h.includes('LABA')],
    value: (c) => c.labaBersih,
  },
  {
    key: 'pembeli',
    defaultHeader: 'PEMBELI',
    predicates: [(h) => h.includes('PEMBELI')],
    value: (c) => c.pembeli,
  },
  {
    key: 'keterangan',
    defaultHeader: 'KETERANGAN',
    predicates: [(h) => h.includes('KETERANGAN') || h.includes('CATATAN')],
    value: (c) => c.keterangan,
  },
];

const isPerGramCol = (h: string) => /(\/\s*G(?:R|RAM)?\b|\bPER\s*G(?:R|RAM)?\b|\bG(?:R|RAM)\b)/.test(h);

const STOCK_SPECS: Array<SheetColumnSpec<StockItem>> = [
  {
    key: 'no',
    defaultHeader: 'NO',
    predicates: [(h) => h === 'NO' || h === 'NOMOR'],
    value: (_s, no) => no,
    preserveExistingNumber: true,
  },
  {
    key: 'tanggalBeli',
    defaultHeader: 'TANGGAL BELI',
    predicates: [
      (h) => h.includes('BELI') && (h.includes('TANGGAL') || h.includes('TGL')),
      (h) => /\b(TANGGAL|TGL)\b/.test(h) && !h.includes('JUAL') && !h.includes('TERJUAL'),
    ],
    value: (s) => formatDateID(s.tanggalBeli),
    isCoreDataColumn: true,
  },
  {
    key: 'nomorNotaJual',
    defaultHeader: 'NO. NOTA',
    predicates: [(h) => h.includes('NOTA')],
    value: (s) => s.nomorNotaJual ?? '',
  },
  {
    key: 'kode',
    defaultHeader: 'KODE',
    predicates: [(h) => h.includes('KODE')],
    excludePredicates: [(h) => h.includes('NOTA')],
    value: (s) => s.kode,
    isCoreDataColumn: true,
  },
  {
    key: 'brand',
    defaultHeader: 'BRAND',
    predicates: [(h) => h.includes('BRAND') || h.includes('MERK')],
    value: (s) => s.brand,
  },
  {
    key: 'tahunSeri',
    defaultHeader: 'TAHUN',
    predicates: [(h) => h.includes('TAHUN') || h.includes('SERI')],
    value: (s) => s.tahunSeri,
  },
  {
    key: 'beratGram',
    defaultHeader: 'BERAT (G)',
    predicates: [(h) => h.includes('BERAT')],
    excludePredicates: [(h) => h.includes('HARGA') || h.includes('JUAL') || h.includes('BELI')],
    value: (s) => s.beratGram,
    isCoreDataColumn: true,
  },
  {
    key: 'kadar',
    defaultHeader: 'KADAR',
    predicates: [(h) => h.includes('KADAR')],
    value: (s) => s.kadar,
  },
  {
    key: 'hargaBeliPerGram',
    defaultHeader: 'HARGA BELI/G',
    predicates: [
      (h) => (h.includes('BELI') || h === 'HB' || h.startsWith('HB ')) && isPerGramCol(h),
      (h) => (h.includes('HARGA BELI') || h.includes('HRG BELI')) && !h.includes('TOTAL'),
      (h) => h.includes('BELI') && !h.includes('NOMINAL') && !h.includes('TOTAL') && !h.includes('TGL') && !h.includes('TANGGAL'),
    ],
    excludePredicates: [(h) => h.includes('JUAL')],
    value: (s) => s.hargaBeliPerGram,
  },
  {
    key: 'nominalBeli',
    defaultHeader: 'NOMINAL BELI',
    predicates: [
      (h) => h.includes('NOMINAL BELI') || h.includes('TOTAL BELI') || h.includes('HARGA BELI TOTAL'),
      (h) => h === 'MODAL' || h === 'TOTAL MODAL',
    ],
    value: (s) => s.nominalBeli,
    isCoreDataColumn: true,
  },
  {
    key: 'supplier',
    defaultHeader: 'SUPPLIER',
    predicates: [(h) => h.includes('SUPPLIER') || h.includes('SUPLIER') || h.includes('TOKO')],
    value: (s) => s.supplier,
  },
  {
    key: 'status',
    defaultHeader: 'STATUS',
    predicates: [
      (h) => h === 'STATUS' || h.includes('STATUS'),
      (h) => h.includes('KETERSEDIAAN') || h.includes('KONDISI') || h === 'STOK' || h === 'SOLD',
    ],
    value: (s) => s.status,
  },
  {
    key: 'tanggalJual',
    defaultHeader: 'TANGGAL JUAL',
    predicates: [
      (h) => (h.includes('TANGGAL') || h.includes('TGL') || h.includes('DATE')) && (h.includes('JUAL') || h.includes('SOLD')),
    ],
    value: (s) => (s.tanggalJual ? formatDateID(s.tanggalJual) : ''),
  },
  {
    key: 'hargaJualPerGram',
    defaultHeader: 'HARGA JUAL/G',
    predicates: [
      (h) => (h.includes('JUAL') || h === 'HJ' || h.startsWith('HJ ')) && isPerGramCol(h) && !h.includes('TOTAL'),
      (h) => (h.includes('HARGA JUAL') || h.includes('HRG JUAL')) && !h.includes('TOTAL'),
    ],
    value: (s) => s.hargaJualPerGram ?? '',
  },
  {
    key: 'nominalJual',
    defaultHeader: 'NOMINAL JUAL',
    predicates: [
      (h) => (h.includes('NOMINAL JUAL') || h.includes('NOMINAL TERJUAL') || h.includes('TOTAL JUAL') || h.includes('TOTAL PENJUALAN')) && !isPerGramCol(h),
    ],
    value: (s) => s.nominalJual ?? '',
  },
  {
    key: 'namaPembeli',
    defaultHeader: 'PEMBELI',
    predicates: [
      (h) => h.includes('PEMBELI') || h.includes('BUYER') || h.includes('CUSTOMER'),
      (h) => h.includes('DIJUAL KE') || h.includes('JUAL KE') || h.includes('PENERIMA'),
    ],
    value: (s) => s.namaPembeli ?? '',
  },
  {
    key: 'laba',
    defaultHeader: 'LABA',
    predicates: [(h) => h.includes('LABA') || h.includes('PROFIT') || h.includes('UNTUNG')],
    value: (s) => s.laba ?? '',
  },
  {
    key: 'metodeBayarJual',
    defaultHeader: 'METODE BAYAR',
    predicates: [(h) => h.includes('METODE') || h.includes('BAYAR')],
    value: (s) => s.metodeBayarJual ?? '',
  },
];

const CASH_SPECS: Array<SheetColumnSpec<ExpenseEntry>> = [
  {
    key: 'no',
    defaultHeader: 'NO',
    predicates: [(h) => h === 'NO' || h === 'NOMOR'],
    value: (_e, no) => no,
    preserveExistingNumber: true,
  },
  {
    key: 'tanggal',
    defaultHeader: 'TANGGAL',
    predicates: [(h) => h === 'TANGGAL' || h === 'TGL', (h) => /\b(TANGGAL|TGL)\b/.test(h)],
    value: (e) => formatDateID(e.tanggal),
    isCoreDataColumn: true,
  },
  {
    key: 'kodeNota',
    defaultHeader: 'KODE NOTA',
    predicates: [(h) => h.includes('KODE') || h.includes('NOTA')],
    value: (e) => e.kodeNota || '-',
  },
  {
    key: 'tipe',
    defaultHeader: 'TIPE',
    predicates: [(h) => h.includes('TIPE') || h.includes('KATEGORI') || h.includes('JENIS')],
    value: (e) => (e.tipe === 'TAMBAH_SALDO' ? 'TAMBAH SALDO' : 'KELUAR'),
  },
  {
    key: 'keterangan',
    defaultHeader: 'KETERANGAN',
    predicates: [(h) => /\b(KETERANGAN|URAIAN|KEPERLUAN|DESKRIPSI|BARANG|ITEM|KEBUTUHAN)\b/.test(h)],
    value: (e) => e.keterangan,
    isCoreDataColumn: true,
  },
  {
    key: 'penerima',
    defaultHeader: 'SUMBER',
    predicates: [(h) => /\b(PENERIMA|SUMBER|TUJUAN|TOKO)\b/.test(h)],
    value: (e) => e.penerima || '-',
  },
  {
    key: 'nominal',
    defaultHeader: 'NOMINAL',
    predicates: [(h) => /\b(NOMINAL|JUMLAH|TOTAL)\b/.test(h)],
    excludePredicates: [(h) => h.includes('SATUAN') || h.includes('SALDO')],
    value: (e) => e.nominal,
    isCoreDataColumn: true,
  },
  {
    key: 'catatan',
    defaultHeader: 'CATATAN',
    predicates: [(h) => h.includes('CATATAN') || h.includes('KET TAMBAHAN')],
    value: (e) => e.catatan || '',
  },
];

const BEKASI_SPECS: Array<SheetColumnSpec<ExpenseEntry>> = [
  {
    key: 'no',
    defaultHeader: 'NO',
    predicates: [(h) => h === 'NO' || h === 'NOMOR'],
    value: (_e, no) => no,
    preserveExistingNumber: true,
  },
  {
    key: 'tanggal',
    defaultHeader: 'TANGGAL',
    predicates: [(h) => h === 'TANGGAL' || h === 'TGL', (h) => /\b(TANGGAL|TGL)\b/.test(h)],
    value: (e) => formatDateID(e.tanggal),
    isCoreDataColumn: true,
  },
  {
    key: 'kodeNota',
    defaultHeader: 'KODE NOTA',
    predicates: [(h) => h.includes('KODE') || h.includes('NOTA')],
    value: (e) => e.kodeNota || '-',
  },
  {
    key: 'kategori',
    defaultHeader: 'KATEGORI',
    predicates: [(h) => /\b(KATEGORI|TIPE|METODE|PEMBAYARAN)\b/.test(h)],
    value: (e) => (String(e.kategori || '').toUpperCase().includes('TRAN') ? 'TRANSFER' : 'CASH'),
  },
  {
    key: 'keterangan',
    defaultHeader: 'KETERANGAN',
    predicates: [(h) => /\b(KETERANGAN|URAIAN|KEPERLUAN|DESKRIPSI|BARANG|ITEM|KEBUTUHAN)\b/.test(h)],
    value: (e) => e.keterangan,
    isCoreDataColumn: true,
  },
  {
    key: 'banyaknya',
    defaultHeader: 'BANYAKNYA',
    predicates: [(h) => /\b(BANYAKNYA|BANYAK|QTY|QUANTITY|JML)\b/.test(h)],
    value: (e) => e.banyaknya ?? (e.penerima && e.penerima !== '-' ? e.penerima : '-'),
  },
  {
    key: 'hargaSatuan',
    defaultHeader: 'HARGA SATUAN',
    predicates: [(h) => /\b(HARGA\s*SATUAN|HRG\s*SATUAN|HARGA\/SATUAN|HARGA\s*PCS|UNIT\s*PRICE)\b/.test(h)],
    value: (e) => (e.hargaSatuan && e.hargaSatuan > 0 ? e.hargaSatuan : ''),
  },
  {
    key: 'nominal',
    defaultHeader: 'NOMINAL',
    predicates: [(h) => /\b(NOMINAL|JUMLAH|TOTAL)\b/.test(h)],
    excludePredicates: [(h) => h.includes('SATUAN')],
    value: (e) => e.nominal,
    isCoreDataColumn: true,
  },
  {
    key: 'catatan',
    defaultHeader: 'CATATAN',
    predicates: [(h) => h.includes('CATATAN')],
    value: (e) => e.catatan || '',
  },
];

export async function pushLedgerToSpreadsheet(
  accessToken: string,
  spreadsheetId: string,
  sheetTitles: string[],
  state: LedgerState
): Promise<string[]> {
  const mapping = resolveSemurniSheetMapping(sheetTitles);
  const tabs: Array<{ key: SyncTabKey; title: string }> = [];
  if (mapping.rekapan) tabs.push({ key: 'rekapan', title: mapping.rekapan });
  if (mapping.catatan) tabs.push({ key: 'catatan', title: mapping.catatan });
  if (mapping.stockLM) tabs.push({ key: 'stockLM', title: mapping.stockLM });
  if (mapping.stockSilver) tabs.push({ key: 'stockSilver', title: mapping.stockSilver });
  if (mapping.cash) tabs.push({ key: 'cash', title: mapping.cash });
  if (mapping.bekasi) tabs.push({ key: 'bekasi', title: mapping.bekasi });

  if (tabs.length === 0) {
    throw new Error('Tidak ditemukan tab spreadsheet yang cocok untuk disinkronkan.');
  }

  // Fetch sheetId map + existing FORMULA and FORMATTED_VALUE grids so we NEVER alter formulas/numbers/formats
  const metaParams = new URLSearchParams({
    fields: 'sheets.properties(sheetId,title)',
  });
  const formulaParams = new URLSearchParams({ valueRenderOption: 'FORMULA' });
  const formattedParams = new URLSearchParams({ valueRenderOption: 'FORMATTED_VALUE' });
  for (const t of tabs) {
    const safeRange = `'${t.title.replace(/'/g, "''")}'!A1:Z5000`;
    formulaParams.append('ranges', safeRange);
    formattedParams.append('ranges', safeRange);
  }

  const [metaRes, formulaRes, formattedRes] = await Promise.all([
    apiFetch<{ sheets?: Array<{ properties?: { sheetId?: number; title?: string } }> }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}?${metaParams.toString()}`,
      accessToken
    ),
    apiFetch<{ valueRanges?: Array<{ values?: string[][] }> }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchGet?${formulaParams.toString()}`,
      accessToken
    ),
    apiFetch<{ valueRanges?: Array<{ values?: string[][] }> }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}/values:batchGet?${formattedParams.toString()}`,
      accessToken
    ),
  ]);

  const sheetIdByTitle = new Map<string, number>();
  for (const s of metaRes.sheets || []) {
    if (s.properties?.title && typeof s.properties.sheetId === 'number') {
      sheetIdByTitle.set(s.properties.title, s.properties.sheetId);
    }
  }

  const plans: NonDestructiveTabPlan[] = [];
  const summary: string[] = [];

  tabs.forEach((tab, idx) => {
    const formulaRows = formulaRes.valueRanges?.[idx]?.values || [];
    const formattedRows = formattedRes.valueRanges?.[idx]?.values || [];
    const cell = (row: string[], colMap: Record<string, number>, key: string) => {
      const cIdx = colMap[key];
      return typeof cIdx === 'number' && cIdx >= 0 ? String(row[cIdx] ?? '').trim() : '';
    };

    let plan: NonDestructiveTabPlan;
    if (tab.key === 'rekapan') {
      plan = planNonDestructiveTabPush({
        sheetTitle: tab.title,
        formulaRows,
        formattedRows,
        specs: REKAPAN_SPECS,
        appRows: sortRowsByDateAsc(state.purchases, (p) => p.tanggal),
        minHeaderScore: 3,
        appKeyFn: (p) =>
          [
            normKeyDate(p.tanggal),
            normKeyPart(p.kode),
            normKeyNum(p.beratBersih),
            normKeyNum(p.nominal),
          ].join('|'),
        sheetKeyFn: (r, cm) => {
          const tgl = normKeyDate(cell(r, cm, 'tanggal'));
          const kode = normKeyPart(cell(r, cm, 'kode'));
          const berat = normKeyNum(cell(r, cm, 'beratBersih'));
          const nom = normKeyNum(cell(r, cm, 'nominal'));
          return tgl || kode ? [tgl, kode, berat, nom].join('|') : '';
        },
        isRowFooterFn: (r, cm) =>
          isFooterSummary(cell(r, cm, 'no')) ||
          isFooterSummary(cell(r, cm, 'tanggal')) ||
          isFooterSummary(cell(r, cm, 'kode')) ||
          isFooterSummary(cell(r, cm, 'kategori')),
      });
    } else if (tab.key === 'catatan') {
      plan = planNonDestructiveTabPush({
        sheetTitle: tab.title,
        formulaRows,
        formattedRows,
        specs: CATATAN_SPECS,
        appRows: sortRowsByDateAsc(state.catatanMasak, (c) => c.tanggal),
        minHeaderScore: 3,
        appKeyFn: (c) =>
          [
            normKeyDate(c.tanggal),
            normKeyPart(c.kodeMasak),
            normKeyNum(c.beratMasuk),
            normKeyNum(c.beratHasil24k),
          ].join('|'),
        sheetKeyFn: (r, cm) => {
          const tgl = normKeyDate(cell(r, cm, 'tanggal'));
          const kode = normKeyPart(cell(r, cm, 'kodeMasak'));
          return tgl || kode
            ? [tgl, kode, normKeyNum(cell(r, cm, 'beratMasuk')), normKeyNum(cell(r, cm, 'beratHasil24k'))].join('|')
            : '';
        },
      });
    } else if (tab.key === 'stockLM' || tab.key === 'stockSilver') {
      const items = tab.key === 'stockLM' ? state.stockLM : state.stockSilver;
      plan = planNonDestructiveTabPush({
        sheetTitle: tab.title,
        formulaRows,
        formattedRows,
        specs: STOCK_SPECS,
        appRows: sortRowsByDateAsc(items, (s) => s.tanggalBeli),
        minHeaderScore: 3,
        appKeyFn: (s) =>
          [
            normKeyDate(s.tanggalBeli),
            normKeyPart(s.kode),
            normKeyNum(s.beratGram),
            normKeyNum(s.nominalBeli),
          ].join('|'),
        sheetKeyFn: (r, cm) => {
          const tgl = normKeyDate(cell(r, cm, 'tanggalBeli'));
          const kode = normKeyPart(cell(r, cm, 'kode'));
          return tgl || kode
            ? [tgl, kode, normKeyNum(cell(r, cm, 'beratGram')), normKeyNum(cell(r, cm, 'nominalBeli'))].join('|')
            : '';
        },
      });
    } else if (tab.key === 'cash') {
      plan = planNonDestructiveTabPush({
        sheetTitle: tab.title,
        formulaRows,
        formattedRows,
        specs: CASH_SPECS,
        appRows: sortRowsByDateAsc(state.pengeluaranCash, (e) => e.tanggal),
        minHeaderScore: 2,
        appKeyFn: (e) =>
          [normKeyDate(e.tanggal), normKeyPart(e.keterangan), normKeyNum(e.nominal)].join('|'),
        sheetKeyFn: (r, cm) => {
          const tgl = normKeyDate(cell(r, cm, 'tanggal'));
          const ket = normKeyPart(cell(r, cm, 'keterangan'));
          return tgl || ket ? [tgl, ket, normKeyNum(cell(r, cm, 'nominal'))].join('|') : '';
        },
      });
    } else {
      plan = planNonDestructiveTabPush({
        sheetTitle: tab.title,
        formulaRows,
        formattedRows,
        specs: BEKASI_SPECS,
        appRows: sortRowsByDateAsc(state.pengeluaranBekasi, (e) => e.tanggal),
        minHeaderScore: 2,
        appKeyFn: (e) =>
          [normKeyDate(e.tanggal), normKeyPart(e.keterangan), normKeyNum(e.nominal)].join('|'),
        sheetKeyFn: (r, cm) => {
          const tgl = normKeyDate(cell(r, cm, 'tanggal'));
          const ket = normKeyPart(cell(r, cm, 'keterangan'));
          return tgl || ket ? [tgl, ket, normKeyNum(cell(r, cm, 'nominal'))].join('|') : '';
        },
      });
    }

    plans.push(plan);
    if (plan.newRowCount === 0) {
      summary.push(`${tab.title}: tidak ada baris baru (${plan.existingRowCount} sudah ada)`);
    } else {
      const fNote =
        plan.preservedFormulaCount > 0 ? `, ${plan.preservedFormulaCount} rumus dijaga` : '';
      summary.push(`${tab.title}: +${plan.newRowCount} baris baru${fNote}`);
    }
  });

  // Insert blank rows before summary footer AND inherit exact format, validation & formulas from the row above
  const structureRequests = plans.flatMap((p) => {
    const sheetId = sheetIdByTitle.get(p.sheetTitle);
    if (sheetId === undefined) return [];
    return buildInheritFromAboveRequests(sheetId, p);
  });

  if (structureRequests.length > 0) {
    await apiFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(
        spreadsheetId
      )}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({ requests: structureRequests }),
      }
    );
  }

  // Write ONLY newly added rows (skipping every existing number, format, header, and =FORMULA cell)
  const dataToWrite = plans.flatMap((p) =>
    groupWritesIntoRanges(p.sheetTitle, p.writes, p.defaultHeaderWrite)
  );

  if (dataToWrite.length > 0) {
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
  }

  return summary;
}
