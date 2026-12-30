import React, { useRef } from 'react';
import { Calendar, Download, Search, Upload, X } from 'lucide-react';
import { FilterCriteria } from '../types/ledger';
import {
  computeDateRangePreset,
  DateRangePreset,
  PaymentFilterKey,
} from '../utils/calculations';
import { DateInputID } from './DateInputID';
import { MagneticButton } from './MagneticButton';

export interface PaymentFilterOption {
  id: PaymentFilterKey;
  label: string;
  count?: number;
  activeCls?: string;
}

interface FilterToolbarProps {
  draft: FilterCriteria;
  onChangeDraft: (next: FilterCriteria) => void;
  onApply: () => void;
  onReset: () => void;
  onExportCSV: () => void;
  onImportCSV?: (file: File) => void;
  placeholder?: string;
  paymentFilter?: PaymentFilterKey;
  onChangePaymentFilter?: (next: PaymentFilterKey) => void;
  paymentOptions?: PaymentFilterOption[];
  paymentLabel?: string;
}

const DATE_PRESETS: { id: DateRangePreset; label: string }[] = [
  { id: 'ALL', label: 'Semua' },
  { id: 'TODAY', label: 'Hari Ini' },
  { id: '7D', label: '7 Hari' },
  { id: 'THIS_MONTH', label: 'Bulan Ini' },
  { id: 'LAST_MONTH', label: 'Bulan Lalu' },
];

