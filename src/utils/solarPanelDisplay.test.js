import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSmsProductName, isSolarPanel, parseSmsWatt } from './solarPanelDisplay.js';

test('SMS watt changes the display without modifying inventory data', () => {
  const product = { name: 'Lifen', model: '460W', watt: 460, category: 'Solar Panel' };
  assert.equal(formatSmsProductName(product, 475), 'Lifen 475W');
  assert.equal(product.model, '460W');
  assert.equal(formatSmsProductName(product, null), 'Lifen 460W');
});

test('non-panels keep their original names', () => {
  const product = { name: 'JFY', model: '8000TL+', category: 'Inverter' };
  assert.equal(isSolarPanel(product), false);
  assert.equal(formatSmsProductName(product, 480), 'JFY 8000TL+');
});

test('invalid watt values are rejected', () => {
  for (const value of ['', 0, -1, 1.5, 10000, 'abc']) assert.equal(parseSmsWatt(value), null);
  assert.equal(parseSmsWatt('480'), 480);
});
