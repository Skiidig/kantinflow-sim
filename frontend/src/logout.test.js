import assert from 'node:assert/strict';
import test from 'node:test';
import { LOGOUT_ENDPOINT, LOGOUT_TIMEOUT_MS, logoutOutcome, logoutResult } from './logout.js';

test('logout uses the exact backend endpoint with a bounded timeout', () => {
  assert.equal(LOGOUT_ENDPOINT, '/api/v1/auth/logout');
  assert.equal(LOGOUT_TIMEOUT_MS, 5000);
});

test('204 is a confirmed server revocation', () => {
  const result = logoutResult(null);
  assert.equal(result.kind, 'revoked');
  assert.equal(result.serverRevocation, 'confirmed');
  assert.equal(result.localOnly, false);
  assert.match(result.message, /sudah keluar/u);
});

test('401 is already invalid, not an unconfirmed revocation', () => {
  const result = logoutResult({ status: 401, code: 'UNAUTHENTICATED' });
  assert.equal(result.kind, 'already-invalid');
  assert.equal(result.serverRevocation, 'confirmed-invalid');
  assert.equal(result.localOnly, false);
});

test('404 is a legacy backend: local-only, with residual token validity disclosed', () => {
  const result = logoutResult({ status: 404 });
  assert.equal(result.kind, 'legacy-backend');
  assert.equal(result.serverRevocation, 'not-confirmed');
  assert.equal(result.localOnly, true);
  assert.match(result.message, /Sesi lokal dihapus/u);
  assert.match(result.message, /token mungkin tetap berlaku sampai kedaluwarsa/u);
});

test('503 and timeout and network failures are local-only, never claimed as revoked', () => {
  for (const error of [
    { status: 503, code: 'AUTH_STORE_UNAVAILABLE' },
    { name: 'NetworkError', cause: { name: 'TimeoutError' } },
    { name: 'NetworkError', cause: { name: 'TypeError' } },
  ]) {
    const result = logoutResult(error);
    assert.equal(result.serverRevocation, 'not-confirmed');
    assert.equal(result.localOnly, true);
    assert.match(result.message, /Sesi lokal dihapus/u);
    assert.match(result.message, /token mungkin tetap berlaku sampai kedaluwarsa/u);
  }
  assert.equal(logoutResult({ status: 503 }).kind, 'unavailable');
  assert.equal(logoutResult({ name: 'NetworkError', cause: { name: 'TimeoutError' } }).kind, 'timeout');
  assert.equal(logoutResult({ name: 'NetworkError', cause: { name: 'TypeError' } }).kind, 'network');
});

test('other 4xx/5xx responses are failures with residual validity disclosed', () => {
  for (const status of [400, 500]) {
    const result = logoutResult({ status });
    assert.equal(result.kind, 'failed');
    assert.equal(result.serverRevocation, 'not-confirmed');
    assert.equal(result.localOnly, true);
    assert.match(result.message, /token mungkin tetap berlaku sampai kedaluwarsa/u);
  }
});

test('classification helper remains consistent with the structured result', () => {
  assert.equal(logoutOutcome(null), 'revoked');
  assert.equal(logoutOutcome({ status: 401 }), 'already-invalid');
  assert.equal(logoutOutcome({ status: 404 }), 'legacy-backend');
  assert.equal(logoutOutcome({ status: 503 }), 'unavailable');
});
