import { adminApiFetch } from './adminApi';

const skipReasons = {
  'Order SMS disabled in settings.': 'সেটিংসে অর্ডার SMS বন্ধ আছে।',
  'In-house or missing chalan.': 'অভ্যন্তরীণ চালান অথবা চালান পাওয়া যায়নি।',
  'Chalan is not paid/completed.': 'বিল এখনো পরিশোধিত বা সম্পন্ন হয়নি।',
  'Zero-amount bill (transfer/replace).': 'বিলের পরিমাণ শূন্য (ট্রান্সফার/রিপ্লেস)।',
  'No valid Bangladeshi phone number on chalan.': 'সঠিক মোবাইল নম্বর পাওয়া যায়নি।'
};

export function getSmsSkipReason(reason) {
  return skipReasons[reason] || 'SMS পাঠানো এড়িয়ে যাওয়া হয়েছে।';
}

function reportSmsIssue(billRef, reason) {
  window.dispatchEvent(new CustomEvent('order-sms-status', {
    detail: `বিল #${billRef || 'অজানা'} — SMS পাঠানো হয়নি বা নিশ্চিত করা যায়নি। ${reason}`
  }));
}

/** Report SMS submission failures without blocking bill creation. */
export function notifyOrderUpdateSms(chalanId, items = [], billRef = '') {
  if (!chalanId) return;
  adminApiFetch('/loyalty/notify-order', {
    method: 'POST',
    keepalive: true,
    body: JSON.stringify({ chalanId, smsWattOverrides: items
      .filter(item => item.chalan_item_id && item.sms_watt)
      .map(item => ({ chalanItemId: item.chalan_item_id, watt: Number(item.sms_watt) })) })
  }).then((result) => {
    if (result.skipped) reportSmsIssue(billRef || chalanId, getSmsSkipReason(result.reason));
  }).catch((err) => {
    const reason = err.code ? err.message : 'অ্যাপ সার্ভারের সঙ্গে যোগাযোগ করা যায়নি বা সেশন শেষ হয়েছে। ডেলিভারি অবস্থা যাচাই করুন।';
    reportSmsIssue(err.billRef || billRef || chalanId, reason);
  });
}
