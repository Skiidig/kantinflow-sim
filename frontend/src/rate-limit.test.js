import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_RETRY_AFTER_SECONDS,
  MAX_RETRY_AFTER_SECONDS,
  formatRateLimitMessage,
  parseRetryAfter,
} from './rate-limit.js';

test('numeric Retry-After seconds are honored', () => {
  assert.equal(parseRetryAfter('120'), 120);
  assert.equal(parseRetryAfter(' 45 '), 45);
  assert.equal(parseRetryAfter('1'), 1);
});

test('missing, empty, zero, negative, or invalid Retry-After values use a safe fallback', () => {
  for (const value of [undefined, null, '', '   ', '0', '-5', 'abc', 'NaN']) {
    assert.equal(parseRetryAfter(value), DEFAULT_RETRY_AFTER_SECONDS, String(value));
  }
});

test('HTTP-date Retry-After values are converted, with past dates falling back', () => {
  const now = Date.parse('2026-12-08T00:00:00.000Z');
  assert.equal(parseRetryAfter('Tue, 08 Dec 2026 00:01:30 GMT', now), 90);
  assert.equal(parseRetryAfter('Tue, 08 Dec 2026 00:00:00 GMT', now), DEFAULT_RETRY_AFTER_SECONDS);
});

test('very large Retry-After values are capped', () => {
  assert.equal(parseRetryAfter(String(MAX_RETRY_AFTER_SECONDS + 1000)), MAX_RETRY_AFTER_SECONDS);
  const now = Date.parse('2026-12-08T00:00:00.000Z');
  assert.equal(
    parseRetryAfter('Wed, 09 Dec 2026 00:00:00 GMT', now),
    MAX_RETRY_AFTER_SECONDS,
  );
});

test('the Indonesian message presents the retry timing safely', () => {
  assert.match(formatRateLimitMessage(90), /Terlalu banyak percobaan masuk/u);
  assert.match(formatRateLimitMessage(90), /90 detik/u);
  assert.match(formatRateLimitMessage(0), new RegExp(`${DEFAULT_RETRY_AFTER_SECONDS} detik`, 'u'));
  assert.match(formatRateLimitMessage(undefined), /detik/u);
});
