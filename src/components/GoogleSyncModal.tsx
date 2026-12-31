import { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  AlertTriangle,
  ArrowLeftRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudDownload,
  CloudUpload,
  FileSpreadsheet,
  LogOut,
  RefreshCw,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import {
  AllowedEmailMember,
  inviteWorkspaceEmail,
  listAllowedEmailMembers,
  removeWorkspaceEmail,
  WorkspaceInviteInfo,
} from '../services/firestoreLedger';
import {
  AuthExpiredError,
  DriveSpreadsheetFile,
  fetchSpreadsheetMetadata,
  listUserSpreadsheets,
  pullLedgerFromSpreadsheet,
  PullSyncResult,
  pushLedgerToSpreadsheet,
  resolveSemurniSheetMapping,
  SpreadsheetMeta,
  SyncTabKey,
} from '../services/googleSheetsSync';
import { LedgerState } from '../types/ledger';
import { formatDateID } from '../utils/formatters';
import { MagneticButton } from './MagneticButton';

interface GoogleSyncModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  accessToken: string | null;
  isSigningIn: boolean;
  authNotice: string | null;
  onSignIn: () => Promise<void>;
  onSwitchAccount?: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onAuthExpired: () => void;
  sharedWorkspace?: WorkspaceInviteInfo | null;
  usePersonalWorkspace?: boolean;
  onTogglePersonalWorkspace?: (usePersonal: boolean) => void;
  linkedSpreadsheet: SpreadsheetMeta | null;
  onLinkSpreadsheet: (meta: SpreadsheetMeta | null) => void;
  state: LedgerState;
  onApplyPulledState: (
    result: PullSyncResult,
    spreadsheetTitle: string,
    selectedKeys?: SyncTabKey[]
  ) => void;
  onPushComplete: (summary: string[], spreadsheetTitle: string) => void;
}

