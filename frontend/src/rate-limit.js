// Retry-After may be delta-seconds or an HTTP date. Invalid or missing values
// fall back to a conservative cooldown instead of allowing rapid retries.
export const DEFAULT_RETRY_AFTER_SECONDS = 60;
export const MAX_RETRY_AFTER_SECONDS = 3600;

export function parseRetryAfter(value, now = Date.now()) {
  if (typeof value !== 'string' || value.trim() === '') {
    return DEFAULT_RETRY_AFTER_SECONDS;
  }
  const trimmed = value.trim();
  if (/^\d+$/u.test(trimmed)) {
    const seconds = Number(trimmed);
    if (seconds > 0) return Math.min(seconds, MAX_RETRY_AFTER_SECONDS);
    return DEFAULT_RETRY_AFTER_SECONDS;
  }

  const date = Date.parse(trimmed);
  if (!Number.isNaN(date)) {
    const seconds = Math.ceil((date - now) / 1000);
    if (seconds > 0) return Math.min(seconds, MAX_RETRY_AFTER_SECONDS);
  }

  return DEFAULT_RETRY_AFTER_SECONDS;
}

export function formatRateLimitMessage(seconds) {
  const safe = Number.isFinite(seconds) && seconds > 0
    ? Math.ceil(seconds)
    : DEFAULT_RETRY_AFTER_SECONDS;
  return `Terlalu banyak percobaan masuk. Coba lagi dalam ${safe} detik.`;
}
