export function isSolarPanel(product) {
  const category = String(product?.category || '').toLowerCase();
  const name = String(product?.name || '').toLowerCase();
  return /solar\s*(?:pv\s*)?panel|photovoltaic\s*panel|pv\s*panel|panel\s*(?:12|24)v/.test(`${category} ${name}`);
}

export function parseSmsWatt(value) {
  if (value == null || String(value).trim() === '') return null;
  const watt = Number(value);
  return Number.isInteger(watt) && watt >= 1 && watt <= 9999 ? watt : null;
}

export function formatSmsProductName(product, value) {
  const name = [product?.name, product?.model].filter(Boolean).join(' ').trim() || 'Product';
  const watt = parseSmsWatt(value);
  if (!watt || !isSolarPanel(product)) return name;
  const wattPattern = /(?<!\d)\d{2,4}(?:\.\d+)?\s*(?:wp|w)\b/gi;
  if (wattPattern.test(name)) return name.replace(wattPattern, `${watt}W`);
  const originalWatt = String(product?.watt || '').trim().replace(/\s*(?:wp|w)$/i, '');
  if (originalWatt && /^\d+(?:\.\d+)?$/.test(originalWatt)) {
    const escapedWatt = originalWatt.replace('.', '\\.');
    const bareWatt = new RegExp(`\\b${escapedWatt}\\b`);
    if (bareWatt.test(name)) return name.replace(bareWatt, `${watt}W`);
  }
  return `${name} ${watt}W`;
}
