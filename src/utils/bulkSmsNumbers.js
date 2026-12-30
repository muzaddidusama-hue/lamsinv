/** Extract phone candidates from spreadsheet cells or pasted text. */
export function parseBulkSmsNumbers(values) {
  const valid = new Set();
  const invalid = [];
  let duplicates = 0;
  for (const value of values) {
    const text = String(value ?? '').replace(/[০-৯]/g, digit => String('০১২৩৪৫৬৭৮৯'.indexOf(digit))).trim();
    if (!text) continue;
    // Allow common separators within numbers, while matching complete digit groups.
    const matches = [...text.matchAll(/(?<![\d+])(?:\+?880[\s-]*1[3-9]|01[3-9]|1[3-9])(?:[\s-]*\d){8}(?![\d])/g)];
    if (!matches.length) {
      invalid.push(text.slice(0, 80));
      continue;
    }
    for (const match of matches) {
      let digits = match[0].replace(/\D/g, '');
      if (digits.startsWith('880')) digits = digits.slice(2);
      if (digits.length === 10) digits = '0' + digits;
      if (!/^01[3-9]\d{8}$/.test(digits)) {
        invalid.push(match[0]);
      } else if (valid.has(digits)) {
        duplicates++;
      } else {
        valid.add(digits);
      }
    }
  }
  return { numbers: [...valid], invalid, duplicates };
}
