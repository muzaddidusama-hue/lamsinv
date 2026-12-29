import process from 'node:process';

export class SmsSendError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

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
    throw new SmsSendError('BulkSMSBD API key বা Sender ID সেট করা নেই।', 'configuration');
  }

  const normalized = normalizeBdPhone(to);
  if (!normalized) {
    throw new SmsSendError('মোবাইল নম্বর সঠিক নয়।', 'invalid_phone');
  }

  let response;
  let rawText;
  try {
    response = await fetch('https://bulksmsbd.net/api/smsapi', {
    method: 'POST',
    signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      api_key: apiKey,
      type: 'text',
      senderid: senderId,
      number: normalized.intl13,
      message: String(message || '').trim()
    })
    });
    rawText = await response.text();
  } catch (error) {
    throw new SmsSendError(error.name === 'TimeoutError'
      ? 'BulkSMSBD সময়মতো উত্তর দেয়নি। ডেলিভারি অবস্থা যাচাই করে আবার চেষ্টা করুন।'
      : 'BulkSMSBD সার্ভারের সঙ্গে যোগাযোগ করা যায়নি। ডেলিভারি অবস্থা যাচাই করুন।', 'network');
  }
  let data = {};
  try {
    data = JSON.parse(rawText);
  } catch {
    data = { raw: rawText };
  }

  const code = data.response_code == null ? NaN : Number(data.response_code);
  if (!response.ok || code !== 202) {
    const errMsg = data.error_message || data.message || `HTTP ${response.status}`;
    throw new SmsSendError(`BulkSMSBD SMS গ্রহণ করেনি${Number.isFinite(code) ? ` (${code})` : ''}। ${String(errMsg).slice(0, 250)}`, 'provider');
  }

  return {
    provider: 'bulksmsbd',
    to: normalized.intl13,
    response: data
  };
}
