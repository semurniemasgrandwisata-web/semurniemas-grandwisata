import React, { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, Plus, Printer, Receipt, Search, Trash2, Users, X } from 'lucide-react';
import {
  BankAccountProfile,
  CatatanMasak,
  ExpenseEntry,
  GoldPurchase,
  LedgerState,
  ModalRequest,
  PaymentMethodJual,
  StockItem,
  StockKind,
} from '../types/ledger';
import {
  computeStockSalePreview,
  extractBankAccountDirectory,
} from '../utils/calculations';
import {
  downloadTextFile,
  formatDateID,
  formatGram,
  formatPercent,
  formatRupiah,
  getTodayISO,
} from '../utils/formatters';
import { MagneticButton } from './MagneticButton';

const PAYMENT_METHODS: PaymentMethodJual[] = [
  'Transfer BCA',
  'Transfer Mandiri',
  'Transfer BRI',
  'Cash / Tunai',
  'QRIS',
  'E-Wallet',
];

interface TransactionModalsProps {
  modal: ModalRequest;
  state: LedgerState;
  onClose: () => void;
  onSavePurchase: (item: GoldPurchase, isEdit: boolean) => void;
  onSavePurchasesBatch: (items: GoldPurchase[]) => void;
  onSyncBankAccount: (
    target: { namaRekening: string; nomorRekening: string },
    next: { namaRekening: string; nomorRekening: string; bank: string }
  ) => void;
  onSaveCatatan: (item: CatatanMasak, isEdit: boolean) => void;
  onSaveStockBuy: (item: StockItem, isEdit: boolean) => void;
  onSellStock: (
    kind: StockKind,
    id: string,
    hargaJualPerGram: number,
    namaPembeli: string,
    metodeBayarJual: string,
    tanggalJual: string
  ) => void;
  onSaveExpense: (target: 'CASH' | 'BEKASI', item: ExpenseEntry, isEdit: boolean) => void;
  onSaveExpensesBatch: (target: 'CASH' | 'BEKASI', items: ExpenseEntry[]) => void;
}

const inputCls =
  'h-9 w-full rounded-lg border border-[#DED6C5] bg-[#FDFBF7] px-3 text-[13px] text-[#1A1610] focus:border-[#B88719] focus:outline-none focus:ring-2 focus:ring-[#B88719]/20';
const labelCls = 'mb-1 block text-[11.5px] font-semibold text-[#5C513D]';

