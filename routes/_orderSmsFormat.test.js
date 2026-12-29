import test from 'node:test';
import assert from 'node:assert/strict';
import { formatOrderSms } from './_orderSmsFormat.js';

test('order SMS preserves requested spacing and total amount', () => {
  const sms = formatOrderSms({ customerName: 'Customer', refNo: '33000', billDate: '27/12/2026', amount: 12000,
    productLines: ['1 Pc of JFY 8000TL+', '2 Pcs of Solaron 3600'] });
  assert.equal(sms, '[LAMS POWER]\n\n\nDear Customer,\n\nYour purchase has been completed successfully.\n\n\nBill No. #33000\n\n\nBill Date #27/12/2026\n\n\nPurchase Details:\n1. 1 Pc of JFY 8000TL+\n2. 2 Pcs of Solaron 3600\n\n\nTotal Bill Amount: 12,000\n\n\nThank You for choosing LAMS POWER');
  assert.doesNotMatch(sms, /reward|redeem|https?:\/\//i);
});

test('a single product has one numbered line', () => {
  const sms = formatOrderSms({ customerName: 'Customer', refNo: '1', billDate: '01/01/2027', amount: 500, productLines: ['1 Pc of Powerland 65W'] });
  assert.match(sms, /Purchase Details:\n1\. 1 Pc of Powerland 65W/);
  assert.match(sms, /Total Bill Amount: 500/);
  assert.doesNotMatch(sms, /\n2\./);
});
