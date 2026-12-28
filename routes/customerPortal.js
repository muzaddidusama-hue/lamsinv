import crypto from 'node:crypto';
import process from 'node:process';
import express from 'express';
import { getAdminClient } from './auth.js';
import { sendTelegram } from './notifications.js';
import { normalizeBdPhone, sendBulkSmsBd } from './_sms.js';
import { rewardClaimsOpen } from './_rewardAvailability.js';
import {
  computeLoyaltySummary,
  findCustomerDataByPhone,
  getLoyaltySettings,
  inverterModelKey,
  inverterPointsPerUnit,
  isInverterProduct,
  hashOtp,
  signCustomerToken,
  verifyCustomerPortalLinkToken,
  verifyCustomerToken
} from './_loyalty.js';

export const router = express.Router();

async function getRewardModelList(db, settings) {
  const models = new Map();
  for (let start = 0; ; start += 1000) {
    const { data, error } = await db.from('products').select('id, name, model, category, description').order('id').range(start, start + 999);
    if (error) throw error;
    for (const product of data || []) {
      if (!isInverterProduct(product)) continue;
      const key = inverterModelKey(product);
      if (!models.has(key)) models.set(key, { key, name: product.name, model: product.model, points: inverterPointsPerUnit(product, settings) });
    }
    if ((data || []).length < 1000) break;
  }
  return [...models.values()].sort((a, b) => `${a.name} ${a.model}`.localeCompare(`${b.name} ${b.model}`));
}

function requireOpenRewardClaims(req, res, next) {
  if (!rewardClaimsOpen()) return res.status(403).json({ error: 'রিওয়ার্ড ক্লেইম ১ জুলাই ২০২৭ থেকে চালু হবে।' });
  return next();
}

const OTP_EXPIRY_MINUTES = 5;
const OTP_COOLDOWN_SECONDS = 60;
const MAX_OTP_ATTEMPTS = 5;

const isOtpEnabled = () => String(process.env.CUSTOMER_OTP_ENABLED || 'false').toLowerCase() === 'true';

router.get('/config', (req, res) => {
  return res.json({ otpEnabled: isOtpEnabled() });
});

function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

function authenticateCustomer(req, res, next) {
  const token = req.headers.authorization?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return res.status(401).json({ error: 'লগিন সেশন পাওয়া যায়নি। আবার লগিন করুন।' });
  const payload = verifyCustomerToken(token);
  if (!payload) return res.status(401).json({ error: 'আপনার সেশন মেয়াদ শেষ হয়েছে। অনুগ্রহ করে পুনরায় লগিন করুন।' });

  const adminClient = getAdminClient();
  if (!adminClient) return res.status(503).json({ error: 'সার্ভার ডাটাবেজ কনফিগার করা নেই।' });

  req.customerPhone = payload.sub;
  req.supabaseAdmin = adminClient;
  return next();
}

async function issueAndSendOtp(supabaseAdmin, phoneNorm, purpose, messageTextBuilder) {
  // Rate limit: prevent spamming OTP within cooldown window
  const cooldownThreshold = new Date(Date.now() - OTP_COOLDOWN_SECONDS * 1000).toISOString();
  const { data: recentOtps, error: recentErr } = await supabaseAdmin
    .from('customer_otps')
    .select('id, created_at')
    .eq('phone_normalized', phoneNorm.local11)
    .eq('purpose', purpose)
    .gte('created_at', cooldownThreshold)
    .order('created_at', { ascending: false })
    .limit(1);

  if (recentErr) throw recentErr;
  if (recentOtps && recentOtps.length > 0) {
    const elapsed = Math.floor((Date.now() - new Date(recentOtps[0].created_at).getTime()) / 1000);
    const waitSeconds = Math.max(1, OTP_COOLDOWN_SECONDS - elapsed);
    const err = new Error(`অনুগ্রহ করে ${waitSeconds} সেকেন্ড পর আবার OTP পাঠান।`);
    err.statusCode = 429;
    throw err;
  }

  const otp = generateSixDigitOtp();
  const otpHash = hashOtp(phoneNorm.local11, purpose, otp);
  const expiresAt = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000).toISOString();

  // Mark previous unused OTPs for this purpose as used
  await supabaseAdmin
    .from('customer_otps')
    .update({ is_used: true })
    .eq('phone_normalized', phoneNorm.local11)
    .eq('purpose', purpose)
    .eq('is_used', false);

  const { error: insertErr } = await supabaseAdmin
    .from('customer_otps')
    .insert([{
      phone_normalized: phoneNorm.local11,
      purpose,
      otp_hash: otpHash,
      expires_at: expiresAt
    }]);

  if (insertErr) throw insertErr;

  const smsText = messageTextBuilder(otp);
  await sendBulkSmsBd({ to: phoneNorm.local11, message: smsText });

  return { expiresInSeconds: OTP_EXPIRY_MINUTES * 60 };
}

