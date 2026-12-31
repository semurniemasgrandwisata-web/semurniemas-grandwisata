import { useMemo, useState } from 'react';
import { Download, Printer, TrendingDown, TrendingUp } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { LedgerState } from '../types/ledger';
import {
  computeCashBalanceSummary,
  computeKasMasukDetails,
  computeMonthlyFinancialReport,
  KasMasukSourceKey,
} from '../utils/calculations';
import {
  buildCSVContent,
  downloadTextFile,
  formatCompactRupiah,
  formatDateID,
  formatPercent,
  formatRupiah,
} from '../utils/formatters';
import { MagneticButton } from './MagneticButton';
import { ScrollReveal } from './ScrollReveal';

const SOURCE_BADGE_STYLE: Record<KasMasukSourceKey, string> = {
  LM: 'bg-[#FDF4DE] text-[#9F710F] ring-[#EBD399]',
  SILVER: 'bg-[#F1F5F9] text-[#334155] ring-[#CBD5E1]',
  MASAK: 'bg-[#ECFDF3] text-[#16794B] ring-[#BBF7D0]',
  OP: 'bg-[#EFF6FF] text-[#1D4ED8] ring-[#BFDBFE]',
};

const SOURCE_BAR_COLOR: Record<KasMasukSourceKey, string> = {
  LM: 'bg-[#B88719]',
  SILVER: 'bg-[#64748B]',
  MASAK: 'bg-[#16794B]',
  OP: 'bg-[#1D4ED8]',
};

