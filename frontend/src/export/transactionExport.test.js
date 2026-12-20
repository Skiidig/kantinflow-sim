import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTransactionsCsv,
  buildTransactionExportFilename,
  buildTransactionsPdf,
  getTypeLabel,
} from './transactionExport.js';

// 2026-12-08T06:35:00.000Z = 2026-12-08 14:35 WITA
const GENERATED_AT = new Date('2026-12-08T06:35:00.000Z');

const CTX = {
  from: '2026-12-01',
  to: '2026-12-08',
  itemLabel: 'K01 — Kopi Arabika',
  typeLabel: 'Masuk',
  search: 'KOPI-2026',
  actorName: 'Admin Kantin',
  generatedAt: GENERATED_AT,
  includeCost: true,
};

const TRANSACTIONS = [
  {
    id: 't1',
    type: 'RECEIPT',
    recordedAt: '2026-12-08T06:35:00.000Z',
    item: { code: 'K01', name: 'Kopi "Arabika", Special', baseUnit: 'kotak' },
    actor: { name: 'Budi Santoso', email: 'budi@kantinflow.local', role: 'admin' },
    totalQuantity: '5.5',
    totalCost: '16500',
    reason: '',
    note: '',
    lines: [
      { batchCode: 'KOPI-20261201-0100', expiresOn: '2026-12-10', quantityDelta: '5.5', lineCost: '16500' },
    ],
  },
  {
    id: 't2',
    type: 'USAGE',
    recordedAt: '2026-12-07T03:00:00.000Z',
    item: { code: 'K02', name: 'Susu UHT', baseUnit: 'botol' },
    actor: { name: 'Citra', email: 'citra@kantinflow.local', role: 'petugas' },
    totalQuantity: '2',
    reason: 'Pemakaian harian',
    lines: [
      { batchCode: 'SUSU-20261201-0001', expiresOn: '2026-12-05', quantityDelta: '-2' },
    ],
  },
];

function readSections(csv) {
  return csv.replace(/^\uFEFF/u, '').split('\r\n\r\n').filter(Boolean);
}

test('CSV diawali BOM dan memuat metadata + rincian', () => {
  const csv = buildTransactionsCsv(TRANSACTIONS, CTX);
  assert.ok(csv.startsWith('\uFEFF'), 'harus diawali BOM UTF-8');

  const text = csv.replace(/^\uFEFF/u, '');
  assert.ok(text.includes('KantinFlow SIM - Riwayat Transaksi Stok'));
  assert.ok(text.includes('"Dibuat pada"') || text.includes('Dibuat pada,'));
  assert.ok(text.includes('2026-12-08 14:35'), 'waktu cetak harus WITA');
  assert.ok(text.includes('K01 — Kopi Arabika'), 'filter barang ikut tercatat');
  assert.ok(text.includes('KOPI-2026'), 'pencarian ikut tercatat');
  assert.ok(text.includes('Rincian Transaksi'));
  assert.ok(text.includes('KOPI-20261201-0100'));
  assert.ok(text.includes('SUSU-20261201-0001'));
});

test('CSV: angka polos, sel teks di-escape, dan terhindar dari formula', () => {
  const csv = buildTransactionsCsv(TRANSACTIONS, CTX);
  const text = csv.replace(/^\uFEFF/u, '');

  // Angka biaya tersimpan polos agar bisa dijumlahkan di Excel.
  assert.ok(text.includes(',16500'), 'biaya harus numerik polos');
  // Kutip ganda pada nama barang digandakan (RFC 4180).
  assert.ok(text.includes('Kopi ""Arabika"", Special'));
  // Alasan diawali formula tidak dieksekusi.
  const withFormula = TRANSACTIONS.map((tx) => ({ ...tx, reason: '=SUM(A1:A9)' }));
  const csvFormula = buildTransactionsCsv(withFormula, CTX);
  assert.ok(csvFormula.includes("'=SUM(A1:A9)"));
});

test('CSV tanpa includeCost tidak memuat kolom biaya (untuk petugas)', () => {
  const csv = buildTransactionsCsv(TRANSACTIONS, { ...CTX, includeCost: false });
  const text = csv.replace(/^\uFEFF/u, '');
  const headerLine = text.split('\r\n').find((line) => line.startsWith('Waktu,'));
  assert.ok(headerLine, 'baris header rincian harus ada');
  assert.ok(!headerLine.includes('Total Biaya'), 'kolom biaya tidak boleh ada');
  assert.ok(!text.includes(',16500'), 'nilai biaya tidak boleh bocor');
});

test('CSV laporan kosong tetap valid (hanya metadata + header)', () => {
  const csv = buildTransactionsCsv([], CTX);
  const text = csv.replace(/^\uFEFF/u, '');
  assert.ok(text.includes('Rincian Transaksi'));
  assert.ok(text.includes('Waktu,'));
  assert.ok(!text.includes('KOPI-20261201'));
});

test('Nama file ekspor riwayat', () => {
  assert.equal(
    buildTransactionExportFilename(CTX, 'csv'),
    'riwayat-transaksi_2026-12-01_2026-12-08_masuk_cari-kopi-2026.csv',
  );
  assert.equal(
    buildTransactionExportFilename(
      { from: '', to: '', itemLabel: '', typeLabel: '', search: '' },
      'pdf',
    ),
    'riwayat-transaksi_semua-periode_semua-jenis.pdf',
  );
});

test('Label jenis transaksi', () => {
  assert.equal(getTypeLabel('RECEIPT'), 'Masuk');
  assert.equal(getTypeLabel('USAGE'), 'Keluar (FEFO)');
  assert.equal(getTypeLabel('DISPOSAL'), 'Pembuangan');
  assert.equal(getTypeLabel(''), '—');
});

test('PDF valid dengan data', () => {
  const doc = buildTransactionsPdf(TRANSACTIONS, CTX);
  const base64 = doc.output('datauristring').split(',')[1];
  const bytes = Buffer.from(base64, 'base64');
  assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-');
  assert.ok(doc.internal.getNumberOfPages() >= 1);
});

test('PDF laporan kosong tetap menghasilkan dokumen valid', () => {
  const doc = buildTransactionsPdf([], CTX);
  const base64 = doc.output('datauristring').split(',')[1];
  const bytes = Buffer.from(base64, 'base64');
  assert.equal(bytes.subarray(0, 5).toString('latin1'), '%PDF-');
});