async function verifyStoredOtp(supabaseAdmin, phoneLocal11, purpose, otpInput) {
  const cleanOtp = String(otpInput || '').trim();
  if (!/^\d{6}$/.test(cleanOtp)) {
    const err = new Error('সঠিক ৬ ডিজিটের OTP কোড লিখুন।');
    err.statusCode = 400;
    throw err;
  }

  const { data: otpRows, error } = await supabaseAdmin
    .from('customer_otps')
    .select('*')
    .eq('phone_normalized', phoneLocal11)
    .eq('purpose', purpose)
    .eq('is_used', false)
    .order('created_at', { ascending: false })
    .limit(1);

  if (error) throw error;
  const record = otpRows?.[0];
  if (!record) {
    const err = new Error('কোনো সক্রিয় OTP পাওয়া যায়নি। নতুন OTP পাঠান।');
    err.statusCode = 400;
    throw err;
  }

  if (new Date(record.expires_at).getTime() < Date.now()) {
    await supabaseAdmin.from('customer_otps').update({ is_used: true }).eq('id', record.id);
    const err = new Error('OTP-এর মেয়াদ শেষ হয়ে গেছে। নতুন OTP পাঠান।');
    err.statusCode = 400;
    throw err;
  }

  if ((record.attempts || 0) >= MAX_OTP_ATTEMPTS) {
    await supabaseAdmin.from('customer_otps').update({ is_used: true }).eq('id', record.id);
    const err = new Error('অনেকবার ভুল OTP দেওয়া হয়েছে। নতুন OTP পাঠান।');
    err.statusCode = 429;
    throw err;
  }

  const expectedHash = hashOtp(phoneLocal11, purpose, cleanOtp);
  if (expectedHash !== record.otp_hash) {
    await supabaseAdmin
      .from('customer_otps')
      .update({ attempts: (record.attempts || 0) + 1 })
      .eq('id', record.id);
    const err = new Error('OTP কোডটি সঠিক নয়।');
    err.statusCode = 400;
    throw err;
  }

  await supabaseAdmin.from('customer_otps').update({ is_used: true }).eq('id', record.id);
  return true;
}

// 0b. One-click Magic Link Login (verifies signed customer link token; redeem still requires OTP in production)
router.post('/magic-login', async (req, res) => {
  const adminClient = getAdminClient();
  if (!adminClient) return res.status(503).json({ error: 'সার্ভার কনফিগারেশন সম্পূর্ণ নয়।' });

  const phoneLocal11 = verifyCustomerPortalLinkToken(req.body?.token);
  if (!phoneLocal11) {
    return res.status(401).json({ error: 'কাস্টমার লিংকটি সঠিক নয় বা মেয়াদোত্তীর্ণ।' });
  }

  try {
    const customerData = await findCustomerDataByPhone(adminClient, phoneLocal11);
    if (!customerData?.exists) {
      return res.status(404).json({ error: 'এই কাস্টমারের কোনো রেকর্ড পাওয়া যায়নি।' });
    }

    const token = signCustomerToken(phoneLocal11, customerData.profile.name);
    return res.json({
      success: true,
      token,
      customer: customerData.profile
    });
  } catch (err) {
    console.error('[Customer Magic Login Error]:', err.message);
    return res.status(500).json({ error: err.message || 'লগিন করতে সমস্যা হয়েছে।' });
  }
});

