export type SheetId =
  | 'dashboard'
  | 'laporan'
  | 'rekapan'
  | 'asumsi'
  | 'catatan'
  | 'lm'
  | 'silver'
  | 'cash'
  | 'bekasi';

export type PurchaseCategory = 'PERHIASAN' | 'LOGAM MULIA' | 'TEMBAKAN' | 'LAINNYA';

export interface GoldPurchase {
  id: string;
  no: number;
  tanggal: string; // YYYY-MM-DD
  kode: string;
  kadar: string;
  beratKotor: number;
  beratBersih: number;
  selisihBatu: number;
  kategori: PurchaseCategory | string;
  nominal: number;
  pembayaranCash: number;
  pembayaranTransferAdmin: number;
  nominalJualOP: number;
  kodeMasak: string;
  bank: string;
  namaRekening: string;
  nomorRekening: string;
  rekeningPengirim: string;
}

export interface AsumsiConfig {
  hargaEmas24kPerGram: number;
  biayaMasakPerGram: number;
  susutMasakPersen: number; // e.g., 1.5 (%)
}

export interface AsumsiItemRow {
  purchaseId: string;
  no: number;
  tanggal: string;
  kode: string;
  kodeMasak: string;
  kategori: string;
  kadarRaw: string;
  kadarPersen: number; // 0..100
  beratKotor: number;
  beratBersih: number;
  selisihBatu: number;
  estimasiGram24kKotor: number;
  estimasiGram24kSetelahSusut: number;
  modalPembelian: number;
  biayaAdmin: number;
  modalPlusAdmin: number;
  biayaMasak: number;
  modalPlusBiaya: number;
  modalPlusBiayaPlusAdmin: number;
  estimasiNilaiJual: number;
  estimasiLaba: number;
  estimasiLabaSetelahAdmin: number;
  marginPersen: number;
}

export interface AsumsiBatchSummary {
  kodeMasak: string;
  jumlahItem: number;
  jumlahItemTanpaTembakan: number;
  jumlahItemTembakan: number;
  totalBeratKotor: number;
  totalBeratBersih: number;
  totalBeratBersihTanpaTembakan: number;
  totalSelisihBatu: number;
  totalEstimasiGram24k: number;
  totalEstimasiGram24kTanpaTembakan: number;
  totalModalPembelian: number;
  totalModalPembelianTanpaTembakan: number;
  totalBiayaAdmin: number;
  totalBiayaAdminTanpaTembakan: number;
  totalModalPlusAdmin: number;
  totalModalPlusAdminTanpaTembakan: number;
  totalBiayaMasak: number;
  totalBiayaMasakTanpaTembakan: number;
  totalModalPlusBiaya: number;
  totalModalPlusBiayaTanpaTembakan: number;
  totalModalPlusBiayaPlusAdmin: number;
  totalModalPlusBiayaPlusAdminTanpaTembakan: number;
  totalEstimasiNilaiJual: number;
  totalEstimasiNilaiJualTanpaTembakan: number;
  totalEstimasiLaba: number;
  totalEstimasiLabaTanpaTembakan: number;
  totalEstimasiLabaSetelahAdmin: number;
  totalEstimasiLabaSetelahAdminTanpaTembakan: number;
  marginPersen: number;
  rataKadarPersen: number;
}

export interface CatatanMasak {
  id: string;
  no: number;
  tanggal: string; // YYYY-MM-DD
  kodeMasak: string;
  beratMasuk: number;
  beratHasil24k: number;
  susutGram: number;
  susutPersen: number;
  modalEmas: number;
  biayaMasak: number;
  hargaJualPerGram: number;
  totalPenjualan: number;
  labaBersih: number;
  pembeli: string;
  keterangan: string;
}

export type StockStatus = 'TERSEDIA' | 'TERJUAL';
export type StockKind = 'LM' | 'SILVER';

export type PaymentMethodJual =
  | 'Transfer BCA'
  | 'Transfer Mandiri'
  | 'Transfer BRI'
  | 'Cash / Tunai'
  | 'QRIS'
  | 'E-Wallet';

export interface StockItem {
  id: string;
  no: number;
  kind: StockKind;
  tanggalBeli: string; // YYYY-MM-DD
  kode: string;
  brand: string;
  tahunSeri: string;
  beratGram: number;
  kadar: string;
  hargaBeliPerGram: number;
  nominalBeli: number;
  supplier: string;
  status: StockStatus;
  tanggalJual?: string; // YYYY-MM-DD
  hargaJualPerGram?: number;
  nominalJual?: number;
  namaPembeli?: string;
  metodeBayarJual?: PaymentMethodJual | string;
  nomorNotaJual?: string;
  laba?: number;
  sourcePurchaseId?: string;
}

export type ExpenseType = 'KELUAR' | 'TAMBAH_SALDO';

export interface ExpenseEntry {
  id: string;
  no: number;
  tanggal: string; // YYYY-MM-DD
  kodeNota: string;
  kategori: string;
  tipe?: ExpenseType;
  keterangan: string;
  penerima: string;
  banyaknya?: string;
  hargaSatuan?: number;
  nominal: number;
  catatan: string;
}

export interface FilterCriteria {
  tanggalMulai: string; // YYYY-MM-DD or ''
  tanggalAkhir: string; // YYYY-MM-DD or ''
  query: string;
}

export interface LedgerState {
  purchases: GoldPurchase[];
  asumsiConfig: AsumsiConfig;
  catatanMasak: CatatanMasak[];
  stockLM: StockItem[];
  stockSilver: StockItem[];
  pengeluaranCash: ExpenseEntry[];
  pengeluaranBekasi: ExpenseEntry[];
  lastUpdated: string; // ISO timestamp
}

export interface BankAccountProfile {
  namaRekening: string;
  nomorRekening: string;
  bank: string;
  rekeningPengirim: string;
  count: number;
  lastUsedDate: string;
}

export interface ModalRequest {
  type:
    | 'none'
    | 'add_rekapan'
    | 'edit_rekapan'
    | 'sync_rekening'
    | 'nota_pembelian'
    | 'add_catatan'
    | 'edit_catatan'
    | 'buy_lm'
    | 'edit_lm'
    | 'sell_lm'
    | 'buy_silver'
    | 'edit_silver'
    | 'sell_silver'
    | 'nota_jual'
    | 'add_cash'
    | 'add_cash_saldo'
    | 'edit_cash'
    | 'add_bekasi'
    | 'edit_bekasi'
  | 'google_sync';
  itemId?: string;
  stockKind?: StockKind;
  notaTarget?: {
    kode: string;
    tanggal: string;
  };
  rekeningTarget?: {
    namaRekening: string;
    nomorRekening: string;
    bank: string;
  };
}
