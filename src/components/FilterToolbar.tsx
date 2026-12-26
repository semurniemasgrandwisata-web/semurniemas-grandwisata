import React, { useRef } from 'react';
import { Download, Search, Upload, X } from 'lucide-react';
import { FilterCriteria } from '../types/ledger';
import { MagneticButton } from './MagneticButton';

interface FilterToolbarProps {
  draft: FilterCriteria;
  onChangeDraft: (next: FilterCriteria) => void;
  onApply: () => void;
  onReset: () => void;
  onExportCSV: () => void;
  onImportCSV?: (file: File) => void;
  placeholder?: string;
}

export function FilterToolbar({
  draft,
  onChangeDraft,
  onApply,
  onReset,
  onExportCSV,
  onImportCSV,
  placeholder = 'Cari tanggal, kategori, keterangan, no. nota, metode bayar, rekening...',
}: FilterToolbarProps) {
  const fileRef = useRef<HTMLInputElement>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onApply();
  };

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
                  tanggalMulai: '',
                  tanggalAkhir: '',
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
                onClick={onReset}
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
    </form>
  );
}
