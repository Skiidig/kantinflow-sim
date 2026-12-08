import { ApiError } from '../api-error.mjs';
import { OPERATIONAL_TIMEZONE } from './format.mjs';

// Kode batch otomatis: NAMA_BARANG-YYYYMMDD-HHMM (WITA), disusul suffix -1, -2, ... saat menit sama.
const NAME_LIMIT = 20;
const MAX_SUFFIX_ATTEMPTS = 1000;

const timestampFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: OPERATIONAL_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

// UPPERCASE, spasi -> underscore, karakter selain huruf/angka/underscore dibuang, maks 20 karakter.
export function sanitizeBatchName(name) {
  const segment = String(name ?? '')
    .toUpperCase()
    .replace(/\s+/gu, '_')
    .replace(/[^A-Z0-9_]/gu, '')
    .replace(/^_+|_+$/gu, '')
    .slice(0, NAME_LIMIT)
    .replace(/^_+|_+$/gu, '');
  return segment || 'BARANG';
}

export function buildBatchCodeBase(name, date = new Date()) {
  const parts = timestampFormatter.formatToParts(date);
  const part = (type) => parts.find((piece) => piece.type === type)?.value ?? '';
  const stamp = `${part('year')}${part('month')}${part('day')}-${part('hour')}${part('minute')}`;
  return `${sanitizeBatchName(name)}-${stamp}`;
}

// Kembalikan base bila belum dipakai, atau base-1, base-2, ... bila sudah ada di collection batches.
export async function resolveBatchCode(db, base, session) {
  const batches = db.collection('batches');
  for (let attempt = 0; attempt <= MAX_SUFFIX_ATTEMPTS; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${attempt}`;
    const existing = await batches.findOne(
      { batchCode: candidate },
      { session, projection: { _id: 1 } },
    );
    if (!existing) return candidate;
  }
  throw new ApiError(409, 'BATCH_CODE_CONFLICT', {
    batchCode: 'Kode batch otomatis untuk menit ini sudah penuh',
  });
}
