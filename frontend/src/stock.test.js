import assert from 'node:assert/strict';
import test from 'node:test';
import { hasActiveItemFilters, resultSummary, stockLevelPercent } from './stock.js';

test('stock level percent is capped and handles a zero minimum safely', () => {
  assert.equal(stockLevelPercent('4', '8'), 50);
  assert.equal(stockLevelPercent('12', '8'), 100);
  assert.equal(stockLevelPercent('0', '8'), 0);
  assert.equal(stockLevelPercent('0', '0'), 0);
  assert.equal(stockLevelPercent('2', '0'), 100);
  assert.equal(stockLevelPercent('not-a-number', '8'), 0);
});

test('item filters are considered active only when they differ from defaults', () => {
  assert.equal(hasActiveItemFilters(), false);
  assert.equal(hasActiveItemFilters({ search: '   ' }), false);
  assert.equal(hasActiveItemFilters({ status: 'all', lowStock: '', sort: 'name:asc' }), false);
  assert.equal(hasActiveItemFilters({ search: 'susu' }), true);
  assert.equal(hasActiveItemFilters({ status: 'archived' }), true);
  assert.equal(hasActiveItemFilters({ lowStock: 'true' }), true);
  assert.equal(hasActiveItemFilters({ sort: 'usableStock:asc' }), true);
});

test('result summary reports the visible page against the server total', () => {
  assert.equal(resultSummary(10, 42, 'barang'), 'Menampilkan 10 dari 42 barang');
  assert.equal(resultSummary(0, 0, 'barang'), 'Menampilkan 0 dari 0 barang');
  assert.equal(resultSummary(undefined, null, 'barang'), 'Menampilkan 0 dari 0 barang');
});
