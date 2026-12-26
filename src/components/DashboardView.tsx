import { useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  Banknote,
  Calculator,
  CalendarRange,
  Coins,
  Flame,
  ReceiptText,
  Scale,
  ShieldCheck,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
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
import { MagneticButton } from './MagneticButton';
import { ScrollReveal } from './ScrollReveal';

interface DashboardViewProps {
  state: LedgerState;
  onSelectSheet: (sheet: SheetId) => void;
  onOpenModal: (req: ModalRequest) => void;
}

const PIE_COLORS = ['#B88719', '#16120B', '#64748B', '#16794B'];

type PeriodPreset = 'ALL' | 'TODAY' | 'WEEK' | 'MONTH';

function getPresetRange(preset: PeriodPreset): { start: string; end: string } {
  const today = getTodayISO();
  if (preset === 'TODAY') return { start: today, end: today };
  if (preset === 'WEEK') {
    const d = new Date(`${today}T00:00:00`);
    d.setDate(d.getDate() - 6);
    const start = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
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

  const activeRange = useMemo(() => getPresetRange(preset), [preset]);

  const scopedState = useMemo(
    () => sliceLedgerStateByPeriod(state, activeRange.start, activeRange.end),
    [state, activeRange]
  );

  const m = computeDashboardMetrics(scopedState);
  const recentPurchases = [...scopedState.purchases]
    .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.no - a.no)
    .slice(0, 6);

  const cashShare =
    m.totalCashBeli + m.totalTransferAdminBeli > 0
      ? (m.totalCashBeli / (m.totalCashBeli + m.totalTransferAdminBeli)) * 100
      : 0;
  const tfShare = 100 - cashShare;

  const chartDaily = m.dailyTrend.map((d) => ({
    label: formatShortDateID(d.tanggal),
    nominal: d.nominal,
    berat: Number(d.beratBersih.toFixed(3)),
    transaksi: d.transaksi,
  }));

  return (
    <div className="space-y-5">
      {/* Quick Period Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6DFD0] bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <CalendarRange className="h-4 w-4 text-[#B88719]" />
          <span className="mr-1 text-[12px] font-bold text-[#3C3325]">Periode:</span>
          {([
            ['ALL', 'Semua'],
            ['TODAY', 'Hari Ini'],
            ['WEEK', '7 Hari'],
            ['MONTH', 'Bulan Ini'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPreset(key)}
              className={`rounded-lg px-3 py-1.5 text-[12px] font-semibold transition ${
                preset === key
                  ? 'bg-[#16120B] text-[#F4D078]'
                  : 'border border-[#E6DFD0] bg-[#FAF7F0] text-[#5C513D] hover:bg-[#EFE8DA]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => onSelectSheet('laporan')}
          className="inline-flex h-8 items-center gap-1 rounded-lg bg-[#FCF8EE] px-3 text-[12px] font-bold text-[#7F590C] ring-1 ring-[#E9D49D] hover:bg-[#F6ECD2]"
        >
          Laba Rugi →
        </button>
      </div>

      {/* Row 1: Primary Bento KPI Row (4 columns on desktop) */}
      <ScrollReveal>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {/* Card 1: Total Pembelian Emas (Dark Hero Accent) */}
          <div className="flex flex-col justify-between rounded-2xl border border-[#2C2314] bg-[#16120B] p-5 text-[#FCF6E6]">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[12px] font-semibold tracking-wide text-[#D8C59B]">
                Total Pembelian Emas
              </span>
              <ReceiptText className="h-4 w-4 text-[#E6BC5A]" />
            </div>
            <div className="mt-4">
              <p className="font-num text-[26px] font-semibold leading-tight tracking-tight text-white">
                {formatRupiah(m.totalNominalBeli)}
              </p>
              <p className="mt-1.5 text-[12px] text-[#BFB397]">
                <span className="font-num text-[#F4D078]">{m.totalTransaksiEmas}</span> transaksi · Rata{' '}
                <span className="font-num text-[#F4D078]">{formatRupiah(m.rataHargaPerGramBersih)}</span>/g
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectSheet('rekapan')}
              className="mt-4 inline-flex items-center gap-1 text-[12px] font-semibold text-[#F4D078] hover:text-white"
            >
              Buka Rekapan Pembelian <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Card 2: Total Berat Emas */}
          <div className="flex flex-col justify-between rounded-2xl border border-[#E6DFD0] bg-white p-5">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[12px] font-semibold text-[#5C513D]">
                Berat Bersih Emas
              </span>
              <Scale className="h-4 w-4 text-[#B88719]" />
            </div>
            <div className="mt-4">
              <p className="font-num text-[26px] font-semibold leading-tight tracking-tight text-[#1A1610]">
                {formatGram(m.totalBeratBersih)}
              </p>
              <p className="mt-1.5 text-[12px] text-[#6B5F49]">
                Kotor <span className="font-num font-medium text-[#1A1610]">{formatGram(m.totalBeratKotor)}</span> · Batu{' '}
                <span className="font-num font-medium text-[#B91C1C]">{formatGram(m.totalSelisihBatu)}</span>
              </p>
            </div>
            <p className="mt-4 text-[11.5px] text-[#7D7058]">
              Est. 24K olahan:{' '}
              <span className="font-num font-semibold text-[#1A1610]">
                {formatGram(m.asumsi.totalEstimasiGram24k)}
              </span>
            </p>
          </div>

          {/* Card 3: Proyeksi Laba Asumsi Masak */}
          <div className="flex flex-col justify-between rounded-2xl border border-[#E6DFD0] bg-white p-5">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[12px] font-semibold text-[#5C513D]">
                Proyeksi Asumsi Masak (Non-LM)
              </span>
              <Calculator className="h-4 w-4 text-[#B88719]" />
            </div>
            <div className="mt-4">
              <p
                className={`font-num text-[26px] font-semibold leading-tight tracking-tight ${
                  m.asumsi.totalEstimasiLaba >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'
                }`}
              >
                {m.asumsi.totalEstimasiLaba >= 0 ? '+' : ''}
                {formatRupiah(m.asumsi.totalEstimasiLaba)}
              </p>
              <p className="mt-1.5 flex items-center gap-1 text-[12px] text-[#6B5F49]">
                {m.asumsi.totalEstimasiLaba >= 0 ? (
                  <TrendingUp className="h-3.5 w-3.5 text-[#16794B]" />
                ) : (
                  <TrendingDown className="h-3.5 w-3.5 text-[#B91C1C]" />
                )}
                Margin <span className="font-num font-medium">{formatPercent(m.asumsi.marginPersen)}</span> · Biaya{' '}
                <span className="font-num font-medium">{formatCompactRupiah(m.asumsi.totalBiayaMasak)}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectSheet('asumsi')}
              className="mt-4 inline-flex items-center gap-1 text-[12px] font-semibold text-[#9F710F] hover:text-[#1A1610]"
            >
              Atur Asumsi Harga 24K <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Card 4: Pengeluaran & Laba Realisasi */}
          <div className="flex flex-col justify-between rounded-2xl border border-[#E6DFD0] bg-white p-5">
            <div className="flex items-start justify-between gap-2">
              <span className="text-[12px] font-semibold text-[#5C513D]">
                Pengeluaran & Realisasi
              </span>
              <Banknote className="h-4 w-4 text-[#B91C1C]" />
            </div>
            <div className="mt-4">
              <p className="font-num text-[26px] font-semibold leading-tight tracking-tight text-[#1A1610]">
                {formatRupiah(m.totalPengeluaranOperasional)}
              </p>
              <p className="mt-1.5 text-[12px] text-[#6B5F49]">
                Cash <span className="font-num font-medium">{formatCompactRupiah(m.totalPengeluaranCash)}</span> · Bekasi{' '}
                <span className="font-num font-medium">{formatCompactRupiah(m.totalPengeluaranBekasi)}</span>
              </p>
            </div>
            <p className="mt-4 text-[11.5px] text-[#7D7058]">
              Laba realisasi (LM/Silver/Masak):{' '}
              <span
                className={`font-num font-semibold ${
                  m.totalLabaRealisasi >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'
                }`}
              >
                {formatRupiah(m.totalLabaRealisasi)}
              </span>
            </p>
          </div>
        </div>
      </ScrollReveal>

      {/* Row 2: Bento Grid — Stock LM + Stock Silver King + Metode Pembayaran */}
      <ScrollReveal delayMs={60}>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {/* Stock LM Tile */}
          <div className="flex flex-col justify-between rounded-2xl border border-[#E6DFD0] bg-white p-5">
            <div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-[#B88719]" />
                  <h3 className="text-[14px] font-bold text-[#1A1610]">4. Stock LM</h3>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectSheet('lm')}
                  className="inline-flex items-center gap-0.5 text-[11.5px] font-semibold text-[#9F710F] hover:text-[#1A1610]"
                >
                  Detail <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 border-y border-[#F0EADD] py-3">
                <div>
                  <p className="text-[11px] font-medium text-[#7D7058]">Tersedia</p>
                  <p className="font-num mt-0.5 text-[20px] font-semibold text-[#1A1610]">
                    {formatGram(m.stockLM.tersediaGram, 2)}
                  </p>
                  <p className="font-num text-[11px] text-[#7D7058]">
                    {m.stockLM.tersediaPcs} keping
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-[#7D7058]">Modal Aktif</p>
                  <p className="font-num mt-0.5 text-[16px] font-semibold text-[#1A1610]">
                    {formatCompactRupiah(m.stockLM.modalAktif)}
                  </p>
                  <p className="font-num text-[11px] text-[#16794B]">
                    Laba jual: {formatCompactRupiah(m.stockLM.realisasiLaba)}
                  </p>
                </div>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-2">
              <MagneticButton
                onClick={() => onOpenModal({ type: 'buy_lm' })}
                className="flex-1 rounded-lg bg-[#16794B] px-3 py-2 text-[12px] font-bold text-white hover:bg-[#146A42]"
              >
                +Beli LM
              </MagneticButton>
              <MagneticButton
                onClick={() => onOpenModal({ type: 'sell_lm' })}
                className="flex-1 rounded-lg bg-[#B88719] px-3 py-2 text-[12px] font-bold text-white hover:bg-[#9F710F]"
              >
                +Jual LM
              </MagneticButton>
            </div>
          </div>

          {/* Stock Silver King Tile */}
          <div className="flex flex-col justify-between rounded-2xl border border-[#E6DFD0] bg-white p-5">
            <div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Coins className="h-4 w-4 text-[#64748B]" />
                  <h3 className="text-[14px] font-bold text-[#1A1610]">5. Stock Silver King</h3>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectSheet('silver')}
                  className="inline-flex items-center gap-0.5 text-[11.5px] font-semibold text-[#9F710F] hover:text-[#1A1610]"
                >
                  Detail <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3 border-y border-[#F0EADD] py-3">
                <div>
                  <p className="text-[11px] font-medium text-[#7D7058]">Tersedia</p>
                  <p className="font-num mt-0.5 text-[20px] font-semibold text-[#1A1610]">
                    {formatGram(m.stockSilver.tersediaGram, 2)}
                  </p>
                  <p className="font-num text-[11px] text-[#7D7058]">
                    {m.stockSilver.tersediaPcs} batang
                  </p>
                </div>
                <div>
                  <p className="text-[11px] font-medium text-[#7D7058]">Modal Aktif</p>
                  <p className="font-num mt-0.5 text-[16px] font-semibold text-[#1A1610]">
                    {formatCompactRupiah(m.stockSilver.modalAktif)}
                  </p>
                  <p className="font-num text-[11px] text-[#16794B]">
                    Laba jual: {formatCompactRupiah(m.stockSilver.realisasiLaba)}
                  </p>
                </div>
              </div>
            </div>
            <div className="mt-4 flex items-center gap-2">
              <MagneticButton
                onClick={() => onOpenModal({ type: 'buy_silver' })}
                className="flex-1 rounded-lg bg-[#16794B] px-3 py-2 text-[12px] font-bold text-white hover:bg-[#146A42]"
              >
                +Beli Silver
              </MagneticButton>
              <MagneticButton
                onClick={() => onOpenModal({ type: 'sell_silver' })}
                className="flex-1 rounded-lg bg-[#B88719] px-3 py-2 text-[12px] font-bold text-white hover:bg-[#9F710F]"
              >
                +Jual Silver
              </MagneticButton>
            </div>
          </div>

          {/* Payment Split & Catatan Masak Summary */}
          <div className="flex flex-col justify-between rounded-2xl border border-[#E6DFD0] bg-white p-5">
            <div>
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-bold text-[#1A1610]">Metode Bayar Pembelian</h3>
                <span className="font-num text-[11px] text-[#7D7058]">
                  Admin: {formatRupiah(m.totalBiayaAdminBank)}
                </span>
              </div>

              <div className="mt-4 space-y-2.5">
                <div className="flex items-baseline justify-between text-[12.5px]">
                  <span className="font-medium text-[#5C513D]">Transfer + Admin</span>
                  <span className="font-num font-semibold text-[#1A1610]">
                    {formatRupiah(m.totalTransferAdminBeli)} ({formatPercent(tfShare, 1)})
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F0EADD]">
                  <div
                    className="h-full rounded-full bg-[#16120B] transition-all duration-500"
                    style={{ width: `${Math.min(100, Math.max(0, tfShare))}%` }}
                  />
                </div>
                <div className="flex items-baseline justify-between text-[12.5px]">
                  <span className="font-medium text-[#5C513D]">Pembayaran Cash</span>
                  <span className="font-num font-semibold text-[#9F710F]">
                    {formatRupiah(m.totalCashBeli)} ({formatPercent(cashShare, 1)})
                  </span>
                </div>
              </div>
            </div>

            <div className="mt-4 flex items-center justify-between border-t border-[#F0EADD] pt-3">
              <div className="flex items-center gap-2 text-[12px] text-[#5C513D]">
                <Flame className="h-4 w-4 text-[#B88719]" />
                <span>
                  Catatan Masak:{' '}
                  <strong className="font-num text-[#1A1610]">{m.catatanMasakCount}</strong> batch
                </span>
              </div>
              <button
                type="button"
                onClick={() => onSelectSheet('catatan')}
                className="text-[12px] font-semibold text-[#9F710F] hover:text-[#1A1610]"
              >
                Lihat →
              </button>
            </div>
          </div>
        </div>
      </ScrollReveal>

      {/* Row 3: Bento Charts — Daily Purchases (2 cols) + Category Donut (1 col) */}
      <ScrollReveal delayMs={100}>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <div className="rounded-2xl border border-[#E6DFD0] bg-white p-5 xl:col-span-2">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <h3 className="text-[14.5px] font-bold text-[#1A1610]">
                  Tren Nilai Pembelian Emas Harian
                </h3>
                <p className="text-[12px] text-[#7D7058]">
                  Akumulasi nominal per tanggal transaksi pada Sheet 1
                </p>
              </div>
              <span className="font-num text-[12px] font-medium text-[#5C513D]">
                Total: {formatRupiah(m.totalNominalBeli)}
              </span>
            </div>

            <div className="h-[250px] w-full">
              {chartDaily.length === 0 ? (
                <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-[#DED6C5] text-[13px] text-[#7D7058]">
                  Belum ada transaksi untuk ditampilkan pada grafik.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartDaily} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFE8DA" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#6B5F49' }}
                      axisLine={{ stroke: '#E6DFD0' }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => `${Math.round(v / 1_000_000)}jt`}
                      tick={{ fontSize: 11, fill: '#6B5F49' }}
                      axisLine={false}
                      tickLine={false}
                      width={46}
                    />
                    <Tooltip
                      formatter={(val: unknown) => [formatRupiah(Number(val) || 0), 'Nominal Beli']}
                      contentStyle={{
                        backgroundColor: '#16120B',
                        border: 'none',
                        borderRadius: '10px',
                        color: '#FCF6E6',
                        fontSize: '12px',
                      }}
                      itemStyle={{ color: '#F4D078' }}
                      labelStyle={{ color: '#EAE2D0', fontWeight: 700, marginBottom: '2px' }}
                    />
                    <Bar dataKey="nominal" fill="#B88719" radius={[6, 6, 0, 0]} maxBarSize={44} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-[#E6DFD0] bg-white p-5">
            <h3 className="text-[14.5px] font-bold text-[#1A1610]">Komposisi Kategori</h3>
            <p className="text-[12px] text-[#7D7058]">
              Proporsi nilai pembelian berdasarkan jenis emas
            </p>

            <div className="mt-2 h-[175px] w-full">
              {m.categoryBreakdown.length > 0 && (
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={m.categoryBreakdown}
                      dataKey="nominal"
                      nameKey="kategori"
                      cx="50%"
                      cy="50%"
                      innerRadius={48}
                      outerRadius={76}
                      paddingAngle={2}
                    >
                      {m.categoryBreakdown.map((entry, idx) => (
                        <Cell key={entry.kategori} fill={PIE_COLORS[idx % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip
                      formatter={(val: unknown) => formatRupiah(Number(val) || 0)}
                      contentStyle={{
                        backgroundColor: '#16120B',
                        border: 'none',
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

            <ul className="mt-2 space-y-2 border-t border-[#F0EADD] pt-3">
              {m.categoryBreakdown.map((cat, idx) => (
                <li key={cat.kategori} className="flex items-center justify-between text-[12px]">
                  <span className="flex items-center gap-2 font-medium text-[#3C3325]">
                    <span
                      className="h-2.5 w-2.5 rounded-sm"
                      style={{ backgroundColor: PIE_COLORS[idx % PIE_COLORS.length] }}
                    />
                    {cat.kategori} ({cat.count})
                  </span>
                  <span className="font-num font-semibold text-[#1A1610]">
                    {formatPercent(cat.sharePersen, 1)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </ScrollReveal>

      {/* Row 4: Bank Transfer Breakdown + Kadar Breakdown + Recent Transactions */}
      <ScrollReveal delayMs={140}>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          {/* Bank Breakdown */}
          <div className="rounded-2xl border border-[#E6DFD0] bg-white p-5">
            <h3 className="text-[14px] font-bold text-[#1A1610]">Rekap Pembayaran per Bank</h3>
            <p className="mb-3 text-[12px] text-[#7D7058]">Total transfer + admin & tunai</p>
            <div className="space-y-2">
              {m.bankBreakdown.map((b) => (
                <div
                  key={b.bank}
                  className="flex items-center justify-between border-b border-[#F3EEE2] pb-2 text-[12.5px] last:border-b-0 last:pb-0"
                >
                  <div>
                    <p className="font-semibold text-[#1A1610]">{b.bank}</p>
                    <p className="font-num text-[11px] text-[#7D7058]">{b.count} transaksi</p>
                  </div>
                  <span className="font-num font-semibold text-[#1A1610]">
                    {formatRupiah(b.nominal)}
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Kadar Breakdown */}
          <div className="rounded-2xl border border-[#E6DFD0] bg-white p-5">
            <h3 className="text-[14px] font-bold text-[#1A1610]">Distribusi Kadar Emas</h3>
            <p className="mb-3 text-[12px] text-[#7D7058]">Urut nilai pembelian terbesar</p>
            <div className="table-scroll max-h-[260px] overflow-y-auto">
              <table className="w-full text-[12px]">
                <thead>
                  <tr className="border-b border-[#E6DFD0] text-left text-[11px] font-semibold text-[#7D7058]">
                    <th className="pb-2">Kadar</th>
                    <th className="pb-2 text-right">Berat Bersih</th>
                    <th className="pb-2 text-right">Nominal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3EEE2]">
                  {m.kadarBreakdown.map((k) => (
                    <tr key={k.kadar} className="hover:bg-[#FAF7F0]">
                      <td className="py-2 font-semibold text-[#1A1610]">
                        {k.kadar}{' '}
                        <span className="font-num font-normal text-[#8E8168]">({k.count})</span>
                      </td>
                      <td className="font-num py-2 text-right text-[#4B4131]">
                        {formatGram(k.beratBersih, 2)}
                      </td>
                      <td className="font-num py-2 text-right font-semibold text-[#1A1610]">
                        {formatCompactRupiah(k.nominal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Latest Sheet 1 Entries */}
          <div className="rounded-2xl border border-[#E6DFD0] bg-white p-5">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-[14px] font-bold text-[#1A1610]">Transaksi Terbaru</h3>
                <p className="text-[12px] text-[#7D7058]">6 catatan terakhir Sheet 1</p>
              </div>
              <button
                type="button"
                onClick={() => onSelectSheet('rekapan')}
                className="text-[12px] font-semibold text-[#9F710F] hover:text-[#1A1610]"
              >
                Semua →
              </button>
            </div>
            <div className="space-y-2.5">
              {recentPurchases.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 border-b border-[#F3EEE2] pb-2 text-[12px] last:border-b-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#1A1610]">
                      {p.kode} · {p.kategori}
                    </p>
                    <p className="font-num truncate text-[11px] text-[#7D7058]">
                      {formatDateID(p.tanggal)} · {p.kadar} · {formatGram(p.beratBersih, 2)}
                    </p>
                  </div>
                  <span className="font-num shrink-0 font-semibold text-[#1A1610]">
                    {formatCompactRupiah(p.nominal)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </ScrollReveal>

      {/* Row 5: Quick Action Strip for Expenses */}
      <ScrollReveal delayMs={180}>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E6DFD0] bg-white px-5 py-4">
            <div>
              <p className="text-[12px] font-semibold text-[#5C513D]">6. Pengeluaran Cash</p>
              <p className="font-num mt-0.5 text-[18px] font-semibold text-[#1A1610]">
                {formatRupiah(m.totalPengeluaranCash)}{' '}
                <span className="text-[12px] font-normal text-[#7D7058]">
                  ({state.pengeluaranCash.length} baris)
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectSheet('cash')}
                className="rounded-lg border border-[#DED6C5] px-3 py-1.5 text-[12px] font-semibold text-[#3C3325] hover:bg-[#F5F1E8]"
              >
                Rincian
              </button>
              <MagneticButton
                onClick={() => onOpenModal({ type: 'add_cash' })}
                className="rounded-lg bg-[#B88719] px-3 py-1.5 text-[12px] font-bold text-white hover:bg-[#9F710F]"
              >
                + Tambah
              </MagneticButton>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E6DFD0] bg-white px-5 py-4">
            <div>
              <p className="text-[12px] font-semibold text-[#5C513D]">7. Pengeluaran Bekasi</p>
              <p className="font-num mt-0.5 text-[18px] font-semibold text-[#1A1610]">
                {formatRupiah(m.totalPengeluaranBekasi)}{' '}
                <span className="text-[12px] font-normal text-[#7D7058]">
                  ({state.pengeluaranBekasi.length} baris)
                </span>
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onSelectSheet('bekasi')}
                className="rounded-lg border border-[#DED6C5] px-3 py-1.5 text-[12px] font-semibold text-[#3C3325] hover:bg-[#F5F1E8]"
              >
                Rincian
              </button>
              <MagneticButton
                onClick={() => onOpenModal({ type: 'add_bekasi' })}
                className="rounded-lg bg-[#B88719] px-3 py-1.5 text-[12px] font-bold text-white hover:bg-[#9F710F]"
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
