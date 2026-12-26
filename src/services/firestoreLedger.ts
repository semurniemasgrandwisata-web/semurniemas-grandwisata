import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  AsumsiConfig,
  CatatanMasak,
  ExpenseEntry,
  GoldPurchase,
  LedgerState,
  StockItem,
  StockKind,
} from '../types/ledger';
import { User } from 'firebase/auth';

export interface AiInsightLogRecord {
  id: string;
  kind: 'DOC_ANALYSIS' | 'MARKET_SEARCH';
  title: string;
  prompt: string;
  summary: string;
  sourceCount: number;
  fileMimeType?: string;
  createdAtISO?: string;
}

function safeId(raw: string): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  return cleaned || `doc_${Date.now()}`;
}

function str(val: unknown, maxLen: number, fallback = ''): string {
  const s = typeof val === 'string' ? val.trim() : fallback;
  return s.slice(0, maxLen);
}

function nonNegNum(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function anyNum(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
}

function nonNegInt(val: unknown): number {
  const n = Math.floor(Number(val));
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

function toPurchasePayload(uid: string, p: GoldPurchase, existingCreatedAt?: Timestamp) {
  return {
    ownerId: uid,
    no: nonNegInt(p.no),
    tanggal: str(p.tanggal, 20),
    kode: str(p.kode, 80),
    kadar: str(p.kadar, 60),
    beratKotor: nonNegNum(p.beratKotor),
    beratBersih: nonNegNum(p.beratBersih),
    selisihBatu: nonNegNum(p.selisihBatu),
    kategori: str(p.kategori, 80),
    nominal: nonNegNum(p.nominal),
    pembayaranCash: nonNegNum(p.pembayaranCash),
    pembayaranTransferAdmin: nonNegNum(p.pembayaranTransferAdmin),
    nominalJualOP: nonNegNum(p.nominalJualOP),
    kodeMasak: str(p.kodeMasak, 40),
    bank: str(p.bank, 60),
    namaRekening: str(p.namaRekening, 120),
    nomorRekening: str(p.nomorRekening, 80),
    rekeningPengirim: str(p.rekeningPengirim, 120),
    createdAt: existingCreatedAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function toCatatanPayload(uid: string, c: CatatanMasak, existingCreatedAt?: Timestamp) {
  return {
    ownerId: uid,
    no: nonNegInt(c.no),
    tanggal: str(c.tanggal, 20),
    kodeMasak: str(c.kodeMasak, 40),
    beratMasuk: nonNegNum(c.beratMasuk),
    beratHasil24k: nonNegNum(c.beratHasil24k),
    susutGram: anyNum(c.susutGram),
    susutPersen: anyNum(c.susutPersen),
    modalEmas: nonNegNum(c.modalEmas),
    biayaMasak: nonNegNum(c.biayaMasak),
    hargaJualPerGram: nonNegNum(c.hargaJualPerGram),
    totalPenjualan: nonNegNum(c.totalPenjualan),
    labaBersih: anyNum(c.labaBersih),
    pembeli: str(c.pembeli, 120),
    keterangan: str(c.keterangan, 300),
    createdAt: existingCreatedAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

function toStockPayload(uid: string, s: StockItem, existingCreatedAt?: Timestamp) {
  const payload: Record<string, unknown> = {
    ownerId: uid,
    kind: s.kind,
    no: nonNegInt(s.no),
    tanggalBeli: str(s.tanggalBeli, 20),
    kode: str(s.kode, 80),
    brand: str(s.brand, 100),
    tahunSeri: str(s.tahunSeri, 100),
    beratGram: nonNegNum(s.beratGram),
    kadar: str(s.kadar, 60),
    hargaBeliPerGram: nonNegNum(s.hargaBeliPerGram),
    nominalBeli: nonNegNum(s.nominalBeli),
    supplier: str(s.supplier, 120),
    status: s.status === 'TERJUAL' ? 'TERJUAL' : 'TERSEDIA',
    createdAt: existingCreatedAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (s.tanggalJual) payload.tanggalJual = str(s.tanggalJual, 20);
  if (typeof s.hargaJualPerGram === 'number') payload.hargaJualPerGram = nonNegNum(s.hargaJualPerGram);
  if (typeof s.nominalJual === 'number') payload.nominalJual = nonNegNum(s.nominalJual);
  if (s.namaPembeli) payload.namaPembeli = str(s.namaPembeli, 120);
  if (s.metodeBayarJual) payload.metodeBayarJual = str(s.metodeBayarJual, 60);
  if (s.nomorNotaJual) payload.nomorNotaJual = str(s.nomorNotaJual, 80);
  if (typeof s.laba === 'number') payload.laba = anyNum(s.laba);
  if (s.sourcePurchaseId) payload.sourcePurchaseId = str(s.sourcePurchaseId, 128);
  return payload;
}

function toExpensePayload(uid: string, e: ExpenseEntry, existingCreatedAt?: Timestamp) {
  return {
    ownerId: uid,
    no: nonNegInt(e.no),
    tanggal: str(e.tanggal, 20),
    kodeNota: str(e.kodeNota, 80),
    kategori: str(e.kategori, 80),
    keterangan: str(e.keterangan, 300),
    penerima: str(e.penerima, 120),
    nominal: nonNegNum(e.nominal),
    catatan: str(e.catatan, 300),
    createdAt: existingCreatedAt ?? serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
}

export async function saveUserProfile(user: User): Promise<void> {
  const path = `users/${user.uid}/private/profile`;
  try {
    const ref = doc(db, 'users', user.uid, 'private', 'profile');
    const snap = await getDoc(ref);
    const payload: Record<string, unknown> = {
      ownerId: user.uid,
      email: str(user.email, 254, 'unknown@example.com'),
      displayName: str(user.displayName || user.email?.split('@')[0], 120, 'Pengguna'),
      createdAt: snap.exists() ? snap.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (user.photoURL) payload.photoURL = str(user.photoURL, 500);
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveLedgerSettings(
  uid: string,
  config: AsumsiConfig,
  linked?: { spreadsheetId: string; title: string } | null
): Promise<void> {
  const path = `users/${uid}/meta/settings`;
  try {
    const ref = doc(db, 'users', uid, 'meta', 'settings');
    const snap = await getDoc(ref);
    const payload: Record<string, unknown> = {
      ownerId: uid,
      hargaEmas24kPerGram: nonNegNum(config.hargaEmas24kPerGram),
      biayaMasakPerGram: nonNegNum(config.biayaMasakPerGram),
      susutMasakPersen: Math.min(100, nonNegNum(config.susutMasakPersen)),
      createdAt: snap.exists() ? snap.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (linked?.spreadsheetId) payload.linkedSpreadsheetId = str(linked.spreadsheetId, 200);
    if (linked?.title) payload.linkedSpreadsheetTitle = str(linked.title, 240);
    await setDoc(ref, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadLedgerFromFirestore(uid: string): Promise<{
  hasCloudData: boolean;
  state: Partial<LedgerState>;
  linkedSpreadsheet?: { spreadsheetId: string; title: string } | null;
}> {
  const basePath = `users/${uid}`;
  try {
    const colQuery = (name: string) =>
      query(collection(db, 'users', uid, name), where('ownerId', '==', uid), limit(500));

    const [
      settingsSnap,
      purchasesSnap,
      catatanSnap,
      lmSnap,
      silverSnap,
      cashSnap,
      bekasiSnap,
    ] = await Promise.all([
      getDoc(doc(db, 'users', uid, 'meta', 'settings')),
      getDocs(colQuery('purchases')),
      getDocs(colQuery('catatanMasak')),
      getDocs(colQuery('stockLM')),
      getDocs(colQuery('stockSilver')),
      getDocs(colQuery('pengeluaranCash')),
      getDocs(colQuery('pengeluaranBekasi')),
    ]);

    const purchases = purchasesSnap.docs
      .map((d) => ({ ...(d.data() as GoldPurchase), id: d.id }))
      .sort((a, b) => a.no - b.no);
    const catatanMasak = catatanSnap.docs
      .map((d) => ({ ...(d.data() as CatatanMasak), id: d.id }))
      .sort((a, b) => a.no - b.no);
    const stockLM = lmSnap.docs
      .map((d) => ({ ...(d.data() as StockItem), id: d.id }))
      .sort((a, b) => a.no - b.no);
    const stockSilver = silverSnap.docs
      .map((d) => ({ ...(d.data() as StockItem), id: d.id }))
      .sort((a, b) => a.no - b.no);
    const pengeluaranCash = cashSnap.docs
      .map((d) => ({ ...(d.data() as ExpenseEntry), id: d.id }))
      .sort((a, b) => a.no - b.no);
    const pengeluaranBekasi = bekasiSnap.docs
      .map((d) => ({ ...(d.data() as ExpenseEntry), id: d.id }))
      .sort((a, b) => a.no - b.no);

    const hasCloudData =
      settingsSnap.exists() ||
      purchases.length > 0 ||
      catatanMasak.length > 0 ||
      stockLM.length > 0 ||
      stockSilver.length > 0 ||
      pengeluaranCash.length > 0 ||
      pengeluaranBekasi.length > 0;

    const state: Partial<LedgerState> = {};
    let linkedSpreadsheet: { spreadsheetId: string; title: string } | null = null;

    if (settingsSnap.exists()) {
      const s = settingsSnap.data();
      state.asumsiConfig = {
        hargaEmas24kPerGram: nonNegNum(s.hargaEmas24kPerGram),
        biayaMasakPerGram: nonNegNum(s.biayaMasakPerGram),
        susutMasakPersen: nonNegNum(s.susutMasakPersen),
      };
      if (typeof s.linkedSpreadsheetId === 'string' && s.linkedSpreadsheetId) {
        linkedSpreadsheet = {
          spreadsheetId: s.linkedSpreadsheetId,
          title: typeof s.linkedSpreadsheetTitle === 'string' ? s.linkedSpreadsheetTitle : '',
        };
      }
    }
    if (purchases.length > 0) state.purchases = purchases;
    if (catatanMasak.length > 0) state.catatanMasak = catatanMasak;
    if (stockLM.length > 0) state.stockLM = stockLM;
    if (stockSilver.length > 0) state.stockSilver = stockSilver;
    if (pengeluaranCash.length > 0) state.pengeluaranCash = pengeluaranCash;
    if (pengeluaranBekasi.length > 0) state.pengeluaranBekasi = pengeluaranBekasi;

    return { hasCloudData, state, linkedSpreadsheet };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, basePath);
  }
}

async function commitBatchedWrites(
  ops: Array<{ col: string; id: string; data: Record<string, unknown> }>,
  uid: string
): Promise<void> {
  const CHUNK_SIZE = 400;
  for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = ops.slice(i, i + CHUNK_SIZE);
    for (const op of slice) {
      batch.set(doc(db, 'users', uid, op.col, safeId(op.id)), op.data);
    }
    await batch.commit();
  }
}

export async function uploadFullLedgerToFirestore(
  uid: string,
  state: LedgerState,
  linked?: { spreadsheetId: string; title: string } | null
): Promise<number> {
  const path = `users/${uid}`;
  try {
    await saveLedgerSettings(uid, state.asumsiConfig, linked);
    const ops: Array<{ col: string; id: string; data: Record<string, unknown> }> = [
      ...state.purchases.map((p) => ({
        col: 'purchases',
        id: p.id,
        data: toPurchasePayload(uid, p),
      })),
      ...state.catatanMasak.map((c) => ({
        col: 'catatanMasak',
        id: c.id,
        data: toCatatanPayload(uid, c),
      })),
      ...state.stockLM.map((s) => ({
        col: 'stockLM',
        id: s.id,
        data: toStockPayload(uid, s),
      })),
      ...state.stockSilver.map((s) => ({
        col: 'stockSilver',
        id: s.id,
        data: toStockPayload(uid, s),
      })),
      ...state.pengeluaranCash.map((e) => ({
        col: 'pengeluaranCash',
        id: e.id,
        data: toExpensePayload(uid, e),
      })),
      ...state.pengeluaranBekasi.map((e) => ({
        col: 'pengeluaranBekasi',
        id: e.id,
        data: toExpensePayload(uid, e),
      })),
    ];
    await commitBatchedWrites(ops, uid);
    return ops.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function upsertPurchaseDoc(uid: string, item: GoldPurchase): Promise<void> {
  const id = safeId(item.id);
  const path = `users/${uid}/purchases/${id}`;
  try {
    const ref = doc(db, 'users', uid, 'purchases', id);
    const snap = await getDoc(ref);
    await setDoc(ref, toPurchasePayload(uid, item, snap.exists() ? snap.data().createdAt : undefined));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deletePurchaseDoc(uid: string, idRaw: string): Promise<void> {
  const id = safeId(idRaw);
  const path = `users/${uid}/purchases/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'purchases', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertCatatanDoc(uid: string, item: CatatanMasak): Promise<void> {
  const id = safeId(item.id);
  const path = `users/${uid}/catatanMasak/${id}`;
  try {
    const ref = doc(db, 'users', uid, 'catatanMasak', id);
    const snap = await getDoc(ref);
    await setDoc(ref, toCatatanPayload(uid, item, snap.exists() ? snap.data().createdAt : undefined));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteCatatanDoc(uid: string, idRaw: string): Promise<void> {
  const id = safeId(idRaw);
  const path = `users/${uid}/catatanMasak/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'catatanMasak', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertStockDoc(uid: string, item: StockItem): Promise<void> {
  const col = item.kind === 'LM' ? 'stockLM' : 'stockSilver';
  const id = safeId(item.id);
  const path = `users/${uid}/${col}/${id}`;
  try {
    const ref = doc(db, 'users', uid, col, id);
    const snap = await getDoc(ref);
    await setDoc(ref, toStockPayload(uid, item, snap.exists() ? snap.data().createdAt : undefined));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteStockDoc(uid: string, kind: StockKind, idRaw: string): Promise<void> {
  const col = kind === 'LM' ? 'stockLM' : 'stockSilver';
  const id = safeId(idRaw);
  const path = `users/${uid}/${col}/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, col, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function upsertExpenseDoc(
  uid: string,
  target: 'CASH' | 'BEKASI',
  item: ExpenseEntry
): Promise<void> {
  const col = target === 'CASH' ? 'pengeluaranCash' : 'pengeluaranBekasi';
  const id = safeId(item.id);
  const path = `users/${uid}/${col}/${id}`;
  try {
    const ref = doc(db, 'users', uid, col, id);
    const snap = await getDoc(ref);
    await setDoc(ref, toExpensePayload(uid, item, snap.exists() ? snap.data().createdAt : undefined));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteExpenseDoc(
  uid: string,
  target: 'CASH' | 'BEKASI',
  idRaw: string
): Promise<void> {
  const col = target === 'CASH' ? 'pengeluaranCash' : 'pengeluaranBekasi';
  const id = safeId(idRaw);
  const path = `users/${uid}/${col}/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, col, id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveAiInsightLog(
  uid: string,
  entry: Omit<AiInsightLogRecord, 'id' | 'createdAtISO'>
): Promise<AiInsightLogRecord> {
  const id = safeId(`ai_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  const path = `users/${uid}/aiLogs/${id}`;
  try {
    const payload: Record<string, unknown> = {
      ownerId: uid,
      kind: entry.kind,
      title: str(entry.title, 200, 'Analisis'),
      prompt: str(entry.prompt, 1000, '-'),
      summary: str(entry.summary, 15000, ''),
      sourceCount: nonNegInt(entry.sourceCount),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (entry.fileMimeType) payload.fileMimeType = str(entry.fileMimeType, 140);
    await setDoc(doc(db, 'users', uid, 'aiLogs', id), payload);
    return {
      id,
      ...entry,
      createdAtISO: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadAiInsightLogs(uid: string): Promise<AiInsightLogRecord[]> {
  const path = `users/${uid}/aiLogs`;
  try {
    const q = query(collection(db, 'users', uid, 'aiLogs'), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        const created = data.createdAt instanceof Timestamp ? data.createdAt.toDate().toISOString() : undefined;
        return {
          id: d.id,
          kind: (data.kind === 'MARKET_SEARCH' ? 'MARKET_SEARCH' : 'DOC_ANALYSIS') as
            | 'DOC_ANALYSIS'
            | 'MARKET_SEARCH',
          title: str(data.title, 200),
          prompt: str(data.prompt, 1000),
          summary: str(data.summary, 15000),
          sourceCount: nonNegInt(data.sourceCount),
          fileMimeType: typeof data.fileMimeType === 'string' ? data.fileMimeType : undefined,
          createdAtISO: created,
        };
      })
      .sort((a, b) => (b.createdAtISO || '').localeCompare(a.createdAtISO || ''));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteAiInsightLog(uid: string, idRaw: string): Promise<void> {
  const id = safeId(idRaw);
  const path = `users/${uid}/aiLogs/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'aiLogs', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
