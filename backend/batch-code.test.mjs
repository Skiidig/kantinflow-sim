import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildBatchCodeBase, resolveBatchCode, sanitizeBatchName } from './lib/batch-code.mjs';

function fakeDb(existingCodes) {
  return {
    collection(name) {
      assert.equal(name, 'batches');
      return {
        async findOne({ batchCode }) {
          return existingCodes.includes(batchCode) ? { _id: 'stub' } : null;
        },
      };
    },
  };
}

test('sanitizeBatchName memakai huruf besar, underscore, dan maksimum 20 karakter', () => {
  assert.equal(sanitizeBatchName('Kopi Arabika'), 'KOPI_ARABIKA');
  assert.equal(sanitizeBatchName('  Susu   Kotak Full Cream  '), 'SUSU_KOTAK_FULL_CREA');
  assert.equal(sanitizeBatchName('Es Teh Manis!'), 'ES_TEH_MANIS');
  assert.equal(sanitizeBatchName('A_B'), 'A_B');
  assert.equal(sanitizeBatchName('!!!'), 'BARANG');
  assert.equal(sanitizeBatchName(undefined), 'BARANG');
});

test('buildBatchCodeBase memakai tanggal dan menit WITA', () => {
  assert.equal(
    buildBatchCodeBase('Kopi Arabika', new Date('2026-12-08T06:35:00.000Z')),
    'KOPI_ARABIKA-20261208-1435',
  );
  // Tengah malam WITA tetap menulis jam 00, bukan 24.
  assert.equal(
    buildBatchCodeBase('Susu', new Date('2026-12-07T16:00:00.000Z')),
    'SUSU-20261208-0000',
  );
});

test('resolveBatchCode menambahkan suffix saat base sudah dipakai', async () => {
  const base = 'KOPI_ARABIKA-20261208-1435';

  assert.equal(await resolveBatchCode(fakeDb([]), base), base);
  assert.equal(await resolveBatchCode(fakeDb([base]), base), `${base}-1`);
  assert.equal(await resolveBatchCode(fakeDb([base, `${base}-1`]), base), `${base}-2`);
});
