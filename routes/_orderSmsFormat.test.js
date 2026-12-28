import test from 'node:test';
import assert from 'node:assert/strict';
import { formatOrderSms } from './_orderSmsFormat.js';

const base = { customerName: 'Customer', refNo: '33000', billDate: '27/12/2026', amount: 12000, orderPoints: 300, totalPoints: 1200, portalUrl: 'https://example.com' };

test('inverter SMS retains the requested format', () => {
  const sms = formatOrderSms({ ...base, inverterLines: ['2Pcs of JFY 8000TL+', '1Pcs of Solaron 3600'], otherLines: [] });
  assert.equal(sms, '[Lams Power]\nDear Customer,\nYour purchase has been completed successfully.\nBill No. #33000\nBill Date #27/12/2026\n\nInverter Details\n2Pcs of JFY 8000TL+\n1Pcs of Solaron 3600\n\nReward Points Earned: 300\nTotal Reward Points: 1200\n\nRedeem your rewards: https://example.com\nThank you for choosing Lams Power.');
});

test('panel-only bills use the same header and a solar panel heading', () => {
  const sms = formatOrderSms({ ...base, inverterLines: [], otherLines: ['2Pcs of Powerland 65W'], allPanels: true });
  assert.match(sms, /Bill Date #27\/12\/2026\n\nSolar Panel Details\n2Pcs of Powerland 65W/);
  assert.doesNotMatch(sms, /Reward Points/);
});

test('mixed bills retain other items', () => {
  const sms = formatOrderSms({ ...base, inverterLines: ['1Pcs of JFY'], otherLines: ['2Pcs of Powerland'] });
  assert.match(sms, /Other Items\n2Pcs of Powerland/);
});
