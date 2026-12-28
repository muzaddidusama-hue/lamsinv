import test from 'node:test';
import assert from 'node:assert/strict';
import { formatBillDate } from './_billDate.js';

test('bill date uses Bangladesh time and day/month/year', () => {
  assert.equal(formatBillDate('2026-12-26T20:00:00Z'), '27/12/2026');
  assert.equal(formatBillDate('2026-12-26T10:00:00Z'), '26/12/2026');
});

test('missing or invalid dates are omitted', () => {
  assert.equal(formatBillDate(null), '');
  assert.equal(formatBillDate('invalid'), '');
});
