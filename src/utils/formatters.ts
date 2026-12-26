/**
 * Pure formatting and parsing helpers for Indonesian currency, weights, dates, and CSV.
 */

const rupiahFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const numberIdFormatter = new Intl.NumberFormat('id-ID', {
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export function formatRupiah(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return rupiahFormatter.format(Math.round(safe));
}

export function formatCompactRupiah(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  const abs = Math.abs(safe);
  const sign = safe < 0 ? '-' : '';
  if (abs >= 1_000_000_000) {
    return `${sign}Rp${(abs / 1_000_000_000).toFixed(2).replace('.', ',')} M`;
  }
  if (abs >= 1_000_000) {
    return `${sign}Rp${(abs / 1_000_000).toFixed(1).replace('.', ',')} jt`;
  }
  if (abs >= 1_000) {
    return `${sign}Rp${(abs / 1_000).toFixed(0)} rb`;
  }
  return rupiahFormatter.format(Math.round(safe));
}

export function formatNumberID(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return numberIdFormatter.format(Math.round(safe));
}

export function formatGram(value: number, decimals = 3): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toLocaleString('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} g`;
}

export function formatPercent(value: number, decimals = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${safe.toLocaleString('id-ID', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}%`;
}

/**
 * Parses Indonesian currency like "Rp3.067.350,00" or plain numbers into float.
 */
export function parseIndonesianNumber(raw: string | number | undefined | null): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : 0;
  if (!raw) return 0;
  const cleaned = String(raw)
    .replace(/Rp/gi, '')
    .replace(/\s+/g, '')
    .trim();
  if (!cleaned || cleaned === '-') return 0;

  // Indonesian format uses dot as thousands separator and comma as decimal separator
  if (cleaned.includes(',') && cleaned.includes('.')) {
    const normalized = cleaned.replace(/\./g, '').replace(',', '.');
    const num = Number.parseFloat(normalized);
    return Number.isFinite(num) ? num : 0;
  }
  if (cleaned.includes(',')) {
    const normalized = cleaned.replace(',', '.');
    const num = Number.parseFloat(normalized);
    return Number.isFinite(num) ? num : 0;
  }
  // If multiple dots or dot followed by 3 digits (like "3.000.000")
  if ((cleaned.match(/\./g) || []).length > 1 || /\.\d{3}$/.test(cleaned)) {
    const num = Number.parseFloat(cleaned.replace(/\./g, ''));
    return Number.isFinite(num) ? num : 0;
  }
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

/**
 * Converts DD/MM/YYYY to YYYY-MM-DD (ISO date).
 */
export function ddmmyyyyToISO(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const match = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!match) return '';
  const [, d, m, y] = match;
  return `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
}

/**
 * Formats YYYY-MM-DD into DD/MM/YYYY for Indonesian ledger tables.
 */
export function formatDateID(isoDate: string | undefined): string {
  if (!isoDate) return '-';
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  const [, y, m, d] = match;
  return `${d}/${m}/${y}`;
}

export function formatShortDateID(isoDate: string | undefined): string {
  if (!isoDate) return '-';
  const match = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return isoDate;
  const [, , m, d] = match;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const monthIdx = Number.parseInt(m, 10) - 1;
  return `${Number.parseInt(d, 10)} ${months[monthIdx] || m}`;
}

export function formatTimestampID(isoString: string): string {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '-';
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const yyyy = d.getFullYear();
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${dd}/${mm}/${yyyy} ${hh}:${mi}:${ss}`;
}

export function getTodayISO(): string {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

/**
 * Parses karat strings such as "22", "24*", "17", "99,99(2023-2024)", "99,99(2023-2024"
 * into estimated purity percentage (0..100).
 */
export function parseKadarPurityPercent(kadarRaw: string): number {
  const s = String(kadarRaw || '').trim();
  if (!s) return 0;
  if (s.includes('99,99') || s.includes('99.99')) return 99.99;
  const numericMatch = s.match(/(\d+(?:[.,]\d+)?)/);
  if (!numericMatch) return 0;
  const value = Number.parseFloat(numericMatch[1].replace(',', '.'));
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value > 24) return Math.min(100, value);
  return Math.min(100, (value / 24) * 100);
}

/**
 * Safe CSV parser supporting double-quoted fields containing commas.
 */
export function parseCSVLine(line: string): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

export function buildCSVContent(headers: string[], rows: Array<Array<string | number>>): string {
  const escapeCell = (val: string | number) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  return [
    headers.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ].join('\r\n');
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/csv;charset=utf-8;') {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
