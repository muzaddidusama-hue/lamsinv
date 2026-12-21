import { adminApiFetch } from './adminApi';

/**
 * Report SMS submission failures without blocking bill creation.
 */
export function notifyOrderUpdateSms(chalanId) {
  if (!chalanId) return;
  adminApiFetch('/loyalty/notify-order', {
    method: 'POST',
    keepalive: true,
    body: JSON.stringify({ chalanId })
  }).then((result) => {
    if (result.skipped && result.reason === 'Order SMS disabled in settings.') {
      window.dispatchEvent(new CustomEvent('order-sms-status', { detail: 'SMS বন্ধ আছে। Loyalty Settings দেখুন।' }));
    }
  }).catch((err) => {
    console.warn('[Order Update SMS skipped/failed]:', err?.message || err);
    window.dispatchEvent(new CustomEvent('order-sms-status', {
      detail: `বিল সেভ হয়েছে, SMS পাঠানো যায়নি। ${err?.message || ''}`
    }));
  });
}
