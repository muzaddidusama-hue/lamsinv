import express from 'express';
import process from 'node:process';
import { authenticateEmployee, requireRole } from './auth.js';
import { normalizeBdPhone, sendBulkSmsBd } from './_sms.js';
import {
  computeLoyaltySummary,
  findCustomerDataByPhone,
  getLoyaltySettings,
  isInverterProduct
} from './_loyalty.js';

export const router = express.Router();

// Get loyalty settings (any authenticated employee can read)
router.get('/settings', authenticateEmployee, async (req, res) => {
  try {
    const settings = await getLoyaltySettings(req.supabaseAdmin);
    return res.json({ settings });
  } catch (err) {
    console.error('[Loyalty Settings GET Error]:', err.message);
    return res.status(500).json({ error: 'লয়্যালটি সেটিংস লোড করা যায়নি।' });
  }
});

// Update loyalty settings (Admin / CEO only)
router.put('/settings', authenticateEmployee, requireRole('Admin', 'CEO'), async (req, res) => {
  try {
    const body = req.body || {};
    const payload = {
      id: 1,
      points_per_inverter: Math.max(0, Math.floor(Number(body.points_per_inverter) || 0)),
      bdt_per_point: Math.max(0, Number(body.bdt_per_point) || 0),
      min_cash_redeem_points: Math.max(0, Math.floor(Number(body.min_cash_redeem_points) || 0)),
      silver_target_points: Math.max(1, Math.floor(Number(body.silver_target_points) || 500)),
      silver_reward_title: String(body.silver_reward_title || 'Silver Tier Reward').trim(),
      silver_reward_description: String(body.silver_reward_description || '').trim(),
      gold_target_points: Math.max(1, Math.floor(Number(body.gold_target_points) || 1500)),
      gold_reward_title: String(body.gold_reward_title || 'Gold Tier Reward').trim(),
      gold_reward_description: String(body.gold_reward_description || '').trim(),
      diamond_target_points: Math.max(1, Math.floor(Number(body.diamond_target_points) || 3000)),
      diamond_reward_title: String(body.diamond_reward_title || 'Diamond Tier Reward').trim(),
      diamond_reward_description: String(body.diamond_reward_description || '').trim(),
      order_sms_enabled: Boolean(body.order_sms_enabled),
      updated_at: new Date().toISOString()
    };

    if (payload.gold_target_points <= payload.silver_target_points || payload.diamond_target_points <= payload.gold_target_points) {
      return res.status(400).json({ error: 'প্যাকেজ টার্গেট অবশ্যই Silver < Gold < Diamond ক্রমে হতে হবে।' });
    }

    const { data, error } = await req.supabaseAdmin
      .from('loyalty_settings')
      .upsert([payload], { onConflict: 'id' })
      .select()
      .single();

    if (error) throw error;
    return res.json({ success: true, settings: data });
  } catch (err) {
    console.error('[Loyalty Settings PUT Error]:', err.message);
    return res.status(500).json({ error: err.message || 'সেটিংস সেভ করা যায়নি।' });
  }
});

// List customer redemptions
router.get('/redemptions', authenticateEmployee, async (req, res) => {
  try {
    const statusFilter = String(req.query.status || '').trim();
    let query = req.supabaseAdmin
      .from('customer_redemptions')
      .select('*')
      .order('created_at', { ascending: false })
      .limit(200);

    if (statusFilter && ['pending', 'approved', 'completed', 'rejected'].includes(statusFilter)) {
      query = query.eq('status', statusFilter);
    }

    const { data, error } = await query;
    if (error) throw error;
    return res.json({ redemptions: data || [] });
  } catch (err) {
    console.error('[Loyalty Redemptions GET Error]:', err.message);
    return res.status(500).json({ error: 'রিডেম্পশন তালিকা লোড করা যায়নি।' });
  }
});

