/**
 * Display-only helpers for the inventory workbench. They do not decide stock
 * eligibility or FEFO order; the server remains authoritative for both.
 */

export function stockLevelPercent(usableStock, minimumStock) {
  const usable = Number(usableStock);
  const minimum = Number(minimumStock);
  if (!Number.isFinite(usable) || !Number.isFinite(minimum)) return 0;
  if (minimum <= 0) return usable > 0 ? 100 : 0;
  return Math.max(0, Math.min(100, (usable / minimum) * 100));
}

export function hasActiveItemFilters({ search = '', status = 'all', lowStock = '', sort = 'name:asc' } = {}) {
  return search.trim() !== ''
    || status !== 'all'
    || lowStock !== ''
    || sort !== 'name:asc';
}

export function resultSummary(shown, total, noun) {
  const safeShown = Number.isFinite(Number(shown)) ? Number(shown) : 0;
  const safeTotal = Number.isFinite(Number(total)) ? Number(total) : 0;
  return `Menampilkan ${safeShown} dari ${safeTotal} ${noun}`;
}
