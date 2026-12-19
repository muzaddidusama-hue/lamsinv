import { adminApiFetch } from './adminApi';

/**
 * Triggers an automatic order/bill update SMS to the customer in the background.
 * Never throws so billing/chalan workflows are never blocked if SMS fails.
 */
export function notifyOrderUpdateSms(chalanId) {
  if (!chalanId) return;
  adminApiFetch('/loyalty/notify-order', {
    method: 'POST',
    body: JSON.stringify({ chalanId })
  }).catch((err) => {
    console.warn('[Order Update SMS skipped/failed]:', err?.message || err);
  });
}
