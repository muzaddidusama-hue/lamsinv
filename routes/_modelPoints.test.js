import test from 'node:test';
import assert from 'node:assert/strict';
import { computeLoyaltySummary, inverterModelKey, inverterPointsPerUnit } from './_loyalty.js';

const solar = { id: 1, name: 'Solaron', model: '3600', category: 'Inverter' };
const energy = { id: 2, name: 'Inhenergy', model: '3KW', category: 'Inverter' };
const settings = { points_per_inverter: 100, inverter_model_points: { [inverterModelKey(solar)]: 150, [inverterModelKey(energy)]: 250 } };

test('model rates override the default, including zero', () => {
  assert.equal(inverterPointsPerUnit(solar, settings), 150);
  assert.equal(inverterPointsPerUnit(energy, settings), 250);
  assert.equal(inverterPointsPerUnit({ ...solar, model: 'other' }, settings), 100);
  assert.equal(inverterPointsPerUnit(solar, { ...settings, inverter_model_points: { [inverterModelKey(solar)]: 0 } }), 0);
});

test('paid quantities use individual model rates and exclude replacements', () => {
  const summary = computeLoyaltySummary([{ status: 'paid', total_amount: 1000, chalan_items: [
    { products: solar, quantity: 2, total_price: 500 },
    { products: energy, quantity: 1, total_price: 500 },
    { products: energy, quantity: 1, total_price: 0, is_replace: true }
  ] }], [], settings).summary;
  assert.equal(summary.totalEarnedPoints, 550);
  assert.equal(summary.totalInverters, 3);
});
