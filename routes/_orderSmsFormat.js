export function formatOrderSms({ customerName, refNo, billDate, productLines }) {
  return [
    '[LAMS POWER]',
    '',
    `Dear ${customerName},`,
    'Your purchase has been completed successfully.',
    '',
    `Bill No. #${refNo || 'N/A'}`,
    `Bill Date #${billDate || 'N/A'}`,
    '',
    'Purchase Details:',
    ...productLines.map((product, index) => `${index + 1}. ${product}`),
    '',
    'Thank You for choosing LAMS POWER'
  ].join('\n');
}