// 0. Direct Login (Testing mode only when CUSTOMER_OTP_ENABLED !== 'true')
router.post('/direct-login', async (req, res) => {
  if (isOtpEnabled()) {
    return res.status(403).json({ error: 'OTP লগিন চালু রয়েছে। অনুগ্রহ করে OTP দিয়ে লগিন করুন।' });
  }
  const adminClient = getAdminClient();
  if (!adminClient) return res.status(503).json({ error: 'সার্ভার কনফিগারেশন সম্পূর্ণ নয়।' });

  const phoneNorm = normalizeBdPhone(req.body?.phone);
  if (!phoneNorm) {
    return res.status(400).json({ error: 'সঠিক বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।' });
  }

  try {
    const customerData = await findCustomerDataByPhone(adminClient, phoneNorm.local11);
    if (!customerData?.exists) {
      return res.status(404).json({ error: 'এই মোবাইল নম্বরে কোনো ক্রয় বা কাস্টমার রেকর্ড পাওয়া যায়নি।' });
    }

    const token = signCustomerToken(phoneNorm.local11, customerData.profile.name);
    return res.json({
      success: true,
      token,
      customer: customerData.profile
    });
  } catch (err) {
    console.error('[Customer Direct Login Error]:', err.message);
    return res.status(500).json({ error: err.message || 'লগিন করতে সমস্যা হয়েছে।' });
  }
});

// 1. Send Login OTP
router.post('/send-otp', async (req, res) => {
  const adminClient = getAdminClient();
  if (!adminClient) return res.status(503).json({ error: 'সার্ভার কনফিগারেশন সম্পূর্ণ নয়।' });

  const phoneNorm = normalizeBdPhone(req.body?.phone);
  if (!phoneNorm) {
    return res.status(400).json({ error: 'সঠিক বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।' });
  }

  try {
    const customerData = await findCustomerDataByPhone(adminClient, phoneNorm.local11);
    if (!customerData?.exists) {
      return res.status(404).json({ error: 'এই মোবাইল নম্বরে কোনো ক্রয় বা কাস্টমার রেকর্ড পাওয়া যায়নি।' });
    }

    const result = await issueAndSendOtp(
      adminClient,
      phoneNorm,
      'login',
      (otp) => `Your LAMS POWER OTP is ${otp}. Valid for ${OTP_EXPIRY_MINUTES} minutes.`
    );

    return res.json({
      success: true,
      phone: phoneNorm.local11,
      expiresInSeconds: result.expiresInSeconds,
      message: `${phoneNorm.local11} নম্বরে ৬ ডিজিটের OTP পাঠানো হয়েছে।`
    });
  } catch (err) {
    console.error('[Customer Send OTP Error]:', err.message);
    return res.status(err.statusCode || 500).json({ error: err.message || 'OTP পাঠাতে সমস্যা হয়েছে।' });
  }
});

// 2. Verify Login OTP
router.post('/verify-otp', async (req, res) => {
  const adminClient = getAdminClient();
  if (!adminClient) return res.status(503).json({ error: 'সার্ভার কনফিগারেশন সম্পূর্ণ নয়।' });

  const phoneNorm = normalizeBdPhone(req.body?.phone);
  if (!phoneNorm) {
    return res.status(400).json({ error: 'সঠিক মোবাইল নম্বর দিন।' });
  }

  try {
    await verifyStoredOtp(adminClient, phoneNorm.local11, 'login', req.body?.otp);
    const customerData = await findCustomerDataByPhone(adminClient, phoneNorm.local11);
    if (!customerData?.exists) {
      return res.status(404).json({ error: 'কাস্টমার রেকর্ড পাওয়া যায়নি।' });
    }

    const token = signCustomerToken(phoneNorm.local11, customerData.profile.name);
    return res.json({
      success: true,
      token,
      customer: customerData.profile
    });
  } catch (err) {
    console.error('[Customer Verify OTP Error]:', err.message);
    return res.status(err.statusCode || 500).json({ error: err.message || 'OTP যাচাই করা যায়নি।' });
  }
});

