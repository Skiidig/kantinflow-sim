import assert from 'node:assert/strict';
import test from 'node:test';
import { LOGOUT_ENDPOINT, logoutFailureMessage, logoutOutcome } from './logout.js';

test('logout uses the exact backend endpoint', () => {
  assert.equal(LOGOUT_ENDPOINT, '/api/v1/auth/logout');
});

test('204 success is a revocation', () => {
  assert.equal(logoutOutcome(null), 'revoked');
});

test('401 expired/invalid and 404 legacy backend are already-invalid, not server failures', () => {
  assert.equal(logoutOutcome({ status: 401, code: 'UNAUTHENTICATED' }), 'already-invalid');
  assert.equal(logoutOutcome({ status: 404 }), 'already-invalid');
});

test('network errors, 5xx and unexpected statuses are revocation failures', () => {
  assert.equal(logoutOutcome({ name: 'NetworkError' }), 'failed');
  assert.equal(logoutOutcome({ status: 500 }), 'failed');
  assert.equal(logoutOutcome({ status: 400 }), 'failed');
});

test('failure message names the local-clear guarantee', () => {
  assert.match(logoutFailureMessage(), /Sesi lokal dihapus/);
});
