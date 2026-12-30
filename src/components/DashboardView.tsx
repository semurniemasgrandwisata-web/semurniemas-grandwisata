import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Calculator,
  CalendarRange,
  Coins,
  Flame,
  Plus,
  Receipt,
  ReceiptText,
  Scale,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { LedgerState, ModalRequest, SheetId } from '../types/ledger';
import {
  computeBekasiSummary,
  computeCashBalanceSummary,
  computeDashboardMetrics,
  sliceLedgerStateByPeriod,
} from '../utils/calculations';
import {
  formatCompactRupiah,
  formatDateID,
  formatGram,
  formatPercent,
  formatRupiah,
  formatShortDateID,
  getTodayISO,
} from '../utils/formatters';
import { LiquidPill } from './LiquidPill';
import { MagneticButton } from './MagneticButton';
import { ScrollReveal } from './ScrollReveal';

interface DashboardViewProps {
  state: LedgerState;
  onSelectSheet: (sheet: SheetId) => void;
  onOpenModal: (req: ModalRequest) => void;
}

const PIE_COLORS = ['#E5B84B', '#7BA4CF', '#34D399', '#A78BFA'];

type PeriodPreset = 'ALL' | 'TODAY' | 'WEEK' | 'MONTH';
type ChartMetric = 'nominal' | 'berat' | 'transaksi';
type InsightTab = 'bank' | 'kadar';

const PERIOD_OPTIONS: ReadonlyArray<{ value: PeriodPreset; label: string }> = [
  { value: 'ALL', label: 'Semua' },
  { value: 'TODAY', label: 'Hari Ini' },
  { value: 'WEEK', label: '7 Hari' },
  { value: 'MONTH', label: 'Bulan Ini' },
];

const CHART_METRIC_OPTIONS: ReadonlyArray<{ value: ChartMetric; label: string }> = [
  { value: 'nominal', label: 'Nominal Rp' },
  { value: 'berat', label: 'Berat (g)' },
  { value: 'transaksi', label: 'Transaksi' },
];

const INSIGHT_TAB_OPTIONS: ReadonlyArray<{ value: InsightTab; label: string }> = [
  { value: 'bank', label: 'Per Bank' },
  { value: 'kadar', label: 'Distribusi Kadar' },
];

function getPresetRange(preset: PeriodPreset): { start: string; end: string } {
  const today = getTodayISO();
  if (preset === 'TODAY') return { start: today, end: today };
  if (preset === 'WEEK') {
    const d = new Date(`${today}T00:00:00`);
    d.setDate(d.getDate() - 6);
    const start = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    return { start, end: today };
  }
  if (preset === 'MONTH') {
    const [y, m] = today.split('-');
    const lastDay = new Date(Number(y), Number(m), 0).getDate();
    return { start: `${y}-${m}-01`, end: `${y}-${m}-${String(lastDay).padStart(2, '0')}` };
  }
  return { start: '', end: '' };
}

