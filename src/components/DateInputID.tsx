import React, { useEffect, useRef, useState } from 'react';
import { Calendar } from 'lucide-react';
import { ddmmyyyyToISO, formatDateID } from '../utils/formatters';

interface DateInputIDProps {
  id?: string;
  name?: string;
  value: string; // Internal ISO format: YYYY-MM-DD or ''
  onChange: (isoDate: string) => void;
  required?: boolean;
  disabled?: boolean;
  ariaLabel?: string;
  placeholder?: string;
  className?: string;
  buttonClassName?: string;
}

function isValidISODate(iso: string): boolean {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const dt = new Date(year, month - 1, day);
  return (
    dt.getFullYear() === year &&
    dt.getMonth() === month - 1 &&
    dt.getDate() === day
  );
}

function maskDigitsToDDMMYYYY(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/**
 * Date input that always displays and parses numeric DD/MM/YYYY (e.g. 01/12/2026)
 * regardless of OS or browser locale, while keeping YYYY-MM-DD internally.
 */
export function DateInputID({
  id,
  name,
  value,
  onChange,
  required,
  disabled,
  ariaLabel,
  placeholder = 'DD/MM/YYYY',
  className = '',
  buttonClassName = '',
}: DateInputIDProps) {
  const [display, setDisplay] = useState<string>(() => (value ? formatDateID(value) : ''));
  const pickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const formatted = value ? formatDateID(value) : '';
    setDisplay((prev) => {
      if (!value) return '';
      if (prev === formatted) return prev;
      return formatted;
    });
  }, [value]);

  const commitParsed = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) {
      onChange('');
      return;
    }
    const iso = ddmmyyyyToISO(trimmed);
    if (iso && isValidISODate(iso)) {
      onChange(iso);
      setDisplay(formatDateID(iso));
    }
  };

  const handleTextChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    if (!raw.trim()) {
      setDisplay('');
      onChange('');
      return;
    }

    // Handle full pasted ISO or named date directly
    if (/^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
      const iso = raw.trim();
      if (isValidISODate(iso)) {
        setDisplay(formatDateID(iso));
        onChange(iso);
        return;
      }
    }

    const masked = maskDigitsToDDMMYYYY(raw);
    setDisplay(masked);

    if (masked.length === 10) {
      const iso = ddmmyyyyToISO(masked);
      if (iso && isValidISODate(iso)) {
        onChange(iso);
      }
    }
  };

  const handleBlur = () => {
    const trimmed = display.trim();
    if (!trimmed) {
      if (value) onChange('');
      return;
    }
    const iso = ddmmyyyyToISO(trimmed);
    if (iso && isValidISODate(iso)) {
      setDisplay(formatDateID(iso));
      if (iso !== value) onChange(iso);
    } else {
      // Revert to last valid value
      setDisplay(value ? formatDateID(value) : '');
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').trim();
    if (!pasted) return;
    const iso = ddmmyyyyToISO(pasted);
    if (iso && isValidISODate(iso)) {
      e.preventDefault();
      setDisplay(formatDateID(iso));
      onChange(iso);
    }
  };

  const openPicker = () => {
    const el = pickerRef.current;
    if (!el || disabled) return;
    try {
      if (typeof (el as HTMLInputElement & { showPicker?: () => void }).showPicker === 'function') {
        (el as HTMLInputElement & { showPicker: () => void }).showPicker();
        return;
      }
    } catch {
      // Fallback below
    }
    el.focus();
    el.click();
  };

  return (
    <div className="relative inline-flex w-full items-center">
      <input
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label={ariaLabel}
        placeholder={placeholder}
        maxLength={10}
        required={required}
        disabled={disabled}
        value={display}
        onChange={handleTextChange}
        onBlur={handleBlur}
        onPaste={handlePaste}
        pattern="\d{2}/\d{2}/\d{4}"
        title="Format tanggal: HH/BB/TTTT (contoh: 01/12/2026)"
        className={`font-num w-full pr-8 ${className}`}
      />
      <button
        type="button"
        tabIndex={-1}
        disabled={disabled}
        onClick={openPicker}
        aria-label="Pilih tanggal dari kalender"
        title="Pilih tanggal dari kalender"
        className={`absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-[#7D7058] transition hover:bg-[#EFE8DA] hover:text-[#1A1610] disabled:opacity-40 ${buttonClassName}`}
      >
        <Calendar className="h-3.5 w-3.5" />
      </button>
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value && isValidISODate(value) ? value : ''}
        onChange={(e) => commitParsed(e.target.value)}
        className="pointer-events-none absolute right-0 top-0 h-full w-8 opacity-0"
      />
    </div>
  );
}
