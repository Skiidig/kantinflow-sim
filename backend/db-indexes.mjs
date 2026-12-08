import { ApiError } from './api-error.mjs';
import { prepareReceiptStore } from './receipt-store.mjs';

// Transaksi MongoDB hanya tersedia pada replica set (bukan standalone mongod).
// Pemeriksaan ini dipakai entrypoint lokal dan serverless agar health tidak hijau
// palsu saat operasi stok akan gagal dengan transaksi error.
export async function getTransactionReadiness(client) {
  let hello;
  try {
    hello = await client.db().command({ hello: 1 });
  } catch {
    throw new ApiError(503, 'MONGODB_UNAVAILABLE');
  }
  const setName = typeof hello.setName === 'string' && hello.setName ? hello.setName : null;
  const isWritablePrimary = hello.isWritablePrimary === true;
  return {
    supported: setName !== null && isWritablePrimary,
    setName,
    isWritablePrimary,
  };
}

export async function assertTransactionSupport(client) {
  const readiness = await getTransactionReadiness(client);
  if (!readiness.supported) {
    // Tanpa detail host/URI: pesan tetap dapat dibaca tanpa membocorkan konfigurasi.
    throw new ApiError(503, 'TRANSACTIONS_UNAVAILABLE');
  }
  return readiness;
}

// Kode batch harus unik secara global. Indeks parsial hanya mengikat nilai
// string; batch lama tanpa batchCode tidak dipaksa berubah.
export const BATCH_CODE_INDEX_NAME = 'batchCode_1';
const BATCH_CODE_INDEX_OPTIONS = Object.freeze({
  unique: true,
  partialFilterExpression: { batchCode: { $type: 'string' } },
  name: BATCH_CODE_INDEX_NAME,
});

export async function findDuplicateBatchCodes(db, { limit = 1 } = {}) {
  return db.collection('batches').aggregate([
    { $match: { batchCode: { $type: 'string' } } },
    { $group: { _id: '$batchCode', count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 } } },
    { $limit: limit },
  ]).toArray();
}

export async function verifyBatchCodeUniqueness(db) {
  try {
    const indexes = await db.collection('batches').indexes();
    const index = indexes.find((entry) => entry.name === BATCH_CODE_INDEX_NAME);
    if (!index || index.unique !== true) throw new Error('Indeks batchCode tidak unik');
    return true;
  } catch {
    throw new ApiError(503, 'BATCH_CODE_INDEX_INVALID');
  }
}

// Preflight berhenti sebelum indeks dibuat bila data lama sudah duplikat.
// Tidak ada batch yang diubah namanya; pemilik data harus memutuskan koreksinya.
export async function prepareBatchCodeUniqueness(db) {
  let indexes;
  try {
    indexes = await db.collection('batches').indexes();
  } catch {
    throw new ApiError(503, 'BATCH_CODE_INDEX_INVALID');
  }
  const existing = indexes.find((entry) => entry.name === BATCH_CODE_INDEX_NAME);
  if (existing?.unique === true) return true;
  if (existing) throw new ApiError(503, 'BATCH_CODE_INDEX_INVALID');

  const duplicates = await findDuplicateBatchCodes(db);
  if (duplicates.length > 0) {
    throw new ApiError(503, 'BATCH_CODE_DUPLICATES', {
      batchCode: 'Kode batch duplikat ditemukan; bersihkan data lama sebelum indeks unik dibuat',
    });
  }

  try {
    await db.collection('batches').createIndex(
      { batchCode: 1 },
      BATCH_CODE_INDEX_OPTIONS,
    );
  } catch (err) {
    if (err?.code === 11000) {
      throw new ApiError(503, 'BATCH_CODE_DUPLICATES', {
        batchCode: 'Kode batch duplikat ditemukan saat indeks unik dibuat',
      });
    }
    throw new ApiError(503, 'BATCH_CODE_INDEX_INVALID');
  }

  return verifyBatchCodeUniqueness(db);
}

// Spesifikasi indeks auth yang dipakai throttle dan revokasi. Diverifikasi
// setelah pembuatan agar deploy dengan hak/opsi indeks salah gagal lebih awal.
export const AUTH_INDEX_EXPECTATIONS = Object.freeze([
  Object.freeze({
    collection: 'authRateLimits',
    name: 'scope_1_key_1',
    check: (index) => index.unique === true,
  }),
  Object.freeze({
    collection: 'authRateLimits',
    name: 'expiresAt_1',
    check: (index) => index.expireAfterSeconds === 0,
  }),
  Object.freeze({
    collection: 'tokenRevocations',
    name: 'jti_1',
    check: (index) => index.unique === true,
  }),
  Object.freeze({
    collection: 'tokenRevocations',
    name: 'expiresAt_1',
    check: (index) => index.expireAfterSeconds === 0,
  }),
]);

export async function verifyAuthProvisioning(db) {
  try {
    for (const expected of AUTH_INDEX_EXPECTATIONS) {
      const indexes = await db.collection(expected.collection).indexes();
      const index = indexes.find((entry) => entry.name === expected.name);
      if (!index || !expected.check(index)) {
        throw new Error(`Index ${expected.collection}.${expected.name} tidak sesuai`);
      }
    }
    return true;
  } catch {
    throw new ApiError(503, 'AUTH_STORE_NOT_READY');
  }
}

export async function prepareDatabase(db) {
  await prepareReceiptStore(db);

  await db.collection('users').createIndex(
    { email: 1 },
    { unique: true, partialFilterExpression: { email: { $type: 'string' } } },
  );

  await db.collection('items').createIndex(
    { code: 1 },
    { unique: true, partialFilterExpression: { code: { $type: 'string' } } },
  );

  await db.collection('batches').createIndex({ itemId: 1, expiresOn: 1, receivedOn: 1 });
  await db.collection('batches').createIndex({ expiresOn: 1, remainingQuantity: 1 });
  await prepareBatchCodeUniqueness(db);
  await db.collection('stockTransactions').createIndex({ itemId: 1, recordedAt: -1 });
  await db.collection('stockTransactions').createIndex({ type: 1, recordedAt: -1 });
  await db.collection('stockTransactions').createIndex({ recordedAt: -1 });

  // Auth hardening: penghitung percobaan login bersama lintas instance/serverless.
  await db.collection('authRateLimits').createIndex({ scope: 1, key: 1 }, { unique: true });
  await db.collection('authRateLimits').createIndex(
    { expiresAt: 1 },
    { expireAfterSeconds: 0 },
  );

  // Auth hardening: revokasi token per jti, dibersihkan otomatis saat token kedaluwarsa.
  await db.collection('tokenRevocations').createIndex({ jti: 1 }, { unique: true });
  await db.collection('tokenRevocations').createIndex(
    { expiresAt: 1 },
    { expireAfterSeconds: 0 },
  );

  await verifyAuthProvisioning(db);
}
