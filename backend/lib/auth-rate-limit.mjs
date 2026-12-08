import { createHash } from 'node:crypto';
import { ApiError } from '../api-error.mjs';

// Nilai konservatif untuk aplikasi akademik: 15 menit, 20 percobaan per IP,
// 20 percobaan per akun. Penghitung disimpan di MongoDB agar berbagi antar
// instance proses maupun instance serverless; TTL menghapus dokumen kedaluwarsa.
export const LOGIN_RATE_LIMIT = Object.freeze({
  windowMs: 15 * 60 * 1000,
  ipLimit: 20,
  accountLimit: 20,
});

function scopeHash(value) {
  return createHash('sha256').update(value).digest('hex');
}

function authStoreError() {
  // Fail-closed: bila store auth tidak dapat diakses, login tidak diizinkan.
  // Kode eksplisit dan Retry-After membantu klien melakukan backoff tanpa
  // mengungkap detail host/URI atau status akun.
  return new ApiError(503, 'AUTH_STORE_UNAVAILABLE', undefined, { 'Retry-After': '5' });
}

export function createLoginRateLimiter({
  db,
  rateLimitByIp = true,
  windowMs = LOGIN_RATE_LIMIT.windowMs,
  ipLimit = LOGIN_RATE_LIMIT.ipLimit,
  accountLimit = LOGIN_RATE_LIMIT.accountLimit,
  now = () => Date.now(),
} = {}) {
  const attempts = db.collection('authRateLimits');

  async function bump(scope, key, at) {
    const current = new Date(at);
    const update = {
      $inc: { count: 1 },
      $setOnInsert: {
        windowStart: current,
        expiresAt: new Date(at + windowMs),
        createdAt: current,
      },
      $set: { updatedAt: current },
    };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        return await attempts.findOneAndUpdate(
          { scope, key, expiresAt: { $gt: current } },
          update,
          { upsert: true, returnDocument: 'after' },
        );
      } catch (err) {
        if (err.code !== 11000 || attempt === 2) throw err;
        // Dokumen lama sudah kedaluwarsa tapi belum dihapus TTL monitor.
        await attempts.deleteOne({ scope, key, expiresAt: { $lte: current } });
      }
    }
    return null;
  }

  function guard(doc, limit, at) {
    if (!doc || doc.count <= limit) return;
    const retryAfter = Math.max(1, Math.ceil((new Date(doc.expiresAt).valueOf() - at) / 1000));
    // Satu bentuk error untuk semua scope: tidak mengungkap keberadaan akun.
    throw new ApiError(429, 'RATE_LIMITED', undefined, {
      'Retry-After': String(retryAfter),
    });
  }

  return {
    async check(req, normalizedEmail) {
      const at = now();
      const accountKey = scopeHash(`account:${normalizedEmail}`);
      // Tanpa proxy tepercaya, req.ip pada serverless adalah IP platform bersama.
      // Memakai bucket IP itu akan memblokir semua pengguna; lebih aman memakai
      // hanya bucket akun daripada mempercayai XFF yang dapat dipalsukan.
      const ipKey = rateLimitByIp ? scopeHash(`ip:${req.ip ?? 'unknown'}`) : null;
      const checks = [bump('account', accountKey, at)];
      if (rateLimitByIp) checks.push(bump('ip', ipKey, at));

      let states;
      try {
        states = await Promise.all(checks);
      } catch {
        throw authStoreError();
      }
      guard(states[0], accountLimit, at);
      if (rateLimitByIp) guard(states[1], ipLimit, at);
      return { ipKey, accountKey };
    },
    async clear(keys) {
      if (!keys) return;
      // Hanya bucket akun milik klien yang boleh dihapus. Bucket IP dipakai
      // bersama oleh semua akun di IP itu dan tidak boleh di-reset oleh login
      // sukses; jika tidak, penyerang dapat bergilir akun untuk menghindari throttle.
      await attempts.deleteOne({ key: keys.accountKey });
    },
  };
}
