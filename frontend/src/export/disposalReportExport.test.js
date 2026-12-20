import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildDisposalReportCsv,
  buildDisposalReportPdf,
  buildExportFilename,
} from './disposalReportExport.js';

// 2026-12-08T06:35:00.000Z = 2026-12-08 14:35 WITA
const GENERATED_AT = new Date('2026-12-08T06:35:00.000Z');

const CTX = {
  from: '2026-12-01',
  to: '2026-12-08',
  itemLabel: 'K01 — Kopi Arabika',
  actorName: 'Admin Kantin',
  generatedAt: GENERATED_AT,
};

const REPORT = {
  summary: {
    from: '2026-12-01',
    to: '2026-12-08',
    totalEvents: 1,
    totalQuantity: '5.5',
    totalCost: '16500',
  },
  byItem: [
    {
      itemId: 'i1',
      itemCode: 'K01',
      itemName: 'Kopi "Arabika", Special',
      baseUnit: 'kotak',
      totalQuantity: '5.5',
      totalCost: '16500',
      eventCount: 1,
    },
  ],
  byReason: [
    { reason: 'Kedaluwarsa', totalQuantity: '5.5', totalCost: '16500', eventCount: 1 },
  ],
  disposals: [
    {
      transactionId: 't1',
      recordedAt: '2026-12-08T06:35:00.000Z',
      itemId: 'i1',
      itemCode: 'K01',
      itemName: 'Kopi Arabika',
      baseUnit: 'kotak',
      batchId: 'b1',
      batchCode: 'KOPI-20261201-0800',
      expiresOn: '2026-12-10',
      quantity: '5.5',
      unitCost: '3000',
      totalCost: '16500',
      reason: 'Kedaluwarsa',
      actor: { id: 'u1', name: 'Budi', email: 'budi@kantinflow.local' },
    },
  ],
};

const EMPTY_REPORT = {
  summary: { from: null, to: null, totalEvents: 0, totalQuantity: '0', totalCost: '0' },
  byItem: [],
  byReason: [],
  disposals: [],
};

test('CSV carries a UTF-8 BOM and every report section in order', () => {
  const csv = buildDisposalReportCsv(REPORT, CTX);
  assert.ok(csv.startsWith('\uFEFF'), 'CSV harus diawali BOM UTF-8');

  const sections = [
    'KantinFlow SIM - Laporan Biaya Barang Terbuang',
    'Ringkasan\r\nTotal Biaya Terbuang,16500',
    'Ringkasan per Barang\r\nBarang,Kode,Kejadian,Jumlah,Satuan,Total Biaya',
    'Ringkasan per Alasan\r\nAlasan,Kejadian,Jumlah,Total Biaya',
    'Rincian Pembuangan\r\nWaktu,Barang,Kode,Batch,Kedaluwarsa,Jumlah,Satuan,Harga Satuan,Total Biaya,Alasan,Pencatat',
  ];
  let cursor = -1;
  for (const section of sections) {
    const index = csv.indexOf(section);
    assert.ok(index > cursor, `section "${section.slice(0, 30)}…" harus ada dan berurutan`);
    cursor = index;
  }
});

test('CSV records the active filters, WITA timestamps, and raw numeric money', () => {
  const csv = buildDisposalReportCsv(REPORT, CTX);
  assert.ok(csv.includes('Periode,1 Des 2026 s.d. 8 Des 2026'));
  assert.ok(csv.includes('Filter barang,K01 — Kopi Arabika'));
  assert.ok(csv.includes('Penyusun,Admin Kantin'));
  assert.ok(csv.includes('Dibuat pada,"8 Des 2026, 14:35"'), 'waktu cetak mengandung koma sehingga dikutip');
  assert.ok(csv.includes('2026-12-08 14:35'), 'waktu rincian memakai format WITA');
  assert.ok(csv.includes('16500'), 'uang disimpan sebagai angka polos');
  assert.ok(!csv.includes('Rp 16.500'), 'uang tidak diformat rupiah di CSV');
});

test('CSV escapes quotes, commas, and Excel formula payloads', () => {
  const csv = buildDisposalReportCsv(
    {
      ...REPORT,
      byItem: [{ ...REPORT.byItem[0], itemName: 'Kopi "Arabika", Special' }],
      byReason: [{ reason: '=SUM(A1:A9)', totalQuantity: '1', totalCost: '1000', eventCount: 1 }],
    },
    CTX,
  );
  assert.ok(csv.includes('"Kopi ""Arabika"", Special"'), 'kutip ganda & koma harus di-escape');
  assert.ok(csv.includes("'=SUM(A1:A9)"), 'sel formula Excel diberi awalan apostrof');
});

test('CSV of an empty report still renders headers without crashing', () => {
  const csv = buildDisposalReportCsv(EMPTY_REPORT, { ...CTX, from: '', to: '', itemLabel: '' });
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('Periode,Seluruh periode tercatat'));
  assert.ok(csv.includes('Filter barang,Semua barang'));
  assert.ok(csv.includes('Rincian Pembuangan'));
});

test('export filename reflects the active date range and item filter', () => {
  assert.equal(
    buildExportFilename(CTX, 'csv'),
    'laporan-biaya_2026-12-01_2026-12-08_k01-kopi-arabika.csv',
  );
  assert.equal(
    buildExportFilename({ from: '', to: '', itemLabel: '' }, 'pdf'),
    'laporan-biaya_semua-periode_semua-barang.pdf',
  );
  assert.equal(
    buildExportFilename({ from: '2026-12-01', to: '', itemLabel: '' }, 'pdf'),
    'laporan-biaya_2026-12-01_dst_semua-barang.pdf',
  );
  assert.equal(
    buildExportFilename({ from: '', to: '2026-12-08', itemLabel: '' }, 'csv'),
    'laporan-biaya_sd_2026-12-08_semua-barang.csv',
  );
});

test('PDF builds a valid document with page furniture', () => {
  const doc = buildDisposalReportPdf(REPORT, CTX);
  const output = doc.output();
  assert.equal(typeof output, 'string');
  assert.ok(output.startsWith('%PDF'), 'output harus berupa PDF valid');
  assert.ok(doc.internal.getNumberOfPages() >= 1);
});

test('PDF of an empty report still produces a valid document', () => {
  const doc = buildDisposalReportPdf(EMPTY_REPORT, { ...CTX, from: '', to: '', itemLabel: '' });
  assert.ok(doc.output().startsWith('%PDF'));
});
