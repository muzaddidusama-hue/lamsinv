import test from 'node:test';
import assert from 'node:assert/strict';
import { formatOrderSms } from './_orderSmsFormat.js';

test('order SMS uses the requested header, bill details and numbered products', () => {
  const sms = formatOrderSms({ customerName: 'Customer', refNo: '33000', billDate: '27/12/2026',
    productLines: ['1 Pc of JFY 8000TL+', '2 Pcs of Solaron 3600'] });
  assert.equal(sms, '[LAMS POWER]\n\nDear Customer,\nYour purchase has been completed successfully.\n\nBill No. #33000\nBill Date #27/12/2026\n\nPurchase Details:\n1. 1 Pc of JFY 8000TL+\n2. 2 Pcs of Solaron 3600\n\nThank You for choosing LAMS POWER');
  assert.doesNotMatch(sms, /reward|redeem|https?:\/\//i);
});

test('a single product has one numbered line', () => {
  const sms = formatOrderSms({ customerName: 'Customer', refNo: '1', billDate: '01/01/2027', productLines: ['1 Pc of Powerland 65W'] });
  assert.match(sms, /Purchase Details:\n1\. 1 Pc of Powerland 65W\n\nThank You/);
  assert.doesNotMatch(sms, /\n2\./);
});
