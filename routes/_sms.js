import process from 'node:process';

/**
 * Normalizes a Bangladeshi mobile number into 11-digit local (01XXXXXXXXX)
 * and 13-digit international (8801XXXXXXXXX) formats.
 */
export function normalizeBdPhone(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return null;

  let local11 = '';
  if (digits.length === 11 && digits.startsWith('01')) {
    local11 = digits;
  } else if (digits.length === 13 && digits.startsWith('8801')) {
    local11 = digits.slice(2);
  } else if (digits.length === 10 && digits.startsWith('1')) {
    local11 = `0${digits}`;
  } else if (digits.length > 11 && digits.slice(-11).startsWith('01')) {
    local11 = digits.slice(-11);
  }

  if (!/^01[3-9]\d{8}$/.test(local11)) return null;
  return {
    local11,
    intl13: `88${local11}`
  };
}

/**
 * Sends an SMS via BulkSMSBD (https://bulksmsbd.net/api/smsapi).
 */
export async function sendBulkSmsBd({ to, message }) {
  const apiKey = (process.env.BULKSMSBD_API_KEY || '').trim();
  const senderId = (process.env.BULKSMSBD_SENDER_ID || '').trim();

  if (!apiKey || !senderId) {
    throw new Error('BulkSMSBD API is not configured. Set BULKSMSBD_API_KEY and BULKSMSBD_SENDER_ID in .env.');
  }

  const normalized = normalizeBdPhone(to);
  if (!normalized) {
    throw new Error('Invalid Bangladeshi mobile number.');
  }

  const response = await fetch('https://bulksmsbd.net/api/smsapi', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      type: 'text',
      senderid: senderId,
      number: normalized.intl13,
      message: String(message || '').trim()
    })
  });

  const rawText = await response.text();
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    data = { raw: rawText };
  }

  const code = data.response_code == null ? NaN : Number(data.response_code);
  if (!response.ok || code !== 202) {
    const errMsg = data.error_message || data.message || rawText || `BulkSMSBD returned HTTP ${response.status}`;
    throw new Error(`BulkSMSBD Error${Number.isFinite(code) ? ` (${code})` : ''}: ${errMsg}`);
  }

  return {
    provider: 'bulksmsbd',
    to: normalized.intl13,
    response: data
  };
}