// 3. Get Customer Dashboard (Purchase history, points, tiers, redemptions)
router.get('/dashboard', authenticateCustomer, async (req, res) => {
  try {
    const [customerData, settings, redemptionsRes] = await Promise.all([
      findCustomerDataByPhone(req.supabaseAdmin, req.customerPhone),
      getLoyaltySettings(req.supabaseAdmin),
      req.supabaseAdmin
        .from('customer_redemptions')
        .select('*')
        .eq('customer_phone', req.customerPhone)
        .order('created_at', { ascending: false })
    ]);

    if (!customerData?.exists) {
      return res.status(404).json({ error: 'কাস্টমারের তথ্য পাওয়া যায়নি।' });
    }

    const redemptions = redemptionsRes.error ? [] : (redemptionsRes.data || []);
    const { summary, purchases } = computeLoyaltySummary(customerData.chalans, redemptions, settings);
    const rewardModels = await getRewardModelList(req.supabaseAdmin, settings);

    return res.json({
      customer: customerData.profile,
      summary,
      purchases,
      rewardModels,
      rewardClaimsOpen: rewardClaimsOpen(),
      redemptions
    });
  } catch (err) {
    console.error('[Customer Dashboard Error]:', err.message);
    return res.status(500).json({ error: 'ড্যাশবোর্ড লোড করতে সমস্যা হয়েছে।' });
  }
});

function validateRedemptionRequest({ claimType, packageTier, pointsToRedeem, summary }) {
  if (claimType === 'cash') {
    const pts = Math.floor(Number(pointsToRedeem) || 0);
    if (pts <= 0) return { error: 'রিডিম করার জন্য সঠিক পয়েন্টের পরিমাণ লিখুন।' };
    if (pts < summary.minCashRedeemPoints) {
      return { error: `ক্যাশ ক্লেইম করতে কমপক্ষে ${summary.minCashRedeemPoints} পয়েন্ট প্রয়োজন।` };
    }
    if (pts > summary.availablePoints) {
      return { error: `আপনার অবশিষ্ট পয়েন্ট ${summary.availablePoints}। এর বেশি ক্লেইম করা যাবে না।` };
    }
    const cashAmount = Number((pts * summary.bdtPerPoint).toFixed(2));
    return {
      claimType: 'cash',
      pointsUsed: pts,
      cashAmount,
      packageTier: null,
      packageTitle: null
    };
  }

  if (claimType === 'package') {
    const tierObj = summary.tiers.find((t) => t.tier === packageTier);
    if (!tierObj) return { error: 'সঠিক রিওয়ার্ড প্যাকেজ নির্বাচন করুন।' };
    if (!tierObj.unlocked) {
      return { error: `${tierObj.title} আনলক করতে আরও ${tierObj.pointsRemaining} পয়েন্ট প্রয়োজন।` };
    }
    if (tierObj.claimed) {
      return { error: `আপনি ইতিমধ্যেই ${tierObj.title} ক্লেইম করেছেন।` };
    }
    return {
      claimType: 'package',
      pointsUsed: 0,
      cashAmount: 0,
      packageTier: tierObj.tier,
      packageTitle: tierObj.title
    };
  }

  return { error: 'সঠিক ক্লেইম টাইপ নির্বাচন করুন।' };
}

