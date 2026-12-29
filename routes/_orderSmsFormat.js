export function formatOrderSms({ customerName, billDate, inverterLines, otherLines, allPanels, amount }) {
  const hasInverters = inverterLines.length > 0;
  const heading = hasInverters ? 'Inverter Details' : allPanels ? 'Solar Panel Details' : 'Purchase Details';
  const lines = [
    '[Lams Power]',
    `Dear ${customerName},`,
    'Your purchase has been completed successfully.',
    ...(billDate ? [`Bill Date #${billDate}`] : []),
    '',
    heading,
    ...(hasInverters ? inverterLines : otherLines)
  ];
  if (hasInverters && otherLines.length) lines.push('', 'Other Items', ...otherLines);
  lines.push('', `Bill Amount: BDT ${Number(amount).toLocaleString('en-US')}`, '');
  lines.push('Thank you for choosing Lams Power.');
  return lines.join('\n');
}
