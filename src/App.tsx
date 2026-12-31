import { Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import { ArrowLeftRight, CloudUpload, FileSpreadsheet, LogOut, Menu, RefreshCw, Settings2 } from 'lucide-react';
import { DashboardView } from './components/DashboardView';
import { MagneticButton } from './components/MagneticButton';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { Sidebar } from './components/Sidebar';
import { createEmptyLedgerState } from './data/seedData';
import {
  deleteCatatanDoc,
  deleteExpenseDoc,
  deletePurchaseDoc,
  deleteStockDoc,
  loadLedgerFromFirestore,
  lookupSharedWorkspaceInvite,
  saveLedgerSettings,
  saveUserProfile,
  uploadFullLedgerToFirestore,
  upsertCatatanDoc,
  upsertExpenseDoc,
  upsertPurchaseDoc,
  upsertStockDoc,
  WorkspaceInviteInfo,
} from './services/firestoreLedger';
import {
  clearCachedAccessToken,
  ensureGoogleSheetsAccessToken,
  getValidCachedAccessToken,
  initGoogleAuth,
  signInWithGoogle,
  signOutGoogle,
  switchGoogleAccount,
} from './services/googleAuth';
import {
  AuthExpiredError,
  fetchSpreadsheetMetadata,
  pullLedgerFromSpreadsheet,
  PullSyncResult,
  SpreadsheetMeta,
  SyncTabKey,
} from './services/googleSheetsSync';
import {
  AsumsiConfig,
  CatatanMasak,
  ExpenseEntry,
  GoldPurchase,
  LedgerState,
  ModalRequest,
  SheetId,
  StockItem,
  StockKind,
} from './types/ledger';
import {
  computeStockSalePreview,
  generateNotaNumber,
  parseCSVToCatatanMasak,
  parseCSVToExpenses,
  parseCSVToPurchases,
  parseCSVToStockItems,
  repairCashExpenseEntries,
  repairShiftedBekasiEntry,
  repairStockItem,
  syncBankAccountAcrossPurchases,
  syncLMPurchasesToStockLM,
} from './utils/calculations';
import { formatTimestampID } from './utils/formatters';

const GoogleSyncModal = lazy(() =>
  import('./components/GoogleSyncModal').then((m) => ({ default: m.GoogleSyncModal }))
);
const LaporanView = lazy(() =>
  import('./components/LaporanView').then((m) => ({ default: m.LaporanView }))
);
const RekapanPembelianView = lazy(() =>
  import('./components/SheetViews').then((m) => ({ default: m.RekapanPembelianView }))
);
const AsumsiMasakView = lazy(() =>
  import('./components/SheetViews').then((m) => ({ default: m.AsumsiMasakView }))
);
const CatatanMasakView = lazy(() =>
  import('./components/SheetViews').then((m) => ({ default: m.CatatanMasakView }))
);
const StockView = lazy(() =>
  import('./components/SheetViews').then((m) => ({ default: m.StockView }))
);
const ExpenseView = lazy(() =>
  import('./components/SheetViews').then((m) => ({ default: m.ExpenseView }))
);
const TransactionModals = lazy(() =>
  import('./components/TransactionModals').then((m) => ({ default: m.TransactionModals }))
);
const ConfirmDialog = lazy(() =>
  import('./components/TransactionModals').then((m) => ({ default: m.ConfirmDialog }))
);

function GoogleLogoIcon({ className = 'h-3.5 w-3.5 shrink-0' }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <path
        fill="#EA4335"
        d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
      />
      <path
        fill="#4285F4"
        d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
      />
      <path
        fill="#FBBC05"
        d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
      />
      <path
        fill="#34A853"
        d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
      />
    </svg>
  );
}

const LEGACY_STORAGE_KEY = 'semurni_grand_wisata_ledger_v1';
const STORAGE_KEY = 'semurni_grand_wisata_ledger_v2';
const LINKED_SHEET_KEY = 'semurni_linked_spreadsheet_meta_v1';

const SHEET_META: Record<SheetId, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Dashboard Keseluruhan',
    subtitle: 'Ringkasan transaksi emas, asumsi masak, stok LM & Silver King, serta pengeluaran',
  },
  laporan: {
    title: 'Laporan Laba Rugi & Arus Kas',
    subtitle: 'Rekap bulanan pendapatan, HPP, biaya operasional, dan arus kas bersih usaha',
  },
  rekapan: {
    title: '1. Rekapan Pembelian',
    subtitle: 'Data transaksi pembelian emas (Perhiasan, Logam Mulia, Tembakan)',
  },
  asumsi: {
    title: '2. Asumsi Masak',
    subtitle: 'Simulasi otomatis khusus emas perhiasan & leburan (Logam Mulia tidak dimasukkan)',
  },
  catatan: {
    title: '3. Catatan Masak',
    subtitle: 'Realisasi hasil leburan emas 24K, susut aktual, dan penjualan',
  },
  lm: {
    title: '4. Stock LM',
    subtitle: 'Inventaris Logam Mulia — klik item tersedia untuk langsung +Jual',
  },
  silver: {
    title: '5. Stock Silver King',
    subtitle: 'Inventaris Silver King — klik item tersedia untuk langsung +Jual',
  },
  cash: {
    title: '6. Pengeluaran Cash',
    subtitle: 'Catatan biaya operasional tunai toko Grand Wisata',
  },
  bekasi: {
    title: '7. Pengeluaran Bekasi',
    subtitle: 'Catatan biaya operasional cabang Bekasi',
  },
};

function loadInitialState(): LedgerState {
  try {
    // Drop legacy pre-seeded cache so data stays empty until Google Sign-in & sync.
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Ignore storage access errors safely
  }
  return createEmptyLedgerState();
}

