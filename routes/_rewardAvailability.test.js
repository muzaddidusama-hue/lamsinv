import test from 'node:test';
import assert from 'node:assert/strict';
import { rewardClaimsOpen } from './_rewardAvailability.js';

test('claims remain locked through June 30 Bangladesh time', () => {
  assert.equal(rewardClaimsOpen(Date.parse('2027-06-30T23:59:59+06:00')), false);
  assert.equal(rewardClaimsOpen(Date.parse('2027-07-01T00:00:00+06:00')), true);
  assert.equal(rewardClaimsOpen(Date.parse('2026-12-28T00:00:00Z')), false);
});
