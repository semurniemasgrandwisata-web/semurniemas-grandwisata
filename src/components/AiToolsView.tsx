import React, { useEffect, useState } from 'react';
import { User } from 'firebase/auth';
import {
  BookmarkCheck,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Globe,
  Loader2,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  AiInsightLogRecord,
  deleteAiInsightLog,
  loadAiInsightLogs,
  saveAiInsightLog,
} from '../services/firestoreLedger';
import { getFirebaseIdToken } from '../services/googleAuth';
import { formatDateID } from '../utils/formatters';
import { MagneticButton } from './MagneticButton';

interface AiToolsViewProps {
  user: User | null;
  authReady: boolean;
  isSigningIn: boolean;
  onSignIn: () => Promise<void>;
  onNotify: (msg: string) => void;
}

interface SearchSource {
  url: string;
  title: string;
}

const ACCEPTED_EXTENSIONS = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx';

const MARKET_PRESETS = [
  'Harga emas Antam hari ini per gram dan harga buyback di Indonesia',
  'Harga perak batangan / spot perak per gram dalam Rupiah hari ini',
  'Kurs USD ke IDR hari ini dan tren harga emas dunia XAU/USD',
  'Berita pasar emas perhiasan dan logam mulia Indonesia terbaru',
];

function safeHref(raw: string): string {
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.toString() : '#';
  } catch {
    return '#';
  }
}

