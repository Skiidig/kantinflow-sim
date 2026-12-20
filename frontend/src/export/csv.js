import { OPERATIONAL_TIMEZONE } from '../format.js';

// Helper bersama untuk semua modul ekspor (laporan biaya & riwayat transaksi).
// Semua fungsi di sini murni (tanpa DOM) sehingga bisa diuji di Node.

// Sel teks yang diawali karakter formula Excel (= + - @) diberi awalan apostrof
// agar tidak dieksekusi saat dibuka di spreadsheet.
export function formulaGuard(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /^[=+\-@]/u.test(text) ? `'${text}` : text;
}

// Sel CSV mengikuti RFC 4180: kutip ganda digandakan, dan sel yang mengandung
// koma/kutip/garis baris atau spasi tepi dibungkus kutip.
export function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/u.test(text) || /^\s|\s$/u.test(text)) {
    return `"${text.replace(/"/gu, '""')}"`;
  }
  return text;
}

export function csvRow(values) {
  return values.map(csvCell).join(',');
}

// Blok section CSV: judul + baris + baris kosong pemisah.
export function sectionBlock(title, rows) {
  return [title, ...rows, ''].join('\r\n');
}

// Angka polos agar bisa dijumlahkan di Excel/spreadsheet.
export function money(value) {
  return String(value ?? '0');
}

// Waktu operasional (WITA) dalam format YYYY-MM-DD HH:MM.
export function witaStamp(iso) {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.valueOf())) return '';
  const parts = {};
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: OPERATIONAL_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

// Nama file aman dari karakter khusus.
export function slug(value) {
  return String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
    .slice(0, 40);
}

// Unduhan file di browser.
export function downloadBlob(filename, blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