// 4. Send OTP for Redemption / Claim
router.post('/redeem/send-otp', authenticateCustomer, requireOpenRewardClaims, async (req, res) => {
  try {
    const [customerData, settings, redemptionsRes] = await Promise.all([
      findCustomerDataByPhone(req.supabaseAdmin, req.customerPhone),
      getLoyaltySettings(req.supabaseAdmin),
      req.supabaseAdmin
        .from('customer_redemptions')
        .select('*')
        .eq('customer_phone', req.customerPhone)
    ]);

    if (!customerData?.exists) return res.status(404).json({ error: 'কাস্টমার পাওয়া যায়নি।' });
    const redemptions = redemptionsRes.error ? [] : (redemptionsRes.data || []);
    const { summary } = computeLoyaltySummary(customerData.chalans, redemptions, settings);

    const validated = validateRedemptionRequest({
      claimType: req.body?.claimType,
      packageTier: req.body?.packageTier,
      pointsToRedeem: req.body?.pointsToRedeem,
      summary
    });
    if (validated.error) return res.status(400).json({ error: validated.error });

    const phoneNorm = normalizeBdPhone(req.customerPhone);
    const result = await issueAndSendOtp(
      req.supabaseAdmin,
      phoneNorm,
      'redeem',
      (otp) => `Your LAMS POWER OTP is ${otp}. Valid for ${OTP_EXPIRY_MINUTES} minutes.`
    );

    return res.json({
      success: true,
      expiresInSeconds: result.expiresInSeconds,
      message: `${phoneNorm.local11} নম্বরে রিডিম কনফার্মেশন OTP পাঠানো হয়েছে।`
    });
  } catch (err) {
    console.error('[Customer Redeem OTP Error]:', err.message);
    return res.status(err.statusCode || 500).json({ error: err.message || 'OTP পাঠাতে সমস্যা হয়েছে।' });
  }
});

// 5. Confirm Redemption / Claim (OTP verified when CUSTOMER_OTP_ENABLED === 'true')
router.post('/redeem/confirm', authenticateCustomer, requireOpenRewardClaims, async (req, res) => {
  try {
    const { otp, claimType, packageTier, pointsToRedeem, note } = req.body || {};
    const otpActive = isOtpEnabled();
    if (otpActive) {
      await verifyStoredOtp(req.supabaseAdmin, req.customerPhone, 'redeem', otp);
    }

    const [customerData, settings, redemptionsRes] = await Promise.all([
      findCustomerDataByPhone(req.supabaseAdmin, req.customerPhone),
      getLoyaltySettings(req.supabaseAdmin),
      req.supabaseAdmin
        .from('customer_redemptions')
        .select('*')
        .eq('customer_phone', req.customerPhone)
    ]);

    if (!customerData?.exists) return res.status(404).json({ error: 'কাস্টমার পাওয়া যায়নি।' });
    const redemptions = redemptionsRes.error ? [] : (redemptionsRes.data || []);
    const { summary } = computeLoyaltySummary(customerData.chalans, redemptions, settings);

    const validated = validateRedemptionRequest({
      claimType,
      packageTier,
      pointsToRedeem,
      summary
    });
    if (validated.error) return res.status(400).json({ error: validated.error });

    const { data: inserted, error: insertErr } = await req.supabaseAdmin
      .from('customer_redemptions')
      .insert([{
        customer_phone: req.customerPhone,
        customer_name: customerData.profile.name,
        claim_type: validated.claimType,
        package_tier: validated.packageTier,
        package_title: validated.packageTitle,
        points_used: validated.pointsUsed,
        cash_amount: validated.cashAmount,
        status: 'pending',
        note: note ? String(note).slice(0, 300) : null,
        otp_verified: otpActive
      }])
      .select()
      .single();

    if (insertErr) throw insertErr;

    // Notify admin via Telegram if configured (non-blocking)
    const claimDesc = validated.claimType === 'cash'
      ? `Cash Claim: ${validated.pointsUsed} pts (${validated.cashAmount} BDT)`
      : `Package Claim: ${validated.packageTitle} (${validated.packageTier.toUpperCase()})`;
    sendTelegram({
      message: `🎁 <b>New Customer Loyalty Claim</b>\nCustomer: ${customerData.profile.name}\nPhone: ${req.customerPhone}\nType: ${claimDesc}${note ? `\nNote: ${note}` : ''}`
    }).catch(() => {});

    return res.json({
      success: true,
      redemption: inserted,
      message: 'আপনার ক্লেইম রিকোয়েস্ট সফলভাবে জমা হয়েছে!'
    });
  } catch (err) {
    console.error('[Customer Redeem Confirm Error]:', err.message);
    return res.status(err.statusCode || 500).json({ error: err.message || 'ক্লেইম সম্পন্ন করা যায়নি।' });
  }
});

export default router;
