import { adminApiFetch } from './adminApi';

/**
 * Report SMS submission failures without blocking bill creation.
 */
export function notifyOrderUpdateSms(chalanId, items = []) {
  if (!chalanId) return;
  adminApiFetch('/loyalty/notify-order', {
    method: 'POST',
    keepalive: true,
    body: JSON.stringify({ chalanId, smsWattOverrides: items
      .filter(item => item.chalan_item_id && item.sms_watt)
      .map(item => ({ chalanItemId: item.chalan_item_id, watt: Number(item.sms_watt) })) })
  }).then((result) => {
    if (result.skipped) {
      const reason = result.reason === 'Order SMS disabled in settings.'
        ? 'SMS বন্ধ আছে। Loyalty Settings দেখুন।'
        : `SMS পাঠানো হয়নি। ${result.reason || ''}`;
      window.dispatchEvent(new CustomEvent('order-sms-status', { detail: reason }));
    }
  }).catch((err) => {
    console.warn('[Order Update SMS skipped/failed]:', err?.message || err);
    window.dispatchEvent(new CustomEvent('order-sms-status', {
      detail: `বিল সেভ হয়েছে, SMS পাঠানো যায়নি। ${err?.message || ''}`
    }));
  });
}
