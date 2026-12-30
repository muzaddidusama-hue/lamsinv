import { createHash } from 'node:crypto';
import { normalizeBdPhone } from './_sms.js';

function reportUuid(id) {
  const hex = createHash('sha256').update('bulksmsbd-report:' + id).digest('hex').slice(0, 32).split('');
  hex[12] = '5';
  hex[16] = '8';
  const s = hex.join('');
  return [s.slice(0, 8), s.slice(8, 12), s.slice(12, 16), s.slice(16, 20), s.slice(20)].join('-');
}

export function prepareSmsReportRows(rows) {
  const records = [];
  let skipped = 0;
  for (const row of rows) {
    const id = String(row.ID || row['\uFEFFID'] || '').trim();
    const phone = normalizeBdPhone(row.Recipient)?.local11;
    const message = String(row.Message || '').trim();
    const stage = String(row['Stage / Status'] || '').trim();
    const date = String(row['Submitted At'] || '').trim();
    const timestamp = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(date)
      ? new Date(date.replace(' ', 'T') + '+06:00') : new Date(NaN);
    if (!/^\d+$/.test(id) || !phone || !message || !Number.isFinite(timestamp.getTime()) || !stage) {
      skipped++;
      continue;
    }
    const bill = message.match(/\bBill\s*(?:No\.?|Number)\s*#?\s*([\w/-]+)/i)?.[1];
    const status = stage.toLowerCase() === 'delivered' ? 'accepted'
      : stage.toLowerCase() === 'undelivered' ? 'failed' : 'unknown';
    records.push({
      id: reportUuid(id), kind: bill ? 'bill' : 'bulk', bill_ref: bill || null,
      phone, message, status, recipient_type: 'manual', manual_send: true,
      created_at: timestamp.toISOString(),
      reason: `BulkSMSBD #${id} · ${stage}${row['Delivered At'] && row['Delivered At'] !== '—' ? ' · ' + row['Delivered At'] : ''}`
    });
  }
  return { records, skipped };
}

export async function importSmsReport(db, rows) {
  const { records, skipped } = prepareSmsReportRows(rows);
  let inserted = 0;
  for (let i = 0; i < records.length; i += 100) {
    const batch = records.slice(i, i + 100);
    const { data, error } = await db.from('sms_delivery_logs')
      .upsert(batch, { onConflict: 'id', ignoreDuplicates: true }).select('id');
    if (error) throw new Error('SMS রিপোর্ট ইমপোর্ট করা যায়নি।');
    inserted += data?.length || 0;
  }
  return { inserted, duplicates: records.length - inserted, skipped };
}