// Update redemption status (Admin / CEO only)
router.patch('/redemptions/:id', authenticateEmployee, requireRole('Admin', 'CEO'), async (req, res) => {
  try {
    const { id } = req.params;
    const { status, admin_note: adminNote, send_sms: sendSms } = req.body || {};

    if (!['pending', 'approved', 'completed', 'rejected'].includes(status)) {
      return res.status(400).json({ error: 'অবৈধ স্ট্যাটাস।' });
    }

    const { data, error } = await req.supabaseAdmin
      .from('customer_redemptions')
      .update({
        status,
        admin_note: adminNote ? String(adminNote).slice(0, 300) : null,
        updated_at: new Date().toISOString()
      })
      .eq('id', id)
      .select()
      .single();

    if (error) throw error;

    let smsStatus = null;
    if (sendSms && data?.customer_phone && ['approved', 'completed', 'rejected'].includes(status)) {
      const label = data.claim_type === 'cash'
        ? `${data.points_used} pts (${data.cash_amount} BDT)`
        : data.package_title;
      const msg = status === 'rejected'
        ? `Lams Power: Your claim request (${label}) was declined.${adminNote ? ` Note: ${adminNote}` : ''}`
        : `Lams Power: Congratulations! Your claim (${label}) has been ${status}. Thank you for staying with us!`;
      try {
        await sendBulkSmsBd({ to: data.customer_phone, message: msg });
        smsStatus = 'sent';
      } catch (smsErr) {
        smsStatus = smsErr.message;
      }
    }

    return res.json({ success: true, redemption: data, smsStatus });
  } catch (err) {
    console.error('[Loyalty Redemption PATCH Error]:', err.message);
    return res.status(500).json({ error: err.message || 'স্ট্যাটাস আপডেট করা যায়নি।' });
  }
});

// Send automatic order update SMS when an order/bill is created as paid or updated to paid
router.post('/notify-order', authenticateEmployee, async (req, res) => {
  try {
    const { chalanId } = req.body || {};
    if (!chalanId) return res.status(400).json({ error: 'Missing chalanId.' });

    const settings = await getLoyaltySettings(req.supabaseAdmin);
    if (!settings.order_sms_enabled) {
      return res.json({ success: true, skipped: true, reason: 'Order SMS disabled in settings.' });
    }

    const { data: chalan, error: chalanErr } = await req.supabaseAdmin
      .from('chalans')
      .select(`
        id, chalan_no, bill_no, status, total_amount, phone, customer_id, customer_name, is_in_house,
        customers (phone, name),
        chalan_items (quantity, is_replace, products (id, name, model, category, watt, description))
      `)
      .eq('id', chalanId)
      .maybeSingle();

    if (chalanErr) throw chalanErr;
    if (!chalan || chalan.is_in_house) {
      return res.json({ success: true, skipped: true, reason: 'In-house or missing chalan.' });
    }

    const status = String(chalan.status || '').toLowerCase();
    if (!['paid', 'completed'].includes(status)) {
      return res.json({ success: true, skipped: true, reason: 'Chalan is not paid/completed.' });
    }

    const rawPhone = chalan.phone || chalan.customers?.phone || '';
    const phoneNorm = normalizeBdPhone(rawPhone);
    if (!phoneNorm) {
      return res.json({ success: true, skipped: true, reason: 'No valid Bangladeshi phone number on chalan.' });
    }

    let orderPoints = 0;
    for (const item of chalan.chalan_items || []) {
      if (!item.is_replace && isInverterProduct(item.products)) {
        orderPoints += (Number(item.quantity) || 0) * settings.points_per_inverter;
      }
    }

    // Compute updated total available points for the customer
    let totalAvailablePoints = orderPoints;
    try {
      const [customerData, redemptionsRes] = await Promise.all([
        findCustomerDataByPhone(req.supabaseAdmin, phoneNorm.local11),
        req.supabaseAdmin.from('customer_redemptions').select('*').eq('customer_phone', phoneNorm.local11)
      ]);
      if (customerData?.exists) {
        const { summary } = computeLoyaltySummary(customerData.chalans, redemptionsRes.data || [], settings);
        totalAvailablePoints = summary.availablePoints;
      }
    } catch {
      // Fallback to orderPoints if summary fails
    }

    const refNo = chalan.bill_no || chalan.chalan_no || 'Order';
    const pointsLine = orderPoints > 0
      ? ` Earned ${orderPoints} inverter pts (Available: ${totalAvailablePoints} pts).`
      : '';
    const portalUrl = `${process.env.PUBLIC_APP_URL || 'https://lamspower.pro.bd'}/customer`;
    const message = `Lams Power: Bill ${refNo} updated (Tk ${Math.round(Number(chalan.total_amount) || 0)}).${pointsLine} Check rewards: ${portalUrl}`;

    await sendBulkSmsBd({ to: phoneNorm.local11, message });
    return res.json({ success: true, sentTo: phoneNorm.local11, orderPoints, totalAvailablePoints });
  } catch (err) {
    console.error('[Order Update SMS Error]:', err.message);
    return res.status(500).json({ error: err.message || 'অর্ডার SMS পাঠানো যায়নি।' });
  }
});

export default router;
