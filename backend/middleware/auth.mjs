import jwt from 'jsonwebtoken';
import { ObjectId } from 'mongodb';
import { ApiError } from '../api-error.mjs';
import { isTokenRevoked } from '../lib/token-revocation.mjs';

export const ROLES = Object.freeze({
  ADMIN: 'admin',
  PETUGAS: 'petugas',
});

const JTI_PATTERN = /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/iu;

export function createAuthenticate({ db, jwtSecret, ignoreRevocation = false }) {
  return async function authenticate(req, res, next) {
    const token = /^Bearer (\S+)$/iu.exec(req.get('Authorization') ?? '')?.[1];
    let claims;
    try {
      claims = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] });
    } catch {
      throw new ApiError(401, 'UNAUTHENTICATED');
    }
    if (typeof claims.sub !== 'string' || !/^[a-f0-9]{24}$/iu.test(claims.sub)) {
      throw new ApiError(401, 'UNAUTHENTICATED');
    }

    const actorId = new ObjectId(claims.sub);
    const actor = await db.collection('users').findOne({ _id: actorId, isActive: true });
    if (!actor) throw new ApiError(401, 'UNAUTHENTICATED');

    // Token lama (tanpa jti) tetap diterima sampai exp; token baru dapat dicabut
    // per sesi melalui POST /auth/logout.
    const jti = typeof claims.jti === 'string' && JTI_PATTERN.test(claims.jti)
      ? claims.jti
      : null;
    // Logout memakai authenticate dengan ignoreRevocation agar pengulangan logout
    // tetap 204; ini tidak pernah memberi akses kembali ke endpoint lain.
    if (!ignoreRevocation && jti && await isTokenRevoked(db, jti)) {
      throw new ApiError(401, 'UNAUTHENTICATED');
    }

    req.actorId = actorId;
    req.actor = actor;
    req.tokenJti = jti;
    req.tokenExpiresAt = typeof claims.exp === 'number' ? new Date(claims.exp * 1000) : null;
    next();
  };
}

export function authorize(...allowedRoles) {
  return function requireRole(req, res, next) {
    if (!req.actor) throw new ApiError(401, 'UNAUTHENTICATED');
    if (!allowedRoles.includes(req.actor.role)) {
      throw new ApiError(403, 'FORBIDDEN');
    }
    next();
  };
}