function ModalFrame({
  title,
  subtitle,
  onClose,
  wide = false,
  children,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  wide?: boolean;
  children: React.ReactNode;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#16120B]/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className={`flex max-h-[90vh] w-full flex-col overflow-hidden rounded-2xl border border-[#E6DFD0] bg-white shadow-2xl ${
          wide ? 'max-w-3xl' : 'max-w-xl'
        }`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#EFE8DA] bg-[#FAF7F0] px-5 py-4">
          <div>
            <h2 className="text-[16px] font-bold text-[#1A1610]">{title}</h2>
            {subtitle && <p className="mt-0.5 text-[12px] text-[#6B5F49]">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="rounded-lg p-1.5 text-[#6B5F49] hover:bg-[#EAE2D1] hover:text-[#1A1610]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="table-scroll overflow-y-auto px-5 py-4">{children}</div>
      </div>
    </div>
  );
}

/* ---------- 1. Modal Rekapan Pembelian Emas (Multi-Item Nota & Rekening Auto-Sync) ---------- */
interface PurchaseDraftItem {
  key: string;
  kategori: string;
  kadar: string;
  beratKotor: string;
  beratBersih: string;
  nominal: string;
  cash: string;
  transferAdmin: string;
  jualOP: string;
}

function makeEmptyDraftItem(key: string): PurchaseDraftItem {
  return {
    key,
    kategori: 'PERHIASAN',
    kadar: '17',
    beratKotor: '',
    beratBersih: '',
    nominal: '',
    cash: '0',
    transferAdmin: '',
    jualOP: '0',
  };
}

function RekapanFormModal({
  existing,
  allPurchases,
  nextNo,
  onSave,
  onSaveBatch,
  onSyncBankAccount,
  onClose,
}: {
  existing?: GoldPurchase;
  allPurchases: GoldPurchase[];
  nextNo: number;
  onSave: (item: GoldPurchase, isEdit: boolean) => void;
  onSaveBatch: (items: GoldPurchase[]) => void;
  onSyncBankAccount: (
    target: { namaRekening: string; nomorRekening: string },
    next: { namaRekening: string; nomorRekening: string; bank: string }
  ) => void;
  onClose: () => void;
}) {
  const isEdit = Boolean(existing);
  const accounts = useMemo(() => extractBankAccountDirectory(allPurchases), [allPurchases]);

  const [tanggal, setTanggal] = useState(existing?.tanggal || getTodayISO());
  const [kode, setKode] = useState(existing?.kode || '');
  const [kodeMasak, setKodeMasak] = useState(existing?.kodeMasak || '1');
  const [bank, setBank] = useState(existing?.bank || 'BCA');
  const [namaRekening, setNamaRekening] = useState(
    existing?.namaRekening === '-' ? '' : existing?.namaRekening || ''
  );
  const [nomorRekening, setNomorRekening] = useState(
    existing?.nomorRekening === '-' ? '' : existing?.nomorRekening || ''
  );
  const [rekeningPengirim, setRekeningPengirim] = useState(existing?.rekeningPengirim || '');
  const [showAccountList, setShowAccountList] = useState(false);
  const [syncOthers, setSyncOthers] = useState(false);

  const [items, setItems] = useState<PurchaseDraftItem[]>(() =>
    existing
      ? [
          {
            key: existing.id,
            kategori: existing.kategori || 'PERHIASAN',
            kadar: existing.kadar || '17',
            beratKotor: String(existing.beratKotor ?? ''),
            beratBersih: String(existing.beratBersih ?? ''),
            nominal: String(existing.nominal ?? ''),
            cash: String(existing.pembayaranCash ?? 0),
            transferAdmin: String(existing.pembayaranTransferAdmin ?? ''),
            jualOP: String(existing.nominalJualOP ?? 0),
          },
        ]
      : [makeEmptyDraftItem('row-1')]
  );
  const [error, setError] = useState('');

  const filteredAccounts = useMemo(() => {
    const q = namaRekening.trim().toLowerCase();
    if (!q) return accounts.slice(0, 10);
    return accounts
      .filter(
        (a) =>
          a.namaRekening.toLowerCase().includes(q) ||
          a.nomorRekening.toLowerCase().includes(q) ||
          a.bank.toLowerCase().includes(q)
      )
      .slice(0, 10);
  }, [accounts, namaRekening]);

  const applyAccount = (acc: BankAccountProfile) => {
    setNamaRekening(acc.namaRekening);
    setNomorRekening(acc.nomorRekening);
    if (acc.bank) setBank(acc.bank);
    if (acc.rekeningPengirim) setRekeningPengirim(acc.rekeningPengirim);
    setShowAccountList(false);
  };

  const handleNomorChange = (val: string) => {
    setNomorRekening(val);
    const cleaned = val.trim();
    if (cleaned.length >= 5) {
      const match = accounts.find((a) => a.nomorRekening === cleaned);
      if (match) {
        if (match.namaRekening) setNamaRekening(match.namaRekening);
        if (match.bank) setBank(match.bank);
        if (match.rekeningPengirim && !rekeningPengirim) {
          setRekeningPengirim(match.rekeningPengirim);
        }
      }
    }
  };

  const updateItem = (key: string, patch: Partial<PurchaseDraftItem>) => {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));
    setError('');
  };

  const addItemRow = () => {
    setItems((prev) => [...prev, makeEmptyDraftItem(`row-${Date.now()}-${prev.length + 1}`)]);
  };

  const removeItemRow = (key: string) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.key !== key) : prev));
  };

  const summary = useMemo(() => {
    let totalBersih = 0;
    let totalNominal = 0;
    let totalCash = 0;
    let totalTf = 0;
    for (const it of items) {
      const b = Number(it.beratBersih) || 0;
      const n = Number(it.nominal) || 0;
      const c = Number(it.cash) || 0;
      const tf = it.transferAdmin === '' ? Math.max(0, n - c) : Math.max(0, Number(it.transferAdmin) || 0);
      totalBersih += b;
      totalNominal += n;
      totalCash += c;
      totalTf += tf;
    }
    return { totalBersih, totalNominal, totalCash, totalTf };
  }, [items]);

  const matchingOtherCount = useMemo(() => {
    if (!existing) return 0;
    const tNama = (existing.namaRekening || '').trim().toUpperCase();
    const tNomor = (existing.nomorRekening || '').trim().toUpperCase();
    return allPurchases.filter((p) => {
      if (p.id === existing.id) return false;
      const pNama = (p.namaRekening || '').trim().toUpperCase();
      const pNomor = (p.nomorRekening || '').trim().toUpperCase();
      return (
        (tNama && tNama !== '-' && pNama === tNama && tNomor && tNomor !== '-' && pNomor === tNomor) ||
        (tNama && tNama !== '-' && (!tNomor || tNomor === '-') && pNama === tNama)
      );
    }).length;
  }, [existing, allPurchases]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!kode.trim()) {
      setError('Kode nota wajib diisi.');
      return;
    }

    const built: GoldPurchase[] = [];
    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      const kotorNum = Number(it.beratKotor) || 0;
      const bersihNum = Number(it.beratBersih) || 0;
      if (bersihNum <= 0) {
        setError(`Baris item #${i + 1}: Berat bersih harus lebih dari 0 gram.`);
        return;
      }
      const nominalNum = Number(it.nominal) || 0;
      const cashNum = Number(it.cash) || 0;
      const tfNum =
        it.transferAdmin === ''
          ? Math.max(0, nominalNum - cashNum)
          : Math.max(0, Number(it.transferAdmin) || 0);
      const selisihBatu = Math.max(0, Number(((kotorNum > 0 ? kotorNum : bersihNum) - bersihNum).toFixed(3)));

      built.push({
        id: existing ? existing.id : `rp-${Date.now()}-${i}`,
        no: existing ? existing.no : nextNo + i,
        tanggal,
        kode: kode.trim(),
        kadar: it.kadar.trim(),
        beratKotor: kotorNum > 0 ? kotorNum : bersihNum,
        beratBersih: bersihNum,
        selisihBatu,
        kategori: it.kategori.trim().toUpperCase(),
        nominal: nominalNum,
        pembayaranCash: cashNum,
        pembayaranTransferAdmin: tfNum,
        nominalJualOP: Number(it.jualOP) || 0,
        kodeMasak: kodeMasak.trim() || '1',
        bank: bank.trim() || '-',
        namaRekening: namaRekening.trim() || '-',
        nomorRekening: nomorRekening.trim() || '-',
        rekeningPengirim: rekeningPengirim.trim(),
      });
    }

    if (existing) {
      onSave(built[0], true);
      if (syncOthers && matchingOtherCount > 0) {
        onSyncBankAccount(
          { namaRekening: existing.namaRekening, nomorRekening: existing.nomorRekening },
          {
            namaRekening: namaRekening.trim() || '-',
            nomorRekening: nomorRekening.trim() || '-',
            bank: bank.trim() || '-',
          }
        );
      }
      onClose();
    } else {
      onSaveBatch(built);
    }
  };

  return (
    <ModalFrame
      title={isEdit ? 'Edit Rekapan Pembelian Emas' : 'Tambah Rekapan Pembelian Emas'}
      subtitle={
        isEdit
          ? 'Klik Nama Rekening untuk memilih atau menyinkronkan nomor rekening yang sama.'
          : 'Satu nota bisa berisi banyak item emas tanpa mengetik ulang tanggal, kode nota, dan rekening.'
      }
      onClose={onClose}
      wide
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-[#B91C1C]">
            {error}
          </p>
        )}

        {/* Shared Nota & Rekening Header */}
        <div className="rounded-xl border border-[#E6DFD0] bg-[#FAF7F0] p-4 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-[12px] font-bold text-[#1A1610]">
              Informasi Nota &amp; Rekening (dipakai untuk semua item di bawah)
            </p>
            <span className="text-[11px] font-semibold text-[#7F590C]">
              {accounts.length} rekening tersimpan
            </span>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <div>
              <label htmlFor="rp-tgl" className={labelCls}>Tanggal</label>
              <input id="rp-tgl" type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className={`${inputCls} font-num`} required />
            </div>
            <div>
              <label htmlFor="rp-kode" className={labelCls}>Kode Nota</label>
              <input id="rp-kode" type="text" placeholder="XXI-12-2026" value={kode} onChange={(e) => setKode(e.target.value)} className={`${inputCls} font-num`} required />
            </div>
            <div>
              <label htmlFor="rp-masak" className={labelCls}>Kode Masak</label>
              <input id="rp-masak" type="text" value={kodeMasak} onChange={(e) => setKodeMasak(e.target.value)} className={`${inputCls} font-num`} />
            </div>
            <div>
              <label htmlFor="rp-bank" className={labelCls}>Bank</label>
              <input id="rp-bank" type="text" placeholder="BCA / BRI / -" value={bank} onChange={(e) => setBank(e.target.value)} className={inputCls} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="relative">
              <label htmlFor="rp-namarek" className={labelCls}>
                Nama Rekening <span className="font-normal text-[#8A7C64]">(klik pilih)</span>
              </label>
              <input
                id="rp-namarek"
                type="text"
                autoComplete="off"
                placeholder="Klik atau ketik nama rekening..."
                value={namaRekening}
                onFocus={() => setShowAccountList(true)}
                onBlur={() => window.setTimeout(() => setShowAccountList(false), 160)}
                onChange={(e) => {
                  setNamaRekening(e.target.value);
                  setShowAccountList(true);
                }}
                className={inputCls}
              />
              {showAccountList && filteredAccounts.length > 0 && (
                <div className="table-scroll absolute left-0 right-0 top-[62px] z-20 max-h-48 overflow-y-auto rounded-lg border border-[#DED6C5] bg-white shadow-lg">
                  {filteredAccounts.map((acc) => (
                    <button
                      key={`${acc.namaRekening}-${acc.nomorRekening}-${acc.bank}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applyAccount(acc);
                      }}
                      onClick={() => applyAccount(acc)}
                      className="flex w-full items-center justify-between gap-2 border-b border-[#F2ECE0] px-3 py-2 text-left text-[12px] last:border-b-0 hover:bg-[#FCF6E6]"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-bold text-[#1A1610]">
                          {acc.namaRekening || '(Tanpa Nama)'}
                        </p>
                        <p className="font-num truncate text-[11px] text-[#6B5F49]">
                          {acc.bank || '-'} · {acc.nomorRekening || '-'}
                        </p>
                      </div>
                      <span className="shrink-0 text-[10.5px] font-semibold text-[#7F590C]">
                        {acc.count}x
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div>
              <label htmlFor="rp-norek" className={labelCls}>Nomor Rekening</label>
              <input
                id="rp-norek"
                type="text"
                placeholder="Otomatis dari nama"
                value={nomorRekening}
                onChange={(e) => handleNomorChange(e.target.value)}
                className={`${inputCls} font-num`}
              />
            </div>
            <div>
              <label htmlFor="rp-pengirim" className={labelCls}>Rekening Pengirim (Opsional)</label>
              <input id="rp-pengirim" type="text" value={rekeningPengirim} onChange={(e) => setRekeningPengirim(e.target.value)} className={inputCls} />
            </div>
          </div>

          {isEdit && matchingOtherCount > 0 && (
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-[#E9D49D] bg-[#FCF8EE] px-3 py-2 text-[12px] font-medium text-[#5C440C]">
              <input
                type="checkbox"
                checked={syncOthers}
                onChange={(e) => setSyncOthers(e.target.checked)}
                className="h-4 w-4 accent-[#B88719]"
              />
              Sinkronkan perubahan Nama Rekening, No. Rekening &amp; Bank ke{' '}
              <strong>{matchingOtherCount} transaksi lain</strong> yang sama
            </label>
          )}
        </div>

        {/* Multi-Item List */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-[12.5px] font-bold text-[#1A1610]">
              Daftar Item Emas ({items.length} item)
            </p>
            {!isEdit && (
              <button
                type="button"
                onClick={addItemRow}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#16794B] px-3 text-[12px] font-bold text-white hover:bg-[#146A42]"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Item (Nota Sama)
              </button>
            )}
          </div>

          <div className="max-h-[34vh] space-y-2.5 overflow-y-auto pr-1">
          {items.map((it, idx) => {
            const kotorNum = Number(it.beratKotor) || 0;
            const bersihNum = Number(it.beratBersih) || 0;
            const selisihBatu = Math.max(0, Number(((kotorNum > 0 ? kotorNum : bersihNum) - bersihNum).toFixed(3)));
            return (
              <div
                key={it.key}
                className="rounded-xl border border-[#E6DFD0] bg-white p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between border-b border-[#F2ECE0] pb-2">
                  <span className="text-[11.5px] font-bold text-[#7F590C]">
                    Item #{idx + 1} — Nota {kode.trim() || '(belum diisi)'}
                  </span>
                  {!isEdit && items.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeItemRow(it.key)}
                      aria-label={`Hapus item #${idx + 1}`}
                      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold text-[#B91C1C] hover:bg-red-50"
                    >
                      <Trash2 className="h-3 w-3" />
                      Hapus
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                  <div>
                    <label htmlFor={`rp-kat-${idx}`} className={labelCls}>Kategori</label>
                    <select
                      id={`rp-kat-${idx}`}
                      value={it.kategori}
                      onChange={(e) => updateItem(it.key, { kategori: e.target.value })}
                      className={inputCls}
                    >
                      <option value="PERHIASAN">PERHIASAN</option>
                      <option value="LOGAM MULIA">LOGAM MULIA</option>
                      <option value="TEMBAKAN">TEMBAKAN</option>
                      <option value="LAINNYA">LAINNYA</option>
                    </select>
                  </div>
                  <div>
                    <label htmlFor={`rp-kadar-${idx}`} className={labelCls}>Kadar</label>
                    <input
                      id={`rp-kadar-${idx}`}
                      type="text"
                      placeholder="17 / 99,99"
                      value={it.kadar}
                      onChange={(e) => updateItem(it.key, { kadar: e.target.value })}
                      className={`${inputCls} font-num`}
                    />
                  </div>
                  <div>
                    <label htmlFor={`rp-kotor-${idx}`} className={labelCls}>Berat Kotor (g)</label>
                    <input
                      id={`rp-kotor-${idx}`}
                      type="number"
                      step="0.001"
                      min="0"
                      value={it.beratKotor}
                      onChange={(e) => updateItem(it.key, { beratKotor: e.target.value })}
                      className={`${inputCls} font-num`}
                    />
                  </div>
                  <div>
                    <label htmlFor={`rp-bersih-${idx}`} className={labelCls}>Berat Bersih (g)</label>
                    <input
                      id={`rp-bersih-${idx}`}
                      type="number"
                      step="0.001"
                      min="0.001"
                      value={it.beratBersih}
                      onChange={(e) => updateItem(it.key, { beratBersih: e.target.value })}
                      className={`${inputCls} font-num`}
                      required
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Selisih Batu</label>
                    <div className="font-num flex h-9 items-center rounded-lg border border-[#EAE2D1] bg-[#F5F1E8] px-3 text-[12.5px] font-semibold text-[#6B5F49]">
                      {formatGram(selisihBatu)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div>
                    <label htmlFor={`rp-nominal-${idx}`} className={labelCls}>Nominal Beli (Rp)</label>
                    <input
                      id={`rp-nominal-${idx}`}
                      type="number"
                      min="0"
                      value={it.nominal}
                      onChange={(e) => updateItem(it.key, { nominal: e.target.value })}
                      className={`${inputCls} font-num font-semibold`}
                      required
                    />
                  </div>
                  <div>
                    <label htmlFor={`rp-cash-${idx}`} className={labelCls}>Bayar Cash (Rp)</label>
                    <input
                      id={`rp-cash-${idx}`}
                      type="number"
                      min="0"
                      value={it.cash}
                      onChange={(e) => updateItem(it.key, { cash: e.target.value })}
                      className={`${inputCls} font-num`}
                    />
                  </div>
                  <div>
                    <label htmlFor={`rp-tf-${idx}`} className={labelCls}>Transfer + Admin (Rp)</label>
                    <input
                      id={`rp-tf-${idx}`}
                      type="number"
                      min="0"
                      placeholder="Otomatis"
                      value={it.transferAdmin}
                      onChange={(e) => updateItem(it.key, { transferAdmin: e.target.value })}
                      className={`${inputCls} font-num`}
                    />
                  </div>
                  <div>
                    <label htmlFor={`rp-op-${idx}`} className={labelCls}>Nominal Jual +O:P</label>
                    <input
                      id={`rp-op-${idx}`}
                      type="number"
                      min="0"
                      value={it.jualOP}
                      onChange={(e) => updateItem(it.key, { jualOP: e.target.value })}
                      className={`${inputCls} font-num`}
                    />
                  </div>
                </div>
              </div>
            );
          })}
          </div>
        </div>

        {/* Summary footer */}
        {!isEdit && (
          <div className="grid grid-cols-2 gap-2 rounded-xl border border-[#2C2314] bg-[#16120B] px-4 py-3 text-[#FCF6E6] sm:grid-cols-4">
            <div>
              <p className="text-[10.5px] text-[#BFB397]">Total Berat Bersih</p>
              <p className="font-num text-[14px] font-bold">{formatGram(summary.totalBersih)}</p>
            </div>
            <div>
              <p className="text-[10.5px] text-[#BFB397]">Total Nominal</p>
              <p className="font-num text-[14px] font-bold text-[#F4D078]">
                {formatRupiah(summary.totalNominal)}
              </p>
            </div>
            <div>
              <p className="text-[10.5px] text-[#BFB397]">Total Cash</p>
              <p className="font-num text-[14px] font-semibold">{formatRupiah(summary.totalCash)}</p>
            </div>
            <div>
              <p className="text-[10.5px] text-[#BFB397]">Total Transfer</p>
              <p className="font-num text-[14px] font-semibold">{formatRupiah(summary.totalTf)}</p>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-[#EFE8DA] pt-3">
          <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#DED6C5] px-4 text-[12.5px] font-semibold text-[#3C3325] hover:bg-[#F5F1E8]">
            Batal
          </button>
          <MagneticButton type="submit" className="h-9 rounded-lg bg-[#B88719] px-5 text-[12.5px] font-bold text-white hover:bg-[#9F710F]">
            {isEdit
              ? 'Simpan Perubahan'
              : items.length > 1
              ? `Simpan ${items.length} Item Pembelian`
              : 'Simpan Pembelian'}
          </MagneticButton>
        </div>
      </form>
    </ModalFrame>
  );
}

/* ---------- 1b. Modal Sinkron Nama & Nomor Rekening ---------- */
function SyncRekeningModal({
  target,
  purchases,
  onSync,
  onClose,
}: {
  target: { namaRekening: string; nomorRekening: string; bank: string };
  purchases: GoldPurchase[];
  onSync: (
    target: { namaRekening: string; nomorRekening: string },
    next: { namaRekening: string; nomorRekening: string; bank: string }
  ) => void;
  onClose: () => void;
}) {
  const [nama, setNama] = useState(target.namaRekening === '-' ? '' : target.namaRekening);
  const [nomor, setNomor] = useState(target.nomorRekening === '-' ? '' : target.nomorRekening);
  const [bank, setBank] = useState(target.bank === '-' ? '' : target.bank);

  const matched = useMemo(() => {
    const tNama = (target.namaRekening || '').trim().toUpperCase();
    const tNomor = (target.nomorRekening || '').trim().toUpperCase();
    return purchases.filter((p) => {
      const pNama = (p.namaRekening || '').trim().toUpperCase();
      const pNomor = (p.nomorRekening || '').trim().toUpperCase();
      return (
        (tNama && tNama !== '-' && pNama === tNama && tNomor && tNomor !== '-' && pNomor === tNomor) ||
        (tNama && tNama !== '-' && (!tNomor || tNomor === '-') && pNama === tNama) ||
        (tNomor && tNomor !== '-' && (!tNama || tNama === '-') && pNomor === tNomor)
      );
    });
  }, [purchases, target]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSync(
      { namaRekening: target.namaRekening, nomorRekening: target.nomorRekening },
      { namaRekening: nama.trim() || '-', nomorRekening: nomor.trim() || '-', bank: bank.trim() || '-' }
    );
    onClose();
  };

  return (
    <ModalFrame
      title="Sinkron Nama & Nomor Rekening"
      subtitle={`Perubahan di sini akan otomatis menyinkronkan ${matched.length} transaksi yang memiliki rekening sama.`}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="rounded-xl border border-[#E6DFD0] bg-[#FAF7F0] p-3 text-[12px] text-[#5C513D]">
          <div className="flex items-center gap-2 font-bold text-[#1A1610]">
            <Users className="h-4 w-4 text-[#B88719]" />
            {matched.length} transaksi ditemukan untuk rekening ini
          </div>
          <p className="mt-1 text-[11.5px] text-[#7D7058]">
            Nota terkait: {matched.slice(0, 6).map((m) => m.kode).join(', ')}
            {matched.length > 6 ? `, +${matched.length - 6} lainnya` : ''}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="sr-bank" className={labelCls}>Bank</label>
            <input id="sr-bank" type="text" value={bank} onChange={(e) => setBank(e.target.value)} className={inputCls} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="sr-nama" className={labelCls}>Nama Rekening</label>
            <input id="sr-nama" type="text" value={nama} onChange={(e) => setNama(e.target.value)} className={inputCls} required />
          </div>
        </div>
        <div>
          <label htmlFor="sr-nomor" className={labelCls}>Nomor Rekening</label>
          <input id="sr-nomor" type="text" value={nomor} onChange={(e) => setNomor(e.target.value)} className={`${inputCls} font-num`} required />
        </div>

        <div className="flex justify-end gap-2 border-t border-[#EFE8DA] pt-3">
          <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#DED6C5] px-4 text-[12.5px] font-semibold text-[#3C3325]">
            Batal
          </button>
          <MagneticButton type="submit" className="h-9 rounded-lg bg-[#B88719] px-5 text-[12.5px] font-bold text-white hover:bg-[#9F710F]">
            Sinkronkan {matched.length} Transaksi
          </MagneticButton>
        </div>
      </form>
    </ModalFrame>
  );
}

/* ---------- 2. Modal Catatan Masak ---------- */
function CatatanMasakModal({
  existing,
  nextNo,
  onSave,
  onClose,
}: {
  existing?: CatatanMasak;
  nextNo: number;
  onSave: (item: CatatanMasak, isEdit: boolean) => void;
  onClose: () => void;
}) {
  const [tanggal, setTanggal] = useState(existing?.tanggal || getTodayISO());
  const [kodeMasak, setKodeMasak] = useState(existing?.kodeMasak || '1');
  const [beratMasuk, setBeratMasuk] = useState(String(existing?.beratMasuk ?? ''));
  const [beratHasil24k, setBeratHasil24k] = useState(String(existing?.beratHasil24k ?? ''));
  const [modalEmas, setModalEmas] = useState(String(existing?.modalEmas ?? ''));
  const [biayaMasak, setBiayaMasak] = useState(String(existing?.biayaMasak ?? 0));
  const [hargaJualPerGram, setHargaJualPerGram] = useState(
    String(existing?.hargaJualPerGram ?? 2200000)
  );
  const [pembeli, setPembeli] = useState(existing?.pembeli || '');
  const [keterangan, setKeterangan] = useState(existing?.keterangan || '');

  const masukNum = Number(beratMasuk) || 0;
  const hasilNum = Number(beratHasil24k) || 0;
  const susutGram = Math.max(0, masukNum - hasilNum);
  const susutPersen = masukNum > 0 ? (susutGram / masukNum) * 100 : 0;
  const totalPenjualan = Math.round(hasilNum * (Number(hargaJualPerGram) || 0));
  const labaBersih = totalPenjualan - (Number(modalEmas) || 0) - (Number(biayaMasak) || 0);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(
      {
        id: existing?.id || `cm-${Date.now()}`,
        no: existing?.no || nextNo,
        tanggal,
        kodeMasak: kodeMasak.trim() || '1',
        beratMasuk: masukNum,
        beratHasil24k: hasilNum,
        susutGram,
        susutPersen,
        modalEmas: Number(modalEmas) || 0,
        biayaMasak: Number(biayaMasak) || 0,
        hargaJualPerGram: Number(hargaJualPerGram) || 0,
        totalPenjualan,
        labaBersih,
        pembeli: pembeli.trim(),
        keterangan: keterangan.trim(),
      },
      Boolean(existing)
    );
    onClose();
  };

  return (
    <ModalFrame
      title={existing ? 'Edit Catatan Masak' : 'Tambah Catatan Masak'}
      subtitle="Realisasi leburan emas menjadi kadar 24K murni."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="cm-tgl" className={labelCls}>Tanggal Masak</label>
            <input id="cm-tgl" type="date" value={tanggal} onChange={(e) => setTanggal(e.target.value)} className={`${inputCls} font-num`} required />
          </div>
          <div>
            <label htmlFor="cm-kode" className={labelCls}>Kode Masak</label>
            <input id="cm-kode" type="text" value={kodeMasak} onChange={(e) => setKodeMasak(e.target.value)} className={`${inputCls} font-num`} required />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="cm-masuk" className={labelCls}>Berat Masuk (g)</label>
            <input id="cm-masuk" type="number" step="0.001" min="0" value={beratMasuk} onChange={(e) => setBeratMasuk(e.target.value)} className={`${inputCls} font-num`} required />
          </div>
          <div>
            <label htmlFor="cm-hasil" className={labelCls}>Berat Hasil 24K (g)</label>
            <input id="cm-hasil" type="number" step="0.001" min="0" value={beratHasil24k} onChange={(e) => setBeratHasil24k(e.target.value)} className={`${inputCls} font-num`} required />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label htmlFor="cm-modal" className={labelCls}>Modal Emas (Rp)</label>
            <input id="cm-modal" type="number" min="0" value={modalEmas} onChange={(e) => setModalEmas(e.target.value)} className={`${inputCls} font-num`} />
          </div>
          <div>
            <label htmlFor="cm-biaya" className={labelCls}>Biaya Masak (Rp)</label>
            <input id="cm-biaya" type="number" min="0" value={biayaMasak} onChange={(e) => setBiayaMasak(e.target.value)} className={`${inputCls} font-num`} />
          </div>
          <div>
            <label htmlFor="cm-harga" className={labelCls}>Harga Jual / g</label>
            <input id="cm-harga" type="number" min="0" value={hargaJualPerGram} onChange={(e) => setHargaJualPerGram(e.target.value)} className={`${inputCls} font-num`} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="cm-pembeli" className={labelCls}>Nama Pembeli / Leburan</label>
            <input id="cm-pembeli" type="text" value={pembeli} onChange={(e) => setPembeli(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label htmlFor="cm-ket" className={labelCls}>Keterangan</label>
            <input id="cm-ket" type="text" value={keterangan} onChange={(e) => setKeterangan(e.target.value)} className={inputCls} />
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 rounded-xl border border-[#EAE2D1] bg-[#FAF7F0] p-3 text-center">
          <div>
            <p className="text-[11px] text-[#7D7058]">Susut</p>
            <p className="font-num text-[13px] font-semibold text-[#B91C1C]">
              {formatGram(susutGram, 2)} ({formatPercent(susutPersen, 1)})
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#7D7058]">Total Jual</p>
            <p className="font-num text-[13px] font-semibold text-[#1A1610]">
              {formatRupiah(totalPenjualan)}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-[#7D7058]">Laba Bersih</p>
            <p className={`font-num text-[13px] font-bold ${labaBersih >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'}`}>
              {formatRupiah(labaBersih)}
            </p>
          </div>
        </div>

        <div className="flex justify-end gap-2 border-t border-[#EFE8DA] pt-3">
          <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#DED6C5] px-4 text-[12.5px] font-semibold text-[#3C3325]">
            Batal
          </button>
          <MagneticButton type="submit" className="h-9 rounded-lg bg-[#B88719] px-5 text-[12.5px] font-bold text-white hover:bg-[#9F710F]">
            Simpan Catatan
          </MagneticButton>
        </div>
      </form>
    </ModalFrame>
  );
}

/* ---------- 3. Modal +Beli Stock LM / Silver King ---------- */
function StockBuyModal({
  kind,
  existing,
  nextNo,
  onSave,
  onClose,
}: {
  kind: StockKind;
  existing?: StockItem;
  nextNo: number;
  onSave: (item: StockItem, isEdit: boolean) => void;
  onClose: () => void;
}) {
  const isLM = kind === 'LM';
  const [tanggalBeli, setTanggalBeli] = useState(existing?.tanggalBeli || getTodayISO());
  const [kode, setKode] = useState(existing?.kode || '');
  const [brand, setBrand] = useState(existing?.brand || (isLM ? 'Antam LM' : 'Silver King'));
  const [tahunSeri, setTahunSeri] = useState(existing?.tahunSeri || '2026');
  const [beratGram, setBeratGram] = useState(String(existing?.beratGram ?? (isLM ? '5' : '100')));
  const [kadar, setKadar] = useState(existing?.kadar || (isLM ? '99,99%' : '99,9%'));
  const [nominalBeli, setNominalBeli] = useState(String(existing?.nominalBeli ?? ''));
  const [supplier, setSupplier] = useState(existing?.supplier || '');

  // Editable sale status & buyer fields when correcting an existing stock item
  const [status, setStatus] = useState<'TERSEDIA' | 'TERJUAL'>(existing?.status || 'TERSEDIA');
  const [tanggalJual, setTanggalJual] = useState(existing?.tanggalJual || getTodayISO());
  const [hargaJualPerGram, setHargaJualPerGram] = useState(
    existing?.hargaJualPerGram !== undefined ? String(existing.hargaJualPerGram) : ''
  );
  const [nominalJual, setNominalJual] = useState(
    existing?.nominalJual !== undefined ? String(existing.nominalJual) : ''
  );
  const [namaPembeli, setNamaPembeli] = useState(existing?.namaPembeli || '');
  const [metodeBayarJual, setMetodeBayarJual] = useState(existing?.metodeBayarJual || '');
  const [nomorNotaJual, setNomorNotaJual] = useState(existing?.nomorNotaJual || '');

  const beratNum = Number(beratGram) || 0;
  const nominalNum = Number(nominalBeli) || 0;
  const hargaPerGram = beratNum > 0 ? Math.round(nominalNum / beratNum) : 0;

  const hargaJualNum = Number(hargaJualPerGram) || 0;
  const nominalJualComputed =
    Number(nominalJual) > 0
      ? Math.round(Number(nominalJual))
      : hargaJualNum > 0 && beratNum > 0
      ? Math.round(beratNum * hargaJualNum)
      : 0;
  const labaPreview =
    status === 'TERJUAL' && nominalJualComputed > 0 ? nominalJualComputed - nominalNum : undefined;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!kode.trim() || beratNum <= 0 || nominalNum <= 0) return;
    const isSold = Boolean(existing) && status === 'TERJUAL';
    onSave(
      {
        id: existing?.id || `${kind.toLowerCase()}-${Date.now()}`,
        no: existing?.no || nextNo,
        kind,
        tanggalBeli,
        kode: kode.trim(),
        brand: brand.trim() || (isLM ? 'Antam LM' : 'Silver King'),
        tahunSeri: tahunSeri.trim(),
        beratGram: beratNum,
        kadar: kadar.trim(),
        hargaBeliPerGram: hargaPerGram,
        nominalBeli: nominalNum,
        supplier: supplier.trim() || '-',
        status: isSold ? 'TERJUAL' : 'TERSEDIA',
        tanggalJual: isSold ? tanggalJual || undefined : undefined,
        hargaJualPerGram: isSold && hargaJualNum > 0 ? Math.round(hargaJualNum) : undefined,
        nominalJual: isSold && nominalJualComputed > 0 ? nominalJualComputed : undefined,
        namaPembeli: isSold ? namaPembeli.trim() || undefined : undefined,
        metodeBayarJual: isSold ? metodeBayarJual.trim() || undefined : undefined,
        nomorNotaJual: isSold ? nomorNotaJual.trim() || undefined : undefined,
        laba: isSold ? labaPreview : undefined,
        sourcePurchaseId: existing?.sourcePurchaseId,
      },
      Boolean(existing)
    );
    onClose();
  };

  return (
    <ModalFrame
      title={
        existing
          ? `Edit ${isLM ? 'Stock LM' : 'Stock Silver King'}`
          : `+Beli ${isLM ? 'Stock LM' : 'Stock Silver King'}`
      }
      subtitle={
        existing
          ? `Perbaiki data pembelian, status (TERSEDIA / TERJUAL), maupun nama pembeli ${isLM ? 'Logam Mulia' : 'Silver King'}.`
          : `Catat pembelian ${isLM ? 'Logam Mulia' : 'Silver King'} baru ke dalam inventaris tersedia.`
      }
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="sb-tgl" className={labelCls}>Tanggal Beli</label>
            <input id="sb-tgl" type="date" value={tanggalBeli} onChange={(e) => setTanggalBeli(e.target.value)} className={`${inputCls} font-num`} required />
          </div>
          <div>
            <label htmlFor="sb-kode" className={labelCls}>Kode / No. Seri</label>
            <input id="sb-kode" type="text" placeholder={isLM ? 'LM-2026-01' : 'SK-100G-01'} value={kode} onChange={(e) => setKode(e.target.value)} className={`${inputCls} font-num`} required />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="sb-brand" className={labelCls}>Brand</label>
            <input id="sb-brand" type="text" value={brand} onChange={(e) => setBrand(e.target.value)} className={inputCls} />
          </div>
          <div>
            <label htmlFor="sb-tahun" className={labelCls}>Tahun / Seri</label>
            <input id="sb-tahun" type="text" placeholder="2023-2024" value={tahunSeri} onChange={(e) => setTahunSeri(e.target.value)} className={inputCls} />
          </div>
        </div>
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label htmlFor="sb-berat" className={labelCls}>Berat (gram)</label>
            <input id="sb-berat" type="number" step="0.001" min="0.001" value={beratGram} onChange={(e) => setBeratGram(e.target.value)} className={`${inputCls} font-num`} required />
          </div>
          <div>
            <label htmlFor="sb-kadar" className={labelCls}>Kadar</label>
            <input id="sb-kadar" type="text" value={kadar} onChange={(e) => setKadar(e.target.value)} className={`${inputCls} font-num`} />
          </div>
          <div>
            <label htmlFor="sb-supplier" className={labelCls}>Penjual / Sumber</label>
            <input id="sb-supplier" type="text" value={supplier} onChange={(e) => setSupplier(e.target.value)} className={inputCls} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="sb-nominal" className={labelCls}>Total Nominal Beli (Rp)</label>
            <input id="sb-nominal" type="number" min="1" value={nominalBeli} onChange={(e) => setNominalBeli(e.target.value)} className={`${inputCls} font-num font-semibold`} required />
          </div>
          <div>
            <label className={labelCls}>Harga Beli / Gram (Otomatis)</label>
            <div className="font-num flex h-9 items-center rounded-lg border border-[#EAE2D1] bg-[#F5F1E8] px-3 text-[13px] font-semibold text-[#1A1610]">
              {formatRupiah(hargaPerGram)}/g
            </div>
          </div>
        </div>

        {existing && (
          <div className="space-y-3 rounded-xl border border-[#E6DFD0] bg-[#FAF7F0] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-[#1A1610]">
                Status &amp; Data Penjualan
              </span>
              <div className="inline-flex rounded-lg border border-[#DED6C5] bg-white p-0.5">
                <button
                  type="button"
                  onClick={() => setStatus('TERSEDIA')}
                  className={`rounded-md px-3 py-1 text-[11px] font-bold transition ${
                    status === 'TERSEDIA'
                      ? 'bg-[#16794B] text-white'
                      : 'text-[#5C513D] hover:bg-[#F5F1E8]'
                  }`}
                >
                  TERSEDIA
                </button>
                <button
                  type="button"
                  onClick={() => setStatus('TERJUAL')}
                  className={`rounded-md px-3 py-1 text-[11px] font-bold transition ${
                    status === 'TERJUAL'
                      ? 'bg-[#B88719] text-white'
                      : 'text-[#5C513D] hover:bg-[#F5F1E8]'
                  }`}
                >
                  TERJUAL
                </button>
              </div>
            </div>

            {status === 'TERJUAL' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="sb-pembeli" className={labelCls}>Nama Pembeli</label>
                    <input
                      id="sb-pembeli"
                      type="text"
                      placeholder="Contoh: TOTON / SAID"
                      value={namaPembeli}
                      onChange={(e) => setNamaPembeli(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="sb-tgl-jual" className={labelCls}>Tanggal Jual</label>
                    <input
                      id="sb-tgl-jual"
                      type="date"
                      value={tanggalJual}
                      onChange={(e) => setTanggalJual(e.target.value)}
                      className={`${inputCls} font-num`}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="sb-hj-gram" className={labelCls}>Harga Jual / Gram (Rp)</label>
                    <input
                      id="sb-hj-gram"
                      type="number"
                      min="0"
                      value={hargaJualPerGram}
                      onChange={(e) => {
                        setHargaJualPerGram(e.target.value);
                        const h = Number(e.target.value) || 0;
                        if (h > 0 && beratNum > 0) {
                          setNominalJual(String(Math.round(h * beratNum)));
                        }
                      }}
                      className={`${inputCls} font-num`}
                    />
                  </div>
                  <div>
                    <label htmlFor="sb-nom-jual" className={labelCls}>Total Nominal Jual (Rp)</label>
                    <input
                      id="sb-nom-jual"
                      type="number"
                      min="0"
                      value={nominalJual}
                      onChange={(e) => setNominalJual(e.target.value)}
                      className={`${inputCls} font-num font-semibold`}
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label htmlFor="sb-metode-jual" className={labelCls}>Metode Bayar</label>
                    <input
                      id="sb-metode-jual"
                      type="text"
                      placeholder="Cash / Transfer BCA"
                      value={metodeBayarJual}
                      onChange={(e) => setMetodeBayarJual(e.target.value)}
                      className={inputCls}
                    />
                  </div>
                  <div>
                    <label htmlFor="sb-nota-jual" className={labelCls}>No. Nota Jual</label>
                    <input
                      id="sb-nota-jual"
                      type="text"
                      value={nomorNotaJual}
                      onChange={(e) => setNomorNotaJual(e.target.value)}
                      className={`${inputCls} font-num`}
                    />
                  </div>
                </div>
                {labaPreview !== undefined && (
                  <div className="flex items-center justify-between rounded-lg bg-white px-3 py-2 text-[12px] ring-1 ring-[#EAE2D1]">
                    <span className="font-semibold text-[#5C513D]">Estimasi Laba / Rugi</span>
                    <span
                      className={`font-num font-bold ${
                        labaPreview >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'
                      }`}
                    >
                      {labaPreview >= 0 ? '+' : ''}
                      {formatRupiah(labaPreview)}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-[#EFE8DA] pt-3">
          <button type="button" onClick={onClose} className="h-9 rounded-lg border border-[#DED6C5] px-4 text-[12.5px] font-semibold text-[#3C3325]">
            Batal
          </button>
          <MagneticButton type="submit" className="h-9 rounded-lg bg-[#16794B] px-5 text-[12.5px] font-bold text-white hover:bg-[#146A42]">
            {existing ? 'Simpan Perubahan' : `Simpan +Beli ${isLM ? 'LM' : 'Silver'}`}
          </MagneticButton>
        </div>
      </form>
    </ModalFrame>
  );
}

/* ---------- 4. Modal +Jual Stock LM / Silver King (CLICK TO SELECT!) ---------- */
function StockSellModal({
  kind,
  items,
  preselectedId,
  onSell,
  onClose,
}: {
  kind: StockKind;
  items: StockItem[];
  preselectedId?: string;
  onSell: (
    kind: StockKind,
    id: string,
    hargaJualPerGram: number,
    namaPembeli: string,
    metodeBayarJual: string,
    tanggalJual: string
  ) => void;
  onClose: () => void;
}) {
  const isLM = kind === 'LM';
  const available = items.filter((i) => i.status === 'TERSEDIA');
  const [selectedId, setSelectedId] = useState(
    preselectedId && available.some((a) => a.id === preselectedId) ? preselectedId : ''
  );
  const [search, setSearch] = useState('');
  const [hargaJualPerGram, setHargaJualPerGram] = useState('');
  const [namaPembeli, setNamaPembeli] = useState('');
  const [metodeBayar, setMetodeBayar] = useState<string>('Transfer BCA');
  const [tanggalJual, setTanggalJual] = useState(getTodayISO());
  const [error, setError] = useState('');

  const filteredAvail = available.filter((a) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${a.kode} ${a.brand} ${a.tahunSeri} ${a.beratGram} ${a.supplier}`
      .toLowerCase()
      .includes(q);
  });

  const selected = available.find((a) => a.id === selectedId);
  const preview = selected
    ? computeStockSalePreview(selected, Number(hargaJualPerGram) || 0)
    : null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) {
      setError(`Pilih dulu item ${isLM ? 'LM' : 'Silver King'} yang ingin dijual.`);
      return;
    }
    const priceNum = Number(hargaJualPerGram) || 0;
    if (priceNum <= 0) {
      setError('Masukkan nominal harga jual per gram.');
      return;
    }
    if (!namaPembeli.trim()) {
      setError('Masukkan nama pembeli.');
      return;
    }
    // Parent transitions directly to the printable Nota Pembeli modal
    onSell(kind, selected.id, priceNum, namaPembeli.trim(), metodeBayar, tanggalJual);
  };

  return (
    <ModalFrame
      title={`+Jual ${isLM ? 'Stock LM' : 'Stock Silver King'}`}
      subtitle={`Klik item ${isLM ? 'LM' : 'Silver King'} yang tersedia, isi Harga Jual / Gram, Nama Pembeli, dan Metode Bayar. Nota otomatis dibuat.`}
      onClose={onClose}
      wide
    >
      {available.length === 0 ? (
        <div className="py-8 text-center">
          <p className="text-[14px] font-semibold text-[#3C3325]">
            Tidak ada stok {isLM ? 'LM' : 'Silver King'} yang tersedia untuk dijual.
          </p>
          <p className="mt-1 text-[12.5px] text-[#7D7058]">
            Tambahkan stok terlebih dahulu melalui tombol +Beli.
          </p>
          <button
            type="button"
            onClick={onClose}
            className="mt-4 h-9 rounded-lg border border-[#DED6C5] px-4 text-[12.5px] font-semibold text-[#3C3325]"
          >
            Tutup
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-[#B91C1C]">
              {error}
            </p>
          )}

          {/* Step 1: Clickable inventory cards */}
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[12px] font-bold text-[#1A1610]">
                1. Klik {isLM ? 'LM' : 'Silver King'} yang ingin dijual ({available.length} tersedia)
              </span>
              <div className="relative w-52">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#9A8C72]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari kode / gram..."
                  className="h-8 w-full rounded-lg border border-[#DED6C5] bg-[#FDFBF7] pl-8 pr-2 text-[12px] focus:border-[#B88719] focus:outline-none"
                />
              </div>
            </div>

            <div className="table-scroll grid max-h-[210px] grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2">
              {filteredAvail.map((item) => {
                const isSelected = item.id === selectedId;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id);
                      setError('');
                    }}
                    className={`flex items-start justify-between rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? 'border-[#B88719] bg-[#FCF6E6] ring-2 ring-[#B88719]/25'
                        : 'border-[#E6DFD0] bg-white hover:border-[#C99B34] hover:bg-[#FAF7F0]'
                    }`}
                  >
                    <div>
                      <p className="text-[12.5px] font-bold text-[#1A1610]">
                        {item.brand} · <span className="font-num">{formatGram(item.beratGram, 2)}</span>
                      </p>
                      <p className="font-num mt-0.5 text-[11px] text-[#6B5F49]">
                        {item.kode} ({item.tahunSeri}) · {formatDateID(item.tanggalBeli)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-num text-[12px] font-semibold text-[#1A1610]">
                        {formatRupiah(item.nominalBeli)}
                      </p>
                      <p className="font-num text-[10.5px] text-[#7D7058]">
                        {formatRupiah(item.hargaBeliPerGram)}/g
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Step 2: Harga Jual per Gram + Nama Pembeli + Metode Bayar + Tanggal */}
          <div className="rounded-xl border border-[#E6DFD0] bg-[#FAF7F0] p-4">
            <p className="mb-3 text-[12px] font-bold text-[#1A1610]">
              2. Masukkan Harga Jual / Gram, Nama Pembeli & Metode Bayar
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="sell-harga-gram" className={labelCls}>
                  Harga Jual / Gram (Rp)
                </label>
                <input
                  id="sell-harga-gram"
                  type="number"
                  min="1"
                  placeholder="Contoh: 2350000"
                  value={hargaJualPerGram}
                  onChange={(e) => {
                    setHargaJualPerGram(e.target.value);
                    setError('');
                  }}
                  className={`${inputCls} font-num font-semibold`}
                  required
                />
              </div>
              <div>
                <label htmlFor="sell-pembeli" className={labelCls}>
                  Nama Pembeli
                </label>
                <input
                  id="sell-pembeli"
                  type="text"
                  placeholder="Nama lengkap pembeli"
                  value={namaPembeli}
                  onChange={(e) => {
                    setNamaPembeli(e.target.value);
                    setError('');
                  }}
                  className={inputCls}
                  required
                />
              </div>
              <div>
                <label htmlFor="sell-metode" className={labelCls}>
                  Metode Bayar
                </label>
                <select
                  id="sell-metode"
                  value={metodeBayar}
                  onChange={(e) => setMetodeBayar(e.target.value)}
                  className={inputCls}
                >
                  {PAYMENT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="sell-tanggal" className={labelCls}>
                  Tanggal Jual
                </label>
                <input
                  id="sell-tanggal"
                  type="date"
                  value={tanggalJual}
                  onChange={(e) => setTanggalJual(e.target.value)}
                  className={`${inputCls} font-num`}
                />
              </div>
            </div>

            {selected && preview && (
              <div className="mt-4 grid grid-cols-3 gap-2 border-t border-[#E6DFD0] pt-3 text-center">
                <div>
                  <p className="text-[11px] text-[#7D7058]">Modal Beli ({formatGram(selected.beratGram, 2)})</p>
                  <p className="font-num text-[14px] font-semibold text-[#1A1610]">
                    {formatRupiah(preview.modalBeli)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#7D7058]">Total Nominal Jual</p>
                  <p className="font-num text-[14px] font-bold text-[#1A1610]">
                    {formatRupiah(preview.nominalJual)}
                  </p>
                </div>
                <div>
                  <p className="text-[11px] text-[#7D7058]">Estimasi Laba / Rugi</p>
                  <p
                    className={`font-num text-[14px] font-bold ${
                      preview.laba >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'
                    }`}
                  >
                    {preview.laba >= 0 ? '+' : ''}
                    {formatRupiah(preview.laba)} ({formatPercent(preview.marginPersen, 1)})
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-lg border border-[#DED6C5] px-4 text-[12.5px] font-semibold text-[#3C3325]"
            >
              Batal
            </button>
            <MagneticButton
              type="submit"
              className="h-9 rounded-lg bg-[#B88719] px-5 text-[12.5px] font-bold text-white hover:bg-[#9F710F]"
            >
              Konfirmasi Jual
            </MagneticButton>
          </div>
        </form>
      )}
    </ModalFrame>
  );
}

/* ---------- 5. Modal Pengeluaran Cash / Bekasi (Multi-Item Tanggal & Nota Sama) ---------- */
interface ExpenseDraftItem {
  key: string;
  kategori: 'CASH' | 'TRANSFER';
  keterangan: string;
  penerima: string;
  banyaknya: string;
  hargaSatuan: string;
  nominal: string;
  catatan: string;
}

function makeEmptyExpenseDraftItem(key: string, defaultKategori: 'CASH' | 'TRANSFER' = 'CASH'): ExpenseDraftItem {
  return {
    key,
    kategori: defaultKategori,
    keterangan: '',
    penerima: '',
    banyaknya: '',
    hargaSatuan: '',
    nominal: '',
    catatan: '',
  };
}

function parseExpenseQty(raw: string): number {
  const m = raw.trim().match(/^(\d+(?:[.,]\d+)?)/);
  if (!m) return 0;
  const n = Number(m[1].replace(',', '.'));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function ExpenseFormModal({
  target,
  initialTipe,
  existing,
  allEntries,
  nextNo,
  onSave,
  onSaveBatch,
  onClose,
}: {
  target: 'CASH' | 'BEKASI';
  initialTipe?: 'KELUAR' | 'TAMBAH_SALDO';
  existing?: ExpenseEntry;
  allEntries: ExpenseEntry[];
  nextNo: number;
  onSave: (target: 'CASH' | 'BEKASI', item: ExpenseEntry, isEdit: boolean) => void;
  onSaveBatch: (target: 'CASH' | 'BEKASI', items: ExpenseEntry[]) => void;
  onClose: () => void;
}) {
  const isEdit = Boolean(existing);
  const isCash = target === 'CASH';
  const [tipe, setTipe] = useState<'KELUAR' | 'TAMBAH_SALDO'>(
    existing?.tipe === 'TAMBAH_SALDO' ? 'TAMBAH_SALDO' : initialTipe || 'KELUAR'
  );
  const isTopUp = isCash && tipe === 'TAMBAH_SALDO';

  const [tanggal, setTanggal] = useState(existing?.tanggal || getTodayISO());
  const [kodeNota, setKodeNota] = useState(
    existing?.kodeNota && existing.kodeNota !== '-' ? existing.kodeNota : ''
  );
  const [error, setError] = useState('');

  const [items, setItems] = useState<ExpenseDraftItem[]>(() =>
    existing
      ? [
          {
            key: existing.id,
            kategori: String(existing.kategori || '').toUpperCase().includes('TRAN')
              ? 'TRANSFER'
              : 'CASH',
            keterangan: existing.keterangan || '',
            penerima: existing.penerima || '',
            banyaknya:
              existing.banyaknya ||
              (!isCash && existing.penerima && existing.penerima !== '-' ? existing.penerima : ''),
            hargaSatuan:
              existing.hargaSatuan && existing.hargaSatuan > 0 ? String(existing.hargaSatuan) : '',
            nominal: String(existing.nominal ?? ''),
            catatan: existing.catatan || '',
          },
        ]
      : [makeEmptyExpenseDraftItem('exp-1', 'CASH')]
  );

  // Recent distinct receipt codes for fast selection
  const existingNotas = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (let i = allEntries.length - 1; i >= 0; i -= 1) {
      const code = (allEntries[i].kodeNota || '').trim();
      if (!code || code === '-' || seen.has(code.toUpperCase())) continue;
      seen.add(code.toUpperCase());
      out.push(code);
      if (out.length >= 25) break;
    }
    return out;
  }, [allEntries]);

  // Notice when user enters a date/receipt already recorded in this sheet
  const existingMatchCount = useMemo(() => {
    if (isEdit) return 0;
    const cleanNota = kodeNota.trim().toUpperCase();
    return allEntries.filter((entry) => {
      if (cleanNota && cleanNota !== '-') {
        return entry.tanggal === tanggal && (entry.kodeNota || '').trim().toUpperCase() === cleanNota;
      }
      return entry.tanggal === tanggal;
    }).length;
  }, [allEntries, isEdit, kodeNota, tanggal]);

  const updateItem = (key: string, patch: Partial<ExpenseDraftItem>) => {
    setItems((prev) => prev.map((it) => (it.key === key ? { ...it, ...patch } : it)));
    setError('');
  };

  const addItemRow = () => {
    setItems((prev) => {
      const lastKategori = prev[prev.length - 1]?.kategori || 'CASH';
      return [
        ...prev,
        makeEmptyExpenseDraftItem(`exp-${Date.now()}-${prev.length + 1}`, lastKategori),
      ];
    });
  };

  const removeItemRow = (key: string) => {
    setItems((prev) => (prev.length > 1 ? prev.filter((it) => it.key !== key) : prev));
  };

  const summary = useMemo(() => {
    let totalNominal = 0;
    for (const it of items) {
      const qty = parseExpenseQty(it.banyaknya);
      const hs = Math.max(0, Math.round(Number(it.hargaSatuan) || 0));
      const autoTotal = !isCash && qty > 0 && hs > 0 ? Math.round(qty * hs) : 0;
      const resolved =
        Number(it.nominal) > 0 ? Math.round(Number(it.nominal)) : autoTotal > 0 ? autoTotal : 0;
      totalNominal += resolved;
    }
    return { totalNominal };
  }, [isCash, items]);

  const modalTitle = isCash
    ? isTopUp
      ? existing
        ? 'Edit Saldo Cash'
        : 'Tambah Saldo Cash'
      : existing
      ? 'Edit Pengeluaran Cash'
      : 'Tambah Pengeluaran Cash'
    : existing
    ? 'Edit Pengeluaran Bekasi'
    : 'Tambah Pengeluaran Bekasi';

  const modalSubtitle = !isEdit
    ? 'Isi Tanggal & Kode Nota cukup sekali di atas, lalu gunakan tombol + Tambah Item untuk beberapa barang/baris pada nota atau tanggal yang sama.'
    : undefined;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanNota = kodeNota.trim() || '-';
    const built: ExpenseEntry[] = [];

    for (let i = 0; i < items.length; i += 1) {
      const it = items[i];
      const qty = parseExpenseQty(it.banyaknya);
      const hs = Math.max(0, Math.round(Number(it.hargaSatuan) || 0));
      const autoTotal = !isCash && qty > 0 && hs > 0 ? Math.round(qty * hs) : 0;
      const resolvedNominal =
        Number(it.nominal) > 0 ? Math.round(Number(it.nominal)) : autoTotal > 0 ? autoTotal : 0;

      if (!it.keterangan.trim()) {
        setError(`Baris item #${i + 1}: Keterangan wajib diisi.`);
        return;
      }
      if (resolvedNominal <= 0) {
        setError(`Baris item #${i + 1}: Nominal harus lebih dari 0.`);
        return;
      }

      const entry: ExpenseEntry = {
        id: existing ? existing.id : `${target.toLowerCase()}-${Date.now()}-${i}`,
        no: existing ? existing.no : nextNo + i,
        tanggal,
        kodeNota: cleanNota,
        kategori: isCash ? (isTopUp ? 'SALDO' : '-') : it.kategori,
        keterangan: it.keterangan.trim(),
        penerima: isCash ? it.penerima.trim() || '-' : '-',
        nominal: resolvedNominal,
        catatan: it.catatan.trim(),
      };
      if (isCash) {
        entry.tipe = tipe;
      } else {
        if (it.banyaknya.trim() && it.banyaknya.trim() !== '-') {
          entry.banyaknya = it.banyaknya.trim();
        }
        if (hs > 0) {
          entry.hargaSatuan = hs;
        }
      }
      built.push(entry);
    }

    if (existing) {
      onSave(target, built[0], true);
    } else {
      onSaveBatch(target, built);
    }
    onClose();
  };

  return (
    <ModalFrame title={modalTitle} subtitle={modalSubtitle} onClose={onClose} wide={!isEdit}>
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] font-medium text-red-700">
            {error}
          </div>
        )}

        {/* Shared Header (Tanggal & Kode Nota entered once) */}
        <div className="space-y-3 rounded-xl border border-[#E6DFD0] bg-[#FAF7F0] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12px] font-bold text-[#1A1610]">
              Informasi Tanggal &amp; Nota (Berlaku untuk semua item)
            </span>
            {!isEdit && existingMatchCount > 0 && (
              <span className="rounded-md border border-[#E5C982] bg-[#FCF3DC] px-2 py-0.5 text-[11px] font-semibold text-[#7F590C]">
                {kodeNota.trim()
                  ? `Nota "${kodeNota.trim()}" (${formatDateID(tanggal)}): sudah ada ${existingMatchCount} baris`
                  : `Tanggal ${formatDateID(tanggal)}: sudah ada ${existingMatchCount} baris`}
              </span>
            )}
          </div>

          {isCash && (
            <div>
              <span className={labelCls}>Tipe Transaksi Cash</span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setTipe('TAMBAH_SALDO')}
                  className={`h-9 rounded-lg border text-[12.5px] font-bold transition ${
                    tipe === 'TAMBAH_SALDO'
                      ? 'border-[#16794B] bg-[#16794B] text-white'
                      : 'border-[#DED6C5] bg-white text-[#5C513D] hover:bg-[#EFE8DA]'
                  }`}
                >
                  + Tambah Saldo
                </button>
                <button
                  type="button"
                  onClick={() => setTipe('KELUAR')}
                  className={`h-9 rounded-lg border text-[12.5px] font-bold transition ${
                    tipe === 'KELUAR'
                      ? 'border-[#B88719] bg-[#B88719] text-white'
                      : 'border-[#DED6C5] bg-white text-[#5C513D] hover:bg-[#EFE8DA]'
                  }`}
                >
                  − Pengeluaran Cash
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="ex-tgl" className={labelCls}>Tanggal</label>
              <input
                id="ex-tgl"
                type="date"
                value={tanggal}
                onChange={(e) => setTanggal(e.target.value)}
                className={`${inputCls} font-num`}
                required
              />
            </div>
            <div>
              <label htmlFor="ex-nota" className={labelCls}>Kode Nota (Opsional)</label>
              <input
                id="ex-nota"
                type="text"
                list="ex-nota-list"
                placeholder={isTopUp ? 'SLD-01' : isCash ? 'CSH-01' : 'BKS-01'}
                value={kodeNota}
                onChange={(e) => setKodeNota(e.target.value)}
                className={`${inputCls} font-num`}
              />
              {existingNotas.length > 0 && (
                <datalist id="ex-nota-list">
                  {existingNotas.map((code) => (
                    <option key={code} value={code} />
                  ))}
                </datalist>
              )}
            </div>
          </div>
        </div>

        {/* Multi-Item List */}
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12.5px] font-bold text-[#1A1610]">
              Daftar Item {isTopUp ? 'Saldo' : 'Pengeluaran'} ({items.length} item)
            </p>
            {!isEdit && (
              <button
                type="button"
                onClick={addItemRow}
                className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#16794B] px-3 text-[12px] font-bold text-white hover:bg-[#146A42]"
              >
                <Plus className="h-3.5 w-3.5" />
                Tambah Item (Nota Sama)
              </button>
            )}
          </div>

          <div className={`${!isEdit ? 'max-h-[38vh] overflow-y-auto pr-1' : ''} space-y-2.5`}>
            {items.map((it, idx) => {
              const qtyPreview = parseExpenseQty(it.banyaknya);
              const hargaSatuanNum = Math.max(0, Math.round(Number(it.hargaSatuan) || 0));
              const autoTotalPreview =
                !isCash && qtyPreview > 0 && hargaSatuanNum > 0
                  ? Math.round(qtyPreview * hargaSatuanNum)
                  : 0;

              return (
                <div
                  key={it.key}
                  className="space-y-3 rounded-xl border border-[#E6DFD0] bg-white p-3.5"
                >
                  {!isEdit && (
                    <div className="flex items-center justify-between border-b border-[#F2ECE0] pb-2">
                      <span className="text-[11.5px] font-bold text-[#7F590C]">
                        Item #{idx + 1} — {kodeNota.trim() ? `Nota ${kodeNota.trim()}` : formatDateID(tanggal)}
                      </span>
                      {items.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeItemRow(it.key)}
                          aria-label={`Hapus item #${idx + 1}`}
                          className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold text-[#B91C1C] hover:bg-red-50"
                        >
                          <Trash2 className="h-3 w-3" />
                          Hapus
                        </button>
                      )}
                    </div>
                  )}

                  {isCash ? (
                    <>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className="sm:col-span-2">
                          <label htmlFor={`ex-ket-${idx}`} className={labelCls}>Keterangan</label>
                          <input
                            id={`ex-ket-${idx}`}
                            type="text"
                            placeholder={
                              isTopUp
                                ? 'Contoh: Setor modal awal / top up kas'
                                : 'Uraian pengeluaran / nama barang'
                            }
                            value={it.keterangan}
                            onChange={(e) => updateItem(it.key, { keterangan: e.target.value })}
                            className={inputCls}
                            required
                          />
                        </div>
                        <div>
                          <label htmlFor={`ex-nominal-${idx}`} className={labelCls}>Nominal (Rp)</label>
                          <input
                            id={`ex-nominal-${idx}`}
                            type="number"
                            min="1"
                            value={it.nominal}
                            onChange={(e) => updateItem(it.key, { nominal: e.target.value })}
                            className={`${inputCls} font-num font-semibold`}
                            required
                          />
                        </div>
                      </div>

                      {isTopUp ? (
                        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                          <div>
                            <label htmlFor={`ex-penerima-${idx}`} className={labelCls}>
                              Sumber / Disetor Oleh
                            </label>
                            <input
                              id={`ex-penerima-${idx}`}
                              type="text"
                              value={it.penerima}
                              onChange={(e) => updateItem(it.key, { penerima: e.target.value })}
                              className={inputCls}
                            />
                          </div>
                          <div>
                            <label htmlFor={`ex-catatan-${idx}`} className={labelCls}>Catatan Tambahan</label>
                            <input
                              id={`ex-catatan-${idx}`}
                              type="text"
                              value={it.catatan}
                              onChange={(e) => updateItem(it.key, { catatan: e.target.value })}
                              className={inputCls}
                            />
                          </div>
                        </div>
                      ) : (
                        <div>
                          <label htmlFor={`ex-catatan-${idx}`} className={labelCls}>Catatan Tambahan</label>
                          <input
                            id={`ex-catatan-${idx}`}
                            type="text"
                            value={it.catatan}
                            onChange={(e) => updateItem(it.key, { catatan: e.target.value })}
                            className={inputCls}
                          />
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                        <div className="sm:col-span-3">
                          <label htmlFor={`ex-kat-${idx}`} className={labelCls}>Kategori</label>
                          <select
                            id={`ex-kat-${idx}`}
                            value={it.kategori}
                            onChange={(e) =>
                              updateItem(it.key, {
                                kategori: e.target.value === 'TRANSFER' ? 'TRANSFER' : 'CASH',
                              })
                            }
                            className={inputCls}
                          >
                            <option value="CASH">CASH</option>
                            <option value="TRANSFER">TRANSFER</option>
                          </select>
                        </div>
                        <div className="sm:col-span-5">
                          <label htmlFor={`ex-ket-${idx}`} className={labelCls}>Keterangan</label>
                          <input
                            id={`ex-ket-${idx}`}
                            type="text"
                            placeholder="Uraian pengeluaran / nama barang"
                            value={it.keterangan}
                            onChange={(e) => updateItem(it.key, { keterangan: e.target.value })}
                            className={inputCls}
                            required
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <div className="flex items-center justify-between">
                            <label htmlFor={`ex-nominal-${idx}`} className={labelCls}>Nominal Total (Rp)</label>
                            {autoTotalPreview > 0 && (
                              <button
                                type="button"
                                onClick={() => updateItem(it.key, { nominal: String(autoTotalPreview) })}
                                className="mb-1 text-[10.5px] font-semibold text-[#7F590C] underline-offset-2 hover:underline"
                              >
                                Pakai {formatRupiah(autoTotalPreview)}
                              </button>
                            )}
                          </div>
                          <input
                            id={`ex-nominal-${idx}`}
                            type="number"
                            min="1"
                            value={it.nominal}
                            onChange={(e) => updateItem(it.key, { nominal: e.target.value })}
                            className={`${inputCls} font-num font-semibold`}
                            required
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div>
                          <label htmlFor={`ex-banyaknya-${idx}`} className={labelCls}>Banyaknya</label>
                          <input
                            id={`ex-banyaknya-${idx}`}
                            type="text"
                            placeholder="Contoh: 2 pcs / 1 dus"
                            value={it.banyaknya}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              const q = parseExpenseQty(nextVal);
                              const patch: Partial<ExpenseDraftItem> = { banyaknya: nextVal };
                              if (
                                q > 0 &&
                                hargaSatuanNum > 0 &&
                                (!it.nominal || Number(it.nominal) === autoTotalPreview)
                              ) {
                                patch.nominal = String(Math.round(q * hargaSatuanNum));
                              }
                              updateItem(it.key, patch);
                            }}
                            className={inputCls}
                          />
                        </div>
                        <div>
                          <label htmlFor={`ex-harga-satuan-${idx}`} className={labelCls}>Harga Satuan (Rp)</label>
                          <input
                            id={`ex-harga-satuan-${idx}`}
                            type="number"
                            min="0"
                            placeholder="Contoh: 25000"
                            value={it.hargaSatuan}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              const hs = Math.max(0, Math.round(Number(nextVal) || 0));
                              const patch: Partial<ExpenseDraftItem> = { hargaSatuan: nextVal };
                              if (
                                qtyPreview > 0 &&
                                hs > 0 &&
                                (!it.nominal || Number(it.nominal) === autoTotalPreview)
                              ) {
                                patch.nominal = String(Math.round(qtyPreview * hs));
                              }
                              updateItem(it.key, patch);
                            }}
                            className={`${inputCls} font-num`}
                          />
                        </div>
                        <div>
                          <label htmlFor={`ex-catatan-${idx}`} className={labelCls}>Catatan Tambahan</label>
                          <input
                            id={`ex-catatan-${idx}`}
                            type="text"
                            value={it.catatan}
                            onChange={(e) => updateItem(it.key, { catatan: e.target.value })}
                            className={inputCls}
                          />
                        </div>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Summary footer */}
        {!isEdit && (
          <div className="flex items-center justify-between rounded-xl border border-[#2C2314] bg-[#16120B] px-4 py-3 text-[#FCF6E6]">
            <div>
              <p className="text-[10.5px] text-[#BFB397]">Jumlah Baris</p>
              <p className="font-num text-[14px] font-bold">{items.length} item</p>
            </div>
            <div className="text-right">
              <p className="text-[10.5px] text-[#BFB397]">
                Total Nominal ({kodeNota.trim() ? `Nota ${kodeNota.trim()}` : formatDateID(tanggal)})
              </p>
              <p className="font-num text-[15px] font-bold text-[#F4D078]">
                {formatRupiah(summary.totalNominal)}
              </p>
            </div>
          </div>
        )}

        <div className="flex justify-end gap-2 border-t border-[#EFE8DA] pt-3">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg border border-[#DED6C5] px-4 text-[12.5px] font-semibold text-[#3C3325] hover:bg-[#F5F1E8]"
          >
            Batal
          </button>
          <MagneticButton
            type="submit"
            className={`h-9 rounded-lg px-5 text-[12.5px] font-bold text-white ${
              isTopUp ? 'bg-[#16794B] hover:bg-[#12633D]' : 'bg-[#B88719] hover:bg-[#9F710F]'
            }`}
          >
            {isEdit
              ? 'Simpan Perubahan'
              : items.length > 1
              ? isTopUp
                ? `Simpan ${items.length} Item Saldo`
                : `Simpan ${items.length} Item Pengeluaran`
              : isTopUp
              ? 'Simpan Saldo'
              : 'Simpan Pengeluaran'}
          </MagneticButton>
        </div>
      </form>
    </ModalFrame>
  );
}

/* ---------- 5a. Modal Nota Pembelian Otomatis (Rekapan — Tampilan Layar) ---------- */
function NotaPembelianModal({
  kode,
  tanggal,
  items,
  onClose,
}: {
  kode: string;
  tanggal: string;
  items: GoldPurchase[];
  onClose: () => void;
}) {
  const first = items[0];
  const totalKotor = items.reduce((s, i) => s + i.beratKotor, 0);
  const totalBersih = items.reduce((s, i) => s + i.beratBersih, 0);
  const totalBatu = items.reduce((s, i) => s + i.selisihBatu, 0);
  const totalNominal = items.reduce((s, i) => s + i.nominal, 0);
  const totalCash = items.reduce((s, i) => s + i.pembayaranCash, 0);
  const totalTransferAdmin = items.reduce((s, i) => s + i.pembayaranTransferAdmin, 0);
  const biayaAdmin = Math.max(0, totalCash + totalTransferAdmin - totalNominal);
  const hasBank =
    (first?.bank && first.bank !== '-') ||
    (first?.namaRekening && first.namaRekening !== '-') ||
    (first?.nomorRekening && first.nomorRekening !== '-');

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-[#16120B]/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Nota Pembelian Emas"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-[#E6DFD0] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#EFE8DA] bg-[#FAF7F0] px-5 py-3">
          <div className="flex items-center gap-2 text-[14px] font-bold text-[#1A1610]">
            <Receipt className="h-4 w-4 text-[#B88719]" />
            Nota Pembelian Emas
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup nota pembelian"
            className="rounded-lg p-1.5 text-[#6B5F49] hover:bg-[#EAE2D1]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="table-scroll overflow-y-auto p-6">
          <div className="rounded-xl border border-[#DED6C5] bg-[#FDFBF7] p-5">
            <div className="flex items-start justify-between gap-3 border-b border-dashed border-[#C9BFA8] pb-4">
              <div>
                <p className="text-[16px] font-extrabold tracking-wide text-[#16120B]">
                  SEMURNI GRAND WISATA
                </p>
                <p className="text-[11.5px] text-[#6B5F49]">Ruko Rivertown, Grand Wisata</p>
                <p className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-[#7F590C]">
                  Nota Pembelian Emas ({items.length} item)
                </p>
              </div>
              <div className="text-right">
                <span className="inline-block rounded-md bg-[#16794B] px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-white">
                  TERCATAT
                </span>
                <p className="font-num mt-1.5 text-[12px] font-bold text-[#1A1610]">{kode || '-'}</p>
                <p className="font-num text-[11px] text-[#6B5F49]">{formatDateID(tanggal)}</p>
              </div>
            </div>

            {hasBank && (
              <div className="grid grid-cols-2 gap-3 border-b border-dashed border-[#C9BFA8] py-3.5 text-[12px]">
                <div>
                  <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#7D7058]">
                    Bank &amp; Nama Rekening
                  </p>
                  <p className="mt-0.5 font-bold text-[#1A1610]">
                    {first?.bank && first.bank !== '-' ? `${first.bank} · ` : ''}
                    {first?.namaRekening || '-'}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#7D7058]">
                    Nomor Rekening
                  </p>
                  <p className="font-num mt-0.5 font-bold text-[#1A1610]">
                    {first?.nomorRekening || '-'}
                  </p>
                </div>
                {first?.rekeningPengirim && (
                  <div className="col-span-2">
                    <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#7D7058]">
                      Rekening Pengirim
                    </p>
                    <p className="mt-0.5 font-medium text-[#3C3325]">{first.rekeningPengirim}</p>
                  </div>
                )}
              </div>
            )}

            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-[11.5px]">
                <thead>
                  <tr className="border-b border-[#E6DFD0] text-left text-[10.5px] font-bold text-[#7D7058]">
                    <th className="py-1.5 pr-2">KATEGORI</th>
                    <th className="px-2 py-1.5">KADAR</th>
                    <th className="px-2 py-1.5 text-right">KOTOR</th>
                    <th className="px-2 py-1.5 text-right">BERSIH</th>
                    <th className="px-2 py-1.5 text-right">BATU</th>
                    <th className="py-1.5 pl-2 text-right">NOMINAL</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EFE8DA]">
                  {items.map((it) => (
                    <tr key={it.id}>
                      <td className="py-2 pr-2 font-semibold text-[#1A1610]">{it.kategori}</td>
                      <td className="font-num px-2 py-2 text-[#3C3325]">{it.kadar}</td>
                      <td className="font-num px-2 py-2 text-right text-[#6B5F49]">
                        {it.beratKotor.toLocaleString('id-ID', { minimumFractionDigits: 3 })} g
                      </td>
                      <td className="font-num px-2 py-2 text-right font-semibold text-[#1A1610]">
                        {it.beratBersih.toLocaleString('id-ID', { minimumFractionDigits: 3 })} g
                      </td>
                      <td
                        className={`font-num px-2 py-2 text-right ${
                          it.selisihBatu > 0 ? 'font-semibold text-[#B91C1C]' : 'text-[#A0947D]'
                        }`}
                      >
                        {it.selisihBatu.toLocaleString('id-ID', { minimumFractionDigits: 3 })} g
                      </td>
                      <td className="font-num py-2 pl-2 text-right font-semibold text-[#1A1610]">
                        {formatRupiah(it.nominal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <dl className="mt-3 space-y-1.5 border-t border-dashed border-[#C9BFA8] pt-3 text-[12px]">
              <div className="flex justify-between">
                <dt className="text-[#6B5F49]">Total Berat Bersih / Kotor</dt>
                <dd className="font-num font-semibold text-[#1A1610]">
                  {formatGram(totalBersih)} / {formatGram(totalKotor)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#6B5F49]">Total Selisih Batu</dt>
                <dd
                  className={`font-num font-semibold ${
                    totalBatu > 0 ? 'text-[#B91C1C]' : 'text-[#6B5F49]'
                  }`}
                >
                  {formatGram(totalBatu)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#6B5F49]">Pembayaran Cash</dt>
                <dd className="font-num font-semibold text-[#9F710F]">
                  {formatRupiah(totalCash)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-[#6B5F49]">Transfer + Admin</dt>
                <dd className="font-num font-semibold text-[#1D4ED8]">
                  {formatRupiah(totalTransferAdmin)}
                </dd>
              </div>
              {biayaAdmin > 0 && (
                <div className="flex justify-between">
                  <dt className="text-[#6B5F49]">Biaya Admin Bank</dt>
                  <dd className="font-num font-medium text-[#5C513D]">
                    {formatRupiah(biayaAdmin)}
                  </dd>
                </div>
              )}
            </dl>

            <div className="mt-3 flex items-center justify-between rounded-lg bg-[#16120B] px-4 py-3 text-[#FCF6E6]">
              <span className="text-[12px] font-semibold uppercase tracking-wide text-[#F4D078]">
                Total Nominal
              </span>
              <span className="font-num text-[18px] font-extrabold">
                {formatRupiah(totalNominal)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex justify-end border-t border-[#EFE8DA] bg-[#FAF7F0] px-5 py-3">
          <MagneticButton
            onClick={onClose}
            className="h-9 rounded-lg bg-[#16120B] px-5 text-[12.5px] font-bold text-[#F4D078] hover:bg-[#2A2215]"
          >
            Tutup Nota
          </MagneticButton>
        </div>
      </div>
    </div>
  );
}

/* ---------- 5b. Modal Nota Pembeli Otomatis ---------- */
function NotaPembeliModal({
  item,
  onClose,
}: {
  item: StockItem;
  onClose: () => void;
}) {
  const [copiedWA, setCopiedWA] = useState(false);
  const isLM = item.kind === 'LM';
  const nomorNota = item.nomorNotaJual || `NOTA-${isLM ? 'LM' : 'SK'}-${item.kode}`;
  const metode = item.metodeBayarJual || 'Transfer BCA';
  const tanggal = item.tanggalJual || item.tanggalBeli;
  const totalJual = item.nominalJual ?? 0;

  const waText = [
    `*NOTA PEMBELIAN — SEMURNI GRAND WISATA*`,
    `Ruko Rivertown, Grand Wisata`,
    `--------------------------------`,
    `No. Nota   : ${nomorNota}`,
    `Tanggal    : ${formatDateID(tanggal)}`,
    `Pembeli    : ${item.namaPembeli || '-'}`,
    `Metode     : ${metode}`,
    `Status     : LUNAS`,
    `--------------------------------`,
    `Produk     : ${item.brand} (${isLM ? 'Logam Mulia' : 'Silver King'})`,
    `Kode/Seri  : ${item.kode}${item.tahunSeri ? ` (${item.tahunSeri})` : ''}`,
    `Kadar      : ${item.kadar}`,
    `Berat      : ${formatGram(item.beratGram, 2)}`,
    `Harga/g    : ${formatRupiah(item.hargaJualPerGram ?? 0)}`,
    `--------------------------------`,
    `*TOTAL BAYAR : ${formatRupiah(totalJual)}*`,
    ``,
    `Terima kasih telah bertransaksi di Semurni Grand Wisata.`,
  ].join('\n');

  const handleCopyWA = async () => {
    try {
      await navigator.clipboard.writeText(waText);
      setCopiedWA(true);
      setTimeout(() => setCopiedWA(false), 2200);
    } catch {
      setCopiedWA(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-[#16120B]/65 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Nota Pembeli"
      onClick={onClose}
    >
      <div
        className="print-only-full flex max-h-[92vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-[#E6DFD0] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="no-print flex items-center justify-between border-b border-[#EFE8DA] bg-[#FAF7F0] px-5 py-3">
          <div className="flex items-center gap-2 text-[14px] font-bold text-[#1A1610]">
            <Receipt className="h-4 w-4 text-[#B88719]" />
            Nota Pembeli Otomatis
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup nota"
            className="rounded-lg p-1.5 text-[#6B5F49] hover:bg-[#EAE2D1]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="table-scroll overflow-y-auto p-6">
          <div className="rounded-xl border border-[#DED6C5] bg-[#FDFBF7] p-5">
            <div className="flex items-start justify-between gap-3 border-b border-dashed border-[#C9BFA8] pb-4">
              <div>
                <p className="text-[16px] font-extrabold tracking-wide text-[#16120B]">
                  SEMURNI GRAND WISATA
                </p>
                <p className="text-[11.5px] text-[#6B5F49]">Ruko Rivertown, Grand Wisata</p>
                <p className="mt-1 text-[11px] font-semibold uppercase tracking-wider text-[#7F590C]">
                  Bukti Pembelian {isLM ? 'Logam Mulia' : 'Silver King'}
                </p>
              </div>
              <div className="text-right">
                <span className="inline-block rounded-md bg-[#16794B] px-2 py-0.5 text-[10.5px] font-bold uppercase tracking-wider text-white">
                  LUNAS
                </span>
                <p className="font-num mt-1.5 text-[11.5px] font-bold text-[#1A1610]">
                  {nomorNota}
                </p>
                <p className="font-num text-[11px] text-[#6B5F49]">{formatDateID(tanggal)}</p>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border-b border-dashed border-[#C9BFA8] py-3.5 text-[12px]">
              <div>
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#7D7058]">
                  Nama Pembeli
                </p>
                <p className="mt-0.5 font-bold text-[#1A1610]">{item.namaPembeli || '-'}</p>
              </div>
              <div className="text-right">
                <p className="text-[10.5px] font-semibold uppercase tracking-wide text-[#7D7058]">
                  Metode Pembayaran
                </p>
                <p className="mt-0.5 font-bold text-[#1A1610]">{metode}</p>
              </div>
            </div>

            <dl className="divide-y divide-[#EFE8DA] py-2 text-[12.5px]">
              <div className="flex justify-between py-2">
                <dt className="text-[#6B5F49]">Produk / Brand</dt>
                <dd className="font-semibold text-[#1A1610]">{item.brand}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-[#6B5F49]">Kode / Seri</dt>
                <dd className="font-num font-semibold text-[#1A1610]">
                  {item.kode}
                  {item.tahunSeri ? ` (${item.tahunSeri})` : ''}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-[#6B5F49]">Kadar</dt>
                <dd className="font-num font-semibold text-[#1A1610]">{item.kadar}</dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-[#6B5F49]">Berat</dt>
                <dd className="font-num font-semibold text-[#1A1610]">
                  {formatGram(item.beratGram, 2)}
                </dd>
              </div>
              <div className="flex justify-between py-2">
                <dt className="text-[#6B5F49]">Harga / Gram</dt>
                <dd className="font-num font-semibold text-[#1A1610]">
                  {formatRupiah(item.hargaJualPerGram ?? 0)}
                </dd>
              </div>
            </dl>

            <div className="mt-2 flex items-center justify-between rounded-lg bg-[#16120B] px-4 py-3 text-[#FCF6E6]">
              <span className="text-[12px] font-semibold uppercase tracking-wide text-[#F4D078]">
                Total Bayar
              </span>
              <span className="font-num text-[18px] font-extrabold">{formatRupiah(totalJual)}</span>
            </div>

            <p className="mt-4 text-center text-[11px] leading-relaxed text-[#7D7058]">
              Terima kasih telah bertransaksi di Semurni Grand Wisata. Simpan nota ini sebagai bukti
              pembelian resmi.
            </p>
          </div>

          <div className="no-print mt-4 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleCopyWA}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DED6C5] bg-[#F5F1E8] px-3.5 text-[12px] font-semibold text-[#1A1610] hover:bg-[#EAE2D1]"
            >
              {copiedWA ? <Check className="h-3.5 w-3.5 text-[#16794B]" /> : <Copy className="h-3.5 w-3.5" />}
              {copiedWA ? 'Tersalin!' : 'Salin WA'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#C99B34]/50 bg-[#FCF6E6] px-3.5 text-[12px] font-bold text-[#7F590C] hover:bg-[#F5EBD2]"
            >
              <Printer className="h-3.5 w-3.5" />
              Cetak Nota
            </button>
            <MagneticButton
              onClick={onClose}
              className="h-9 rounded-lg bg-[#B88719] px-5 text-[12px] font-bold text-white hover:bg-[#9F710F]"
            >
              Selesai
            </MagneticButton>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- 6. Modal Export Google Apps Script (Code.gs + Index.html) ---------- */
function GasExportModal({ onClose }: { onClose: () => void }) {
  const [tab, setTab] = useState<'code' | 'html' | 'guide'>('code');
  const [copiedKey, setCopiedKey] = useState<'code' | 'html' | null>(null);
  const [templates, setTemplates] = useState<{ code: string; html: string } | null>(null);

  useEffect(() => {
    let active = true;
    void import('../data/gasTemplate').then((mod) => {
      if (active) {
        setTemplates({
          code: mod.GOOGLE_APPS_SCRIPT_CODE,
          html: mod.GOOGLE_APPS_SCRIPT_INDEX_HTML,
        });
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const codeText = templates?.code ?? '';
  const htmlText = templates?.html ?? '';

  const handleCopy = async (key: 'code' | 'html') => {
    const content = key === 'code' ? codeText : htmlText;
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      setCopiedKey(null);
    }
  };

  return (
    <ModalFrame
      title="Google Apps Script — Paket Siap Deploy"
      subtitle="Salin Code.gs dan Index.html langsung ke editor Google Apps Script spreadsheet Semurni Grand Wisata."
      onClose={onClose}
      wide
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE8DA] pb-3">
          <div className="inline-flex rounded-lg border border-[#E6DFD0] bg-[#FAF7F0] p-0.5 text-[12px] font-semibold">
            {(
              [
                ['code', 'Code.gs'],
                ['html', 'Index.html'],
                ['guide', 'Panduan Deploy'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={`rounded-md px-3 py-1.5 transition ${
                  tab === id
                    ? 'bg-[#16120B] text-[#F4D078]'
                    : 'text-[#5C513D] hover:text-[#1A1610]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {tab !== 'guide' && (
            <div className="flex items-center gap-2">
              <MagneticButton
                disabled={!templates}
                onClick={() => handleCopy(tab)}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#16120B] px-3 text-[12px] font-semibold text-[#F4D078] hover:bg-[#2A2215] disabled:opacity-50"
              >
                {copiedKey === tab ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copiedKey === tab ? 'Tersalin!' : `Salin ${tab === 'code' ? 'Code.gs' : 'Index.html'}`}
              </MagneticButton>
              <MagneticButton
                disabled={!templates}
                onClick={() =>
                  tab === 'code'
                    ? downloadTextFile('Code.gs', codeText, 'text/plain;charset=utf-8;')
                    : downloadTextFile('Index.html', htmlText, 'text/html;charset=utf-8;')
                }
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#DED6C5] bg-[#F5F1E8] px-3 text-[12px] font-semibold text-[#1A1610] hover:bg-[#EAE2D1] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh {tab === 'code' ? 'Code.gs' : 'Index.html'}
              </MagneticButton>
            </div>
          )}
        </div>

        {tab === 'code' && (
          <pre className="table-scroll max-h-[400px] overflow-auto rounded-xl border border-[#2C2314] bg-[#16120B] p-4 font-mono text-[11.5px] leading-relaxed text-[#F5EFE0]">
            {templates ? codeText : 'Memuat Code.gs...'}
          </pre>
        )}

        {tab === 'html' && (
          <pre className="table-scroll max-h-[400px] overflow-auto rounded-xl border border-[#2C2314] bg-[#16120B] p-4 font-mono text-[11.5px] leading-relaxed text-[#F5EFE0]">
            {templates ? htmlText : 'Memuat Index.html...'}
          </pre>
        )}

        {tab === 'guide' && (
          <div className="space-y-3 rounded-xl border border-[#E6DFD0] bg-[#FAF7F0] p-4 text-[13px] leading-relaxed text-[#3C3325]">
            <ol className="list-decimal space-y-2.5 pl-5">
              <li>
                Buka Google Spreadsheet <strong>Semurni Grand Wisata</strong> yang berisi 7 sheet:
                <span className="block text-[12px] text-[#6B5F49]">
                  REKAPAN PEMBELIAN EMAS, ASUMSI MASAK, CATATAN MASAK, STOCK LM, STOCK SILVER KING,
                  PENGELUARAN CASH, PENGELUARAN BEKASI.
                </span>
              </li>
              <li>
                Klik menu <strong>Extensions → Apps Script</strong>.
              </li>
              <li>
                Buka file <strong>Code.gs</strong>, hapus isinya, lalu tempel seluruh kode dari tab{' '}
                <strong>Code.gs</strong>.
              </li>
              <li>
                Klik ikon <strong>+ → HTML</strong> di panel kiri Apps Script, beri nama persis{' '}
                <strong>Index</strong> (tanpa ekstensi .html), lalu tempel kode dari tab{' '}
                <strong>Index.html</strong>.
              </li>
              <li>
                Klik <strong>Save</strong> (Ctrl+S), lalu jalankan <strong>Deploy → New deployment</strong>.
              </li>
              <li>
                Pilih jenis <strong>Web app</strong>, atur <em>Execute as</em>: <strong>Me</strong>, dan{' '}
                <em>Who has access</em>: <strong>Anyone</strong> (atau sesuai tim). Klik{' '}
                <strong>Deploy</strong> dan salin URL Web App.
              </li>
            </ol>
            <div className="flex flex-wrap gap-2 border-t border-[#E6DFD0] pt-3">
              <button
                type="button"
                disabled={!templates}
                onClick={() => downloadTextFile('Code.gs', codeText, 'text/plain;charset=utf-8;')}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#16120B] px-3 text-[12px] font-semibold text-[#F4D078] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh Code.gs
              </button>
              <button
                type="button"
                disabled={!templates}
                onClick={() => downloadTextFile('Index.html', htmlText, 'text/html;charset=utf-8;')}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#C99B34]/50 bg-white px-3 text-[12px] font-semibold text-[#7F590C] disabled:opacity-50"
              >
                <Download className="h-3.5 w-3.5" />
                Unduh Index.html
              </button>
            </div>
          </div>
        )}
      </div>
    </ModalFrame>
  );
}

/* ---------- Dispatcher ---------- */
export function TransactionModals({
  modal,
  state,
  onClose,
  onSavePurchase,
  onSavePurchasesBatch,
  onSyncBankAccount,
  onSaveCatatan,
  onSaveStockBuy,
  onSellStock,
  onSaveExpense,
  onSaveExpensesBatch,
}: TransactionModalsProps) {
  if (modal.type === 'none') return null;

  if (modal.type === 'gas_export') {
    return <GasExportModal onClose={onClose} />;
  }

  if (modal.type === 'sync_rekening' && modal.rekeningTarget) {
    return (
      <SyncRekeningModal
        target={modal.rekeningTarget}
        purchases={state.purchases}
        onSync={onSyncBankAccount}
        onClose={onClose}
      />
    );
  }

  if (modal.type === 'nota_pembelian' && modal.notaTarget) {
    const matched = state.purchases
      .filter(
        (p) =>
          p.kode === modal.notaTarget!.kode &&
          p.tanggal === modal.notaTarget!.tanggal
      )
      .sort((a, b) => a.no - b.no);
    if (matched.length === 0) return null;
    return (
      <NotaPembelianModal
        kode={modal.notaTarget.kode}
        tanggal={modal.notaTarget.tanggal}
        items={matched}
        onClose={onClose}
      />
    );
  }

  if (modal.type === 'nota_jual' && modal.itemId) {
    const list = modal.stockKind === 'SILVER' ? state.stockSilver : state.stockLM;
    const item = list.find((s) => s.id === modal.itemId);
    if (!item) return null;
    return <NotaPembeliModal item={item} onClose={onClose} />;
  }

  if (modal.type === 'add_rekapan' || modal.type === 'edit_rekapan') {
    const existing = modal.itemId
      ? state.purchases.find((p) => p.id === modal.itemId)
      : undefined;
    const nextNo = state.purchases.reduce((m, p) => Math.max(m, p.no), 0) + 1;
    return (
      <RekapanFormModal
        existing={existing}
        allPurchases={state.purchases}
        nextNo={nextNo}
        onSave={onSavePurchase}
        onSaveBatch={onSavePurchasesBatch}
        onSyncBankAccount={onSyncBankAccount}
        onClose={onClose}
      />
    );
  }

  if (modal.type === 'add_catatan' || modal.type === 'edit_catatan') {
    const existing = modal.itemId
      ? state.catatanMasak.find((c) => c.id === modal.itemId)
      : undefined;
    const nextNo = state.catatanMasak.reduce((m, c) => Math.max(m, c.no), 0) + 1;
    return <CatatanMasakModal existing={existing} nextNo={nextNo} onSave={onSaveCatatan} onClose={onClose} />;
  }

  if (modal.type === 'buy_lm' || modal.type === 'edit_lm') {
    const existing = modal.itemId
      ? state.stockLM.find((s) => s.id === modal.itemId)
      : undefined;
    const nextNo = state.stockLM.reduce((m, s) => Math.max(m, s.no), 0) + 1;
    return <StockBuyModal kind="LM" existing={existing} nextNo={nextNo} onSave={onSaveStockBuy} onClose={onClose} />;
  }

  if (modal.type === 'buy_silver' || modal.type === 'edit_silver') {
    const existing = modal.itemId
      ? state.stockSilver.find((s) => s.id === modal.itemId)
      : undefined;
    const nextNo = state.stockSilver.reduce((m, s) => Math.max(m, s.no), 0) + 1;
    return <StockBuyModal kind="SILVER" existing={existing} nextNo={nextNo} onSave={onSaveStockBuy} onClose={onClose} />;
  }

  if (modal.type === 'sell_lm') {
    return (
      <StockSellModal
        kind="LM"
        items={state.stockLM}
        preselectedId={modal.itemId}
        onSell={onSellStock}
        onClose={onClose}
      />
    );
  }

  if (modal.type === 'sell_silver') {
    return (
      <StockSellModal
        kind="SILVER"
        items={state.stockSilver}
        preselectedId={modal.itemId}
        onSell={onSellStock}
        onClose={onClose}
      />
    );
  }

  if (modal.type === 'add_cash' || modal.type === 'add_cash_saldo' || modal.type === 'edit_cash') {
    const existing = modal.itemId
      ? state.pengeluaranCash.find((e) => e.id === modal.itemId)
      : undefined;
    const nextNo = state.pengeluaranCash.reduce((m, e) => Math.max(m, e.no), 0) + 1;
    const initialTipe = modal.type === 'add_cash_saldo' ? 'TAMBAH_SALDO' : 'KELUAR';
    return (
      <ExpenseFormModal
        target="CASH"
        initialTipe={initialTipe}
        existing={existing}
        allEntries={state.pengeluaranCash}
        nextNo={nextNo}
        onSave={onSaveExpense}
        onSaveBatch={onSaveExpensesBatch}
        onClose={onClose}
      />
    );
  }

  if (modal.type === 'add_bekasi' || modal.type === 'edit_bekasi') {
    const existing = modal.itemId
      ? state.pengeluaranBekasi.find((e) => e.id === modal.itemId)
      : undefined;
    const nextNo = state.pengeluaranBekasi.reduce((m, e) => Math.max(m, e.no), 0) + 1;
    return (
      <ExpenseFormModal
        target="BEKASI"
        existing={existing}
        allEntries={state.pengeluaranBekasi}
        nextNo={nextNo}
        onSave={onSaveExpense}
        onSaveBatch={onSaveExpensesBatch}
        onClose={onClose}
      />
    );
  }

  return null;
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <ModalFrame title={title} onClose={onCancel}>
      <p className="text-[13.5px] leading-relaxed text-[#4B4131]">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="h-9 rounded-lg border border-[#DED6C5] px-4 text-[12.5px] font-semibold text-[#3C3325] hover:bg-[#F5F1E8]"
        >
          Batal
        </button>
        <MagneticButton
          onClick={onConfirm}
          className="h-9 rounded-lg bg-[#B91C1C] px-4 text-[12.5px] font-bold text-white hover:bg-[#991B1B]"
        >
          {confirmLabel}
        </MagneticButton>
      </div>
    </ModalFrame>
  );
}
