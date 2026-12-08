import { MongoServerError } from 'mongodb';
import { ApiError } from '../api-error.mjs';

function authStoreError() {
  // Fail-closed: revokasi tidak bisa dibaca/ditulis ⇒ permintaan ditolak,
  // bukan diam-diami diizinkan. Detail DB tidak pernah dikembalikan ke klien.
  return new ApiError(503, 'AUTH_STORE_UNAVAILABLE', undefined, { 'Retry-After': '5' });
}

export async function revokeToken(db, jti, expiresAt) {
  if (typeof jti !== 'string' || jti === '') return false;
  try {
    await db.collection('tokenRevocations').updateOne(
      { jti },
      { $setOnInsert: { jti, expiresAt, revokedAt: new Date() } },
      { upsert: true },
    );
  } catch (err) {
    // Dua logout bersamaan untuk jti yang sama: pemenang sudah mencabut token.
    if (err instanceof MongoServerError && err.code === 11000) return true;
    throw authStoreError();
  }
  return true;
}

export async function isTokenRevoked(db, jti) {
  let doc;
  try {
    doc = await db.collection('tokenRevocations').findOne(
      { jti },
      { projection: { _id: 1 } },
    );
  } catch {
    throw authStoreError();
  }
  return Boolean(doc);
}
