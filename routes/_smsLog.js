import { sendBulkSmsBd, SmsSendError } from './_sms.js';

// Record each submission separately, including uncertain provider responses.
export async function sendLoggedSms(db, { kind, billRef = null, chalanId = null, phone, message, recipientType = 'manual', retryOf = null, manualSend = false }) {
  const { data: log, error: insertError } = await db.from('sms_delivery_logs').insert({
    kind, bill_ref: billRef, chalan_id: chalanId ? String(chalanId) : null,
    phone, message, recipient_type: recipientType, retry_of: retryOf, manual_send: manualSend
  }).select('id').single();
  if (insertError?.code === '23505' && kind === 'bill') return { status: 'duplicate', reason: null };
  if (insertError) throw new Error('SMS লগ তৈরি করা যায়নি। ডেটাবেস মাইগ্রেশন প্রয়োগ করুন।');

  let status = 'accepted';
  let reason = null;
  try {
    await sendBulkSmsBd({ to: phone, message });
  } catch (error) {
    status = error instanceof SmsSendError && error.code !== 'network' ? 'failed' : 'unknown';
    reason = error instanceof SmsSendError ? error.message : 'SMS পাঠানোর ফল নিশ্চিত করা যায়নি।';
  }
  const { error: updateError } = await db.from('sms_delivery_logs').update({ status, reason }).eq('id', log.id);
  if (updateError) throw new Error('SMS জমা দেওয়ার পর লগ আপডেট হয়নি। আবার পাঠানোর আগে ডেলিভারি যাচাই করুন।');
  return { id: log.id, status, reason };
}