export function FilterToolbar({
  draft,
  onChangeDraft,
  onApply,
  onReset,
  onExportCSV,
  onImportCSV,
  placeholder = 'Cari tanggal, kategori, keterangan, no. nota, metode bayar, rekening...',
  paymentFilter = 'ALL',
  onChangePaymentFilter,
  paymentOptions,
  paymentLabel = 'Pembayaran',
}: FilterToolbarProps) {
  const fileRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onApply();
  };

  const activePreset = DATE_PRESETS.find((p) => {
    const r = computeDateRangePreset(p.id);
    return draft.tanggalMulai === r.tanggalMulai && draft.tanggalAkhir === r.tanggalAkhir;
  })?.id;

  const hasAnyQuickFilter = Boolean(
    draft.tanggalMulai || draft.tanggalAkhir || paymentFilter !== 'ALL'
  );

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-[#E6DFD0] bg-white p-4"
    >
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-[260px] flex-1">
          <label
            htmlFor="filter-global-search"
            className="mb-1 block text-[11.5px] font-semibold text-[#5C513D]"
          >
            Cari Global
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9A8C72]" />
            <input
              id="filter-global-search"
              type="text"
              value={draft.query}
              onChange={(e) =>
                onChangeDraft({
                  ...draft,
                  query: e.target.value,
                })
              }
              placeholder={placeholder}
              className="h-10 w-full rounded-lg border border-[#DED6C5] bg-[#FDFBF7] pl-9 pr-9 text-[13px] text-[#1A1610] placeholder:text-[#9E927B] focus:border-[#B88719] focus:outline-none focus:ring-2 focus:ring-[#B88719]/20"
            />
            {draft.query && (
              <button
                type="button"
                aria-label="Hapus pencarian"
                onClick={() => onChangeDraft({ ...draft, query: '' })}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#8A7C64] hover:bg-[#EFE8DA] hover:text-[#1A1610]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <MagneticButton
            type="submit"
            className="h-10 rounded-lg bg-[#B88719] px-4 text-[12.5px] font-bold text-white hover:bg-[#9F710F] whitespace-nowrap"
          >
            Cari
          </MagneticButton>
          <MagneticButton
            type="button"
            onClick={onReset}
            className="h-10 rounded-lg border border-[#DED6C5] bg-[#F4F0E6] px-3.5 text-[12.5px] font-semibold text-[#3C3325] hover:bg-[#EAE3D3] whitespace-nowrap"
          >
            Reset
          </MagneticButton>
          <MagneticButton
            type="button"
            onClick={onExportCSV}
            className="flex h-10 items-center gap-1.5 rounded-lg border border-[#DED6C5] bg-[#F4F0E6] px-3.5 text-[12.5px] font-semibold text-[#3C3325] hover:bg-[#EAE3D3] whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </MagneticButton>
          {onImportCSV && (
            <>
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) onImportCSV(file);
                  e.target.value = '';
                }}
              />
              <MagneticButton
                type="button"
                onClick={() => fileRef.current?.click()}
                className="flex h-10 items-center gap-1.5 rounded-lg border border-[#C99B34]/45 bg-[#FCF8EE] px-3.5 text-[12.5px] font-semibold text-[#7F590C] hover:bg-[#F5EBD2] whitespace-nowrap"
              >
                <Upload className="h-3.5 w-3.5" />
                Import CSV
              </MagneticButton>
            </>
          )}
        </div>
      </div>

      {/* Quick Filter Row: Rentang Tanggal & Metode Pembayaran */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 border-t border-[#EFE8DA] pt-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-0.5 inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-[#7D7058]">
              <Calendar className="h-3.5 w-3.5" />
              Tanggal:
            </span>
            <div className="inline-flex flex-wrap rounded-lg border border-[#E6DFD0] bg-[#FAF7F0] p-0.5">
              {DATE_PRESETS.map((preset) => {
                const isActive = activePreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      const range = computeDateRangePreset(preset.id);
                      onChangeDraft({
                        ...draft,
                        tanggalMulai: range.tanggalMulai,
                        tanggalAkhir: range.tanggalAkhir,
                      });
                    }}
                    className={`h-6 rounded-md px-2 text-[11px] font-semibold transition ${
                      isActive
                        ? 'bg-[#16120B] text-[#F4D078]'
                        : 'text-[#5C513D] hover:bg-[#EFE8DA] hover:text-[#1A1610]'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-[126px]">
                <DateInputID
                  ariaLabel="Tanggal mulai"
                  value={draft.tanggalMulai}
                  onChange={(iso) =>
                    onChangeDraft({ ...draft, tanggalMulai: iso })
                  }
                  className="h-7 rounded-lg border border-[#DED6C5] bg-[#FDFBF7] px-2 text-[11.5px] text-[#1A1610] focus:border-[#B88719] focus:outline-none"
                />
              </div>
              <span className="text-[11px] font-semibold text-[#8A7C64]">s/d</span>
              <div className="w-[126px]">
                <DateInputID
                  ariaLabel="Tanggal akhir"
                  value={draft.tanggalAkhir}
                  onChange={(iso) =>
                    onChangeDraft({ ...draft, tanggalAkhir: iso })
                  }
                  className="h-7 rounded-lg border border-[#DED6C5] bg-[#FDFBF7] px-2 text-[11.5px] text-[#1A1610] focus:border-[#B88719] focus:outline-none"
                />
              </div>
            </div>
          </div>

          {paymentOptions && paymentOptions.length > 0 && onChangePaymentFilter && (
            <>
              <div className="hidden h-5 w-px bg-[#E6DFD0] xl:block" aria-hidden="true" />
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-0.5 text-[11px] font-bold uppercase tracking-wide text-[#7D7058]">
                  {paymentLabel}:
                </span>
                <div className="inline-flex flex-wrap rounded-lg border border-[#E6DFD0] bg-[#FAF7F0] p-0.5">
                  {paymentOptions.map((opt) => {
                    const isActive = paymentFilter === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onChangePaymentFilter(opt.id)}
                        className={`h-6 rounded-md px-2 text-[11px] font-semibold transition ${
                          isActive
                            ? opt.activeCls || 'bg-[#16120B] text-[#F4D078]'
                            : 'text-[#5C513D] hover:bg-[#EFE8DA] hover:text-[#1A1610]'
                        }`}
                      >
                        {opt.label}
                        {opt.count !== undefined && (
                          <span className="font-num ml-1 opacity-80">({opt.count})</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}
        </div>

        {hasAnyQuickFilter && (
          <button
            type="button"
            onClick={() => {
              onChangeDraft({ ...draft, tanggalMulai: '', tanggalAkhir: '' });
              onChangePaymentFilter?.('ALL');
            }}
            className="text-[11.5px] font-semibold text-[#9F710F] underline-offset-2 hover:underline"
          >
            Hapus Filter Cepat
          </button>
        )}
      </div>
    </form>
  );
}