function loadLinkedSpreadsheet(): SpreadsheetMeta | null {
  try {
    const raw = localStorage.getItem(LINKED_SHEET_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SpreadsheetMeta;
    return parsed && typeof parsed.spreadsheetId === 'string' ? parsed : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [state, setState] = useState<LedgerState>(loadInitialState);
  const [activeSheet, setActiveSheet] = useState<SheetId>('dashboard');
  const [modal, setModal] = useState<ModalRequest>({ type: 'none' });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [confirmResetOpen, setConfirmResetOpen] = useState(false);

  const [googleUser, setGoogleUser] = useState<User | null>(null);
  const [googleToken, setGoogleToken] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isQuickSyncing, setIsQuickSyncing] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);
  const [cloudNeedsUpload, setCloudNeedsUpload] = useState(false);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [sharedWorkspace, setSharedWorkspace] = useState<WorkspaceInviteInfo | null>(null);
  const [usePersonalWorkspace, setUsePersonalWorkspace] = useState(false);
  const [linkedSpreadsheet, setLinkedSpreadsheet] = useState<SpreadsheetMeta | null>(
    loadLinkedSpreadsheet
  );

  const activeWorkspaceUid = googleUser
    ? !usePersonalWorkspace && sharedWorkspace
      ? sharedWorkspace.ownerId
      : googleUser.uid
    : null;

  const latestStateRef = useRef(state);
  latestStateRef.current = state;

  useEffect(() => {
    if (!googleUser) return;
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      } catch {
        // Ignore storage quota issues safely
      }
    }, 180);
    return () => window.clearTimeout(timer);
  }, [state, googleUser]);

  useEffect(() => {
    const flush = () => {
      if (!googleUser) return;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(latestStateRef.current));
      } catch {
        // Ignore storage quota issues safely
      }
    };
    window.addEventListener('beforeunload', flush);
    return () => window.removeEventListener('beforeunload', flush);
  }, [googleUser]);

  useEffect(() => {
    try {
      if (linkedSpreadsheet) {
        localStorage.setItem(LINKED_SHEET_KEY, JSON.stringify(linkedSpreadsheet));
      } else {
        localStorage.removeItem(LINKED_SHEET_KEY);
      }
    } catch {
      // Ignore storage quota issues safely
    }
  }, [linkedSpreadsheet]);

  useEffect(() => {
    const unsubscribe = initGoogleAuth((user, token, ready) => {
      setGoogleUser(user);
      setGoogleToken(token);
      setAuthReady(ready);
    });
    return () => unsubscribe();
  }, []);

  // Load user's active Firestore ledger (shared workspace if invited, otherwise private)
  useEffect(() => {
    let active = true;
    if (!authReady || !googleUser) {
      setCloudNeedsUpload(false);
      setSharedWorkspace(null);
      if (authReady && !googleUser) {
        setState(createEmptyLedgerState());
      }
      return;
    }
    const uid = googleUser.uid;
    const email = googleUser.email;
    setCloudBusy(true);
    void saveUserProfile(googleUser)
      .then(() => lookupSharedWorkspaceInvite(email))
      .then(async (invite) => {
        if (!active) return null;
        setSharedWorkspace(invite);
        const targetUid = !usePersonalWorkspace && invite ? invite.ownerId : uid;
        return { invite, res: await loadLedgerFromFirestore(targetUid) };
      })
      .then((payload) => {
        if (!active || !payload) return;
        const { res } = payload;
        if (res.hasCloudData) {
          setCloudNeedsUpload(false);
          const base = createEmptyLedgerState();
          const loadedPurchases = res.state.purchases ?? [];
          const rawStockLM = res.state.stockLM
            ? res.state.stockLM.map(repairStockItem)
            : [];
          const syncedLM = syncLMPurchasesToStockLM(loadedPurchases, rawStockLM);
          setState({
            ...base,
            ...res.state,
            purchases: loadedPurchases,
            stockLM: syncedLM.stockLM,
            stockSilver: res.state.stockSilver
              ? res.state.stockSilver.map(repairStockItem)
              : [],
            pengeluaranCash: res.state.pengeluaranCash
              ? repairCashExpenseEntries(res.state.pengeluaranCash)
              : [],
            pengeluaranBekasi: res.state.pengeluaranBekasi
              ? res.state.pengeluaranBekasi.map(repairShiftedBekasiEntry)
              : [],
            lastUpdated: new Date().toISOString(),
          });
          if (res.linkedSpreadsheet && !linkedSpreadsheet) {
            setLinkedSpreadsheet({
              spreadsheetId: res.linkedSpreadsheet.spreadsheetId,
              title: res.linkedSpreadsheet.title,
              sheetTitles: [],
            });
          }
        } else {
          setState(createEmptyLedgerState());
          setCloudNeedsUpload(true);
        }
      })
      .catch((err) => {
        if (!active) return;
        console.error('Firestore load error:', err);
      })
      .finally(() => {
        if (active) setCloudBusy(false);
      });
    return () => {
      active = false;
    };
  }, [authReady, googleUser?.uid, googleUser?.email, usePersonalWorkspace]);

  const showToast = (msg: string) => {
    setToast(msg);
    const delay = msg.length > 70 ? 6500 : 3200;
    window.setTimeout(() => {
      setToast((prev) => (prev === msg ? null : prev));
    }, delay);
  };

  const touch = (updater: (prev: LedgerState) => LedgerState) => {
    setState((prev) => ({
      ...updater(prev),
      lastUpdated: new Date().toISOString(),
    }));
  };

  const runCloud = (fn: (uid: string) => Promise<unknown>) => {
    if (!activeWorkspaceUid) return;
    fn(activeWorkspaceUid).catch((err) => {
      console.error('Cloud sync failed:', err);
      showToast('Gagal menyimpan perubahan ke Firestore. Perubahan tetap tersimpan lokal.');
    });
  };

  const handleUploadLocalToCloud = async () => {
    if (!activeWorkspaceUid) return;
    setCloudBusy(true);
    try {
      const count = await uploadFullLedgerToFirestore(
        activeWorkspaceUid,
        state,
        linkedSpreadsheet
          ? { spreadsheetId: linkedSpreadsheet.spreadsheetId, title: linkedSpreadsheet.title }
          : null
      );
      setCloudNeedsUpload(false);
      showToast(`${count} transaksi berhasil disimpan ke Firestore.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan data lokal ke Firestore.');
    } finally {
      setCloudBusy(false);
    }
  };

  const handleSavePurchase = (item: GoldPurchase, isEdit: boolean) => {
    const nextPurchases = isEdit
      ? state.purchases.map((p) => (p.id === item.id ? item : p))
      : [...state.purchases, item];
    const lmSync = syncLMPurchasesToStockLM(nextPurchases, state.stockLM, {
      pruneRemovedLinks: isEdit,
    });
    touch(() => ({
      ...state,
      purchases: nextPurchases,
      stockLM: lmSync.stockLM,
    }));
    runCloud(async (uid) => {
      await upsertPurchaseDoc(uid, item);
      for (const lm of lmSync.added) await upsertStockDoc(uid, lm);
      for (const lm of lmSync.updated) await upsertStockDoc(uid, lm);
      for (const rmId of lmSync.removedIds) await deleteStockDoc(uid, 'LM', rmId);
    });
    const lmNote =
      lmSync.added.length > 0
        ? ' · otomatis masuk Stock LM'
        : lmSync.updated.length > 0
          ? ' · Stock LM diperbarui'
          : lmSync.removedIds.length > 0
            ? ' · dilepas dari Stock LM'
            : '';
    showToast(
      isEdit
        ? `Pembelian ${item.kode} diperbarui${lmNote}.`
        : `Pembelian ${item.kode} berhasil ditambahkan${lmNote}.`
    );
  };

  const handleSavePurchasesBatch = (items: GoldPurchase[]) => {
    if (items.length === 0) return;
    const nextPurchases = [...state.purchases, ...items];
    const synced = syncLMPurchasesToStockLM(nextPurchases, state.stockLM);
    const createdLMs = synced.added;
    touch(() => ({
      ...state,
      purchases: nextPurchases,
      stockLM: synced.stockLM,
    }));
    runCloud(async (uid) => {
      for (const item of items) await upsertPurchaseDoc(uid, item);
      for (const lm of createdLMs) await upsertStockDoc(uid, lm);
    });
    const notaLabel = items[0].kode;
    setModal({
      type: 'nota_pembelian',
      notaTarget: { kode: items[0].kode, tanggal: items[0].tanggal },
    });
    showToast(
      items.length > 1
        ? `${items.length} item pembelian (Nota ${notaLabel}) berhasil disimpan${createdLMs.length > 0 ? ` · +${createdLMs.length} otomatis ke Stock LM` : ''}.`
        : `Pembelian ${items[0].kode} berhasil ditambahkan${createdLMs.length > 0 ? ' · otomatis masuk Stock LM' : ''}.`
    );
  };

  const handleSyncBankAccount = (
    target: { namaRekening: string; nomorRekening: string },
    next: { namaRekening: string; nomorRekening: string; bank: string }
  ) => {
    const result = syncBankAccountAcrossPurchases(state.purchases, target, next);
    const affectedIds = new Set(
      result.updated
        .filter((p, idx) => {
          const old = state.purchases[idx];
          return (
            old &&
            (old.namaRekening !== p.namaRekening ||
              old.nomorRekening !== p.nomorRekening ||
              old.bank !== p.bank)
          );
        })
        .map((p) => p.id)
    );
    touch((prev) => {
      const synced = syncBankAccountAcrossPurchases(prev.purchases, target, next);
      return { ...prev, purchases: synced.updated };
    });
    if (affectedIds.size > 0) {
      runCloud(async (uid) => {
        for (const p of result.updated) {
          if (affectedIds.has(p.id)) await upsertPurchaseDoc(uid, p);
        }
      });
    }
    showToast(
      result.affectedCount > 0
        ? `Rekening "${next.namaRekening}" disinkronkan pada ${result.affectedCount} transaksi.`
        : 'Tidak ada transaksi yang cocok untuk disinkronkan.'
    );
  };

  const handleGoogleSignIn = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const prevUid = googleUser?.uid;
      const { user, accessToken } = await signInWithGoogle();
      if (user.uid !== prevUid) {
        setSharedWorkspace(null);
        setUsePersonalWorkspace(false);
        setCloudNeedsUpload(false);
        setState(createEmptyLedgerState());
      }
      setGoogleUser(user);
      setGoogleToken(accessToken);
      if (!accessToken) {
        const msg =
          'Akun Google berhasil masuk, tetapi izin akses Google Drive & Sheets belum diberikan. Silakan login ulang dan centang izin Drive/Sheets.';
        setAuthNotice(msg);
        showToast(msg);
      } else {
        showToast(`Masuk sebagai ${user.email ?? 'Akun Google'}.`);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal masuk dengan akun Google.';
      setAuthNotice(message);
      showToast(message);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSwitchGoogleAccount = async () => {
    setIsSigningIn(true);
    setAuthNotice(null);
    try {
      const prevUid = googleUser?.uid;
      const { user, accessToken } = await switchGoogleAccount();
      if (user.uid !== prevUid) {
        setSharedWorkspace(null);
        setUsePersonalWorkspace(false);
        setCloudNeedsUpload(false);
        setState(createEmptyLedgerState());
      }
      setGoogleUser(user);
      setGoogleToken(accessToken);
      if (!accessToken) {
        const msg = `Berhasil beralih ke ${user.email ?? 'akun baru'}, tetapi izin Google Drive & Sheets belum aktif. Centang izin Drive/Sheets saat login ulang.`;
        setAuthNotice(msg);
        showToast(msg);
      } else {
        showToast(`Beralih ke akun ${user.email ?? 'Google baru'}.`);
      }
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Gagal mengganti akun Google.';
      setAuthNotice(message);
      showToast(message);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleGoogleSignOut = async () => {
    await signOutGoogle();
    setGoogleUser(null);
    setGoogleToken(null);
    setAuthNotice(null);
    setCloudNeedsUpload(false);
    setSharedWorkspace(null);
    setUsePersonalWorkspace(false);
    setState(createEmptyLedgerState());
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // Ignore storage errors safely
    }
    showToast('Akun Google dilepas dan data tampilan dikosongkan.');
  };

  const handleAuthExpired = () => {
    clearCachedAccessToken();
    setGoogleToken(null);
    setAuthNotice('Sesi akses Google Drive & Sheets berakhir. Silakan masuk ulang untuk melanjutkan.');
  };

  const handleApplyPulledState = (
    result: PullSyncResult,
    spreadsheetTitle: string,
    selectedKeys?: SyncTabKey[],
    overrideMeta?: SpreadsheetMeta | null
  ) => {
    const keySet = selectedKeys ? new Set<SyncTabKey>(selectedKeys) : null;
    const shouldApply = (key: SyncTabKey) => !keySet || keySet.has(key);
    const activeMeta = overrideMeta ?? linkedSpreadsheet;

    const mergedPurchases =
      shouldApply('rekapan') && result.purchases ? result.purchases : state.purchases;
    const rawMergedStockLM =
      shouldApply('stockLM') && result.stockLM
        ? result.stockLM.map(repairStockItem)
        : state.stockLM;
    const lmSynced = shouldApply('rekapan') && result.purchases
      ? syncLMPurchasesToStockLM(mergedPurchases, rawMergedStockLM)
      : { stockLM: rawMergedStockLM, added: [], updated: [], removedIds: [] };

    const merged: LedgerState = {
      ...state,
      purchases: mergedPurchases,
      catatanMasak:
        shouldApply('catatan') && result.catatanMasak ? result.catatanMasak : state.catatanMasak,
      stockLM: lmSynced.stockLM,
      stockSilver:
        shouldApply('stockSilver') && result.stockSilver
          ? result.stockSilver.map(repairStockItem)
          : state.stockSilver,
      pengeluaranCash:
        shouldApply('cash') && result.pengeluaranCash
          ? repairCashExpenseEntries(result.pengeluaranCash)
          : state.pengeluaranCash,
      pengeluaranBekasi:
        shouldApply('bekasi') && result.pengeluaranBekasi
          ? result.pengeluaranBekasi.map(repairShiftedBekasiEntry)
          : state.pengeluaranBekasi,
      lastUpdated: new Date().toISOString(),
    };
    const appliedCount = selectedKeys ? selectedKeys.length : result.summary.length;
    setState(merged);
    if (activeWorkspaceUid) {
      const colMap: Record<SyncTabKey, string> = {
        rekapan: 'purchases',
        catatan: 'catatanMasak',
        stockLM: 'stockLM',
        stockSilver: 'stockSilver',
        cash: 'pengeluaranCash',
        bekasi: 'pengeluaranBekasi',
      };
      const pruneCollections = (
        selectedKeys ?? result.details.map((d) => d.key)
      ).map((k) => colMap[k]);
      runCloud((uid) =>
        uploadFullLedgerToFirestore(
          uid,
          merged,
          activeMeta
            ? { spreadsheetId: activeMeta.spreadsheetId, title: activeMeta.title }
            : null,
          { pruneCollections }
        )
      );
      setCloudNeedsUpload(false);
    }
    showToast(
      `Tarik data selesai dari "${spreadsheetTitle}" (${appliedCount} tab diperbarui${lmSynced.added.length > 0 ? ` · +${lmSynced.added.length} LM otomatis ke Stock LM` : ''}).`
    );
  };

  const handleQuickSyncSheets = async () => {
    if (isQuickSyncing || isSigningIn) return;
    if (!linkedSpreadsheet) {
      setModal({ type: 'google_sync' });
      return;
    }

    setIsQuickSyncing(true);
    setAuthNotice(null);
    try {
      let token = getValidCachedAccessToken(googleUser?.email) ?? googleToken;
      if (!token) {
        setIsSigningIn(true);
        try {
          const prevUid = googleUser?.uid;
          const authRes = await ensureGoogleSheetsAccessToken(googleUser?.email);
          if (authRes.user.uid !== prevUid) {
            setSharedWorkspace(null);
            setUsePersonalWorkspace(false);
            setCloudNeedsUpload(false);
            showToast(`Beralih ke akun ${authRes.user.email ?? 'Google baru'}.`);
          }
          setGoogleUser(authRes.user);
          setGoogleToken(authRes.accessToken);
          token = authRes.accessToken;
        } finally {
          setIsSigningIn(false);
        }
      }

      if (!token) {
        const msg =
          'Izin akses Google Drive & Sheets belum diberikan. Klik lagi dan centang izin Drive/Sheets.';
        setAuthNotice(msg);
        showToast(msg);
        return;
      }

      const freshMeta = await fetchSpreadsheetMetadata(token, linkedSpreadsheet.spreadsheetId);
      setLinkedSpreadsheet(freshMeta);
      const res = await pullLedgerFromSpreadsheet(
        token,
        freshMeta.spreadsheetId,
        freshMeta.sheetTitles
      );
      if (res.details.length === 0) {
        showToast(`Tidak ada tab yang cocok di "${freshMeta.title}".`);
        setModal({ type: 'google_sync' });
        return;
      }
      handleApplyPulledState(res, freshMeta.title, undefined, freshMeta);
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        handleAuthExpired();
        showToast('Sesi Sheets berakhir. Klik Sinkron Sheets lagi untuk menyambung ulang cepat.');
      } else {
        const message =
          err instanceof Error ? err.message : 'Gagal menyinkronkan data dari Google Sheets.';
        setAuthNotice(message);
        showToast(message);
      }
    } finally {
      setIsQuickSyncing(false);
    }
  };

  const handlePushComplete = (summary: string[], spreadsheetTitle: string) => {
    showToast(`Data berhasil dikirim ke "${spreadsheetTitle}" (${summary.length} tab disinkronkan).`);
  };

  const handleDeletePurchase = (id: string) => {
    const nextPurchases = state.purchases.filter((p) => p.id !== id);
    const synced = syncLMPurchasesToStockLM(nextPurchases, state.stockLM, {
      pruneRemovedLinks: true,
    });
    const removedStockIds = synced.removedIds;
    touch(() => ({
      ...state,
      purchases: nextPurchases,
      stockLM: synced.stockLM,
    }));
    runCloud(async (uid) => {
      await deletePurchaseDoc(uid, id);
      for (const rmId of removedStockIds) await deleteStockDoc(uid, 'LM', rmId);
    });
    showToast(
      removedStockIds.length > 0
        ? 'Baris pembelian LM & item terkait di Stock LM dihapus.'
        : 'Baris pembelian emas dihapus.'
    );
  };

  const handleImportCSV = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseCSVToPurchases(text);
      if (parsed.length === 0) {
        showToast('Tidak ditemukan baris valid pada file CSV.');
        return;
      }
      const baseStock = state.stockLM.filter((s) => !s.sourcePurchaseId || s.status === 'TERJUAL');
      const synced = syncLMPurchasesToStockLM(parsed, baseStock);
      const addedCount = synced.added.length;
      touch(() => ({
        ...state,
        purchases: parsed,
        stockLM: synced.stockLM,
      }));
      showToast(
        `Berhasil mengimpor ${parsed.length} baris dari ${file.name}${addedCount > 0 ? ` · +${addedCount} otomatis ke Stock LM` : ''}.`
      );
    } catch {
      showToast('Gagal membaca file CSV.');
    }
  };

  const handleChangeAsumsiConfig = (next: AsumsiConfig) => {
    touch((prev) => ({ ...prev, asumsiConfig: next }));
    runCloud((uid) =>
      saveLedgerSettings(
        uid,
        next,
        linkedSpreadsheet
          ? { spreadsheetId: linkedSpreadsheet.spreadsheetId, title: linkedSpreadsheet.title }
          : null
      )
    );
  };

  const handleSaveCatatan = (item: CatatanMasak, isEdit: boolean) => {
    touch((prev) => ({
      ...prev,
      catatanMasak: isEdit
        ? prev.catatanMasak.map((c) => (c.id === item.id ? item : c))
        : [...prev.catatanMasak, item],
    }));
    runCloud((uid) => upsertCatatanDoc(uid, item));
    showToast(isEdit ? 'Catatan masak diperbarui.' : 'Catatan masak berhasil ditambahkan.');
  };

  const handleDeleteCatatan = (id: string) => {
    touch((prev) => ({
      ...prev,
      catatanMasak: prev.catatanMasak.filter((c) => c.id !== id),
    }));
    runCloud((uid) => deleteCatatanDoc(uid, id));
    showToast('Catatan masak dihapus.');
  };

  const handleSaveStockBuy = (
    item: StockItem,
    isEdit: boolean,
    updatedPurchase?: GoldPurchase
  ) => {
    const key = item.kind === 'LM' ? 'stockLM' : 'stockSilver';
    touch((prev) => ({
      ...prev,
      [key]: isEdit
        ? prev[key].map((s) => (s.id === item.id ? item : s))
        : [...prev[key], item],
      purchases: updatedPurchase
        ? prev.purchases.map((p) => (p.id === updatedPurchase.id ? updatedPurchase : p))
        : prev.purchases,
    }));
    runCloud(async (uid) => {
      await upsertStockDoc(uid, item);
      if (updatedPurchase) await upsertPurchaseDoc(uid, updatedPurchase);
    });
    showToast(
      isEdit
        ? updatedPurchase
          ? `Stok ${item.kode} & Rekapan Pembelian diperbarui.`
          : `Stok ${item.kode} diperbarui.`
        : `Pembelian ${item.kind === 'LM' ? 'Stock LM' : 'Silver King'} (${item.kode}) tercatat.`
    );
  };

  const handleImportCatatanCSV = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = parseCSVToCatatanMasak(text);
      if (parsed.length === 0) {
        showToast('Tidak ditemukan baris Catatan Masak yang valid pada file CSV.');
        return;
      }
      const baseNo = state.catatanMasak.reduce((m, c) => Math.max(m, c.no), 0);
      const appended = parsed.map((item, idx) => ({ ...item, no: baseNo + idx + 1 }));
      touch((prev) => ({ ...prev, catatanMasak: [...prev.catatanMasak, ...appended] }));
      runCloud(async (uid) => {
        for (const item of appended) await upsertCatatanDoc(uid, item);
      });
      showToast(`Berhasil mengimpor ${parsed.length} baris Catatan Masak dari ${file.name}.`);
    } catch {
      showToast('Gagal membaca file CSV Catatan Masak.');
    }
  };

  const handleImportStockCSV = async (kind: StockKind, file: File) => {
    try {
      const text = await file.text();
      const parsed = parseCSVToStockItems(text, kind);
      if (parsed.length === 0) {
        showToast(`Tidak ditemukan baris ${kind === 'LM' ? 'Stock LM' : 'Silver King'} yang valid pada CSV.`);
        return;
      }
      const key = kind === 'LM' ? 'stockLM' : 'stockSilver';
      const baseNo = state[key].reduce((m, s) => Math.max(m, s.no), 0);
      const appended = parsed.map((item, idx) => ({ ...item, no: baseNo + idx + 1 }));
      touch((prev) => ({ ...prev, [key]: [...prev[key], ...appended] }));
      runCloud(async (uid) => {
        for (const item of appended) await upsertStockDoc(uid, item);
      });
      showToast(
        `Berhasil mengimpor ${parsed.length} item ${kind === 'LM' ? 'Stock LM' : 'Silver King'} dari ${file.name}.`
      );
    } catch {
      showToast('Gagal membaca file CSV stok.');
    }
  };

  const handleImportExpenseCSV = async (target: 'CASH' | 'BEKASI', file: File) => {
    try {
      const text = await file.text();
      const parsed = parseCSVToExpenses(text, target);
      if (parsed.length === 0) {
        showToast('Tidak ditemukan baris data yang valid pada file CSV.');
        return;
      }
      const key = target === 'CASH' ? 'pengeluaranCash' : 'pengeluaranBekasi';
      const baseNo = state[key].reduce((m, e) => Math.max(m, e.no), 0);
      const appended = parsed.map((item, idx) => ({ ...item, no: baseNo + idx + 1 }));
      touch((prev) => ({ ...prev, [key]: [...prev[key], ...appended] }));
      runCloud(async (uid) => {
        for (const item of appended) await upsertExpenseDoc(uid, target, item);
      });
      showToast(
        `Berhasil mengimpor ${parsed.length} baris ${target === 'CASH' ? 'Cash' : 'Bekasi'} dari ${file.name}.`
      );
    } catch {
      showToast('Gagal membaca file CSV.');
    }
  };

  const handleSellStock = (
    kind: StockKind,
    id: string,
    hargaJualPerGram: number,
    namaPembeli: string,
    metodeBayarJual: string,
    tanggalJual: string
  ) => {
    const key = kind === 'LM' ? 'stockLM' : 'stockSilver';
    const existingList = state[key];
    const nomorNotaJual = generateNotaNumber(kind, tanggalJual, existingList);
    let updatedItem: StockItem | null = null;

    touch((prev) => {
      const notaNumber = generateNotaNumber(kind, tanggalJual, prev[key]);
      return {
        ...prev,
        [key]: prev[key].map((s) => {
          if (s.id !== id) return s;
          const preview = computeStockSalePreview(s, hargaJualPerGram);
          updatedItem = {
            ...s,
            status: 'TERJUAL' as const,
            tanggalJual,
            hargaJualPerGram,
            nominalJual: preview.nominalJual,
            namaPembeli,
            metodeBayarJual,
            nomorNotaJual: notaNumber,
            laba: preview.laba,
          };
          return updatedItem;
        }),
      };
    });
    if (updatedItem) {
      const toSave = updatedItem;
      runCloud((uid) => upsertStockDoc(uid, toSave));
    }
    setModal({ type: 'nota_jual', stockKind: kind, itemId: id });
    showToast(`Nota ${nomorNotaJual} dibuat untuk ${namaPembeli}.`);
  };

  const handleDeleteStock = (kind: StockKind, id: string) => {
    const key = kind === 'LM' ? 'stockLM' : 'stockSilver';
    touch((prev) => ({
      ...prev,
      [key]: prev[key].filter((s) => s.id !== id),
    }));
    runCloud((uid) => deleteStockDoc(uid, kind, id));
    showToast('Data stok dihapus.');
  };

  const handleSaveExpense = (
    target: 'CASH' | 'BEKASI',
    item: ExpenseEntry,
    isEdit: boolean
  ) => {
    const key = target === 'CASH' ? 'pengeluaranCash' : 'pengeluaranBekasi';
    touch((prev) => ({
      ...prev,
      [key]: isEdit
        ? prev[key].map((e) => (e.id === item.id ? item : e))
        : [...prev[key], item],
    }));
    runCloud((uid) => upsertExpenseDoc(uid, target, item));
    const isTopUp = target === 'CASH' && item.tipe === 'TAMBAH_SALDO';
    showToast(
      isEdit
        ? isTopUp
          ? 'Saldo Cash diperbarui.'
          : 'Pengeluaran diperbarui.'
        : isTopUp
        ? 'Saldo Cash ditambahkan.'
        : `Pengeluaran ${target === 'CASH' ? 'Cash' : 'Bekasi'} ditambahkan.`
    );
  };

  const handleSaveExpensesBatch = (target: 'CASH' | 'BEKASI', items: ExpenseEntry[]) => {
    if (items.length === 0) return;
    const key = target === 'CASH' ? 'pengeluaranCash' : 'pengeluaranBekasi';
    touch((prev) => ({
      ...prev,
      [key]: [...prev[key], ...items],
    }));
    runCloud(async (uid) => {
      for (const item of items) await upsertExpenseDoc(uid, target, item);
    });
    const isTopUp = target === 'CASH' && items[0].tipe === 'TAMBAH_SALDO';
    const notaLabel = items[0].kodeNota && items[0].kodeNota !== '-' ? ` (Nota ${items[0].kodeNota})` : '';
    const sheetLabel = target === 'CASH' ? 'Cash' : 'Bekasi';
    showToast(
      items.length > 1
        ? isTopUp
          ? `${items.length} item saldo Cash${notaLabel} ditambahkan.`
          : `${items.length} item pengeluaran ${sheetLabel}${notaLabel} ditambahkan.`
        : isTopUp
        ? `Saldo Cash${notaLabel} ditambahkan.`
        : `Pengeluaran ${sheetLabel}${notaLabel} ditambahkan.`
    );
  };

  const handleDeleteExpense = (target: 'CASH' | 'BEKASI', id: string) => {
    const key = target === 'CASH' ? 'pengeluaranCash' : 'pengeluaranBekasi';
    touch((prev) => ({
      ...prev,
      [key]: prev[key].filter((e) => e.id !== id),
    }));
    runCloud((uid) => deleteExpenseDoc(uid, target, id));
    showToast('Data pengeluaran dihapus.');
  };

  const handleConfirmReset = () => {
    setState(createEmptyLedgerState());
    try {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // Ignore storage errors safely
    }
    setConfirmResetOpen(false);
    setActiveSheet('dashboard');
    showToast('Data lokal dikosongkan. Silakan Sinkron Sheets untuk memuat data.');
  };

  const sidebarCounts = useMemo(
    () => ({
      rekapan: state.purchases.length,
      catatan: state.catatanMasak.length,
      lmTersedia: state.stockLM.filter((s) => s.status === 'TERSEDIA').length,
      silverTersedia: state.stockSilver.filter((s) => s.status === 'TERSEDIA').length,
      cash: state.pengeluaranCash.length,
      bekasi: state.pengeluaranBekasi.length,
    }),
    [
      state.purchases.length,
      state.catatanMasak.length,
      state.stockLM,
      state.stockSilver,
      state.pengeluaranCash.length,
      state.pengeluaranBekasi.length,
    ]
  );

  const meta = SHEET_META[activeSheet];

  return (
    <div className="relative flex min-h-screen text-[#F4EFE4]">
      {/* Fixed Architectural Glass Backdrop from Semurni Emas Storefront Photo */}
      <div className="architectural-backdrop" aria-hidden="true">
        <img
          src="./assets/aistudio/Papan_Tanda_Semurni_Emas_Malam_Hari_a0489c6b.png"
          alt=""
          className="architectural-backdrop-photo"
        />
        <div className="architectural-backdrop-scrim" />
      </div>

      <Sidebar
        activeSheet={activeSheet}
        onSelectSheet={setActiveSheet}
        onOpenModal={setModal}
        onRequestReset={() => setConfirmResetOpen(true)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        counts={sidebarCounts}
      />

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        {/* Sticky Frosted Glass Header */}
        <header className="glass-header sticky top-0 z-30 px-4 py-3.5 sm:px-6">
          <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="Buka menu navigasi"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2C27A]/25 bg-white/8 text-[#F4EFE4] hover:bg-white/14 lg:hidden"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="min-w-0">
                <h1 className="truncate text-[18px] font-extrabold tracking-tight text-[#FCF8EE] sm:text-[20px]">
                  {meta.title}
                </h1>
                <p className="hidden truncate text-[12px] text-[#BFB6A4] sm:block">
                  {meta.subtitle}
                </p>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <span className="font-num hidden whitespace-nowrap text-[11.5px] font-medium text-[#BFB6A4] xl:inline-block">
                Update · {formatTimestampID(state.lastUpdated)}
              </span>
              {googleUser ? (
                <div
                  className={`hidden items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11.5px] font-semibold md:flex ${
                    googleToken
                      ? 'border-[#34D399]/35 bg-[#0F2C20]/82 text-[#86EFAC]'
                      : 'border-amber-400/40 bg-amber-950/80 text-amber-200'
                  }`}
                >
                  <GoogleLogoIcon className="h-3.5 w-3.5 shrink-0" />
                  <button
                    type="button"
                    onClick={() => {
                      if (!googleToken) {
                        setModal({ type: 'google_sync' });
                      }
                    }}
                    title={
                      googleToken
                        ? 'Akun Google & izin Drive/Sheets aktif'
                        : 'Klik untuk menyambungkan ulang izin Google Drive & Sheets'
                    }
                    className={`max-w-[140px] truncate ${
                      !googleToken ? 'cursor-pointer underline decoration-amber-300/60 underline-offset-2' : 'cursor-default'
                    }`}
                  >
                    {googleUser.email?.split('@')[0]}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSwitchGoogleAccount()}
                    disabled={isSigningIn}
                    title="Ganti akun Google / Gmail"
                    aria-label="Ganti akun Google"
                    className="ml-0.5 rounded p-0.5 opacity-80 hover:bg-white/10 hover:text-white hover:opacity-100 disabled:opacity-40"
                  >
                    <ArrowLeftRight className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleGoogleSignOut()}
                    title="Keluar dari akun Google"
                    aria-label="Keluar dari akun Google"
                    className="rounded p-0.5 opacity-80 hover:bg-white/10 hover:text-white hover:opacity-100"
                  >
                    <LogOut className="h-3 w-3" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleGoogleSignIn()}
                  disabled={isSigningIn}
                  className="hidden h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/18 bg-white/10 px-3 text-[12px] font-semibold text-[#F4EFE4] transition hover:bg-white/16 disabled:opacity-60 sm:inline-flex"
                >
                  <GoogleLogoIcon className="h-3.5 w-3.5 shrink-0" />
                  {isSigningIn ? 'Masuk...' : 'Sign in Google'}
                </button>
              )}
              <MagneticButton
                onClick={() => void handleQuickSyncSheets()}
                disabled={isQuickSyncing || isSigningIn}
                title={
                  linkedSpreadsheet
                    ? googleToken
                      ? `1-klik sinkron langsung dari "${linkedSpreadsheet.title}"`
                      : `Sambung cepat & tarik data dari "${linkedSpreadsheet.title}"`
                    : 'Pilih & hubungkan Google Spreadsheet'
                }
                className={`inline-flex h-9 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border px-3 text-[12px] font-bold disabled:cursor-wait disabled:opacity-70 ${
                  googleUser && googleToken
                    ? 'border-[#34D399]/45 bg-[#0F2C20]/82 text-[#86EFAC] hover:bg-[#143B2B]/90'
                    : 'border-[#E2C27A]/24 bg-white/10 text-[#F4EFE4] hover:bg-white/16'
                }`}
              >
                {isQuickSyncing ? (
                  <RefreshCw className="h-3.5 w-3.5 animate-spin text-[#5EE6A8]" />
                ) : (
                  <FileSpreadsheet className="h-3.5 w-3.5 text-[#5EE6A8]" />
                )}
                <span className="hidden sm:inline">
                  {isQuickSyncing
                    ? 'Menyinkronkan...'
                    : linkedSpreadsheet
                      ? googleToken
                        ? 'Sinkron Sheets'
                        : 'Sinkron Cepat'
                      : 'Sinkron Sheets'}
                </span>
              </MagneticButton>
              <button
                type="button"
                onClick={() => setModal({ type: 'google_sync' })}
                aria-label="Opsi Sinkronisasi Google Sheets"
                title="Kelola file spreadsheet, preview tab, atau kirim data ke Sheets"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#E2C27A]/24 bg-white/10 text-[#F4EFE4] transition hover:bg-white/16"
              >
                <Settings2 className="h-3.5 w-3.5" />
              </button>
              <PWAInstallButton />
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="glass-stage mx-auto w-full max-w-[1440px] flex-1 px-4 py-5 sm:px-6">
          {authNotice && (
            <div className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-amber-300/45 bg-amber-950/90 px-4 py-3 text-[12.5px] leading-relaxed text-amber-100">
              <span>{authNotice}</span>
              <button
                type="button"
                onClick={() => setAuthNotice(null)}
                aria-label="Tutup pemberitahuan"
                className="shrink-0 rounded-md px-2 py-0.5 text-[11.5px] font-semibold text-amber-200 hover:bg-white/10 hover:text-white"
              >
                Tutup
              </button>
            </div>
          )}

          {authReady && !googleUser && (
            <div className="mb-4 flex flex-col items-start justify-between gap-3 rounded-xl border border-[#E2C27A]/35 bg-[#17130C]/90 px-4 py-3 text-[12.5px] text-[#F4EFE4] sm:flex-row sm:items-center">
              <div className="flex items-center gap-2.5">
                <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#F2CF78]" />
                <span>
                  Data masih kosong. Silakan <strong>Sign in Google</strong> lalu{' '}
                  <strong>Sinkron Sheets</strong> untuk menampilkan data transaksi Anda.
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  disabled={isSigningIn}
                  onClick={() => void handleGoogleSignIn()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-[#E0B144] px-3 text-[12px] font-bold text-[#141008] hover:bg-[#ECC157] disabled:opacity-60"
                >
                  <GoogleLogoIcon className="h-3.5 w-3.5 shrink-0" />
                  {isSigningIn ? 'Masuk...' : 'Sign in Google'}
                </button>
              </div>
            </div>
          )}

          {googleUser &&
            cloudNeedsUpload &&
            (state.purchases.length > 0 ||
              state.catatanMasak.length > 0 ||
              state.stockLM.length > 0 ||
              state.stockSilver.length > 0 ||
              state.pengeluaranCash.length > 0 ||
              state.pengeluaranBekasi.length > 0) && (
            <div className="mb-4 flex flex-col items-start justify-between gap-3 rounded-xl border border-[#34D399]/35 bg-[#0F2A1E]/90 px-4 py-3 text-[12.5px] text-[#A7F3D0] sm:flex-row sm:items-center">
              <div className="flex items-center gap-2.5">
                <CloudUpload className="h-4 w-4 shrink-0" />
                <span>
                  {!usePersonalWorkspace && sharedWorkspace
                    ? `Ruang kerja bersama (${sharedWorkspace.ownerEmail}) masih kosong.`
                    : `Akun Firestore (${googleUser.email}) masih kosong.`}{' '}
                  Simpan <strong>{state.purchases.length} transaksi pembelian</strong> dan data lokal ke cloud sekarang?
                </span>
              </div>
              <button
                type="button"
                disabled={cloudBusy}
                onClick={() => void handleUploadLocalToCloud()}
                className="h-8 shrink-0 rounded-lg bg-[#16794B] px-3.5 text-[12px] font-bold text-white hover:bg-[#146A42] disabled:opacity-50"
              >
                {cloudBusy ? 'Menyimpan...' : 'Simpan ke Firestore'}
              </button>
            </div>
          )}

          {activeSheet === 'dashboard' && (
            <DashboardView
              state={state}
              onSelectSheet={setActiveSheet}
              onOpenModal={setModal}
            />
          )}

          {activeSheet !== 'dashboard' && (
            <div className="glass-ledger text-[#1A1610]">
              <Suspense
                fallback={
                  <div className="py-12 text-center text-[13px] font-medium text-[#6B5F49]">
                    Memuat halaman...
                  </div>
                }
              >
                {activeSheet === 'laporan' && <LaporanView state={state} />}

                {activeSheet === 'rekapan' && (
                  <RekapanPembelianView
                    purchases={state.purchases}
                    onOpenModal={setModal}
                    onDeletePurchase={handleDeletePurchase}
                    onImportCSV={handleImportCSV}
                  />
                )}

                {activeSheet === 'asumsi' && (
                  <AsumsiMasakView
                    purchases={state.purchases}
                    config={state.asumsiConfig}
                    onChangeConfig={handleChangeAsumsiConfig}
                    onOpenModal={setModal}
                  />
                )}

                {activeSheet === 'catatan' && (
                  <CatatanMasakView
                    entries={state.catatanMasak}
                    purchases={state.purchases}
                    onOpenModal={setModal}
                    onDeleteEntry={handleDeleteCatatan}
                    onImportCSV={handleImportCatatanCSV}
                  />
                )}

                {activeSheet === 'lm' && (
                  <StockView
                    kind="LM"
                    items={state.stockLM}
                    purchases={state.purchases}
                    onOpenModal={setModal}
                    onDeleteItem={(id) => handleDeleteStock('LM', id)}
                    onImportCSV={(file) => handleImportStockCSV('LM', file)}
                  />
                )}

                {activeSheet === 'silver' && (
                  <StockView
                    kind="SILVER"
                    items={state.stockSilver}
                    purchases={state.purchases}
                    onOpenModal={setModal}
                    onDeleteItem={(id) => handleDeleteStock('SILVER', id)}
                    onImportCSV={(file) => handleImportStockCSV('SILVER', file)}
                  />
                )}

                {activeSheet === 'cash' && (
                  <ExpenseView
                    target="CASH"
                    entries={state.pengeluaranCash}
                    onOpenModal={setModal}
                    onDeleteEntry={(id) => handleDeleteExpense('CASH', id)}
                    onImportCSV={(file) => handleImportExpenseCSV('CASH', file)}
                  />
                )}

                {activeSheet === 'bekasi' && (
                  <ExpenseView
                    target="BEKASI"
                    entries={state.pengeluaranBekasi}
                    onOpenModal={setModal}
                    onDeleteEntry={(id) => handleDeleteExpense('BEKASI', id)}
                    onImportCSV={(file) => handleImportExpenseCSV('BEKASI', file)}
                  />
                )}
              </Suspense>
            </div>
          )}
        </main>
      </div>

      <div className="text-[#1A1610]">
        {modal.type !== 'none' && modal.type !== 'google_sync' && (
          <Suspense fallback={null}>
            <TransactionModals
              modal={modal}
              state={state}
              onClose={() => setModal({ type: 'none' })}
              onSavePurchase={handleSavePurchase}
              onSavePurchasesBatch={handleSavePurchasesBatch}
              onSyncBankAccount={handleSyncBankAccount}
              onSaveCatatan={handleSaveCatatan}
              onSaveStockBuy={handleSaveStockBuy}
              onSellStock={handleSellStock}
              onSaveExpense={handleSaveExpense}
              onSaveExpensesBatch={handleSaveExpensesBatch}
            />
          </Suspense>
        )}

        {modal.type === 'google_sync' && (
          <Suspense fallback={null}>
            <GoogleSyncModal
              open
              onClose={() => setModal({ type: 'none' })}
              user={googleUser}
              accessToken={googleToken}
              isSigningIn={isSigningIn}
              authNotice={authNotice}
              onSignIn={handleGoogleSignIn}
              onSwitchAccount={handleSwitchGoogleAccount}
              onSignOut={handleGoogleSignOut}
              onAuthExpired={handleAuthExpired}
              sharedWorkspace={sharedWorkspace}
              usePersonalWorkspace={usePersonalWorkspace}
              onTogglePersonalWorkspace={setUsePersonalWorkspace}
              linkedSpreadsheet={linkedSpreadsheet}
              onLinkSpreadsheet={setLinkedSpreadsheet}
              state={state}
              onApplyPulledState={handleApplyPulledState}
              onPushComplete={handlePushComplete}
            />
          </Suspense>
        )}

        {confirmResetOpen && (
          <Suspense fallback={null}>
            <ConfirmDialog
              open
              title="Kosongkan Data Lokal?"
              message="Semua data tampilan lokal di perangkat ini akan dikosongkan. Data yang sudah tersimpan di Firestore atau Google Sheets tetap aman dan dapat dimuat ulang dengan Sign in Google / Sinkron Sheets."
              confirmLabel="Ya, Kosongkan"
              onConfirm={handleConfirmReset}
              onCancel={() => setConfirmResetOpen(false)}
            />
          </Suspense>
        )}
      </div>

      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="no-print fixed bottom-5 right-5 z-[80] rounded-xl border border-[#C99B34]/50 bg-[#16120B] px-4 py-2.5 text-[12.5px] font-semibold text-[#FCF6E6] shadow-lg"
        >
          {toast}
        </div>
      )}
      <OfflineIndicator />
    </div>
  );
}
