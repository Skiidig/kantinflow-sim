import assert from 'node:assert/strict';
import test from 'node:test';
import { disposalBatchErrorTarget } from './a11y.js';

test('disposal batch error targets the radio group when batches are available', () => {
  assert.equal(disposalBatchErrorTarget({ batchId: 'Pilih batch' }, true), 'disposal-batch');
});

test('disposal batch error falls back to the item select only when no batch group exists', () => {
  assert.equal(disposalBatchErrorTarget({ batchId: 'Pilih batch' }, false), 'disposal-item');
});

test('no batch error produces no invalid target', () => {
  assert.equal(disposalBatchErrorTarget({}, true), null);
  assert.equal(disposalBatchErrorTarget({}, false), null);
  assert.equal(disposalBatchErrorTarget(undefined, true), null);
});