function OfficialGoogleSignInButton({
  onClick,
  disabled,
  label = 'Sign in with Google',
}: {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-11 items-center justify-center gap-3 rounded-lg border border-[#DADCE0] bg-white px-5 text-[14px] font-semibold text-[#1F1F1F] shadow-sm transition hover:bg-[#F8F9FA] hover:shadow disabled:cursor-not-allowed disabled:opacity-60"
    >
      <svg
        version="1.1"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 48 48"
        className="h-5 w-5 shrink-0"
        aria-hidden="true"
      >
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
      <span>{label}</span>
    </button>
  );
}

export function GoogleSyncModal({
  open,
  onClose,
  user,
  accessToken,
  isSigningIn,
  authNotice,
  onSignIn,
  onSwitchAccount,
  onSignOut,
  onAuthExpired,
  sharedWorkspace,
  usePersonalWorkspace = false,
  onTogglePersonalWorkspace,
  linkedSpreadsheet,
  onLinkSpreadsheet,
  state,
  onApplyPulledState,
  onPushComplete,
}: GoogleSyncModalProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [files, setFiles] = useState<DriveSpreadsheetFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [busyAction, setBusyAction] = useState<'select' | 'pull' | 'push' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [pendingConfirm, setPendingConfirm] = useState<'push' | null>(null);
  const [pullPreview, setPullPreview] = useState<PullSyncResult | null>(null);
  const [pullPreviewTitle, setPullPreviewTitle] = useState('');
  const [selectedTabs, setSelectedTabs] = useState<Partial<Record<SyncTabKey, boolean>>>({});
  const [expandedPreviewKey, setExpandedPreviewKey] = useState<SyncTabKey | null>(null);
  const [manualId, setManualId] = useState('');
  const [showSharePanel, setShowSharePanel] = useState(false);
  const [allowedMembers, setAllowedMembers] = useState<AllowedEmailMember[]>([]);
  const [loadingMembers, setLoadingMembers] = useState(false);
  const [inviteEmailInput, setInviteEmailInput] = useState('');
  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteSuccess, setInviteSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (pullPreview) {
          setPullPreview(null);
          setExpandedPreviewKey(null);
        } else if (pendingConfirm) {
          setPendingConfirm(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, pullPreview, pendingConfirm, onClose]);

  const loadFiles = async (term = searchQuery) => {
    if (!accessToken) return;
    setLoadingFiles(true);
    setError(null);
    try {
      const list = await listUserSpreadsheets(accessToken, term);
      setFiles(list);
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        onAuthExpired();
      } else {
        setError(err instanceof Error ? err.message : 'Gagal memuat daftar Google Spreadsheet.');
      }
    } finally {
      setLoadingFiles(false);
    }
  };

  useEffect(() => {
    if (open && accessToken && !linkedSpreadsheet) {
      void loadFiles('');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, accessToken]);

  useEffect(() => {
    setFiles([]);
    setAllowedMembers([]);
    setInviteError(null);
    setInviteSuccess(null);
    setError(null);
    setSuccessMsg(null);
    setPullPreview(null);
    setPendingConfirm(null);
    setExpandedPreviewKey(null);
  }, [user?.uid]);

  const isViewingOwnerWorkspace = Boolean(user && (!sharedWorkspace || usePersonalWorkspace));

  const loadAllowedMembers = async () => {
    if (!user) return;
    setLoadingMembers(true);
    setInviteError(null);
    try {
      const list = await listAllowedEmailMembers(user.uid);
      setAllowedMembers(list);
    } catch (err) {
      setInviteError(
        err instanceof Error ? err.message : 'Gagal memuat daftar email yang diizinkan.'
      );
    } finally {
      setLoadingMembers(false);
    }
  };

  useEffect(() => {
    if (open && showSharePanel && isViewingOwnerWorkspace && user) {
      void loadAllowedMembers();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, showSharePanel, isViewingOwnerWorkspace, user?.uid]);

  const handleAddAllowedEmail = async () => {
    if (!user || inviteBusy) return;
    setInviteBusy(true);
    setInviteError(null);
    setInviteSuccess(null);
    try {
      const created = await inviteWorkspaceEmail(user, inviteEmailInput);
      setAllowedMembers((prev) => {
        const next = prev.filter((m) => m.emailKey !== created.emailKey);
        return [...next, created].sort((a, b) => a.email.localeCompare(b.email));
      });
      setInviteEmailInput('');
      setInviteSuccess(
        `${created.email} diizinkan sinkron data Firestore. Pastikan file Google Sheets juga dibagikan sebagai Editor ke email tersebut.`
      );
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Gagal menambahkan email.');
    } finally {
      setInviteBusy(false);
    }
  };

  const handleRemoveAllowedEmail = async (email: string) => {
    if (!user || inviteBusy) return;
    setInviteBusy(true);
    setInviteError(null);
    setInviteSuccess(null);
    try {
      await removeWorkspaceEmail(user.uid, email);
      setAllowedMembers((prev) => prev.filter((m) => m.email !== email));
      setInviteSuccess(`Akses untuk ${email} dicabut.`);
    } catch (err) {
      setInviteError(err instanceof Error ? err.message : 'Gagal menghapus akses email.');
    } finally {
      setInviteBusy(false);
    }
  };

  if (!open) return null;

  const handleSelectSpreadsheet = async (rawIdOrUrl: string) => {
    if (!accessToken) return;
    const urlMatch = rawIdOrUrl.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
    const id = urlMatch ? urlMatch[1] : rawIdOrUrl.trim();
    if (!id) {
      setError('Masukkan ID atau tautan Google Spreadsheet yang valid.');
      return;
    }
    setBusyAction('select');
    setError(null);
    setSuccessMsg(null);
    try {
      const meta = await fetchSpreadsheetMetadata(accessToken, id);
      onLinkSpreadsheet(meta);
      setManualId('');
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        onAuthExpired();
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Tidak dapat membuka spreadsheet tersebut. Pastikan izin akses aktif.'
        );
      }
    } finally {
      setBusyAction(null);
    }
  };

  const loadPullPreview = async () => {
    if (!accessToken || !linkedSpreadsheet) return;
    setPendingConfirm(null);
    setBusyAction('pull');
    setError(null);
    setSuccessMsg(null);
    try {
      const freshMeta = await fetchSpreadsheetMetadata(
        accessToken,
        linkedSpreadsheet.spreadsheetId
      );
      onLinkSpreadsheet(freshMeta);
      const res = await pullLedgerFromSpreadsheet(
        accessToken,
        freshMeta.spreadsheetId,
        freshMeta.sheetTitles
      );
      const initialSelection: Partial<Record<SyncTabKey, boolean>> = {};
      for (const detail of res.details) {
        initialSelection[detail.key] = true;
      }
      setPullPreview(res);
      setPullPreviewTitle(freshMeta.title);
      setSelectedTabs(initialSelection);
      setExpandedPreviewKey(null);
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        onAuthExpired();
      } else {
        setError(err instanceof Error ? err.message : 'Gagal menarik data dari Google Sheets.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const applySelectedPull = () => {
    if (!pullPreview) return;
    const checkedDetails = pullPreview.details.filter((d) => selectedTabs[d.key]);
    const checkedKeys = checkedDetails.map((d) => d.key);
    if (checkedKeys.length === 0) return;
    onApplyPulledState(pullPreview, pullPreviewTitle, checkedKeys);
    const appliedSummary = checkedDetails.map((d) => `${d.sheetTitle}: ${d.rowCount} baris`);
    setSuccessMsg(
      `Data berhasil diterapkan dari "${pullPreviewTitle}": ${appliedSummary.join(' · ')}`
    );
    setPullPreview(null);
    setExpandedPreviewKey(null);
  };

  const executePush = async () => {
    if (!accessToken || !linkedSpreadsheet) return;
    setPendingConfirm(null);
    setBusyAction('push');
    setError(null);
    setSuccessMsg(null);
    try {
      const freshMeta = await fetchSpreadsheetMetadata(
        accessToken,
        linkedSpreadsheet.spreadsheetId
      );
      onLinkSpreadsheet(freshMeta);
      const summary = await pushLedgerToSpreadsheet(
        accessToken,
        freshMeta.spreadsheetId,
        freshMeta.sheetTitles,
        state
      );
      onPushComplete(summary, freshMeta.title);
      setSuccessMsg(`Data berhasil dikirim ke "${freshMeta.title}": ${summary.join(' · ')}`);
    } catch (err) {
      if (err instanceof AuthExpiredError) {
        onAuthExpired();
      } else {
        setError(err instanceof Error ? err.message : 'Gagal mengirim data ke Google Sheets.');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const mapping = linkedSpreadsheet
    ? resolveSemurniSheetMapping(linkedSpreadsheet.sheetTitles)
    : null;

  return (
    <div
      className="fixed inset-0 z-[75] flex items-center justify-center bg-[#16120B]/72 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Sinkronisasi Google Drive & Google Sheets"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#E6DFD0] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#EFE8DA] bg-[#FAF7F0] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="h-5 w-5 text-[#16794B]" />
            <div>
              <h2 className="text-[16px] font-bold text-[#1A1610]">
                Sinkronisasi Google Drive &amp; Sheets
              </h2>
              <p className="text-[12px] text-[#6B5F49]">
                Hubungkan spreadsheet Semurni Grand Wisata yang sudah ada untuk tarik &amp; kirim data langsung.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="rounded-lg p-1.5 text-[#6B5F49] hover:bg-[#EAE2D1]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="table-scroll overflow-y-auto px-5 py-5">
          {!user || !accessToken ? (
            <div className="rounded-2xl border border-[#E6DFD0] bg-[#FDFBF7] px-6 py-10 text-center">
              <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-[#EEF6F1] text-[#16794B]">
                <FileSpreadsheet className="h-6 w-6" />
              </div>
              <h3 className="text-[16px] font-bold text-[#1A1610]">
                {user && !accessToken
                  ? 'Perbarui Izin Google Drive & Sheets'
                  : 'Hubungkan Akun Google Anda'}
              </h3>
              <p className="mx-auto mt-1.5 max-w-md text-[13px] leading-relaxed text-[#5C513D]">
                {user && !accessToken ? (
                  <>
                    Akun <strong>{user.email}</strong> sudah masuk, tetapi sesi akses ke{' '}
                    <strong>Google Drive</strong> &amp; <strong>Google Sheets</strong> belum aktif
                    atau sudah berakhir. Klik tombol di bawah untuk mengizinkan ulang.
                  </>
                ) : (
                  <>
                    Masuk dengan Google untuk mencari file spreadsheet di{' '}
                    <strong>Google Drive</strong> serta membaca dan memperbarui sheet Semurni Grand
                    Wisata di <strong>Google Sheets</strong>.
                  </>
                )}
              </p>
              {authNotice && (
                <p className="mx-auto mt-3 max-w-md rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
                  {authNotice}
                </p>
              )}
              <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                <OfficialGoogleSignInButton
                  onClick={() => void onSignIn()}
                  disabled={isSigningIn}
                  label={
                    isSigningIn
                      ? 'Menghubungkan...'
                      : user && !accessToken
                        ? 'Izinkan Ulang Akun Ini'
                        : 'Sign in with Google'
                  }
                />
                {user && !accessToken && onSwitchAccount && (
                  <button
                    type="button"
                    disabled={isSigningIn}
                    onClick={() => void onSwitchAccount()}
                    className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-[#DED6C5] bg-white px-4 text-[13px] font-semibold text-[#3C3325] transition hover:bg-[#F5F1E8] disabled:opacity-60"
                  >
                    <ArrowLeftRight className="h-4 w-4" />
                    Masuk Gmail Lain
                  </button>
                )}
              </div>
              <p className="mt-4 text-[11px] text-[#8A7C64]">
                Data lokal Anda tetap aman dan tidak akan berubah sebelum Anda menekan tombol konfirmasi tarik data.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Signed-in account bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E6DFD0] bg-[#FAF7F0] px-4 py-2.5 text-[12.5px]">
                <div className="min-w-0">
                  <p className="truncate font-bold text-[#1A1610]">
                    {user.displayName || user.email}
                  </p>
                  <p className="truncate text-[11px] text-[#6B5F49]">{user.email}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  {onSwitchAccount && (
                    <button
                      type="button"
                      disabled={isSigningIn}
                      onClick={() => void onSwitchAccount()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#DED6C5] bg-white px-3 text-[12px] font-semibold text-[#1A1610] hover:bg-[#EFE8DA] disabled:opacity-60"
                    >
                      <ArrowLeftRight className="h-3.5 w-3.5" />
                      Ganti Akun
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void onSignOut()}
                    className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#DED6C5] bg-white px-3 text-[12px] font-semibold text-[#5C513D] hover:bg-[#EFE8DA]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Keluar
                  </button>
                </div>
              </div>

              {/* Shared workspace indicator */}
              {sharedWorkspace && (
                <div
                  className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-4 py-2.5 text-[12px] ${
                    !usePersonalWorkspace
                      ? 'border-emerald-200 bg-emerald-50 text-[#145337]'
                      : 'border-amber-200 bg-amber-50 text-amber-900'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    <Users className="h-4 w-4 shrink-0" />
                    <span className="truncate">
                      {!usePersonalWorkspace ? (
                        <>
                          Terhubung ke data bersama:{' '}
                          <strong>{sharedWorkspace.ownerEmail}</strong>
                        </>
                      ) : (
                        <>
                          Mode data pribadi (akses bersama dari{' '}
                          <strong>{sharedWorkspace.ownerEmail}</strong> tersedia)
                        </>
                      )}
                    </span>
                  </div>
                  {onTogglePersonalWorkspace && (
                    <button
                      type="button"
                      onClick={() => onTogglePersonalWorkspace(!usePersonalWorkspace)}
                      className="shrink-0 rounded-lg border border-current/25 bg-white/80 px-2.5 py-1 text-[11.5px] font-bold hover:bg-white"
                    >
                      {!usePersonalWorkspace ? 'Pakai Data Pribadi' : 'Pakai Data Bersama'}
                    </button>
                  )}
                </div>
              )}

              {/* Owner-only Firestore email allowlist panel */}
              {isViewingOwnerWorkspace && (
                <div className="rounded-xl border border-[#E6DFD0] bg-[#FDFBF7]">
                  <button
                    type="button"
                    onClick={() => setShowSharePanel((prev) => !prev)}
                    className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-[12.5px] font-bold text-[#1A1610] hover:bg-[#FAF7F0]"
                  >
                    <span className="flex items-center gap-2">
                      <Users className="h-4 w-4 text-[#9F710F]" />
                      Akses Email / Gmail Lain (Sinkron Firestore)
                      {allowedMembers.length > 0 && (
                        <span className="rounded bg-[#EEF6F1] px-1.5 py-0.5 text-[10.5px] font-bold text-[#16794B]">
                          {allowedMembers.length} email
                        </span>
                      )}
                    </span>
                    {showSharePanel ? (
                      <ChevronUp className="h-4 w-4 text-[#6B5F49]" />
                    ) : (
                      <ChevronDown className="h-4 w-4 text-[#6B5F49]" />
                    )}
                  </button>

                  {showSharePanel && (
                    <div className="space-y-3 border-t border-[#EFE8DA] px-4 py-3 text-[12px]">
                      <p className="text-[11.5px] leading-relaxed text-[#5C513D]">
                        Tambahkan email Gmail lain agar dapat login dan menyinkronkan data{' '}
                        <strong>Firestore</strong> yang sama. Untuk sinkron{' '}
                        <strong>Google Sheets</strong>, bagikan juga file spreadsheet sebagai{' '}
                        <strong>Editor</strong> ke email tersebut.
                      </p>

                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          void handleAddAllowedEmail();
                        }}
                        className="flex flex-col gap-2 sm:flex-row"
                      >
                        <input
                          type="email"
                          value={inviteEmailInput}
                          onChange={(e) => setInviteEmailInput(e.target.value)}
                          placeholder="contoh: staf.semurni@gmail.com"
                          className="h-9 flex-1 rounded-lg border border-[#DED6C5] bg-white px-3 text-[12px] text-[#1A1610] focus:border-[#B88719] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={inviteBusy || !inviteEmailInput.trim()}
                          className="inline-flex h-9 shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#16794B] px-3.5 text-[12px] font-bold text-white hover:bg-[#146A42] disabled:opacity-50"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                          {inviteBusy ? 'Menyimpan...' : 'Tambah'}
                        </button>
                      </form>

                      {inviteError && (
                        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[11.5px] text-[#B91C1C]">
                          {inviteError}
                        </p>
                      )}
                      {inviteSuccess && (
                        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11.5px] text-[#16794B]">
                          {inviteSuccess}
                        </p>
                      )}

                      {loadingMembers ? (
                        <p className="py-2 text-[11.5px] text-[#7D7058]">Memuat daftar email...</p>
                      ) : allowedMembers.length === 0 ? (
                        <p className="py-1 text-[11.5px] text-[#7D7058]">
                          Belum ada email tambahan yang diizinkan.
                        </p>
                      ) : (
                        <ul className="space-y-1.5">
                          {allowedMembers.map((member) => (
                            <li
                              key={member.emailKey}
                              className="flex items-center justify-between gap-2 rounded-lg bg-white px-3 py-2 ring-1 ring-[#EAE2D1]"
                            >
                              <span className="min-w-0 truncate font-medium text-[#1A1610]">
                                {member.email}
                              </span>
                              <button
                                type="button"
                                disabled={inviteBusy}
                                onClick={() => void handleRemoveAllowedEmail(member.email)}
                                aria-label={`Hapus akses ${member.email}`}
                                className="inline-flex shrink-0 items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-[#B91C1C] hover:bg-red-100 disabled:opacity-50"
                              >
                                <Trash2 className="h-3 w-3" />
                                Hapus
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              )}

              {error && (
                <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-[12.5px] text-[#B91C1C]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="flex-1">{error}</span>
                </div>
              )}

              {successMsg && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-[12.5px] text-[#16794B]">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="flex-1">{successMsg}</span>
                </div>
              )}

              {pullPreview ? (
                <div className="space-y-3.5 rounded-xl border-2 border-[#C99B34] bg-[#FCF8EE] p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-[#9F710F]">
                        Pratinjau Sinkronisasi Detail (Belum Menimpa Data)
                      </p>
                      <h4 className="mt-0.5 text-[14.5px] font-bold text-[#1A1610]">
                        {pullPreviewTitle}
                      </h4>
                      <p className="text-[11.5px] text-[#5C513D]">
                        Centang tab yang ingin diterapkan dari Google Sheets ke aplikasi &amp; Firestore.
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const allOn: Partial<Record<SyncTabKey, boolean>> = {};
                          for (const d of pullPreview.details) allOn[d.key] = true;
                          setSelectedTabs(allOn);
                        }}
                        className="rounded-md border border-[#DED6C5] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#3C3325] hover:bg-[#F5F1E8]"
                      >
                        Pilih Semua
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPullPreview(null);
                          setExpandedPreviewKey(null);
                        }}
                        className="rounded-md border border-[#DED6C5] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#6B5F49] hover:bg-[#EFE8DA]"
                      >
                        Batal
                      </button>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {pullPreview.details.map((detail) => {
                      const isChecked = Boolean(selectedTabs[detail.key]);
                      const isExpanded = expandedPreviewKey === detail.key;
                      return (
                        <div
                          key={detail.key}
                          className={`overflow-hidden rounded-xl border bg-white transition ${
                            isChecked ? 'border-[#16794B]/45 shadow-sm' : 'border-[#E6DFD0] opacity-75'
                          }`}
                        >
                          <div className="flex items-start gap-3 px-3.5 py-3">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) =>
                                setSelectedTabs((prev) => ({
                                  ...prev,
                                  [detail.key]: e.target.checked,
                                }))
                              }
                              aria-label={`Pilih ${detail.label}`}
                              className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-[#16794B]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-[13px] font-bold text-[#1A1610]">
                                    {detail.label}{' '}
                                    <span className="font-normal text-[#7D7058]">
                                      · &ldquo;{detail.sheetTitle}&rdquo;
                                    </span>
                                  </p>
                                </div>
                                <div className="font-num flex flex-wrap items-center gap-1.5 text-[11px]">
                                  <span className="rounded bg-[#EEF6F1] px-2 py-0.5 font-bold text-[#16794B]">
                                    {detail.rowCount} baris valid
                                  </span>
                                  {detail.skippedCount > 0 && (
                                    <span className="rounded bg-amber-50 px-2 py-0.5 font-bold text-amber-800 ring-1 ring-amber-200">
                                      {detail.skippedCount} dilewati
                                    </span>
                                  )}
                                </div>
                              </div>

                              <div className="font-num mt-1.5 flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-[12px]">
                                <span className="font-bold text-[#1A1610]">
                                  {detail.headlineMetric}
                                </span>
                                <span className="text-[#6B5F49]">{detail.secondaryMetric}</span>
                              </div>

                              <p className="mt-1 text-[11px] leading-snug text-[#7D7058]">
                                Header baris {detail.headerRowNumber} · Kolom:{' '}
                                {detail.detectedColumns.length > 0
                                  ? detail.detectedColumns.join(', ')
                                  : 'Default posisi'}
                              </p>

                              {detail.sampleRows.length > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedPreviewKey((prev) =>
                                      prev === detail.key ? null : detail.key
                                    )
                                  }
                                  className="mt-2 inline-flex items-center gap-1 text-[11px] font-bold text-[#9F710F] hover:text-[#7C570A]"
                                >
                                  {isExpanded ? (
                                    <>
                                      <ChevronUp className="h-3.5 w-3.5" />
                                      Sembunyikan Contoh
                                    </>
                                  ) : (
                                    <>
                                      <ChevronDown className="h-3.5 w-3.5" />
                                      Lihat Contoh ({detail.sampleRows.length} baris pertama)
                                    </>
                                  )}
                                </button>
                              )}
                            </div>
                          </div>

                          {isExpanded && detail.sampleRows.length > 0 && (
                            <div className="table-scroll overflow-x-auto border-t border-[#EFE8DA] bg-[#FAF7F0] px-3.5 py-2.5">
                              <table className="w-full min-w-[440px] text-left text-[11px]">
                                <tbody>
                                  {detail.sampleRows.map((row, idx) => (
                                    <tr
                                      key={idx}
                                      className="border-b border-[#EAE2D1] last:border-b-0"
                                    >
                                      <td className="font-num whitespace-nowrap py-1.5 pr-3 text-[#6B5F49]">
                                        {row.col1}
                                      </td>
                                      <td className="max-w-[160px] truncate py-1.5 pr-3 font-semibold text-[#1A1610]">
                                        {row.col2}
                                      </td>
                                      <td className="max-w-[200px] truncate py-1.5 pr-3 text-[#4B4131]">
                                        {row.col3}
                                      </td>
                                      <td className="font-num whitespace-nowrap py-1.5 text-right font-bold text-[#16794B]">
                                        {row.col4}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {(() => {
                    const checkedCount = pullPreview.details.filter(
                      (d) => selectedTabs[d.key]
                    ).length;
                    return (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E6DFD0] pt-3">
                        <span className="text-[11.5px] font-medium text-[#5C513D]">
                          {checkedCount} dari {pullPreview.details.length} tab dipilih
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setPullPreview(null);
                              setExpandedPreviewKey(null);
                            }}
                            className="h-9 rounded-lg border border-[#DED6C5] bg-white px-4 text-[12.5px] font-semibold text-[#3C3325]"
                          >
                            Batal
                          </button>
                          <MagneticButton
                            onClick={applySelectedPull}
                            disabled={checkedCount === 0}
                            className="h-9 rounded-lg bg-[#16794B] px-4 text-[12.5px] font-bold text-white hover:bg-[#146A42] disabled:opacity-50"
                          >
                            Terapkan Tab Terpilih ({checkedCount}) &amp; Simpan
                          </MagneticButton>
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ) : pendingConfirm === 'push' ? (
                <div className="space-y-3 rounded-xl border-2 border-[#C99B34] bg-[#FCF8EE] p-4">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-[#9F710F]" />
                    <div>
                      <h4 className="text-[14px] font-bold text-[#1A1610]">
                        {`Kirim Input Baru ke "${linkedSpreadsheet?.title}"?`}
                      </h4>
                      <p className="mt-1 text-[12.5px] leading-relaxed text-[#4B4131]">
                        {`Angka, format, dan rumus yang sudah ada di Google Sheets tidak akan diubah atau dihapus. Baris baru akan mengikuti urutan kolom, format, dropdown, dan rumus dari baris di atasnya.`}
                      </p>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingConfirm(null)}
                      className="h-9 rounded-lg border border-[#DED6C5] bg-white px-4 text-[12.5px] font-semibold text-[#3C3325]"
                    >
                      Batal
                    </button>
                    <MagneticButton
                      onClick={() => void executePush()}
                      className="h-9 rounded-lg bg-[#B88719] px-4 text-[12.5px] font-bold text-white hover:bg-[#9F710F]"
                    >
                      Ya, Kirim ke Sheets
                    </MagneticButton>
                  </div>
                </div>
              ) : linkedSpreadsheet ? (
                <div className="space-y-4">
                  <div className="rounded-xl border border-[#DED6C5] bg-[#FDFBF7] p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-[#7D7058]">
                          Spreadsheet Terhubung
                        </p>
                        <p className="mt-0.5 text-[15px] font-bold text-[#1A1610]">
                          {linkedSpreadsheet.title}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          onLinkSpreadsheet(null);
                          setPullPreview(null);
                          setSuccessMsg(null);
                          void loadFiles('');
                        }}
                        className="rounded-lg border border-[#DED6C5] bg-white px-2.5 py-1 text-[11.5px] font-semibold text-[#5C513D] hover:bg-[#EFE8DA]"
                      >
                        Ganti File
                      </button>
                    </div>

                    {mapping && (
                      <div className="mt-3 grid grid-cols-1 gap-1.5 border-t border-[#EAE2D1] pt-3 text-[12px] sm:grid-cols-2">
                        {(
                          [
                            ['1. Rekapan Pembelian', mapping.rekapan],
                            ['2. Asumsi Masak (Otomatis)', mapping.asumsi],
                            ['3. Catatan Masak', mapping.catatan],
                            ['4. Stock LM', mapping.stockLM],
                            ['5. Stock Silver King', mapping.stockSilver],
                            ['6. Pengeluaran Cash', mapping.cash],
                            ['7. Pengeluaran Bekasi', mapping.bekasi],
                          ] as const
                        ).map(([label, matched]) => (
                          <div
                            key={label}
                            className="flex items-center justify-between gap-2 rounded-lg bg-white px-2.5 py-1.5 ring-1 ring-[#EAE2D1]"
                          >
                            <span className="text-[#5C513D]">{label}</span>
                            <span
                              className={`truncate text-[11px] font-bold ${
                                matched ? 'text-[#16794B]' : 'text-[#A0947D]'
                              }`}
                            >
                              {matched || 'Tidak ditemukan'}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <MagneticButton
                      onClick={() => void loadPullPreview()}
                      disabled={busyAction !== null}
                      className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#16794B] px-4 text-[13px] font-bold text-white hover:bg-[#146A42] disabled:opacity-60"
                    >
                      <CloudDownload className="h-4 w-4" />
                      {busyAction === 'pull' ? 'Membaca detail...' : 'Tarik Data dari Sheets'}
                    </MagneticButton>
                    <MagneticButton
                      onClick={() => setPendingConfirm('push')}
                      disabled={busyAction !== null}
                      className="flex h-11 items-center justify-center gap-2 rounded-xl bg-[#B88719] px-4 text-[13px] font-bold text-white hover:bg-[#9F710F] disabled:opacity-60"
                    >
                      <CloudUpload className="h-4 w-4" />
                      {busyAction === 'push' ? 'Mengirim data...' : 'Kirim Data ke Sheets'}
                    </MagneticButton>
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Search spreadsheets in Google Drive */}
                  <div>
                    <label
                      htmlFor="drive-search"
                      className="mb-1 block text-[12px] font-bold text-[#1A1610]"
                    >
                      Pilih Spreadsheet dari Google Drive
                    </label>
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void loadFiles(searchQuery);
                      }}
                      className="flex gap-2"
                    >
                      <div className="relative flex-1">
                        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A8C72]" />
                        <input
                          id="drive-search"
                          type="text"
                          value={searchQuery}
                          onChange={(e) => setSearchQuery(e.target.value)}
                          placeholder="Cari nama file (misal: SEMURNI)..."
                          className="h-9 w-full rounded-lg border border-[#DED6C5] bg-[#FDFBF7] pl-9 pr-3 text-[12.5px] focus:border-[#B88719] focus:outline-none"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={loadingFiles}
                        className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#16120B] px-3.5 text-[12px] font-bold text-[#F4D078] hover:bg-[#2A2215]"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${loadingFiles ? 'animate-spin' : ''}`} />
                        Cari
                      </button>
                    </form>
                  </div>

                  <div className="table-scroll max-h-[240px] space-y-1.5 overflow-y-auto rounded-xl border border-[#E6DFD0] bg-[#FDFBF7] p-2">
                    {loadingFiles ? (
                      <div className="space-y-2 p-2">
                        {[1, 2, 3].map((k) => (
                          <div
                            key={k}
                            className="h-12 animate-pulse rounded-lg bg-[#EDE6D6]"
                          />
                        ))}
                      </div>
                    ) : files.length === 0 ? (
                      <p className="px-3 py-8 text-center text-[12.5px] text-[#7D7058]">
                        Tidak ditemukan Google Spreadsheet yang cocok di Drive Anda.
                      </p>
                    ) : (
                      files.map((file) => (
                        <button
                          key={file.id}
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => void handleSelectSpreadsheet(file.id)}
                          className="flex w-full items-center justify-between gap-3 rounded-lg bg-white px-3.5 py-2.5 text-left ring-1 ring-[#EAE2D1] transition hover:bg-[#FCF6E6] hover:ring-[#C99B34]"
                        >
                          <div className="flex min-w-0 items-center gap-2.5">
                            <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#16794B]" />
                            <span className="truncate text-[13px] font-semibold text-[#1A1610]">
                              {file.name}
                            </span>
                          </div>
                          {file.modifiedTime && (
                            <span className="font-num shrink-0 text-[11px] text-[#7D7058]">
                              {formatDateID(file.modifiedTime.slice(0, 10))}
                            </span>
                          )}
                        </button>
                      ))
                    )}
                  </div>

                  {/* Paste URL / ID fallback */}
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void handleSelectSpreadsheet(manualId);
                    }}
                    className="border-t border-[#EFE8DA] pt-3"
                  >
                    <label
                      htmlFor="sheet-url-input"
                      className="mb-1 block text-[11.5px] font-semibold text-[#5C513D]"
                    >
                      Atau tempel tautan / ID Google Spreadsheet
                    </label>
                    <div className="flex gap-2">
                      <input
                        id="sheet-url-input"
                        type="text"
                        value={manualId}
                        onChange={(e) => setManualId(e.target.value)}
                        placeholder="https://docs.google.com/spreadsheets/d/..."
                        className="h-9 flex-1 rounded-lg border border-[#DED6C5] bg-[#FDFBF7] px-3 text-[12px] focus:border-[#B88719] focus:outline-none"
                      />
                      <button
                        type="submit"
                        disabled={busyAction !== null || !manualId.trim()}
                        className="h-9 rounded-lg border border-[#DED6C5] bg-[#F5F1E8] px-3.5 text-[12px] font-bold text-[#1A1610] hover:bg-[#EAE2D1] disabled:opacity-50"
                      >
                        Hubungkan
                      </button>
                    </div>
                  </form>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
