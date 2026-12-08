// Contract of Agent A's backend: POST /api/v1/auth/logout with a Bearer token.
// 204 = revoked (idempotent on repeat); 401 = token already invalid/expired;
// 404 = older backend without the endpoint; other failures are revocation errors.
export const LOGOUT_ENDPOINT = '/api/v1/auth/logout';

export function logoutOutcome(error) {
  if (!error) return 'revoked';
  if (error.status === 401 || error.status === 404) return 'already-invalid';
  return 'failed';
}

export function logoutFailureMessage() {
  return 'Sesi lokal dihapus, tetapi token tidak dapat dicabut di server.';
}