export function AiToolsView({
  user,
  authReady,
  isSigningIn,
  onSignIn,
  onNotify,
}: AiToolsViewProps) {
  const [tab, setTab] = useState<'docs' | 'search'>('docs');

  // Document analyzer state
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [docMode, setDocMode] = useState<'summary' | 'extract' | 'qa'>('summary');
  const [docQuestion, setDocQuestion] = useState('');
  const [docLoading, setDocLoading] = useState(false);
  const [docError, setDocError] = useState<string | null>(null);
  const [docResult, setDocResult] = useState<{
    filename: string;
    mimeType: string;
    prompt: string;
    summary: string;
  } | null>(null);

  // Market search grounding state
  const [searchQuery, setSearchQuery] = useState(MARKET_PRESETS[0]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResult, setSearchResult] = useState<{
    query: string;
    answer: string;
    sources: SearchSource[];
  } | null>(null);

  // Saved logs from Firestore
  const [logs, setLogs] = useState<AiInsightLogRecord[]>([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [savingLog, setSavingLog] = useState(false);

  const uid = user?.uid;

  useEffect(() => {
    let active = true;
    if (!authReady || !uid) {
      setLogs([]);
      return;
    }
    setLogsLoading(true);
    loadAiInsightLogs(uid)
      .then((rows) => {
        if (active) setLogs(rows);
      })
      .catch(() => {
        if (active) setLogs([]);
      })
      .finally(() => {
        if (active) setLogsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [authReady, uid]);

  const handleAnalyzeDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedFile) {
      setDocError('Pilih file PDF, Word (.docx), Excel (.xlsx), atau PowerPoint (.pptx) terlebih dahulu.');
      return;
    }
    if (!user) {
      setDocError('Silakan masuk dengan akun Google terlebih dahulu.');
      return;
    }
    setDocLoading(true);
    setDocError(null);
    setDocResult(null);

    try {
      const idToken = await getFirebaseIdToken();
      if (!idToken) throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');

      const formData = new FormData();
      formData.append('file', selectedFile);
      formData.append('mode', docMode);
      if (docQuestion.trim()) {
        formData.append('question', docQuestion.trim());
      }

      const res = await fetch('/api/ai/analyze-doc', {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
        body: formData,
      });

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(
          'Fitur AI membutuhkan server backend aktif (tidak tersedia di mode statis GitHub Pages / desktop offline).'
        );
      }

      const body = (await res.json()) as {
        error?: string;
        filename?: string;
        mimeType?: string;
        prompt?: string;
        summary?: string;
      };
      if (!res.ok) {
        throw new Error(body.error || 'Gagal menganalisis dokumen.');
      }

      setDocResult({
        filename: body.filename || selectedFile.name,
        mimeType: body.mimeType || selectedFile.type,
        prompt: body.prompt || docQuestion.trim() || docMode,
        summary: body.summary || '',
      });
    } catch (err) {
      setDocError(err instanceof Error ? err.message : 'Gagal menganalisis dokumen.');
    } finally {
      setDocLoading(false);
    }
  };

  const handleMarketSearch = async (e?: React.FormEvent, presetQuery?: string) => {
    if (e) e.preventDefault();
    const q = (presetQuery ?? searchQuery).trim();
    if (presetQuery) setSearchQuery(presetQuery);
    if (q.length < 3) {
      setSearchError('Masukkan minimal 3 karakter untuk pencarian.');
      return;
    }
    if (!user) {
      setSearchError('Silakan masuk dengan akun Google terlebih dahulu.');
      return;
    }
    setSearchLoading(true);
    setSearchError(null);
    setSearchResult(null);

    try {
      const idToken = await getFirebaseIdToken();
      if (!idToken) throw new Error('Sesi login tidak ditemukan. Silakan masuk ulang.');

      const res = await fetch('/api/ai/market-search', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${idToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ query: q }),
      });

      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('application/json')) {
        throw new Error(
          'Fitur AI membutuhkan server backend aktif (tidak tersedia di mode statis GitHub Pages / desktop offline).'
        );
      }

      const body = (await res.json()) as {
        error?: string;
        query?: string;
        answer?: string;
        sources?: SearchSource[];
      };
      if (!res.ok) {
        throw new Error(body.error || 'Gagal mencari informasi terbaru.');
      }

      setSearchResult({
        query: body.query || q,
        answer: body.answer || '',
        sources: Array.isArray(body.sources) ? body.sources : [],
      });
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Gagal mencari informasi terbaru.');
    } finally {
      setSearchLoading(false);
    }
  };

  const handleSaveDocLog = async () => {
    if (!user || !docResult) return;
    setSavingLog(true);
    try {
      const saved = await saveAiInsightLog(user.uid, {
        kind: 'DOC_ANALYSIS',
        title: docResult.filename,
        prompt: docResult.prompt,
        summary: docResult.summary,
        sourceCount: 1,
        fileMimeType: docResult.mimeType,
      });
      setLogs((prev) => [saved, ...prev]);
      onNotify('Ringkasan dokumen disimpan ke Firestore.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan ringkasan.');
    } finally {
      setSavingLog(false);
    }
  };

  const handleSaveSearchLog = async () => {
    if (!user || !searchResult) return;
    setSavingLog(true);
    try {
      const saved = await saveAiInsightLog(user.uid, {
        kind: 'MARKET_SEARCH',
        title: searchResult.query.slice(0, 140),
        prompt: searchResult.query,
        summary: searchResult.answer,
        sourceCount: searchResult.sources.length,
      });
      setLogs((prev) => [saved, ...prev]);
      onNotify('Hasil riset pasar disimpan ke Firestore.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan hasil riset.');
    } finally {
      setSavingLog(false);
    }
  };

  const handleDeleteLog = async (id: string) => {
    if (!user) return;
    try {
      await deleteAiInsightLog(user.uid, id);
      setLogs((prev) => prev.filter((item) => item.id !== id));
      onNotify('Riwayat dihapus dari Firestore.');
    } catch {
      onNotify('Gagal menghapus riwayat.');
    }
  };

  return (
    <div className="space-y-4">
      {/* Auth gate notice when not signed in */}
      {!user && (
        <div className="flex flex-col items-start justify-between gap-4 rounded-2xl border border-[#C99B34]/45 bg-[#FCF6E6] p-5 sm:flex-row sm:items-center">
          <div>
            <p className="text-[14px] font-extrabold text-[#1A1610]">
              Masuk dengan Google untuk menggunakan Analisis Dokumen &amp; Pencarian Pasar
            </p>
            <p className="mt-1 text-[12.5px] text-[#5C513D]">
              Unggahan file PDF, Word, Excel, PowerPoint, dan hasil pencarian Google Search diproses
              aman melalui akun Anda dan ringkasannya dapat disimpan ke Firestore.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void onSignIn()}
            disabled={isSigningIn}
            className="inline-flex h-10 shrink-0 items-center gap-2.5 rounded-lg border border-[#DADCE0] bg-white px-4 text-[13px] font-semibold text-[#1F1F1F] shadow-sm transition hover:bg-[#F8F9FA] disabled:opacity-60"
          >
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            {isSigningIn ? 'Menghubungkan...' : 'Sign in with Google'}
          </button>
        </div>
      )}

      {/* Mode Switcher */}
      <div className="flex flex-wrap gap-2 rounded-2xl border border-[#E6DFD0] bg-white p-2 shadow-sm">
        <button
          type="button"
          onClick={() => setTab('docs')}
          className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-[13px] font-bold transition ${
            tab === 'docs'
              ? 'bg-[#16120B] text-[#F4D078]'
              : 'text-[#5C513D] hover:bg-[#F5F1E8]'
          }`}
        >
          <FileText className="h-4 w-4" />
          Analisis Dokumen (PDF / Office)
        </button>
        <button
          type="button"
          onClick={() => setTab('search')}
          className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-[13px] font-bold transition ${
            tab === 'search'
              ? 'bg-[#16120B] text-[#F4D078]'
              : 'text-[#5C513D] hover:bg-[#F5F1E8]'
          }`}
        >
          <Globe className="h-4 w-4" />
          Harga &amp; Berita Emas (Google Search)
        </button>
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        {/* Main Tool Card */}
        <div className="xl:col-span-2 rounded-2xl border border-[#E6DFD0] bg-white p-5 shadow-sm">
          {tab === 'docs' ? (
            <form onSubmit={handleAnalyzeDoc} className="space-y-4">
              <div>
                <h2 className="text-[16px] font-extrabold text-[#1A1610]">
                  Analisis Dokumen &amp; File
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[#7D7058]">
                  Unggah file PDF, Word (.docx), Excel (.xlsx), atau PowerPoint (.pptx) maksimal 12 MB
                  untuk diringkas, diekstrak datanya, atau dijawab pertanyaannya.
                </p>
              </div>

              <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#D6CCB8] bg-[#FAF7F0] px-4 py-7 text-center transition hover:border-[#B88719] hover:bg-[#FCF6E6]">
                <Upload className="h-6 w-6 text-[#B88719]" />
                <span className="mt-2 text-[13px] font-bold text-[#1A1610]">
                  {selectedFile ? selectedFile.name : 'Pilih atau unggah file dokumen'}
                </span>
                <span className="mt-1 text-[11.5px] text-[#7D7058]">
                  {selectedFile
                    ? `${(selectedFile.size / 1024).toFixed(1)} KB · Klik untuk mengganti`
                    : 'Mendukung .pdf, .doc, .docx, .xls, .xlsx, .ppt, .pptx'}
                </span>
                <input
                  type="file"
                  accept={ACCEPTED_EXTENSIONS}
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    setSelectedFile(f);
                    setDocError(null);
                  }}
                />
              </label>

              <div className="flex flex-wrap gap-2">
                {(
                  [
                    { id: 'summary', label: 'Ringkas Poin Utama' },
                    { id: 'extract', label: 'Ekstrak Data Terstruktur' },
                    { id: 'qa', label: 'Tanya Isi Dokumen' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setDocMode(item.id)}
                    className={`h-8 rounded-lg border px-3 text-[12px] font-semibold transition ${
                      docMode === item.id
                        ? 'border-[#B88719] bg-[#FCF6E6] text-[#7F590C]'
                        : 'border-[#E6DFD0] bg-white text-[#5C513D] hover:bg-[#F8F5EE]'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div>
                <label htmlFor="doc-question" className="mb-1 block text-[11.5px] font-semibold text-[#5C513D]">
                  Pertanyaan atau Fokus Analisis (Opsional)
                </label>
                <textarea
                  id="doc-question"
                  rows={2}
                  value={docQuestion}
                  onChange={(e) => setDocQuestion(e.target.value)}
                  placeholder="Contoh: Berapa total pembelian emas dan rincian bank pada laporan ini?"
                  className="w-full rounded-lg border border-[#DED6C5] bg-[#FDFBF7] px-3 py-2 text-[13px] text-[#1A1610] focus:border-[#B88719] focus:outline-none focus:ring-2 focus:ring-[#B88719]/20"
                />
              </div>

              {docError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-[#B91C1C]">
                  {docError}
                </p>
              )}

              <div className="flex justify-end">
                <MagneticButton
                  type="submit"
                  disabled={docLoading || !user}
                  className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#16120B] px-5 text-[12.5px] font-bold text-[#F4D078] hover:bg-[#2A2215] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {docLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}
                  {docLoading ? 'Menganalisis Dokumen...' : 'Analisis Sekarang'}
                </MagneticButton>
              </div>

              {docResult && (
                <div className="space-y-3 rounded-xl border border-[#E6DFD0] bg-[#FAF7F0] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DFD0] pb-2">
                    <p className="text-[12.5px] font-extrabold text-[#1A1610]">
                      Hasil Analisis · {docResult.filename}
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleSaveDocLog()}
                      disabled={savingLog}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#16794B]/40 bg-[#ECFDF3] px-3 text-[11.5px] font-bold text-[#14532D] hover:bg-[#DCFCE7] disabled:opacity-50"
                    >
                      <BookmarkCheck className="h-3.5 w-3.5" />
                      {savingLog ? 'Menyimpan...' : 'Simpan ke Firestore'}
                    </button>
                  </div>
                  <div className="max-h-[420px] overflow-y-auto whitespace-pre-wrap text-[13px] leading-relaxed text-[#2C2314]">
                    {docResult.summary}
                  </div>
                </div>
              )}
            </form>
          ) : (
            <form onSubmit={(e) => void handleMarketSearch(e)} className="space-y-4">
              <div>
                <h2 className="text-[16px] font-extrabold text-[#1A1610]">
                  Pencarian Harga &amp; Berita Emas Terkini
                </h2>
                <p className="mt-0.5 text-[12.5px] text-[#7D7058]">
                  Ambil data terbaru langsung dari Google Search beserta tautan sumber tepercaya.
                </p>
              </div>

              <div className="flex flex-wrap gap-2">
                {MARKET_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    disabled={searchLoading}
                    onClick={() => void handleMarketSearch(undefined, preset)}
                    className="rounded-lg border border-[#E6DFD0] bg-[#FAF7F0] px-3 py-1.5 text-left text-[11.5px] font-semibold text-[#5C513D] transition hover:border-[#B88719] hover:bg-[#FCF6E6] hover:text-[#1A1610]"
                  >
                    {preset}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8A7C64]" />
                  <input
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari harga emas Antam, perak, kurs USD/IDR, atau berita pasar..."
                    className="h-10 w-full rounded-lg border border-[#DED6C5] bg-[#FDFBF7] pl-9 pr-3 text-[13px] text-[#1A1610] focus:border-[#B88719] focus:outline-none focus:ring-2 focus:ring-[#B88719]/20"
                  />
                </div>
                <MagneticButton
                  type="submit"
                  disabled={searchLoading || !user}
                  className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-[#B88719] px-5 text-[12.5px] font-bold text-white hover:bg-[#9F710F] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {searchLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
                  {searchLoading ? 'Mencari...' : 'Cari Live'}
                </MagneticButton>
              </div>

              {searchError && (
                <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12px] font-medium text-[#B91C1C]">
                  {searchError}
                </p>
              )}

              {searchResult && (
                <div className="space-y-3 rounded-xl border border-[#E6DFD0] bg-[#FAF7F0] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E6DFD0] pb-2">
                    <p className="text-[12.5px] font-extrabold text-[#1A1610]">
                      Hasil Google Search
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleSaveSearchLog()}
                      disabled={savingLog}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#16794B]/40 bg-[#ECFDF3] px-3 text-[11.5px] font-bold text-[#14532D] hover:bg-[#DCFCE7] disabled:opacity-50"
                    >
                      <BookmarkCheck className="h-3.5 w-3.5" />
                      {savingLog ? 'Menyimpan...' : 'Simpan ke Firestore'}
                    </button>
                  </div>

                  <div className="max-h-[400px] overflow-y-auto whitespace-pre-wrap text-[13px] leading-relaxed text-[#2C2314]">
                    {searchResult.answer}
                  </div>

                  {searchResult.sources.length > 0 && (
                    <div className="border-t border-[#E6DFD0] pt-3">
                      <p className="mb-2 text-[11.5px] font-bold text-[#5C513D]">
                        Sumber Web ({searchResult.sources.length})
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {searchResult.sources.map((src) => (
                          <a
                            key={src.url}
                            href={safeHref(src.url)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex max-w-[260px] items-center gap-1.5 truncate rounded-lg border border-[#DED6C5] bg-white px-2.5 py-1.5 text-[11.5px] font-semibold text-[#7F590C] hover:border-[#B88719] hover:bg-[#FCF6E6]"
                          >
                            <ExternalLink className="h-3 w-3 shrink-0" />
                            <span className="truncate">{src.title}</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </form>
          )}
        </div>

        {/* Saved Firestore History Sidebar Card */}
        <div className="rounded-2xl border border-[#E6DFD0] bg-white p-5 shadow-sm">
          <h3 className="text-[14.5px] font-extrabold text-[#1A1610]">
            Riwayat Tersimpan (Cloud)
          </h3>
          <p className="mt-0.5 text-[11.5px] text-[#7D7058]">
            Ringkasan dokumen &amp; riset pasar di Firestore
          </p>

          <div className="mt-4 space-y-2.5">
            {!user && (
              <p className="rounded-lg border border-[#EFE8DA] bg-[#FAF7F0] p-3 text-[12px] text-[#6B5F49]">
                Masuk dengan Google untuk melihat riwayat tersimpan Anda.
              </p>
            )}

            {user && logsLoading && (
              <p className="text-[12px] text-[#7D7058]">Memuat riwayat dari Firestore...</p>
            )}

            {user && !logsLoading && logs.length === 0 && (
              <p className="rounded-lg border border-[#EFE8DA] bg-[#FAF7F0] p-3 text-[12px] text-[#6B5F49]">
                Belum ada ringkasan tersimpan.
              </p>
            )}

            {logs.map((item) => (
              <div
                key={item.id}
                className="rounded-xl border border-[#E6DFD0] bg-[#FAF7F0] p-3"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <span className="inline-block rounded bg-[#2C2314] px-1.5 py-0.5 text-[10px] font-bold text-[#F4D078]">
                      {item.kind === 'DOC_ANALYSIS' ? 'DOKUMEN' : 'SEARCH'}
                    </span>
                    <p className="mt-1 truncate text-[12.5px] font-bold text-[#1A1610]">
                      {item.title}
                    </p>
                    {item.createdAtISO && (
                      <p className="font-num text-[10.5px] text-[#7D7058]">
                        {formatDateID(item.createdAtISO.slice(0, 10))}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteLog(item.id)}
                    aria-label="Hapus riwayat"
                    className="rounded p-1 text-[#9C8F73] hover:bg-red-50 hover:text-[#B91C1C]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
                <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-[11.5px] leading-relaxed text-[#4A4131]">
                  {item.summary}
                </p>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
