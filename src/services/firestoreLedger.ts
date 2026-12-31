import {
  collection,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  QueryDocumentSnapshot,
  QuerySnapshot,
  serverTimestamp,
  setDoc,
  startAfter,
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

function toStockPayload(
  uid: string,
  s: StockItem,
  expectedKind: StockKind,
  existingCreatedAt?: Timestamp
) {
  const payload: Record<string, unknown> = {
    ownerId: uid,
    kind: expectedKind,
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
  const payload: Record<string, unknown> = {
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
  if (e.tipe === 'TAMBAH_SALDO' || e.tipe === 'KELUAR') {
    payload.tipe = e.tipe;
  }
  if (typeof e.banyaknya === 'string' && e.banyaknya.trim().length > 0 && e.banyaknya.trim() !== '-') {
    payload.banyaknya = str(e.banyaknya.trim(), 80);
  }
  if (typeof e.hargaSatuan === 'number' && Number.isFinite(e.hargaSatuan) && e.hargaSatuan >= 0) {
    payload.hargaSatuan = nonNegNum(e.hargaSatuan);
  }
  return payload;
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

export interface WorkspaceInviteInfo {
  ownerId: string;
  ownerEmail: string;
  invitedEmail: string;
  role: 'editor';
}

export interface AllowedEmailMember {
  emailKey: string;
  email: string;
  role: 'editor';
}

export function emailToDocKey(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '_')
    .slice(0, 128);
}

/**
 * Checks whether the signed-in Gmail has been granted access to an owner's shared Firestore ledger.
 */
export async function lookupSharedWorkspaceInvite(
  userEmail: string | null | undefined
): Promise<WorkspaceInviteInfo | null> {
  const normalized = (userEmail || '').trim().toLowerCase();
  if (!normalized || normalized.length < 5 || normalized.length > 128) return null;
  const emailKey = emailToDocKey(normalized);
  if (!emailKey) return null;
  const path = `workspaceInvites/${emailKey}`;
  try {
    const snap = await getDoc(doc(db, 'workspaceInvites', emailKey));
    if (!snap.exists()) return null;
    const data = snap.data();
    const ownerId = typeof data.ownerId === 'string' ? data.ownerId : '';
    const ownerEmail = typeof data.ownerEmail === 'string' ? data.ownerEmail : '';
    const invitedEmail = typeof data.invitedEmail === 'string' ? data.invitedEmail : '';
    if (!ownerId || invitedEmail.toLowerCase() !== normalized) return null;
    return {
      ownerId,
      ownerEmail,
      invitedEmail,
      role: 'editor',
    };
  } catch (error) {
    console.warn('Workspace invite lookup skipped:', path, error);
    return null;
  }
}

export async function listAllowedEmailMembers(ownerUid: string): Promise<AllowedEmailMember[]> {
  const path = `users/${ownerUid}/allowedEmails`;
  try {
    const q = query(
      collection(db, 'users', ownerUid, 'allowedEmails'),
      where('ownerId', '==', ownerUid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const data = d.data();
        return {
          emailKey: d.id,
          email: typeof data.email === 'string' ? data.email : '',
          role: 'editor' as const,
        };
      })
      .filter((m) => m.email.length > 0)
      .sort((a, b) => a.email.localeCompare(b.email));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function inviteWorkspaceEmail(
  ownerUser: User,
  rawTargetEmail: string
): Promise<AllowedEmailMember> {
  const targetEmail = rawTargetEmail.trim().toLowerCase();
  const ownerEmail = (ownerUser.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(targetEmail) || targetEmail.length > 128) {
    throw new Error('Masukkan alamat email/Gmail yang valid.');
  }
  if (targetEmail === ownerEmail) {
    throw new Error('Email ini adalah akun pemilik utama sendiri.');
  }
  const emailKey = emailToDocKey(targetEmail);
  const memberPath = `users/${ownerUser.uid}/allowedEmails/${emailKey}`;
  try {
    const memberRef = doc(db, 'users', ownerUser.uid, 'allowedEmails', emailKey);
    const inviteRef = doc(db, 'workspaceInvites', emailKey);
    const existingMember = await getDoc(memberRef);
    const existingCreatedAt =
      existingMember.exists() && existingMember.data().createdAt instanceof Timestamp
        ? existingMember.data().createdAt
        : undefined;

    const batch = writeBatch(db);
    batch.set(memberRef, {
      ownerId: ownerUser.uid,
      email: targetEmail,
      emailKey,
      role: 'editor',
      createdAt: existingCreatedAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(inviteRef, {
      ownerId: ownerUser.uid,
      ownerEmail: str(ownerEmail, 128, 'owner@example.com'),
      invitedEmail: targetEmail,
      role: 'editor',
      createdAt: existingCreatedAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return { emailKey, email: targetEmail, role: 'editor' };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('insufficient')) {
      throw new Error(
        'Email ini sudah terdaftar pada ruang kerja pemilik lain atau izin belum tersedia.'
      );
    }
    handleFirestoreError(error, OperationType.WRITE, memberPath);
  }
}

export async function removeWorkspaceEmail(ownerUid: string, rawTargetEmail: string): Promise<void> {
  const targetEmail = rawTargetEmail.trim().toLowerCase();
  const emailKey = emailToDocKey(targetEmail);
  const memberPath = `users/${ownerUid}/allowedEmails/${emailKey}`;
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'users', ownerUid, 'allowedEmails', emailKey));
    batch.delete(doc(db, 'workspaceInvites', emailKey));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, memberPath);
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
    const existingData = snap.exists() ? snap.data() : null;
    const existingCreatedAt =
      existingData?.createdAt instanceof Timestamp ? existingData.createdAt : undefined;
    const payload: Record<string, unknown> = {
      ownerId: uid,
      hargaEmas24kPerGram: nonNegNum(config.hargaEmas24kPerGram),
      biayaMasakPerGram: nonNegNum(config.biayaMasakPerGram),
      susutMasakPersen: Math.min(100, nonNegNum(config.susutMasakPersen)),
      createdAt: existingCreatedAt ?? serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    const spreadsheetId =
      linked?.spreadsheetId ??
      (typeof existingData?.linkedSpreadsheetId === 'string'
        ? existingData.linkedSpreadsheetId
        : '');
    const title =
      linked?.title ??
      (typeof existingData?.linkedSpreadsheetTitle === 'string'
        ? existingData.linkedSpreadsheetTitle
        : '');
    if (spreadsheetId) payload.linkedSpreadsheetId = str(spreadsheetId, 200);
    if (title) payload.linkedSpreadsheetTitle = str(title, 240);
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
    const [
      settingsSnap,
      purchaseDocs,
      catatanDocs,
      lmDocs,
      silverDocs,
      cashDocs,
      bekasiDocs,
    ] = await Promise.all([
      getDoc(doc(db, 'users', uid, 'meta', 'settings')),
      fetchAllUserCollectionDocs(uid, 'purchases'),
      fetchAllUserCollectionDocs(uid, 'catatanMasak'),
      fetchAllUserCollectionDocs(uid, 'stockLM'),
      fetchAllUserCollectionDocs(uid, 'stockSilver'),
      fetchAllUserCollectionDocs(uid, 'pengeluaranCash'),
      fetchAllUserCollectionDocs(uid, 'pengeluaranBekasi'),
    ]);

    const purchases = purchaseDocs
      .map((d) => ({ ...(d.data() as GoldPurchase), id: d.id }))
      .sort((a, b) => a.no - b.no);
    const catatanMasak = catatanDocs
      .map((d) => ({ ...(d.data() as CatatanMasak), id: d.id }))
      .sort((a, b) => a.no - b.no);
    const stockLM = lmDocs
      .map((d) => ({ ...(d.data() as StockItem), id: d.id }))
      .sort((a, b) => a.no - b.no);
    const stockSilver = silverDocs
      .map((d) => ({ ...(d.data() as StockItem), id: d.id }))
      .sort((a, b) => a.no - b.no);
    const pengeluaranCash = cashDocs
      .map((d) => ({ ...(d.data() as ExpenseEntry), id: d.id }))
      .sort((a, b) => a.no - b.no);
    const pengeluaranBekasi = bekasiDocs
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

async function fetchAllUserCollectionDocs(
  uid: string,
  colName: string,
  maxPages = 10
): Promise<QueryDocumentSnapshot[]> {
  const PAGE_SIZE = 500;
  const colRef = collection(db, 'users', uid, colName);
  const allDocs: QueryDocumentSnapshot[] = [];
  let cursor: QueryDocumentSnapshot | null = null;

  for (let page = 0; page < maxPages; page += 1) {
    const snap: QuerySnapshot = cursor
      ? await getDocs(
          query(
            colRef,
            where('ownerId', '==', uid),
            orderBy(documentId()),
            startAfter(cursor),
            limit(PAGE_SIZE)
          )
        )
      : await getDocs(
          query(
            colRef,
            where('ownerId', '==', uid),
            orderBy(documentId()),
            limit(PAGE_SIZE)
          )
        );
    allDocs.push(...snap.docs);
    if (snap.docs.length < PAGE_SIZE) break;
    cursor = snap.docs[snap.docs.length - 1];
  }
  return allDocs;
}

async function loadExistingCreatedAtMap(
  uid: string,
  colName: string
): Promise<Map<string, Timestamp>> {
  const docs = await fetchAllUserCollectionDocs(uid, colName);
  const map = new Map<string, Timestamp>();
  for (const d of docs) {
    const created = d.data().createdAt;
    if (created instanceof Timestamp) {
      map.set(d.id, created);
    }
  }
  return map;
}

async function commitCollectionBatch(
  uid: string,
  colName: string,
  ops: Array<{ id: string; data: Record<string, unknown> }>
): Promise<number> {
  if (ops.length === 0) return 0;
  // Deduplicate by document ID so a single batch never writes the same doc twice.
  const deduped = new Map<string, { id: string; data: Record<string, unknown> }>();
  for (const op of ops) {
    const docId = safeId(op.id);
    deduped.set(docId, { id: docId, data: op.data });
  }
  const uniqueOps = Array.from(deduped.values());
  const CHUNK_SIZE = 400;
  for (let i = 0; i < uniqueOps.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    const slice = uniqueOps.slice(i, i + CHUNK_SIZE);
    for (const op of slice) {
      batch.set(doc(db, 'users', uid, colName, op.id), op.data);
    }
    await batch.commit();
  }
  return uniqueOps.length;
}

async function deleteStaleCollectionDocs(
  uid: string,
  colName: string,
  existingIds: Iterable<string>,
  keptIds: Set<string>
): Promise<void> {
  const staleIds: string[] = [];
  for (const id of existingIds) {
    if (!keptIds.has(id)) staleIds.push(id);
  }
  if (staleIds.length === 0) return;
  const CHUNK_SIZE = 400;
  for (let i = 0; i < staleIds.length; i += CHUNK_SIZE) {
    const batch = writeBatch(db);
    for (const id of staleIds.slice(i, i + CHUNK_SIZE)) {
      batch.delete(doc(db, 'users', uid, colName, id));
    }
    await batch.commit();
  }
}

export async function uploadFullLedgerToFirestore(
  uid: string,
  state: LedgerState,
  linked?: { spreadsheetId: string; title: string } | null,
  options?: { pruneCollections?: string[] }
): Promise<number> {
  let currentPath = `users/${uid}/meta/settings`;
  try {
    await saveLedgerSettings(uid, state.asumsiConfig, linked);

    // Fetch ALL existing createdAt timestamps (paginated) so updates preserve immutable createdAt.
    currentPath = `users/${uid}/purchases`;
    const [
      existingPurchases,
      existingCatatan,
      existingLM,
      existingSilver,
      existingCash,
      existingBekasi,
    ] = await Promise.all([
      loadExistingCreatedAtMap(uid, 'purchases'),
      loadExistingCreatedAtMap(uid, 'catatanMasak'),
      loadExistingCreatedAtMap(uid, 'stockLM'),
      loadExistingCreatedAtMap(uid, 'stockSilver'),
      loadExistingCreatedAtMap(uid, 'pengeluaranCash'),
      loadExistingCreatedAtMap(uid, 'pengeluaranBekasi'),
    ]);

    const collections: Array<{
      col: string;
      existing: Map<string, Timestamp>;
      ops: Array<{ id: string; data: Record<string, unknown> }>;
    }> = [
      {
        col: 'purchases',
        existing: existingPurchases,
        ops: state.purchases.map((p) => {
          const docId = safeId(p.id);
          return { id: docId, data: toPurchasePayload(uid, p, existingPurchases.get(docId)) };
        }),
      },
      {
        col: 'catatanMasak',
        existing: existingCatatan,
        ops: state.catatanMasak.map((c) => {
          const docId = safeId(c.id);
          return { id: docId, data: toCatatanPayload(uid, c, existingCatatan.get(docId)) };
        }),
      },
      {
        col: 'stockLM',
        existing: existingLM,
        ops: state.stockLM.map((s) => {
          const docId = safeId(s.id);
          return { id: docId, data: toStockPayload(uid, s, 'LM', existingLM.get(docId)) };
        }),
      },
      {
        col: 'stockSilver',
        existing: existingSilver,
        ops: state.stockSilver.map((s) => {
          const docId = safeId(s.id);
          return { id: docId, data: toStockPayload(uid, s, 'SILVER', existingSilver.get(docId)) };
        }),
      },
      {
        col: 'pengeluaranCash',
        existing: existingCash,
        ops: state.pengeluaranCash.map((e) => {
          const docId = safeId(e.id);
          return { id: docId, data: toExpensePayload(uid, e, existingCash.get(docId)) };
        }),
      },
      {
        col: 'pengeluaranBekasi',
        existing: existingBekasi,
        ops: state.pengeluaranBekasi.map((e) => {
          const docId = safeId(e.id);
          return { id: docId, data: toExpensePayload(uid, e, existingBekasi.get(docId)) };
        }),
      },
    ];

    const pruneSet = new Set(options?.pruneCollections || []);
    let totalWritten = 0;
    for (const group of collections) {
      currentPath = `users/${uid}/${group.col}`;
      totalWritten += await commitCollectionBatch(uid, group.col, group.ops);
      if (pruneSet.has(group.col)) {
        const keptIds = new Set(group.ops.map((o) => safeId(o.id)));
        await deleteStaleCollectionDocs(uid, group.col, group.existing.keys(), keptIds);
      }
    }
    return totalWritten;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, currentPath);
  }
}

export async function upsertPurchaseDoc(uid: string, item: GoldPurchase): Promise<void> {
  const id = safeId(item.id);
  const path = `users/${uid}/purchases/${id}`;
  let op = OperationType.GET;
  try {
    const ref = doc(db, 'users', uid, 'purchases', id);
    const snap = await getDoc(ref);
    const existingCreatedAt =
      snap.exists() && snap.data().createdAt instanceof Timestamp ? snap.data().createdAt : undefined;
    op = OperationType.WRITE;
    await setDoc(ref, toPurchasePayload(uid, item, existingCreatedAt));
  } catch (error) {
    handleFirestoreError(error, op, path);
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
  let op = OperationType.GET;
  try {
    const ref = doc(db, 'users', uid, 'catatanMasak', id);
    const snap = await getDoc(ref);
    const existingCreatedAt =
      snap.exists() && snap.data().createdAt instanceof Timestamp ? snap.data().createdAt : undefined;
    op = OperationType.WRITE;
    await setDoc(ref, toCatatanPayload(uid, item, existingCreatedAt));
  } catch (error) {
    handleFirestoreError(error, op, path);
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
  const expectedKind: StockKind = item.kind === 'LM' ? 'LM' : 'SILVER';
  const col = expectedKind === 'LM' ? 'stockLM' : 'stockSilver';
  const id = safeId(item.id);
  const path = `users/${uid}/${col}/${id}`;
  let op = OperationType.GET;
  try {
    const ref = doc(db, 'users', uid, col, id);
    const snap = await getDoc(ref);
    const existingCreatedAt =
      snap.exists() && snap.data().createdAt instanceof Timestamp ? snap.data().createdAt : undefined;
    op = OperationType.WRITE;
    await setDoc(ref, toStockPayload(uid, item, expectedKind, existingCreatedAt));
  } catch (error) {
    handleFirestoreError(error, op, path);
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
  let op = OperationType.GET;
  try {
    const ref = doc(db, 'users', uid, col, id);
    const snap = await getDoc(ref);
    const existingCreatedAt =
      snap.exists() && snap.data().createdAt instanceof Timestamp ? snap.data().createdAt : undefined;
    op = OperationType.WRITE;
    await setDoc(ref, toExpensePayload(uid, item, existingCreatedAt));
  } catch (error) {
    handleFirestoreError(error, op, path);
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