export function LaporanView({ state }: { state: LedgerState }) {
  const [sourceFilter, setSourceFilter] = useState<'ALL' | KasMasukSourceKey>('ALL');

  const report = useMemo(() => computeMonthlyFinancialReport(state), [state]);
  const kasMasuk = useMemo(() => computeKasMasukDetails(state), [state]);
  const cashSum = useMemo(
    () => computeCashBalanceSummary(state.pengeluaranCash),
    [state.pengeluaranCash]
  );

  const { rows, totals } = report;

  const filteredKasMasuk = useMemo(
    () =>
      sourceFilter === 'ALL'
        ? kasMasuk.items
        : kasMasuk.items.filter((it) => it.source === sourceFilter),
    [kasMasuk.items, sourceFilter]
  );

  const filteredKasMasukTotal = useMemo(
    () => filteredKasMasuk.reduce((sum, it) => sum + it.nominal, 0),
    [filteredKasMasuk]
  );

  const chartData = [...rows]
    .reverse()
    .map((r) => ({
      bulan: r.label,
      Pendapatan: r.totalPendapatan,
      Pengeluaran: r.totalOperasional,
      LabaBersih: r.labaBersih,
    }));

  const exportCSV = () => {
    const csv = buildCSVContent(
      [
        'BULAN',
        'PENJUALAN LM',
        'PENJUALAN SILVER',
        'PENJUALAN MASAK',
        'JUAL O:P',
        'TOTAL PENDAPATAN',
        'HPP LM',
        'HPP SILVER',
        'HPP MASAK',
        'LABA KOTOR',
        'PENGELUARAN CASH',
        'PENGELUARAN BEKASI',
        'ADMIN BANK',
        'TOTAL OPERASIONAL',
        'LABA BERSIH',
        'MARGIN %',
        'PEMBELIAN EMAS',
        'BELI STOK MANDIRI',
        'ARUS KAS KELUAR',
        'ARUS KAS BERSIH',
      ],
      rows.map((r) => [
        r.label,
        r.penjualanLM,
        r.penjualanSilver,
        r.penjualanMasak,
        r.penjualanOP,
        r.totalPendapatan,
        r.hppLM,
        r.hppSilver,
        r.hppMasak,
        r.labaKotor,
        r.pengeluaranCash,
        r.pengeluaranBekasi,
        r.biayaAdminBank,
        r.totalOperasional,
        r.labaBersih,
        r.marginPersen.toFixed(2),
        r.pembelianEmas,
        r.pembelianStokMandiri,
        r.kasKeluarTotal,
        r.arusKasBersih,
      ])
    );
    downloadTextFile('laporan-laba-rugi-arus-kas-semurni.csv', csv);
  };

  const exportKasMasukCSV = () => {
    const csv = buildCSVContent(
      ['TANGGAL', 'SUMBER', 'KODE', 'KETERANGAN', 'PEMBELI / PIHAK', 'NOMINAL KAS MASUK'],
      filteredKasMasuk.map((it) => [
        formatDateID(it.tanggal),
        it.sourceLabel,
        it.kode,
        it.keterangan,
        it.pihak,
        it.nominal,
      ])
    );
    downloadTextFile('rincian-kas-masuk-semurni.csv', csv);
  };

  const sourceCount = (key: KasMasukSourceKey) =>
    kasMasuk.bySource.find((s) => s.key === key)?.count || 0;

  return (
    <div className="space-y-5">
      {/* Header actions */}
      <div className="no-print flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E6DFD0] bg-white px-5 py-3.5">
        <div>
          <p className="text-[13.5px] font-bold text-[#1A1610]">
            Rekap Laba Rugi Realisasi & Arus Kas Bulanan
          </p>
          <p className="text-[12px] text-[#7D7058]">
            Dihitung otomatis dari penjualan LM, Silver King, Catatan Masak, Jual O:P, pembelian emas, admin bank, serta pengeluaran Cash & Bekasi.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <MagneticButton
            onClick={exportCSV}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#DED6C5] bg-[#F5F1E8] px-3.5 text-[12px] font-semibold text-[#1A1610] hover:bg-[#EAE2D1]"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </MagneticButton>
          <MagneticButton
            onClick={() => window.print()}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#16120B] px-3.5 text-[12px] font-bold text-[#F4D078] hover:bg-[#2A2215]"
          >
            <Printer className="h-3.5 w-3.5" />
            Cetak Laporan
          </MagneticButton>
        </div>
      </div>

      {/* Summary KPI strip */}
      <ScrollReveal>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-[#2C2314] bg-[#16120B] p-5 text-[#FCF6E6]">
            <p className="text-[12px] font-semibold text-[#D8C59B]">Total Pendapatan (Kas Masuk)</p>
            <p className="font-num mt-2 text-[24px] font-semibold text-white">
              {formatRupiah(totals.totalPendapatan)}
            </p>
            <p className="font-num mt-1 text-[11px] text-[#BFB397]">
              LM {formatCompactRupiah(totals.penjualanLM)} · Silver {formatCompactRupiah(totals.penjualanSilver)} · Masak {formatCompactRupiah(totals.penjualanMasak)} · O:P {formatCompactRupiah(totals.penjualanOP)}
            </p>
          </div>

          <div className="rounded-2xl border border-[#E6DFD0] bg-white p-5">
            <p className="text-[12px] font-semibold text-[#5C513D]">Laba Kotor Realisasi</p>
            <p
              className={`font-num mt-2 text-[24px] font-semibold ${
                totals.labaKotor >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'
              }`}
            >
              {totals.labaKotor >= 0 ? '+' : ''}
              {formatRupiah(totals.labaKotor)}
            </p>
            <p className="font-num mt-1 text-[11.5px] text-[#7D7058]">
              HPP barang terjual: {formatRupiah(totals.totalHPP)}
            </p>
          </div>

          <div className="rounded-2xl border border-[#E6DFD0] bg-white p-5">
            <p className="text-[12px] font-semibold text-[#5C513D]">Total Biaya Operasional</p>
            <p className="font-num mt-2 text-[24px] font-semibold text-[#B91C1C]">
              {formatRupiah(totals.totalOperasional)}
            </p>
            <p className="font-num mt-1 text-[11.5px] text-[#7D7058]">
              Cash {formatCompactRupiah(totals.pengeluaranCash)} · Bekasi {formatCompactRupiah(totals.pengeluaranBekasi)} · Admin {formatCompactRupiah(totals.biayaAdminBank)}
            </p>
          </div>

          <div className="rounded-2xl border border-[#E6DFD0] bg-white p-5">
            <p className="text-[12px] font-semibold text-[#5C513D]">Laba Bersih Realisasi</p>
            <p
              className={`font-num mt-2 text-[24px] font-semibold ${
                totals.labaBersih >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'
              }`}
            >
              {totals.labaBersih >= 0 ? '+' : ''}
              {formatRupiah(totals.labaBersih)}
            </p>
            <p className="mt-1 flex items-center gap-1 text-[11.5px] text-[#7D7058]">
              {totals.labaBersih >= 0 ? (
                <TrendingUp className="h-3.5 w-3.5 text-[#16794B]" />
              ) : (
                <TrendingDown className="h-3.5 w-3.5 text-[#B91C1C]" />
              )}
              Margin bersih <span className="font-num font-semibold">{formatPercent(totals.marginPersen)}</span>
            </p>
          </div>
        </div>
      </ScrollReveal>

      {/* Chart + Cashflow Breakdown */}
      <ScrollReveal delayMs={60}>
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-3">
          <div className="rounded-2xl border border-[#E6DFD0] bg-white p-5 xl:col-span-2">
            <h3 className="text-[14px] font-bold text-[#1A1610]">Grafik Laba Rugi per Bulan</h3>
            <p className="mb-4 text-[12px] text-[#7D7058]">
              Perbandingan pendapatan realisasi, biaya operasional, dan laba bersih
            </p>
            <div className="h-[240px] w-full">
              {chartData.length === 0 ? (
                <div className="flex h-full items-center justify-center rounded-xl border border-dashed border-[#DED6C5] text-[13px] text-[#7D7058]">
                  Belum ada data transaksi bulanan.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#EFE8DA" vertical={false} />
                    <XAxis dataKey="bulan" tick={{ fontSize: 11.5, fill: '#5C513D' }} axisLine={{ stroke: '#E6DFD0' }} tickLine={false} />
                    <YAxis tickFormatter={(v) => `${Math.round(v / 1_000_000)}jt`} tick={{ fontSize: 11, fill: '#5C513D' }} axisLine={false} tickLine={false} width={48} />
                    <Tooltip
                      formatter={(val: unknown) => formatRupiah(Number(val) || 0)}
                      contentStyle={{ backgroundColor: '#16120B', border: 'none', borderRadius: '10px', color: '#FCF6E6', fontSize: '12px' }}
                    />
                    <Legend wrapperStyle={{ fontSize: '12px' }} />
                    <Bar dataKey="Pendapatan" name="Pendapatan" fill="#B88719" radius={[5, 5, 0, 0]} maxBarSize={42} isAnimationActive={false} />
                    <Bar dataKey="Pengeluaran" name="Biaya Operasional" fill="#B91C1C" radius={[5, 5, 0, 0]} maxBarSize={42} isAnimationActive={false} />
                    <Bar dataKey="LabaBersih" name="Laba Bersih" fill="#16794B" radius={[5, 5, 0, 0]} maxBarSize={42} isAnimationActive={false} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-[#E6DFD0] bg-white p-5">
            <h3 className="text-[14px] font-bold text-[#1A1610]">Ringkasan Arus Kas</h3>
            <p className="mb-3 text-[12px] text-[#7D7058]">Posisi uang masuk vs uang keluar</p>
            <dl className="space-y-2 text-[12.5px]">
              <div className="border-b border-[#F2ECE0] pb-2.5">
                <div className="flex justify-between font-semibold">
                  <dt className="text-[#1A1610]">Kas Masuk (Penjualan)</dt>
                  <dd className="font-num text-[#16794B]">+{formatRupiah(totals.totalPendapatan)}</dd>
                </div>
                <div className="mt-1.5 space-y-1 pl-3 text-[11.5px]">
                  <div className="flex justify-between text-[#5C513D]">
                    <span>• Stock LM ({sourceCount('LM')} terjual)</span>
                    <span className="font-num font-medium text-[#16794B]">
                      {formatRupiah(totals.penjualanLM)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#5C513D]">
                    <span>• Silver King ({sourceCount('SILVER')} terjual)</span>
                    <span className="font-num font-medium text-[#16794B]">
                      {formatRupiah(totals.penjualanSilver)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#5C513D]">
                    <span>• Catatan Masak ({sourceCount('MASAK')} batch)</span>
                    <span className="font-num font-medium text-[#16794B]">
                      {formatRupiah(totals.penjualanMasak)}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#5C513D]">
                    <span>• Jual O:P Sheet 1 ({sourceCount('OP')} item)</span>
                    <span className="font-num font-medium text-[#16794B]">
                      {formatRupiah(totals.penjualanOP)}
                    </span>
                  </div>
                </div>
              </div>
              <div className="flex justify-between border-b border-[#F2ECE0] pb-2">
                <dt className="text-[#5C513D]">Pembelian Emas (Sheet 1)</dt>
                <dd className="font-num font-medium text-[#B91C1C]">-{formatRupiah(totals.pembelianEmas)}</dd>
              </div>
              <div className="flex justify-between border-b border-[#F2ECE0] pb-2">
                <dt className="text-[#5C513D]">Beli Stok LM/Silver Mandiri</dt>
                <dd className="font-num font-medium text-[#B91C1C]">-{formatRupiah(totals.pembelianStokMandiri)}</dd>
              </div>
              <div className="flex justify-between border-b border-[#F2ECE0] pb-2">
                <dt className="text-[#5C513D]">Pengeluaran Cash + Bekasi</dt>
                <dd className="font-num font-medium text-[#B91C1C]">
                  -{formatRupiah(totals.pengeluaranCash + totals.pengeluaranBekasi)}
                </dd>
              </div>
              <div className="flex justify-between border-b border-[#F2ECE0] pb-2">
                <dt className="text-[#5C513D]">Biaya Admin Bank</dt>
                <dd className="font-num font-medium text-[#B91C1C]">-{formatRupiah(totals.biayaAdminBank)}</dd>
              </div>
              <div className="flex justify-between pt-1 text-[13.5px] font-bold">
                <dt className="text-[#1A1610]">Arus Kas Bersih</dt>
                <dd className={`font-num ${totals.arusKasBersih >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'}`}>
                  {totals.arusKasBersih >= 0 ? '+' : ''}
                  {formatRupiah(totals.arusKasBersih)}
                </dd>
              </div>
            </dl>
            {cashSum.totalTambahSaldo > 0 && (
              <p className="mt-3 rounded-lg bg-[#FAF7F0] px-2.5 py-2 text-[10.5px] leading-relaxed text-[#6B5F49] ring-1 ring-[#EAE2D1]">
                Catatan: Mutasi <strong className="text-[#3C3325]">Tambah Saldo / Tarik Tunai</strong> di Pengeluaran Cash ({formatRupiah(cashSum.totalTambahSaldo)}) adalah perputaran kas internal, bukan pendapatan penjualan.
              </p>
            )}
          </div>
        </div>
      </ScrollReveal>

      {/* Rincian Sumber Kas Masuk */}
      <ScrollReveal delayMs={80}>
        <section className="overflow-hidden rounded-xl border border-[#E6DFD0] bg-white">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EFE8DA] px-5 py-3.5">
            <div>
              <h2 className="text-[14px] font-bold text-[#1A1610]">
                Rincian Sumber Kas Masuk ({kasMasuk.totalCount} transaksi)
              </h2>
              <p className="text-[11.5px] text-[#7D7058]">
                Daftar lengkap asal kas masuk yang membentuk Total Pendapatan {formatRupiah(kasMasuk.totalNominal)}
              </p>
            </div>
            <button
              type="button"
              onClick={exportKasMasukCSV}
              className="no-print inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#DED6C5] bg-[#FAF7F0] px-3 text-[11.5px] font-semibold text-[#3C3325] hover:bg-[#EFE8DA]"
            >
              <Download className="h-3.5 w-3.5" />
              Export Rincian
            </button>
          </div>

          {/* Per-source summary cards */}
          <div className="grid grid-cols-1 gap-3 border-b border-[#F2ECE0] bg-[#FDFBF7] px-5 py-4 sm:grid-cols-2 xl:grid-cols-4">
            {kasMasuk.bySource.map((src) => {
              const active = sourceFilter === src.key;
              return (
                <button
                  key={src.key}
                  type="button"
                  onClick={() => setSourceFilter(active ? 'ALL' : src.key)}
                  className={`rounded-xl border p-3.5 text-left transition ${
                    active
                      ? 'border-[#B88719] bg-[#FCF6E6] ring-1 ring-[#B88719]'
                      : 'border-[#E6DFD0] bg-white hover:border-[#C99B34]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-bold text-[#3C3325]">{src.label}</span>
                    <span className="font-num text-[10.5px] font-semibold text-[#7D7058]">
                      {src.count} trx · {formatPercent(src.percent, 1)}
                    </span>
                  </div>
                  <p className="font-num mt-1.5 text-[16px] font-bold text-[#16794B]">
                    {formatRupiah(src.total)}
                  </p>
                  <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EFE8DA]">
                    <div
                      className={`h-full rounded-full ${SOURCE_BAR_COLOR[src.key]}`}
                      style={{ width: `${Math.min(100, Math.max(0, src.percent))}%` }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Filter strip */}
          <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[#F2ECE0] px-5 py-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: 'ALL', label: `Semua (${kasMasuk.totalCount})` },
                  ...kasMasuk.bySource.map((s) => ({
                    key: s.key,
                    label: `${s.label} (${s.count})`,
                  })),
                ] as Array<{ key: 'ALL' | KasMasukSourceKey; label: string }>
              ).map((tab) => {
                const isSelected = sourceFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setSourceFilter(tab.key)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-bold transition ${
                      isSelected
                        ? 'bg-[#16120B] text-[#F4D078]'
                        : 'bg-[#F5F1E8] text-[#5C513D] hover:bg-[#EAE2D1]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <span className="font-num text-[11.5px] font-semibold text-[#5C513D]">
              Subtotal tampil: <strong className="text-[#16794B]">{formatRupiah(filteredKasMasukTotal)}</strong>
            </span>
          </div>

          {filteredKasMasuk.length === 0 ? (
            <div className="px-5 py-10 text-center text-[12.5px] text-[#7D7058]">
              Belum ada transaksi kas masuk untuk sumber ini.
            </div>
          ) : (
            <div className="table-scroll max-h-[380px] overflow-auto">
              <table className="w-full min-w-[780px] text-[12px]">
                <thead className="sticky top-0 z-10 bg-[#FAF7F0]">
                  <tr className="border-b border-[#E6DFD0] text-left text-[10.5px] font-bold text-[#5C513D]">
                    <th className="px-4 py-2.5">TANGGAL</th>
                    <th className="px-3 py-2.5">SUMBER</th>
                    <th className="px-3 py-2.5">KODE</th>
                    <th className="px-3 py-2.5">KETERANGAN</th>
                    <th className="px-3 py-2.5">PEMBELI / PIHAK</th>
                    <th className="px-4 py-2.5 text-right">KAS MASUK</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F2ECE0]">
                  {filteredKasMasuk.map((it) => (
                    <tr key={it.id} className="hover:bg-[#FCF9F2]">
                      <td className="font-num whitespace-nowrap px-4 py-2.5 text-[#5C513D]">
                        {formatDateID(it.tanggal)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5">
                        <span
                          className={`inline-flex rounded-md px-2 py-0.5 text-[10.5px] font-bold ring-1 ${SOURCE_BADGE_STYLE[it.source]}`}
                        >
                          {it.sourceLabel}
                        </span>
                      </td>
                      <td className="font-num whitespace-nowrap px-3 py-2.5 font-semibold text-[#1A1610]">
                        {it.kode}
                      </td>
                      <td className="px-3 py-2.5 text-[#3C3325]">{it.keterangan}</td>
                      <td className="whitespace-nowrap px-3 py-2.5 text-[#5C513D]">{it.pihak}</td>
                      <td className="font-num whitespace-nowrap px-4 py-2.5 text-right font-bold text-[#16794B]">
                        +{formatRupiah(it.nominal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-[#E6DFD0] bg-[#FAF7F0] text-[12.5px] font-bold">
                    <td colSpan={5} className="px-4 py-2.5 text-[#1A1610]">
                      Total Kas Masuk {sourceFilter === 'ALL' ? '(Semua Sumber)' : `(${filteredKasMasuk.length} transaksi)`}
                    </td>
                    <td className="font-num whitespace-nowrap px-4 py-2.5 text-right text-[#16794B]">
                      +{formatRupiah(filteredKasMasukTotal)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>
      </ScrollReveal>

      {/* Detailed Monthly Table */}
      <ScrollReveal delayMs={100}>
        <section className="overflow-hidden rounded-xl border border-[#E6DFD0] bg-white">
          <div className="border-b border-[#EFE8DA] px-5 py-3.5">
            <h2 className="text-[14px] font-bold text-[#1A1610]">Rincian Laba Rugi per Bulan</h2>
          </div>
          <div className="table-scroll overflow-x-auto">
            <table className="w-full min-w-[920px] text-[12px]">
              <thead>
                <tr className="border-b border-[#E6DFD0] bg-[#FAF7F0] text-left text-[10.5px] font-bold text-[#5C513D]">
                  <th className="px-3 py-2.5">BULAN</th>
                  <th className="px-3 py-2.5 text-right">PENDAPATAN</th>
                  <th className="px-3 py-2.5 text-right">HPP TERJUAL</th>
                  <th className="px-3 py-2.5 text-right">LABA KOTOR</th>
                  <th className="px-3 py-2.5 text-right">OPERASIONAL</th>
                  <th className="px-3 py-2.5 text-right">LABA BERSIH</th>
                  <th className="px-3 py-2.5 text-right">MARGIN</th>
                  <th className="px-3 py-2.5 text-right">BELI EMAS + STOK</th>
                  <th className="px-3 py-2.5 text-right">KAS BERSIH</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F2ECE0]">
                {rows.map((r) => (
                  <tr key={r.monthKey} className="hover:bg-[#FCF9F2]">
                    <td className="whitespace-nowrap px-3 py-2.5 font-bold text-[#1A1610]">{r.label}</td>
                    <td className="font-num whitespace-nowrap px-3 py-2.5 text-right">{formatRupiah(r.totalPendapatan)}</td>
                    <td className="font-num whitespace-nowrap px-3 py-2.5 text-right text-[#6B5F49]">{formatRupiah(r.totalHPP)}</td>
                    <td className={`font-num whitespace-nowrap px-3 py-2.5 text-right font-semibold ${r.labaKotor >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'}`}>
                      {formatRupiah(r.labaKotor)}
                    </td>
                    <td className="font-num whitespace-nowrap px-3 py-2.5 text-right text-[#B91C1C]">{formatRupiah(r.totalOperasional)}</td>
                    <td className={`font-num whitespace-nowrap px-3 py-2.5 text-right font-bold ${r.labaBersih >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'}`}>
                      {r.labaBersih >= 0 ? '+' : ''}
                      {formatRupiah(r.labaBersih)}
                    </td>
                    <td className="font-num whitespace-nowrap px-3 py-2.5 text-right">{formatPercent(r.marginPersen, 1)}</td>
                    <td className="font-num whitespace-nowrap px-3 py-2.5 text-right">{formatRupiah(r.pembelianEmas + r.pembelianStokMandiri)}</td>
                    <td className={`font-num whitespace-nowrap px-3 py-2.5 text-right font-semibold ${r.arusKasBersih >= 0 ? 'text-[#16794B]' : 'text-[#B91C1C]'}`}>
                      {r.arusKasBersih >= 0 ? '+' : ''}
                      {formatRupiah(r.arusKasBersih)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </ScrollReveal>
    </div>
  );
}
