export function formatOrderSms({ customerName, refNo, billDate, inverterLines, otherLines, allPanels, amount, orderPoints, totalPoints, portalUrl }) {
  const hasInverters = inverterLines.length > 0;
  const heading = hasInverters ? 'Inverter Details' : allPanels ? 'Solar Panel Details' : 'Purchase Details';
  const lines = [
    '[Lams Power]',
    `Dear ${customerName},`,
    'Your purchase has been completed successfully.',
    ...(refNo ? [`Bill No. #${refNo}`] : []),
    ...(billDate ? [`Bill Date #${billDate}`] : []),
    '',
    heading,
    ...(hasInverters ? inverterLines : otherLines)
  ];
  if (hasInverters && otherLines.length) lines.push('', 'Other Items', ...otherLines);
  if (!hasInverters || otherLines.length) lines.push('', `Bill Amount: BDT ${Number(amount).toLocaleString('en-US')}`);
  if (hasInverters) {
    lines.push('', `Reward Points Earned: ${orderPoints}`, `Total Reward Points: ${totalPoints}`);
    if (portalUrl) lines.push('', `Redeem your rewards: ${portalUrl}`);
  }
  lines.push('Thank you for choosing Lams Power.');
  return lines.join('\n');
}
