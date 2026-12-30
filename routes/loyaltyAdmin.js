import express from 'express';
import { authenticateEmployee, requireRole } from './auth.js';
import { normalizeBdPhone, sendBulkSmsBd, SmsSendError } from './_sms.js';
import { sendLoggedSms } from './_smsLog.js';
import { importSmsReport } from './_smsReportImport.js';
import { isCustomerBillSmsActive } from './_smsRouting.js';
import { formatBillDate } from './_billDate.js';
import { formatOrderSms } from './_orderSmsFormat.js';
import { formatSmsProductName, parseSmsWatt } from '../src/utils/solarPanelDisplay.js';
import {
  buildCustomerPortalUrl,
  computeLoyaltySummary,
  findCustomerDataByPhone,
  getLoyaltySettings,
  inverterModelKey,
  isInverterProduct
} from './_loyalty.js';

export const router = express.Router();

router.post('/sms-report-import', authenticateEmployee, requireRole('Admin', 'CEO'), async (req, res) => {
  const rows = req.body?.rows;
  if (!Array.isArray(rows) || rows.length > 5000 || rows.some(row => !row || typeof row !== 'object' || Array.isArray(row))) {
    return res.status(400).json({ error: 'সঠিক BulkSMSBD CSV দিন (সর্বোচ্চ ৫০০০ সারি)।' });
  }
  try {
    return res.json(await importSmsReport(req.supabaseAdmin, rows));
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

// Manual campaigns use the supplied recipients directly. Order SMS routing is unchanged.
router.post('/bulk-sms', authenticateEmployee, requireRole('Admin', 'CEO'), async (req, res) => {
  const phone = normalizeBdPhone(req.body?.phone);
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!phone || !message || message.length > 2000) {
    return res.status(400).json({ error: 'সঠিক নম্বর এবং ২০০০ অক্ষরের মধ্যে বার্তা দিন।' });
  }
  try {
    const result = await sendLoggedSms(req.supabaseAdmin, { kind: 'bulk', phone: phone.local11, message });
    if (result.status !== 'accepted') return res.status(502).json({ error: result.reason, code: result.status });
    return res.json({ success: true, id: result.id });
  } catch (error) {
    return res.status(502).json({
      error: error instanceof SmsSendError ? error.message : 'SMS পাঠানোর ফল নিশ্চিত করা যায়নি।',
      code: error instanceof SmsSendError ? error.code : 'unknown'
    });
  }
});

router.get('/sms-report', authenticateEmployee, requireRole('Admin', 'CEO'), async (req, res) => {
  const kind = req.query.kind === 'bulk' ? 'bulk' : 'bill';
  const offset = Math.max(0, Math.min(1000000, Number.parseInt(req.query.offset, 10) || 0));
  const [logs, recipients] = await Promise.all([
    req.supabaseAdmin.from('sms_delivery_logs').select('*', { count: 'exact' }).eq('kind', kind)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).range(offset, offset + 49),
    req.supabaseAdmin.from('sms_company_recipients').select('phone, enabled').order('phone')
  ]);
  if (logs.error || recipients.error) return res.status(500).json({ error: 'SMS লগ লোড হয়নি। ডেটাবেস মাইগ্রেশন যাচাই করুন।' });
  return res.json({ logs: logs.data, total: logs.count || 0, recipients: recipients.data });
});

router.put('/sms-company-recipient', authenticateEmployee, requireRole('Admin', 'CEO'), async (req, res) => {
  const phone = normalizeBdPhone(req.body?.phone)?.local11;
  if (!['01521546444', '01712598468'].includes(phone) || typeof req.body?.enabled !== 'boolean') {
    return res.status(400).json({ error: 'নম্বর বা টগল সঠিক নয়।' });
  }
  const { error } = await req.supabaseAdmin.from('sms_company_recipients')
    .update({ enabled: req.body.enabled }).eq('phone', phone);
  if (error) return res.status(500).json({ error: 'টগল সেভ হয়নি।' });
  return res.json({ success: true });
});

router.post('/sms-resend', authenticateEmployee, requireRole('Admin', 'CEO'), async (req, res) => {
  const { data: log, error } = await req.supabaseAdmin.from('sms_delivery_logs')
    .select('*').eq('id', req.body?.id).maybeSingle();
  if (error || !log) return res.status(404).json({ error: 'SMS লগ পাওয়া যায়নি।' });
  if (log.recipient_type === 'company') {
    const { data: recipient, error: recipientError } = await req.supabaseAdmin
      .from('sms_company_recipients').select('enabled').eq('phone', log.phone).maybeSingle();
    if (recipientError || !recipient?.enabled) return res.status(400).json({ error: 'এই কোম্পানি নম্বরের টগল বন্ধ আছে।' });
  }
  try {
    const result = await sendLoggedSms(req.supabaseAdmin, {
      kind: log.kind, billRef: log.bill_ref, chalanId: log.chalan_id,
      phone: log.phone, message: log.message, recipientType: log.recipient_type, retryOf: log.id
    });
    if (result.status !== 'accepted') return res.status(502).json({ error: result.reason, code: result.status });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

async function fetchAllPages(makeQuery) {
  const data = [];
  for (let start = 0; ; start += 1000) {
    const page = await makeQuery().range(start, start + 999);
    if (page.error) return { data: null, error: page.error };
    data.push(...(page.data || []));
    if ((page.data || []).length < 1000) return { data, error: null };
  }
}

router.get('/inverter-models', authenticateEmployee, async (req, res) => {
  const result = await fetchAllPages(() => req.supabaseAdmin.from('products')
    .select('id, name, model, category, watt, description').order('id'));
  if (result.error) return res.status(500).json({ error: 'ইনভার্টার তালিকা লোড করা যায়নি।' });
  const models = new Map();
  for (const product of result.data.filter(isInverterProduct)) {
    const key = inverterModelKey(product);
    if (!models.has(key)) models.set(key, { key, name: product.name, model: product.model });
  }
  return res.json({ models: [...models.values()].sort((a, b) => `${a.name} ${a.model}`.localeCompare(`${b.name} ${b.model}`)) });
});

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
    const modelPoints = body.inverter_model_points || {};
    if (typeof modelPoints !== 'object' || Array.isArray(modelPoints) || Object.entries(modelPoints).some(([key, points]) =>
      key.length > 500 || !Number.isInteger(points) || points < 0 || points > 1000000)) {
      return res.status(400).json({ error: 'মডেল পয়েন্ট সঠিক পূর্ণসংখ্যা দিন।' });
    }
    const payload = {
      id: 1,
      points_per_inverter: Math.max(0, Math.floor(Number(body.points_per_inverter) || 0)),
      inverter_model_points: modelPoints,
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
      points_start_date: body.points_start_date ? String(body.points_start_date).slice(0, 10) : null,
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

// List all customers with their loyalty points summary
router.get('/customers', authenticateEmployee, async (req, res) => {
  try {
    const q = String(req.query.q || '').trim().toLowerCase();
    const [settings, customersRes, chalansRes, redemptionsRes] = await Promise.all([
      getLoyaltySettings(req.supabaseAdmin),
      fetchAllPages(() => req.supabaseAdmin.from('customers').select('id, name, phone, address, created_at').order('id')),
      fetchAllPages(() => req.supabaseAdmin
        .from('chalans')
        .select(`
          id, chalan_no, bill_no, status, total_amount, customer_id, customer_name, phone, address, is_in_house, created_at,
          chalan_items (id, product_id, quantity, unit_price, total_price, is_replace, products (id, name, model, category, watt, description))
        `)
        .eq('is_in_house', false)
        .order('id')),
      fetchAllPages(() => req.supabaseAdmin.from('customer_redemptions').select('*').order('id'))
    ]);

    if (customersRes.error) throw customersRes.error;
    if (chalansRes.error) throw chalansRes.error;
    if (redemptionsRes.error) throw redemptionsRes.error;

    const customerById = new Map();
    const groups = new Map();

    const ensureGroup = (key, seed = {}) => {
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          name: seed.name || 'Customer',
          phone: seed.phone || '',
          address: seed.address || '',
          customerIds: new Set(),
          chalanIds: new Set(),
          chalans: [],
          redemptions: []
        });
      }
      const g = groups.get(key);
      if ((!g.name || g.name === 'Customer' || g.name === 'Walk-in') && seed.name && seed.name !== 'Walk-in') {
        g.name = seed.name;
      }
      if (!g.phone && seed.phone) g.phone = seed.phone;
      if (!g.address && seed.address) g.address = seed.address;
      if (seed.customerId) g.customerIds.add(seed.customerId);
      if (seed.chalanId) g.chalanIds.add(seed.chalanId);
      return g;
    };

    for (const c of customersRes.data || []) {
      customerById.set(c.id, c);
      const norm = normalizeBdPhone(c.phone);
      const key = norm ? norm.local11 : `raw:${String(c.phone || c.name || c.id).trim().toLowerCase()}`;
      ensureGroup(key, {
        name: c.name || 'Customer',
        phone: norm ? norm.local11 : String(c.phone || '').trim(),
        address: c.address || '',
        customerId: c.id
      });
    }

    for (const ch of chalansRes.data || []) {
      const linkedCust = ch.customer_id ? customerById.get(ch.customer_id) : null;
      const rawPhone = ch.phone || linkedCust?.phone || '';
      const norm = normalizeBdPhone(rawPhone);
      const key = norm
        ? norm.local11
        : `raw:${String(rawPhone || ch.customer_name || linkedCust?.name || ch.id).trim().toLowerCase()}`;
      const g = ensureGroup(key, {
        name: ch.customer_name || linkedCust?.name || 'Customer',
        phone: norm ? norm.local11 : String(rawPhone || '').trim(),
        address: ch.address || linkedCust?.address || '',
        customerId: ch.customer_id || undefined,
        chalanId: ch.id
      });
      g.chalans.push(ch);
    }

    for (const r of redemptionsRes.data || []) {
      const norm = normalizeBdPhone(r.customer_phone);
      const key = norm ? norm.local11 : `raw:${String(r.customer_phone || '').trim().toLowerCase()}`;
      const g = ensureGroup(key, {
        name: r.customer_name || 'Customer',
        phone: norm ? norm.local11 : String(r.customer_phone || '').trim()
      });
      g.redemptions.push(r);
    }

    let customers = [];
    for (const g of groups.values()) {
      const { summary } = computeLoyaltySummary(g.chalans, g.redemptions, settings);
      customers.push({
        key: g.key,
        name: g.name,
        phone: g.phone,
        address: g.address,
        portalUrl: g.phone ? buildCustomerPortalUrl(g.phone) : '',
        customerIds: [...g.customerIds],
        chalanIds: [...g.chalanIds],
        completedOrdersCount: summary.completedOrdersCount,
        totalInverters: summary.totalInverters,
        totalSpentBdt: summary.totalSpentBdt,
        totalEarnedPoints: summary.totalEarnedPoints,
        redeemedPoints: summary.redeemedPoints,
        availablePoints: summary.availablePoints,
        availableCashBdt: summary.availableCashBdt,
        currentTier: summary.currentTier
      });
    }

    if (q) {
      customers = customers.filter((c) =>
        `${c.name} ${c.phone} ${c.address}`.toLowerCase().includes(q)
      );
    }

    customers.sort((a, b) =>
      b.totalEarnedPoints - a.totalEarnedPoints ||
      b.completedOrdersCount - a.completedOrdersCount ||
      a.name.localeCompare(b.name)
    );

    return res.json({ customers, total: customers.length });
  } catch (err) {
    console.error('[Loyalty Customers GET Error]:', err.message);
    return res.status(500).json({ error: 'কাস্টমার তালিকা লোড করা যায়নি।' });
  }
});

// Add or update a customer's mobile number across customers & chalans
router.patch('/customers/phone', authenticateEmployee, async (req, res) => {
  try {
    const { phone, oldPhone, customerIds = [], chalanIds = [], customerName = '', address = '' } = req.body || {};
    const phoneNorm = normalizeBdPhone(phone);
    if (!phoneNorm) {
      return res.status(400).json({ error: 'সঠিক বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।' });
    }

    const validCustomerIds = Array.isArray(customerIds) ? customerIds.filter(Boolean) : [];
    const validChalanIds = Array.isArray(chalanIds) ? chalanIds.filter(Boolean) : [];

    if (validCustomerIds.length > 0) {
      const { error: custErr } = await req.supabaseAdmin
        .from('customers')
        .update({ phone: phoneNorm.local11 })
        .in('id', validCustomerIds);
      if (custErr) throw custErr;
    } else if (customerName && customerName !== 'Customer' && customerName !== 'Walk-in') {
      const { data: newCust, error: insertErr } = await req.supabaseAdmin
        .from('customers')
        .insert([{ name: customerName, phone: phoneNorm.local11, address: address || '' }])
        .select('id')
        .single();
      if (!insertErr && newCust?.id) {
        validCustomerIds.push(newCust.id);
      }
    }

    if (validChalanIds.length > 0) {
      const chalanUpdate = { phone: phoneNorm.local11 };
      if (validCustomerIds.length === 1) {
        chalanUpdate.customer_id = validCustomerIds[0];
      }
      const { error: chErr } = await req.supabaseAdmin
        .from('chalans')
        .update(chalanUpdate)
        .in('id', validChalanIds);
      if (chErr) throw chErr;
    }

    const oldNorm = normalizeBdPhone(oldPhone);
    if (oldNorm && oldNorm.local11 !== phoneNorm.local11) {
      await req.supabaseAdmin
        .from('customer_redemptions')
        .update({ customer_phone: phoneNorm.local11 })
        .eq('customer_phone', oldNorm.local11);
    }

    return res.json({
      success: true,
      phone: phoneNorm.local11,
      message: `মোবাইল নম্বর ${phoneNorm.local11} সফলভাবে আপডেট হয়েছে।`
    });
  } catch (err) {
    console.error('[Loyalty Customer Phone PATCH Error]:', err.message);
    return res.status(500).json({ error: err.message || 'মোবাইল নম্বর আপডেট করা যায়নি।' });
  }
});

// Get single customer purchase history & point history by phone
router.get('/customers/:phone', authenticateEmployee, async (req, res) => {
  try {
    const rawPhone = decodeURIComponent(req.params.phone || '');
    const phoneNorm = normalizeBdPhone(rawPhone);
    if (!phoneNorm) {
      return res.status(400).json({ error: 'এই কাস্টমারের বৈধ মোবাইল নম্বর নেই।' });
    }

    const [customerData, settings, redemptionsRes] = await Promise.all([
      findCustomerDataByPhone(req.supabaseAdmin, phoneNorm.local11),
      getLoyaltySettings(req.supabaseAdmin),
      req.supabaseAdmin
        .from('customer_redemptions')
        .select('*')
        .eq('customer_phone', phoneNorm.local11)
        .order('created_at', { ascending: false })
    ]);

    if (!customerData?.exists) {
      return res.status(404).json({ error: 'কাস্টমারের তথ্য পাওয়া যায়নি।' });
    }

    const redemptions = redemptionsRes.error ? [] : (redemptionsRes.data || []);
    const { summary, purchases } = computeLoyaltySummary(customerData.chalans, redemptions, settings);

    // Unified chronological point history (earnings from purchases + claims/redemptions)
    const pointHistory = [
      ...purchases
        .filter((p) => p.pointsEarned > 0)
        .map((p) => ({
          id: `earn-${p.id}`,
          type: 'earn',
          date: p.createdAt,
          title: p.billNo ? `বিল #${p.billNo}` : `চালান #${p.chalanNo}`,
          subtitle: `${p.inverterCount} টি ইনভার্টার ক্রয়`,
          points: p.pointsEarned,
          status: p.status
        })),
      ...redemptions.map((r) => ({
        id: `redeem-${r.id}`,
        type: 'redeem',
        date: r.created_at,
        title: r.claim_type === 'cash' ? `ক্যাশ ক্লেইম (৳${Number(r.cash_amount).toLocaleString()})` : (r.package_title || 'প্যাকেজ ক্লেইম'),
        subtitle: r.note || (r.claim_type === 'package' ? `${String(r.package_tier || '').toUpperCase()} প্যাকেজ` : 'পয়েন্ট রিডিম'),
        points: -(Number(r.points_used) || 0),
        status: r.status
      }))
    ].sort((a, b) => new Date(b.date) - new Date(a.date));

    return res.json({
      customer: customerData.profile,
      summary,
      purchases,
      redemptions,
      pointHistory
    });
  } catch (err) {
    console.error('[Loyalty Customer Detail GET Error]:', err.message);
    return res.status(500).json({ error: 'কাস্টমারের বিস্তারিত লোড করা যায়নি।' });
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
  let billRef = String(req.body?.chalanId || '');
  try {
    const { chalanId, smsWattOverrides = [] } = req.body || {};
    if (!chalanId) return res.status(400).json({ error: 'Missing chalanId.' });

    const settings = await getLoyaltySettings(req.supabaseAdmin);
    if (!settings.order_sms_enabled) {
      return res.json({ success: true, skipped: true, reason: 'Order SMS disabled in settings.' });
    }

    const { data: chalan, error: chalanErr } = await req.supabaseAdmin
      .from('chalans')
      .select(`
        id, chalan_no, bill_no, status, total_amount, phone, customer_id, customer_name, is_in_house, created_at,
        customers (phone, name),
        chalan_items (id, quantity, total_price, is_replace, products (id, name, model, category, watt, description))
      `)
      .eq('id', chalanId)
      .maybeSingle();

    if (chalanErr) throw chalanErr;
    billRef = String(chalan?.bill_no || chalan?.chalan_no || billRef);
    const isInHouse = chalan?.is_in_house === true || String(chalan?.is_in_house || '').toLowerCase() === 'true';
    if (!chalan || isInHouse) {
      return res.json({ success: true, skipped: true, reason: 'In-house or missing chalan.' });
    }

    const status = String(chalan.status || '').toLowerCase();
    if (!['paid', 'completed'].includes(status)) {
      return res.json({ success: true, skipped: true, reason: 'Chalan is not paid/completed.' });
    }

    if ((Number(chalan.total_amount) || 0) <= 0) {
      return res.json({ success: true, skipped: true, reason: 'Zero-amount bill (transfer/replace).' });
    }

    const items = chalan.chalan_items || [];
    const overrides = new Map((Array.isArray(smsWattOverrides) ? smsWattOverrides : [])
      .slice(0, 500)
      .map(entry => [String(entry?.chalanItemId), parseSmsWatt(entry?.watt)])
      .filter(([, watt]) => watt));

    const rawPhone = chalan.phone || chalan.customers?.phone || '';
    const phoneNorm = normalizeBdPhone(rawPhone);

    const customerRouting = isCustomerBillSmsActive(chalan.created_at);
    const { data: company, error: companyError } = await req.supabaseAdmin
      .from('sms_company_recipients').select('phone, enabled');
    if (companyError) throw new Error('SMS কোম্পানি টগল লোড হয়নি।');
    const recipients = new Map();
    const disabledCompanyPhones = new Set((company || []).filter(entry => !entry.enabled).map(entry => entry.phone));
    if (customerRouting && phoneNorm && !disabledCompanyPhones.has(phoneNorm.local11)) recipients.set(phoneNorm.local11, 'customer');
    for (const entry of company || []) {
      if (!customerRouting && entry.phone !== '01521546444') continue;
      if (entry.enabled && !recipients.has(entry.phone)) recipients.set(entry.phone, 'company');
    }
    if (!recipients.size) return res.json({ success: true, skipped: true, reason: 'No valid Bangladeshi phone number on chalan.' });

    const paidItems = items.filter(item => {
      const isRep = item.is_replace === true || String(item.is_replace || '').toLowerCase() === 'true';
      return !isRep && Number(item.quantity) > 0 && Number(item.total_price) > 0;
    });
    const productLines = paidItems.map(item => {
      const qty = Number(item.quantity);
      return `${qty} ${qty === 1 ? 'Pc' : 'Pcs'} of ${formatSmsProductName(item.products, overrides.get(String(item.id)))}`;
    });
    const customerName = (chalan.customer_name && chalan.customer_name !== 'Walk-in')
      ? chalan.customer_name
      : (chalan.customers?.name || 'Customer');
    const message = formatOrderSms({
      customerName,
      refNo: chalan.bill_no || chalan.chalan_no,
      billDate: formatBillDate(chalan.created_at),
      productLines,
      amount: chalan.total_amount
    });
    const results = await Promise.all([...recipients].map(([phone, recipientType]) =>
      sendLoggedSms(req.supabaseAdmin, {
        kind: 'bill', billRef, chalanId, phone, message, recipientType, manualSend: req.body?.manualResend === true
      })
    ));
    const failure = results.find(result => ['failed', 'unknown'].includes(result.status));
    if (failure) return res.status(502).json({ error: failure.reason, code: failure.status, billRef });
    return res.json({ success: true, results });
  } catch (err) {
    console.error('[Order Update SMS Error]:', err.message);
    return res.status(err instanceof SmsSendError ? 502 : 500).json({
      error: err instanceof SmsSendError ? err.message : 'SMS প্রক্রিয়াকরণে সমস্যা হয়েছে। সার্ভার লগ দেখুন।',
      code: err instanceof SmsSendError ? err.code : 'internal',
      billRef
    });
  }
});

export default router;
