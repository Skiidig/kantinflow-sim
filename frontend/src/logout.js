// Contract of the backend: POST /api/v1/auth/logout with a Bearer token.
// 204 = revoked (idempotent on repeat); 401 = token already invalid/expired;
// 404 = older backend without the endpoint; 503 = auth store unavailable.
export const LOGOUT_ENDPOINT = '/api/v1/auth/logout';
export const LOGOUT_TIMEOUT_MS = 5000;

const LOCAL_ONLY_SUFFIX = 'Sesi lokal dihapus; token mungkin tetap berlaku sampai kedaluwarsa.';

function isTimeout(error) {
  return error?.name === 'TimeoutError'
    || error?.name === 'AbortError'
    || error?.cause?.name === 'TimeoutError'
    || error?.cause?.name === 'AbortError';
}

export function logoutResult(error) {
  if (!error) {
    return {
      kind: 'revoked',
      serverRevocation: 'confirmed',
      localOnly: false,
      message: 'Anda sudah keluar.',
    };
  }
  if (error.status === 401) {
    return {
      kind: 'already-invalid',
      serverRevocation: 'confirmed-invalid',
      localOnly: false,
      message: 'Sesi sudah tidak valid di server. Anda sudah keluar.',
    };
  }
  if (error.status === 404) {
    return {
      kind: 'legacy-backend',
      serverRevocation: 'not-confirmed',
      localOnly: true,
      message: `Server tidak mendukung pencabutan token. ${LOCAL_ONLY_SUFFIX}`,
    };
  }
  if (error.status === 503) {
    return {
      kind: 'unavailable',
      serverRevocation: 'not-confirmed',
      localOnly: true,
      message: `Server sedang tidak dapat mencabut token. ${LOCAL_ONLY_SUFFIX}`,
    };
  }
  if (isTimeout(error)) {
    return {
      kind: 'timeout',
      serverRevocation: 'not-confirmed',
      localOnly: true,
      message: `Server tidak merespons saat logout. ${LOCAL_ONLY_SUFFIX}`,
    };
  }
  if (error.status === undefined) {
    return {
      kind: 'network',
      serverRevocation: 'not-confirmed',
      localOnly: true,
      message: `Server tidak dapat dihubungi. ${LOCAL_ONLY_SUFFIX}`,
    };
  }
  return {
    kind: 'failed',
    serverRevocation: 'not-confirmed',
    localOnly: true,
    message: `Server menolak permintaan logout. ${LOCAL_ONLY_SUFFIX}`,
  };
}

// Retained for callers that only need the classification.
export function logoutOutcome(error) {
  return logoutResult(error).kind;
}
