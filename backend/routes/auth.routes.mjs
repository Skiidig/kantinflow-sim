import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import { ApiError } from '../api-error.mjs';
import { createLoginRateLimiter } from '../lib/auth-rate-limit.mjs';
import { revokeToken } from '../lib/token-revocation.mjs';
import { verifyPassword } from '../password.mjs';

export function createAuthRouter({
  db,
  jwtSecret,
  tokenTtl = '8h',
  authenticate,
  authenticateLogout = authenticate,
  rateLimiter = createLoginRateLimiter({ db }),
}) {
  const router = Router();

  router.post('/login', async (req, res) => {
    const { email, password } = req.body ?? {};
    const fields = {};
    if (typeof email !== 'string' || email.trim() === '') fields.email = 'Email wajib diisi';
    if (typeof password !== 'string' || password === '') fields.password = 'Password wajib diisi';
    if (Object.keys(fields).length) throw new ApiError(400, 'VALIDATION_ERROR', fields);

    const normalizedEmail = email.trim().toLowerCase();
    // Penghitung ditulis sebelum bcrypt agar serangan CPU juga terbatasi dan
    // berlaku lintas instance (counter disimpan di MongoDB, bukan di memori).
    const limiterState = await rateLimiter.check(req, normalizedEmail);

    const user = await db.collection('users').findOne({ email: normalizedEmail });
    const passwordMatches = await verifyPassword(password, user?.passwordHash);
    // Email tidak dikenal, password salah, dan akun nonaktif sengaja memakai respons yang sama.
    if (!user || !passwordMatches || user.isActive !== true) {
      throw new ApiError(401, 'INVALID_CREDENTIALS');
    }

    const token = jwt.sign(
      { role: user.role, jti: randomUUID() },
      jwtSecret,
      {
        algorithm: 'HS256',
        subject: user._id.toHexString(),
        expiresIn: tokenTtl,
      },
    );
    // Hanya counter akun klien yang dibersihkan; counter IP bersama tetap berlaku.
    // Bersifat best-effort; TTL tetap membersihkan akhirnya.
    try {
      await rateLimiter.clear(limiterState);
    } catch {
      // Jangan mengubah hasil login yang sudah valid.
    }
    res.set('Cache-Control', 'no-store').json({
      data: {
        token,
        user: {
          id: user._id.toHexString(),
          name: user.name ?? null,
          email: user.email,
          role: user.role,
        },
      },
    });
  });

  // Mencabut hanya token yang dipakai (jti), bukan semua sesi pengguna.
  router.post('/logout', authenticateLogout, async (req, res) => {
    await revokeToken(db, req.tokenJti, req.tokenExpiresAt);
    res.status(204).end();
  });

  return router;
}