export function DashboardView({
  state,
  onSelectSheet,
  onOpenModal,
}: DashboardViewProps) {
  const [preset, setPreset] = useState<PeriodPreset>('ALL');
  const [chartMetric, setChartMetric] = useState<ChartMetric>('nominal');
  const [insightTab, setInsightTab] = useState<InsightTab>('bank');

  const activeRange = useMemo(() => getPresetRange(preset), [preset]);

  const scopedState = useMemo(
    () => sliceLedgerStateByPeriod(state, activeRange.start, activeRange.end),
    [state, activeRange]
  );

  const m = useMemo(() => computeDashboardMetrics(scopedState), [scopedState]);
  const cashBalanceAll = useMemo(
    () => computeCashBalanceSummary(state.pengeluaranCash),
    [state.pengeluaranCash]
  );
  const scopedCashSummary = useMemo(
    () => computeCashBalanceSummary(scopedState.pengeluaranCash),
    [scopedState.pengeluaranCash]
  );
  const bekasiSum = useMemo(
    () => computeBekasiSummary(scopedState.pengeluaranBekasi),
    [scopedState.pengeluaranBekasi]
  );
  const cashUsedPercent =
    cashBalanceAll.totalTambahSaldo > 0
      ? Math.min(100, Math.max(0, (cashBalanceAll.totalPengeluaran / cashBalanceAll.totalTambahSaldo) * 100))
      : 0;

  const recentPurchases = useMemo(
    () =>
      [...scopedState.purchases]
        .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.no - a.no)
        .slice(0, 6),
    [scopedState.purchases]
  );

  const totalPay = m.totalCashBeli + m.totalTransferAdminBeli;
  const cashShare = totalPay > 0 ? (m.totalCashBeli / totalPay) * 100 : 0;
  const tfShare = totalPay > 0 ? 100 - cashShare : 0;

  const { lmPurchases, lmPurchaseNominal, lmPurchaseGram } = useMemo(() => {
    const filtered = scopedState.purchases.filter((p) =>
      String(p.kategori || '').toUpperCase().includes('LOGAM MULIA')
    );
    return {
      lmPurchases: filtered,
      lmPurchaseNominal: filtered.reduce((s, p) => s + p.nominal, 0),
      lmPurchaseGram: filtered.reduce((s, p) => s + p.beratBersih, 0),
    };
  }, [scopedState.purchases]);

  const chartDaily = useMemo(
    () =>
      m.dailyTrend.map((d) => ({
        label: formatShortDateID(d.tanggal),
        nominal: d.nominal,
        berat: Number(d.beratBersih.toFixed(3)),
        transaksi: d.transaksi,
      })),
    [m.dailyTrend]
  );

  const maxBankNominal = useMemo(
    () => Math.max(1, ...m.bankBreakdown.map((b) => b.nominal)),
    [m.bankBreakdown]
  );
  const maxKadarNominal = useMemo(
    () => Math.max(1, ...m.kadarBreakdown.map((k) => k.nominal)),
    [m.kadarBreakdown]
  );

  return (
    <div className="space-y-5">
      {/* V35 Liquid Glass Command Bar */}
      <div className="glass-bar flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-[12px] font-bold text-[#EDE4CE]">
            <CalendarRange className="h-4 w-4 text-[#E5B84B]" />
            Periode
          </span>
          <LiquidPill<PeriodPreset>
            options={PERIOD_OPTIONS}
            value={preset}
            onChange={setPreset}
            ariaLabel="Filter periode Dashboard"
            variant="obsidian"
            size="sm"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <MagneticButton
            onClick={() => onOpenModal({ type: 'add_rekapan' })}
            className="inline-flex h-8 items-center gap-1 rounded-full bg-gradient-to-b from-[#E0B144] to-[#B07E14] px-3.5 text-[12px] font-bold text-[#141008] shadow-[0_6px_18px_-4px_rgba(224,177,68,0.45),inset_0_1px_0_rgba(255,248,220,0.55)] hover:from-[#ECC157] hover:to-[#BF8918]"
          >
            <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
            Pembelian
          </MagneticButton>
          <button
            type="button"
            onClick={() => onSelectSheet('laporan')}
            className="inline-flex h-8 items-center gap-1 rounded-full border border-[#E6C678]/32 bg-white/6 px-3.5 text-[12px] font-bold text-[#F5D37F] backdrop-blur-md transition hover:border-[#F2CF78]/50 hover:bg-white/12"
          >
            Laporan Laba Rugi
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Row 1: V35 Asymmetric Hero Bento (6 cols Obsidian Glass + 6 cols 2x2 Glass Matrix) */}
      <ScrollReveal>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* Flagship Glass Hero Tile */}
          <div className="glass-hero relative flex flex-col justify-between overflow-hidden rounded-2xl p-6 text-[#FCF6E6] xl:col-span-6">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 -right-24 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(244,208,120,0.28),transparent_68%)]"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -bottom-24 -left-16 h-56 w-56 rounded-full bg-[radial-gradient(circle,rgba(98,142,196,0.20),transparent_70%)]"
            />
            <div className="relative flex items-start justify-between gap-3">
              <div>
                <p className="text-[11.5px] font-semibold uppercase tracking-[0.1em] text-[#E6C678]">
                  Total Pembelian Emas
                </p>
                <p className="font-num mt-2 text-[34px] font-semibold leading-none tracking-tight text-[#FCF8EE] sm:text-[38px]">
                  {formatRupiah(m.totalNominalBeli)}
                </p>
              </div>
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-[#E5B84B]/25 to-white/5 ring-1 ring-[#F4D078]/38 shadow-[inset_0_1px_0_rgba(255,244,210,0.28)]">
                <ReceiptText className="h-5 w-5 text-[#F4D078]" />
              </span>
            </div>

            <div className="relative mt-5 grid grid-cols-3 gap-3 border-y border-white/12 py-3.5 text-[12px]">
              <div>
                <p className="text-[11px] text-[#BEB5A2]">Transaksi</p>
                <p className="font-num mt-0.5 text-[15px] font-semibold text-[#F4D078]">
                  {m.totalTransaksiEmas}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#BEB5A2]">Rata-rata / g</p>
                <p className="font-num mt-0.5 text-[15px] font-semibold text-[#FCF8EE]">
                  {formatCompactRupiah(m.rataHargaPerGramBersih)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#BEB5A2]">Logam Mulia</p>
                <p className="font-num mt-0.5 text-[15px] font-semibold text-[#6EE7B7]">
                  {formatCompactRupiah(lmPurchaseNominal)}
                </p>
              </div>
            </div>

            {/* Integrated payment split bar */}
            <div className="relative mt-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                <span className="text-[#EAE2D0]">
                  Transfer + Admin{' '}
                  <strong className="font-num text-white">
                    {formatCompactRupiah(m.totalTransferAdminBeli)}
                  </strong>{' '}
                  <span className="font-num text-[#BEB5A2]">({formatPercent(tfShare, 1)})</span>
                </span>
                <span className="text-[#EAE2D0]">
                  Cash{' '}
                  <strong className="font-num text-[#F4D078]">
                    {formatCompactRupiah(m.totalCashBeli)}
                  </strong>{' '}
                  <span className="font-num text-[#BEB5A2]">
                    · Admin {formatRupiah(m.totalBiayaAdminBank)}
                  </span>
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/12 shadow-[inset_0_1px_2px_rgba(0,0,0,0.45)]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#CF9A22] via-[#F2CF78] to-[#FCE6A6] transition-all duration-500"
                  style={{ width: `${Math.min(100, Math.max(0, tfShare))}%` }}
                />
              </div>
            </div>

            <div className="relative mt-5 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onSelectSheet('rekapan')}
                className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#F4D078] transition hover:text-white"
              >
                Buka 1. Rekapan Pembelian <ArrowRight className="h-3.5 w-3.5" />
              </button>
              <span className="font-num text-[11px] text-[#C8BFAC]">
                LM {formatGram(lmPurchaseGram, 2)} ({lmPurchases.length} item)
              </span>
            </div>
          </div>

          {/* Right 2x2 Frosted Glass Matrix */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:col-span-6">
            {/* Berat Bersih Emas */}
            <div className="glass-card flex flex-col justify-between rounded-2xl p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#D6CEBC]">
                    Berat Bersih Emas
                  </span>
                  <Scale className="h-4 w-4 shrink-0 text-[#E5B84B]" />
                </div>
                <p className="font-num mt-2 text-[25px] font-semibold leading-tight tracking-tight text-[#FCF8EE]">
                  {formatGram(m.totalBeratBersih)}
                </p>
                <div className="mt-2.5 space-y-1 text-[11px] leading-snug">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#BEB5A2]">
                      Kotor Perhiasan ({m.weightBreakdown.perhiasanCount})
                    </span>
                    <span className="font-num font-medium text-[#F4EFE4]">
                      {formatGram(m.weightBreakdown.perhiasanKotor)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#BEB5A2]">Pot. Batu</span>
                    <span className="font-num font-medium text-[#FCA5A5]">
                      −{formatGram(m.weightBreakdown.perhiasanPotBatu)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#BEB5A2]">Bersih Perhiasan</span>
                    <span className="font-num font-semibold text-[#FCF8EE]">
                      {formatGram(m.weightBreakdown.perhiasanBersih)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#BEB5A2]">
                      Tembakan ({m.weightBreakdown.tembakanCount})
                    </span>
                    <span className="font-num font-medium text-[#F4D078]">
                      +{formatGram(m.weightBreakdown.tembakanBersih)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-1">
                    <span className="font-medium text-[#EAE2D0]">Total Bersih + Temb.</span>
                    <span className="font-num font-semibold text-[#F4D078]">
                      {formatGram(m.weightBreakdown.totalBersihNonLM)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#BEB5A2]">
                      Logam Mulia ({m.weightBreakdown.lmCount})
                    </span>
                    <span className="font-num font-semibold text-[#6EE7B7]">
                      {formatGram(m.weightBreakdown.lmBersih)}
                    </span>
                  </div>
                </div>
              </div>
              <p className="mt-3 border-t border-white/10 pt-2 text-[11px] text-[#B8AF9C]">
                Est. 24K:{' '}
                <span className="font-num font-semibold text-[#F2CF78]">
                  {formatGram(m.asumsi.totalEstimasiGram24k)}
                </span>
                {m.asumsiTembakan.jumlahItem > 0 && (
                  <span className="font-num text-[#BEB5A2]">
                    {' '}
                    · Tanpa Temb. {formatGram(m.asumsiTanpaTembakan.totalEstimasiGram24k)}
                  </span>
                )}
              </p>
            </div>

            {/* Proyeksi Asumsi Masak */}
            <div className="glass-card flex flex-col justify-between rounded-2xl p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#D6CEBC]">
                    Proyeksi Asumsi Masak
                  </span>
                  <Calculator className="h-4 w-4 shrink-0 text-[#E5B84B]" />
                </div>
                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-2">
                  <p
                    className={`font-num text-[24px] font-semibold leading-tight tracking-tight ${
                      m.asumsi.totalEstimasiLaba >= 0 ? 'text-[#5EE6A8]' : 'text-[#FCA5A5]'
                    }`}
                  >
                    {m.asumsi.totalEstimasiLaba >= 0 ? '+' : ''}
                    {formatRupiah(m.asumsi.totalEstimasiLaba)}
                  </p>
                  <span className="font-num inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#F4EFE4]">
                    {m.asumsi.totalEstimasiLaba >= 0 ? (
                      <TrendingUp className="h-3 w-3 text-[#5EE6A8]" />
                    ) : (
                      <TrendingDown className="h-3 w-3 text-[#FCA5A5]" />
                    )}
                    {formatPercent(m.asumsi.marginPersen)}
                  </span>
                </div>
                <div className="mt-2.5 space-y-1 text-[11px] leading-snug">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#BEB5A2]">Modal Biasa</span>
                    <span className="font-num font-medium text-[#F4EFE4]">
                      {formatRupiah(m.asumsi.totalModalPembelian)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#BEB5A2]">Biaya Masak</span>
                    <span className="font-num font-medium text-[#F4EFE4]">
                      {formatRupiah(m.asumsi.totalBiayaMasak)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#BEB5A2]">Admin Bank (Non-LM)</span>
                    <span className="font-num font-medium text-[#F4D078]">
                      {formatRupiah(m.asumsi.totalBiayaAdmin)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-1">
                    <span className="font-medium text-[#EAE2D0]">Modal + Biaya + Adm</span>
                    <span className="font-num font-semibold text-[#FCF8EE]">
                      {formatRupiah(m.asumsi.totalModalPlusBiayaPlusAdmin)}
                    </span>
                  </div>
                  {m.asumsiTembakan.jumlahItem > 0 && (
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[#BEB5A2]">Tanpa Temb. (+Adm)</span>
                      <span className="font-num font-medium text-[#F4D078]">
                        {formatRupiah(m.asumsiTanpaTembakan.totalModalPlusBiayaPlusAdmin)}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#BEB5A2]">Est. Nilai Jual</span>
                    <span className="font-num font-medium text-[#93C5FD]">
                      {formatRupiah(m.asumsi.totalEstimasiNilaiJual)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#BEB5A2]">Laba Stlh Admin</span>
                    <span
                      className={`font-num font-semibold ${
                        m.asumsi.totalEstimasiLabaSetelahAdmin >= 0
                          ? 'text-[#5EE6A8]'
                          : 'text-[#FCA5A5]'
                      }`}
                    >
                      {m.asumsi.totalEstimasiLabaSetelahAdmin >= 0 ? '+' : ''}
                      {formatRupiah(m.asumsi.totalEstimasiLabaSetelahAdmin)}
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onSelectSheet('asumsi')}
                className="mt-3 inline-flex items-center gap-1 border-t border-white/10 pt-2 text-[11px] font-semibold text-[#F2CF78] hover:text-white"
              >
                Atur Asumsi (Non-LM) <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Sisa Saldo Cash */}
            <div className="glass-card flex flex-col justify-between rounded-2xl p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#D6CEBC]">Sisa Saldo Cash</span>
                  <Banknote className="h-4 w-4 shrink-0 text-[#5EE6A8]" />
                </div>
                <p
                  className={`font-num mt-2 text-[25px] font-semibold leading-tight tracking-tight ${
                    cashBalanceAll.sisaSaldo >= 0 ? 'text-[#5EE6A8]' : 'text-[#FCA5A5]'
                  }`}
                >
                  {formatRupiah(cashBalanceAll.sisaSaldo)}
                </p>
                <div className="mt-2.5 space-y-1 text-[11px] leading-snug">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#BEB5A2]">
                      Masuk / Top Up ({cashBalanceAll.countTambahSaldo})
                    </span>
                    <span className="font-num font-semibold text-[#6EE7B7]">
                      +{formatRupiah(cashBalanceAll.totalTambahSaldo)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#BEB5A2]">
                      Keluar Kas ({cashBalanceAll.countPengeluaran})
                    </span>
                    <span className="font-num font-semibold text-[#FCA5A5]">
                      −{formatRupiah(cashBalanceAll.totalPengeluaran)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#BEB5A2]">Terpakai</span>
                    <span className="font-num font-medium text-[#F4EFE4]">
                      {cashBalanceAll.totalTambahSaldo > 0
                        ? formatPercent(cashUsedPercent, 1)
                        : '-'}
                    </span>
                  </div>
                  {cashBalanceAll.totalTambahSaldo > 0 && (
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          cashUsedPercent >= 90
                            ? 'bg-[#F87171]'
                            : cashUsedPercent >= 70
                              ? 'bg-[#F4D078]'
                              : 'bg-[#34D399]'
                        }`}
                        style={{ width: `${cashUsedPercent}%` }}
                      />
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-1">
                    <span className="text-[#BEB5A2]">Cash Beli Emas (info)</span>
                    <span className="font-num font-medium text-[#F4D078]">
                      {formatRupiah(m.totalCashBeli)}
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onSelectSheet('cash')}
                className="mt-3 inline-flex items-center gap-1 border-t border-white/10 pt-2 text-[11px] font-semibold text-[#5EE6A8] hover:text-white"
              >
                Buka 6. Pengeluaran Cash <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* Pengeluaran Operasional */}
            <div className="glass-card flex flex-col justify-between rounded-2xl p-5">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[#D6CEBC]">
                    Pengeluaran Operasional
                  </span>
                  <Banknote className="h-4 w-4 shrink-0 text-[#F87171]" />
                </div>
                <p className="font-num mt-2 text-[25px] font-semibold leading-tight tracking-tight text-[#FCF8EE]">
                  {formatRupiah(m.totalPengeluaranOperasional)}
                </p>
                <div className="mt-2.5 space-y-1 text-[11px] leading-snug">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#BEB5A2]">
                      6. Cash ({scopedCashSummary.countPengeluaran} trx)
                    </span>
                    <span className="font-num font-semibold text-[#FCF8EE]">
                      {formatRupiah(m.totalPengeluaranCash)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[#BEB5A2]">
                      7. Bekasi ({bekasiSum.countCash + bekasiSum.countTransfer} trx)
                    </span>
                    <span className="font-num font-semibold text-[#FCF8EE]">
                      {formatRupiah(m.totalPengeluaranBekasi)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pl-2 text-[10.5px] text-[#B8AF9C]">
                    <span>• Transfer ({bekasiSum.countTransfer})</span>
                    <span className="font-num">{formatRupiah(bekasiSum.totalTransfer)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 pl-2 text-[10.5px] text-[#B8AF9C]">
                    <span>• Cash ({bekasiSum.countCash})</span>
                    <span className="font-num">{formatRupiah(bekasiSum.totalCash)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2 border-t border-white/10 pt-1">
                    <span className="text-[#BEB5A2]">Admin Bank Beli (info)</span>
                    <span className="font-num font-medium text-[#F4D078]">
                      {formatRupiah(m.totalBiayaAdminBank)}
                    </span>
                  </div>
                </div>
              </div>
              <p className="mt-3 border-t border-white/10 pt-2 text-[11px] text-[#B8AF9C]">
                Laba realisasi:{' '}
                <span
                  className={`font-num font-semibold ${
                    m.totalLabaRealisasi >= 0 ? 'text-[#5EE6A8]' : 'text-[#FCA5A5]'
                  }`}
                >
                  {formatRupiah(m.totalLabaRealisasi)}
                </span>
              </p>
            </div>
          </div>
        </div>
      </ScrollReveal>

      {/* Row 2: Interactive Liquid Chart Arena (8 cols Trend + 4 cols Category Donut) */}
      <ScrollReveal delayMs={60}>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          <div className="glass-card rounded-2xl p-5 xl:col-span-8">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <h3 className="text-[15px] font-bold text-[#FCF8EE]">
                  Tren Pembelian Emas Harian
                </h3>
                <p className="text-[12px] text-[#BEB5A2]">
                  Pergerakan nominal, berat bersih, atau jumlah nota per hari
                </p>
              </div>
              <LiquidPill<ChartMetric>
                options={CHART_METRIC_OPTIONS}
                value={chartMetric}
                onChange={setChartMetric}
                ariaLabel="Pilih metrik grafik tren harian"
                variant="ivory"
                size="sm"
                className="shrink-0 self-start sm:self-auto"
              />
            </div>

            <div className="h-[268px] w-full">
              {chartDaily.length === 0 ? (
                <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-white/18 text-[13px] text-[#BEB5A2]">
                  Belum ada transaksi untuk ditampilkan pada periode ini.
                </div>
              ) : chartMetric === 'nominal' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartDaily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="goldBarGradV35" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#F5D37F" stopOpacity={0.96} />
                        <stop offset="55%" stopColor="#D6A22B" stopOpacity={0.9} />
                        <stop offset="100%" stopColor="#8A6110" stopOpacity={0.78} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(255,255,255,0.08)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 10.5, fill: '#BFB6A4' }}
                      minTickGap={16}
                      axisLine={{ stroke: 'rgba(255,255,255,0.14)' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => `${Math.round(v / 1_000_000)}jt`}
                      tick={{ fontSize: 11, fill: '#BFB6A4' }}
                      axisLine={false}
                      tickLine={false}
                      width={46}
                    />
                    <Tooltip
                      formatter={(val: unknown) => [formatRupiah(Number(val) || 0), 'Nominal Beli']}
                      cursor={{ fill: 'rgba(242,207,120,0.08)' }}
                      contentStyle={{
                        backgroundColor: 'rgba(14,17,22,0.92)',
                        border: '1px solid rgba(226,194,122,0.35)',
                        borderRadius: '10px',
                        color: '#FCF6E6',
                        fontSize: '12px',
                        backdropFilter: 'blur(12px)',
                      }}
                      itemStyle={{ color: '#F4D078' }}
                      labelStyle={{ color: '#EAE2D0', fontWeight: 700, marginBottom: '2px' }}
                    />
                    <Bar
                      dataKey="nominal"
                      fill="url(#goldBarGradV35)"
                      radius={[7, 7, 0, 0]}
                      maxBarSize={44}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartDaily} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <defs>
                      <linearGradient id="emeraldAreaV35" x1="0" y1="0" x2="0" y2="1">
                        <stop
                          offset="0%"
                          stopColor={chartMetric === 'berat' ? '#F2CF78' : '#34D399'}
                          stopOpacity={0.38}
                        />
                        <stop
                          offset="100%"
                          stopColor={chartMetric === 'berat' ? '#F2CF78' : '#34D399'}
                          stopOpacity={0.02}
                        />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="rgba(255,255,255,0.08)"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 10.5, fill: '#BFB6A4' }}
                      minTickGap={16}
                      axisLine={{ stroke: 'rgba(255,255,255,0.14)' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => (chartMetric === 'berat' ? `${v}g` : `${v}`)}
                      tick={{ fontSize: 11, fill: '#BFB6A4' }}
                      axisLine={false}
                      tickLine={false}
                      width={46}
                    />
                    <Tooltip
                      formatter={(val: unknown) => [
                        chartMetric === 'berat'
                          ? formatGram(Number(val) || 0)
                          : `${Number(val) || 0} transaksi`,
                        chartMetric === 'berat' ? 'Berat Bersih' : 'Jumlah Baris',
                      ]}
                      contentStyle={{
                        backgroundColor: 'rgba(14,17,22,0.92)',
                        border: '1px solid rgba(226,194,122,0.35)',
                        borderRadius: '10px',
                        color: '#FCF6E6',
                        fontSize: '12px',
                        backdropFilter: 'blur(12px)',
                      }}
                      itemStyle={{ color: chartMetric === 'berat' ? '#F4D078' : '#6EE7B7' }}
                      labelStyle={{ color: '#EAE2D0', fontWeight: 700, marginBottom: '2px' }}
                    />
                    <Area
                      type="monotone"
                      dataKey={chartMetric}
                      stroke={chartMetric === 'berat' ? '#F2CF78' : '#34D399'}
                      strokeWidth={2.5}
                      fill="url(#emeraldAreaV35)"
                      activeDot={{ r: 5, strokeWidth: 0 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="glass-card flex flex-col justify-between rounded-2xl p-5 xl:col-span-4">
            <div>
              <h3 className="text-[15px] font-bold text-[#FCF8EE]">Komposisi Kategori</h3>
              <p className="text-[12px] text-[#BEB5A2]">Proporsi nilai pembelian emas</p>
            </div>

            <div className="my-2 h-[178px] w-full">
              {m.categoryBreakdown.length > 0 && (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={m.categoryBreakdown}
                      dataKey="nominal"
                      nameKey="kategori"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={78}
                      paddingAngle={2.5}
                      stroke="rgba(14,17,22,0.65)"
                    >
                      {m.categoryBreakdown.map((entry, idx) => (
                        <Cell key={entry.kategori} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: unknown) => formatRupiah(Number(val) || 0)}
                      contentStyle={{
                        backgroundColor: 'rgba(14,17,22,0.92)',
                        border: '1px solid rgba(226,194,122,0.35)',
                        borderRadius: '10px',
                        color: '#FCF6E6',
                        fontSize: '12px',
                      }}
                      itemStyle={{ color: '#F4D078' }}
                    />
                  </PieChart>
                </ResponsiveContainer>
              )}
            </div>

            <ul className="space-y-2 border-t border-white/10 pt-3">
              {m.categoryBreakdown.map((cat, idx) => (
                <li key={cat.kategori} className="space-y-1 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 font-semibold text-[#EAE2D0]">
                      <span
                        className="h-2.5 w-2.5 shrink-0 rounded-sm"
                        style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                      />
                      {cat.kategori} ({cat.count})
                    </span>
                    <span className="font-num font-semibold text-[#FCF8EE]">
                      {formatPercent(cat.sharePersen, 1)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#B8AF9C]">
                    <span className="font-num">{formatGram(cat.beratBersih, 2)}</span>
                    <span className="font-num">{formatCompactRupiah(cat.nominal)}</span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </ScrollReveal>

      {/* Row 3: Inventory Vault Row (Stock LM + Stock Silver King + Catatan Masak) */}
      <ScrollReveal delayMs={100}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Stock LM Vault */}
          <div className="glass-card relative flex flex-col justify-between overflow-hidden rounded-2xl p-5">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#E5B84B] to-transparent" />
            <div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#F2CF78]" />
                  <h3 className="text-[14px] font-bold text-[#FCF8EE]">4. Stock LM</h3>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectSheet('lm')}
                  className="inline-flex items-center gap-0.5 text-[11.5px] font-semibold text-[#F2CF78] hover:text-white"
                >
                  Detail <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 border-y border-white/10 py-3">
                <div>
                  <p className="text-[11px] font-medium text-[#BEB5A2]">Tersedia</p>
                  <p className="font-num mt-0.5 text-[21px] font-semibold text-[#FCF8EE]">
                    {formatGram(m.stockLM.tersediaGram, 2)}
                  </p>
                  <p className="font-num text-[11px] text-[#B8AF9C]">
                    {m.stockLM.tersediaPcs} keping
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-[#BEB5A2]">Modal Aktif</p>
                  <p className="font-num mt-0.5 text-[17px] font-semibold text-[#FCF8EE]">
                    {formatCompactRupiah(m.stockLM.modalAktif)}
                  </p>
                  <p className="font-num text-[11px] text-[#5EE6A8]">
                    Laba jual: {formatCompactRupiah(m.stockLM.realisasiLaba)}
                  </p>
                </div>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-2">
              <MagneticButton
                onClick={() => onOpenModal({ type: 'buy_lm' })}
                className="flex-1 rounded-full bg-[#16794B]/90 px-3 py-2 text-[12px] font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] hover:bg-[#198E57]"
              >
                +Beli LM
              </MagneticButton>
              <MagneticButton
                onClick={() => onOpenModal({ type: 'sell_lm' })}
                className="flex-1 rounded-full bg-gradient-to-b from-[#E0B144] to-[#B07E14] px-3 py-2 text-[12px] font-bold text-[#141008] hover:from-[#ECC157] hover:to-[#BF8918]"
              >
                +Jual LM
              </MagneticButton>
            </div>
          </div>

          {/* Stock Silver King Vault */}
          <div className="glass-card relative flex flex-col justify-between overflow-hidden rounded-2xl p-5">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#94B5DC] to-transparent" />
            <div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Coins className="h-4 w-4 text-[#94B5DC]" />
                  <h3 className="text-[14px] font-bold text-[#FCF8EE]">5. Stock Silver King</h3>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectSheet('silver')}
                  className="inline-flex items-center gap-0.5 text-[11.5px] font-semibold text-[#F2CF78] hover:text-white"
                >
                  Detail <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 border-y border-white/10 py-3">
                <div>
                  <p className="text-[11px] font-medium text-[#BEB5A2]">Tersedia</p>
                  <p className="font-num mt-0.5 text-[21px] font-semibold text-[#FCF8EE]">
                    {formatGram(m.stockSilver.tersediaGram, 2)}
                  </p>
                  <p className="font-num text-[11px] text-[#B8AF9C]">
                    {m.stockSilver.tersediaPcs} batang
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-[#BEB5A2]">Modal Aktif</p>
                  <p className="font-num mt-0.5 text-[17px] font-semibold text-[#FCF8EE]">
                    {formatCompactRupiah(m.stockSilver.modalAktif)}
                  </p>
                  <p className="font-num text-[11px] text-[#5EE6A8]">
                    Laba jual: {formatCompactRupiah(m.stockSilver.realisasiLaba)}
                  </p>
                </div>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-2">
              <MagneticButton
                onClick={() => onOpenModal({ type: 'buy_silver' })}
                className="flex-1 rounded-full bg-[#16794B]/90 px-3 py-2 text-[12px] font-bold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] hover:bg-[#198E57]"
              >
                +Beli Silver
              </MagneticButton>
              <MagneticButton
                onClick={() => onOpenModal({ type: 'sell_silver' })}
                className="flex-1 rounded-full bg-gradient-to-b from-[#E0B144] to-[#B07E14] px-3 py-2 text-[12px] font-bold text-[#141008] hover:from-[#ECC157] hover:to-[#BF8918]"
              >
                +Jual Silver
              </MagneticButton>
            </div>
          </div>

          {/* Catatan Masak Realization Vault */}
          <div className="glass-card relative flex flex-col justify-between overflow-hidden rounded-2xl p-5">
            <div className="absolute inset-x-0 top-0 h-[2px] bg-gradient-to-r from-transparent via-[#F2CF78]/60 to-transparent" />
            <div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Flame className="h-4 w-4 text-[#F2CF78]" />
                  <h3 className="text-[14px] font-bold text-[#FCF8EE]">3. Catatan Masak</h3>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectSheet('catatan')}
                  className="inline-flex items-center gap-0.5 text-[11.5px] font-semibold text-[#F2CF78] hover:text-white"
                >
                  Detail <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 border-y border-white/10 py-3">
                <div>
                  <p className="text-[11px] font-medium text-[#BEB5A2]">Hasil 24K</p>
                  <p className="font-num mt-0.5 text-[21px] font-semibold text-[#FCF8EE]">
                    {formatGram(m.totalCatatanHasil24k, 2)}
                  </p>
                  <p className="font-num text-[11px] text-[#B8AF9C]">
                    {m.catatanMasakCount} batch tercatat
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-[#BEB5A2]">Omzet / Laba</p>
                  <p className="font-num mt-0.5 text-[17px] font-semibold text-[#FCF8EE]">
                    {formatCompactRupiah(m.totalCatatanPenjualan)}
                  </p>
                  <p
                    className={`font-num text-[11px] ${
                      m.totalCatatanLaba >= 0 ? 'text-[#5EE6A8]' : 'text-[#FCA5A5]'
                    }`}
                  >
                    Laba: {formatCompactRupiah(m.totalCatatanLaba)}
                  </p>
                </div>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectSheet('asumsi')}
                className="flex-1 rounded-full border border-white/18 bg-white/8 px-3 py-2 text-[12px] font-semibold text-[#EDE4CE] hover:bg-white/14"
              >
                Simulasi Asumsi
              </button>
              <MagneticButton
                onClick={() => onOpenModal({ type: 'add_catatan' })}
                className="flex-1 rounded-full border border-[#E6BC5A]/45 bg-gradient-to-b from-[#3A2D17]/95 to-[#1B150B]/95 px-3 py-2 text-[12px] font-bold text-[#F5D37F] hover:from-[#4A391E] hover:to-[#241C0E]"
              >
                + Catatan Masak
              </MagneticButton>
            </div>
          </div>
        </div>
      </ScrollReveal>

      {/* Row 4: Liquid Tabbed Insights (Bank / Kadar) + Recent Transactions with Nota click */}
      <ScrollReveal delayMs={140}>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
          {/* Tabbed Bank & Kadar Breakdown */}
          <div className="glass-card rounded-2xl p-5 xl:col-span-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-[14.5px] font-bold text-[#FCF8EE]">
                  {insightTab === 'bank' ? 'Rekap Pembayaran per Bank' : 'Distribusi Kadar Emas'}
                </h3>
                <p className="text-[12px] text-[#BEB5A2]">
                  {insightTab === 'bank'
                    ? 'Total transfer + admin & tunai berdasarkan bank tujuan'
                    : 'Urut berdasarkan nilai pembelian terbesar'}
                </p>
              </div>
              <LiquidPill<InsightTab>
                options={INSIGHT_TAB_OPTIONS}
                value={insightTab}
                onChange={setInsightTab}
                ariaLabel="Switch rincian bank atau kadar emas"
                variant="gold"
                size="sm"
              />
            </div>

            {insightTab === 'bank' ? (
              <div className="space-y-3">
                {m.bankBreakdown.map((b) => {
                  const pct = (b.nominal / maxBankNominal) * 100;
                  return (
                    <div key={b.bank} className="space-y-1">
                      <div className="flex items-center justify-between text-[12.5px]">
                        <span className="font-semibold text-[#F4EFE4]">
                          {b.bank}{' '}
                          <span className="font-num text-[11px] font-normal text-[#B8AF9C]">
                            · {b.count} trx
                          </span>
                        </span>
                        <span className="font-num font-semibold text-[#FCF8EE]">
                          {formatRupiah(b.nominal)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#7BA4CF] via-[#D4A237] to-[#F5D37F] transition-all duration-500"
                          style={{ width: `${Math.max(2, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="table-scroll max-h-[300px] space-y-3 overflow-y-auto pr-1">
                {m.kadarBreakdown.map((k) => {
                  const pct = (k.nominal / maxKadarNominal) * 100;
                  return (
                    <div key={k.kadar} className="space-y-1">
                      <div className="flex items-center justify-between text-[12.5px]">
                        <span className="font-semibold text-[#F4EFE4]">
                          {k.kadar}{' '}
                          <span className="font-num text-[11px] font-normal text-[#B8AF9C]">
                            · {k.count} item · {formatGram(k.beratBersih, 2)}
                          </span>
                        </span>
                        <span className="font-num font-semibold text-[#FCF8EE]">
                          {formatRupiah(k.nominal)}
                        </span>
                      </div>
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-[#B07E14] to-[#FCE6A6] transition-all duration-500"
                          style={{ width: `${Math.max(2, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Transaksi Terbaru with direct Nota Preview */}
          <div className="glass-card rounded-2xl p-5 xl:col-span-6">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-[14.5px] font-bold text-[#FCF8EE]">Transaksi Terbaru</h3>
                <p className="text-[12px] text-[#BEB5A2]">
                  Klik ikon nota pada baris untuk melihat bukti pembelian di layar
                </p>
              </div>
              <button
                type="button"
                onClick={() => onSelectSheet('rekapan')}
                className="text-[12px] font-semibold text-[#F2CF78] hover:text-white"
              >
                Semua →
              </button>
            </div>
            <div className="divide-y divide-white/10">
              {recentPurchases.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-3 rounded-lg px-1.5 py-2.5 text-[12px] transition hover:bg-white/6"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#FCF8EE]">
                      {p.kode} · {p.kategori}
                    </p>
                    <p className="font-num truncate text-[11px] text-[#BEB5A2]">
                      {formatDateID(p.tanggal)} · {p.kadar} · {formatGram(p.beratBersih, 2)} ·{' '}
                      {p.namaRekening && p.namaRekening !== '-' ? p.namaRekening : 'Tunai'}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="font-num font-semibold text-[#F2CF78]">
                      {formatCompactRupiah(p.nominal)}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenModal({
                          type: 'nota_pembelian',
                          notaTarget: { kode: p.kode, tanggal: p.tanggal },
                        })
                      }
                      aria-label={`Lihat nota ${p.kode}`}
                      title="Lihat nota pembelian"
                      className="rounded-lg border border-white/12 bg-white/5 p-1.5 text-[#F2CF78] transition hover:border-[#F2CF78]/45 hover:bg-[#F2CF78]/15 hover:text-white"
                    >
                      <Receipt className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </ScrollReveal>

      {/* Row 5: Quick Action Strip for Expenses */}
      <ScrollReveal delayMs={180}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-4">
            <div>
              <p className="text-[12px] font-semibold text-[#D6CEBC]">6. Pengeluaran Cash</p>
              <p className="font-num mt-0.5 text-[18px] font-semibold text-[#FCF8EE]">
                <span className={cashBalanceAll.sisaSaldo >= 0 ? 'text-[#5EE6A8]' : 'text-[#FCA5A5]'}>
                  {formatRupiah(cashBalanceAll.sisaSaldo)}
                </span>{' '}
                <span className="text-[11.5px] font-normal text-[#BEB5A2]">sisa saldo</span>
              </p>
              <p className="font-num mt-0.5 text-[11px] text-[#B8AF9C]">
                Saldo +{formatCompactRupiah(cashBalanceAll.totalTambahSaldo)} − Keluar{' '}
                {formatCompactRupiah(cashBalanceAll.totalPengeluaran)} ({state.pengeluaranCash.length}{' '}
                baris)
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectSheet('cash')}
                className="rounded-full border border-white/18 bg-white/6 px-3 py-1.5 text-[12px] font-semibold text-[#EDE4CE] hover:bg-white/14"
              >
                Rincian
              </button>
              <MagneticButton
                onClick={() => onOpenModal({ type: 'add_cash_saldo' })}
                className="rounded-full bg-[#16794B]/90 px-3 py-1.5 text-[12px] font-bold text-white hover:bg-[#198E57]"
              >
                + Saldo
              </MagneticButton>
              <MagneticButton
                onClick={() => onOpenModal({ type: 'add_cash' })}
                className="rounded-full bg-gradient-to-b from-[#E0B144] to-[#B07E14] px-3 py-1.5 text-[12px] font-bold text-[#141008] hover:from-[#ECC157] hover:to-[#BF8918]"
              >
                + Tambah
              </MagneticButton>
            </div>
          </div>

          <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-4">
            <div>
              <p className="text-[12px] font-semibold text-[#D6CEBC]">7. Pengeluaran Bekasi</p>
              <p className="font-num mt-0.5 text-[18px] font-semibold text-[#FCF8EE]">
                {formatRupiah(m.totalPengeluaranBekasi)}{' '}
                <span className="text-[12px] font-normal text-[#BEB5A2]">
                  ({scopedState.pengeluaranBekasi.length} baris)
                </span>
              </p>
              <p className="font-num mt-0.5 text-[11px] text-[#B8AF9C]">
                CASH {formatCompactRupiah(bekasiSum.totalCash)} · TRANSFER{' '}
                {formatCompactRupiah(bekasiSum.totalTransfer)}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectSheet('bekasi')}
                className="rounded-full border border-white/18 bg-white/6 px-3 py-1.5 text-[12px] font-semibold text-[#EDE4CE] hover:bg-white/14"
              >
                Rincian
              </button>
              <MagneticButton
                onClick={() => onOpenModal({ type: 'add_bekasi' })}
                className="rounded-full bg-gradient-to-b from-[#E0B144] to-[#B07E14] px-3 py-1.5 text-[12px] font-bold text-[#141008] hover:from-[#ECC157] hover:to-[#BF8918]"
              >
                + Tambah
              </MagneticButton>
            </div>
          </div>
        </div>
      </ScrollReveal>
    </div>
  );
}
