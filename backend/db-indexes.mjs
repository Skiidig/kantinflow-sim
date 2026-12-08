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
