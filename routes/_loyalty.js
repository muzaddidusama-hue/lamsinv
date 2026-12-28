import crypto from 'node:crypto';
import process from 'node:process';
import { Buffer } from 'node:buffer';
import { normalizeBdPhone } from './_sms.js';

export const DEFAULT_LOYALTY_SETTINGS = {
  id: 1,
  points_per_inverter: 100,
  inverter_model_points: {},
  bdt_per_point: 1,
  min_cash_redeem_points: 100,
  silver_target_points: 500,
  silver_reward_title: 'Silver Tier Reward',
  silver_reward_description: 'Special Silver member gift package',
  gold_target_points: 1500,
  gold_reward_title: 'Gold Tier Reward',
  gold_reward_description: 'Special Gold member gift package',
  diamond_target_points: 3000,
  diamond_reward_title: 'Diamond Tier Reward',
  diamond_reward_description: 'Special Diamond member gift package',
  order_sms_enabled: true,
  points_start_date: null
};

/**
 * Mirrors src/utils/inverterUtils.js so server-side point calculation
 * matches the frontend inverter classification.
 */
export function isInverterProduct(product) {
  if (!product) return false;
  const category = String(product.category || '').toLowerCase().trim();
  const name = String(product.name || '').toLowerCase().trim();
  const model = String(product.model || '').toLowerCase().trim();
  const desc = String(product.description || '').toLowerCase().trim();

  if (
    category.includes('solar panel') ||
    category.includes('panel 12v') ||
    category.includes('panel 24v') ||
    /\b(?:solar\s*(?:pv\s*)?panel|photovoltaic\s*panel|pv\s*panel)\b/.test(name) ||
    category.includes('battery') ||
    category.includes('lithium')
  ) {
    return false;
  }

  if (
    (category.includes('accessories') || category.includes('accessory') || category.includes('cable') || category.includes('structure')) &&
    !category.includes('inverter') && !name.includes('inverter')
  ) {
    return false;
  }

  const inverterKeywords = [
    'inverter', 'hybrid', 'on-grid', 'on grid', 'ongrid',
    'off-grid', 'off grid', 'offgrid', 'grid-tie', 'grid tie',
    'grid tied', 'ips', 'ups', 'vfd'
  ];
  if (inverterKeywords.some((kw) => category.includes(kw) || name.includes(kw) || model.includes(kw) || desc.includes(kw))) {
    return true;
  }

  const inverterBrands = [
    'jfy', 'solaron', 'inhenergy', 'growatt', 'must', 'srne',
    'felicity', 'deye', 'huawei', 'solis', 'voltronic', 'goodwe',
    'sma', 'sofar', 'jarrett', 'luminous', 'microtek', 'mictek',
    'sukam', 'su-kam', 'schneider'
  ];
  return inverterBrands.some((brand) => name.includes(brand) || model.includes(brand));
}

function getTokenSecret() {
  return process.env.CUSTOMER_JWT_SECRET || process.env.SUPABASE_SERVICE_ROLE_KEY || 'lams-customer-fallback-secret';
}

export function hashOtp(phoneNormalized, purpose, otp) {
  return crypto
    .createHmac('sha256', getTokenSecret())
    .update(`${phoneNormalized}:${purpose}:${String(otp).trim()}`)
    .digest('hex');
}

export function signCustomerToken(phoneNormalized, customerName = '') {
  const payload = {
    sub: phoneNormalized,
    name: customerName,
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000 // 7 days
  };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', getTokenSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyCustomerToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [encoded, sig] = token.split('.');
  if (!encoded || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', getTokenSecret()).update(encoded).digest('base64url');
  const actualBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!payload?.sub || !payload?.exp || Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * Generates a short, deterministic, HMAC-signed unique link token for a customer.
 */
export function signCustomerPortalLinkToken(phoneNormalized) {
  const norm = normalizeBdPhone(phoneNormalized);
  if (!norm) return '';
  const sig = crypto
    .createHmac('sha256', getTokenSecret())
    .update(`portal-link:${norm.local11}`)
    .digest('base64url')
    .slice(0, 22);
  return `${norm.local11}.${sig}`;
}

export function verifyCustomerPortalLinkToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const [rawPhone, sig] = token.split('.');
  const norm = normalizeBdPhone(rawPhone);
  if (!norm || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', getTokenSecret())
    .update(`portal-link:${norm.local11}`)
    .digest('base64url')
    .slice(0, 22);
  const actualBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (actualBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(actualBuf, expectedBuf)) {
    return null;
  }
  return norm.local11;
}

export function buildCustomerPortalUrl(phoneNormalized) {
  const baseUrl = (process.env.PUBLIC_APP_URL || 'https://lamspower.pro.bd').replace(/\/+$/, '');
  const linkToken = signCustomerPortalLinkToken(phoneNormalized);
  return linkToken ? `${baseUrl}/customer?t=${encodeURIComponent(linkToken)}` : `${baseUrl}/customer`;
}

export async function getLoyaltySettings(supabaseAdmin) {
  try {
    const { data, error } = await supabaseAdmin
      .from('loyalty_settings')
      .select('*')
      .eq('id', 1)
      .maybeSingle();
    if (error || !data) return { ...DEFAULT_LOYALTY_SETTINGS };
    return {
      ...DEFAULT_LOYALTY_SETTINGS,
      ...data,
      points_per_inverter: Number(data.points_per_inverter) || 0,
      inverter_model_points: data.inverter_model_points || {},
      bdt_per_point: Number(data.bdt_per_point) || 0,
      min_cash_redeem_points: Number(data.min_cash_redeem_points) || 0,
      silver_target_points: Number(data.silver_target_points) || 500,
      gold_target_points: Number(data.gold_target_points) || 1500,
      diamond_target_points: Number(data.diamond_target_points) || 3000,
      points_start_date: data.points_start_date || null
    };
  } catch {
    return { ...DEFAULT_LOYALTY_SETTINGS };
  }
}

/**
 * Finds customer profile + all matching chalans (with items & products) by phone.
 */
export async function findCustomerDataByPhone(supabaseAdmin, rawPhone) {
  const norm = normalizeBdPhone(rawPhone);
  if (!norm) return null;

  const { local11, intl13 } = norm;
  const last4 = local11.slice(-4);

  // 1. Find matching customer records (handles 01..., 8801..., +8801..., dashes, spaces)
  const { data: customerRows, error: custError } = await supabaseAdmin
    .from('customers')
    .select('id, name, phone, address, created_at')
    .ilike('phone', `%${last4}%`)
    .limit(500);

  if (custError) throw custError;
  const matchedCustomers = (customerRows || []).filter((c) => {
    const p = normalizeBdPhone(c.phone);
    return p && p.local11 === local11;
  });
  const customerIds = matchedCustomers.map((c) => c.id);

  // 2. Find chalans either linked by customer_id or matching phone column
  const orFilters = [`phone.ilike.%${last4}%`];
  if (customerIds.length > 0) {
    orFilters.push(`customer_id.in.(${customerIds.join(',')})`);
  }

  const { data: chalanRows, error: chalanError } = await supabaseAdmin
    .from('chalans')
    .select(`
      id, chalan_no, bill_no, status, payment_method, total_amount, house,
      customer_id, customer_name, phone, address, is_in_house, created_at,
      chalan_items (
        id, product_id, quantity, unit_price, total_price, is_replace,
        products (id, name, model, category, watt, description)
      )
    `)
    .or(orFilters.join(','))
    .order('created_at', { ascending: false });

  if (chalanError) throw chalanError;

  const isTruthy = (val) => val === true || String(val || '').toLowerCase() === 'true';

  const chalans = (chalanRows || []).filter((ch) => {
    if (isTruthy(ch.is_in_house)) return false;
    if (customerIds.includes(ch.customer_id)) return true;
    const p = normalizeBdPhone(ch.phone);
    return p && p.local11 === local11;
  });

  const primaryCustomer = matchedCustomers[0] || null;
  const latestChalanWithName = chalans.find((c) => c.customer_name && c.customer_name !== 'Walk-in');

  const profile = {
    name: primaryCustomer?.name || latestChalanWithName?.customer_name || 'Customer',
    phone: local11,
    phoneIntl: intl13,
    address: primaryCustomer?.address || latestChalanWithName?.address || ''
  };

  return {
    exists: matchedCustomers.length > 0 || chalans.length > 0,
    profile,
    chalans
  };
}

export function inverterModelKey(product) {
  return JSON.stringify([product?.name, product?.model].map(value => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ')));
}

export function inverterPointsPerUnit(product, settings) {
  const value = settings.inverter_model_points?.[inverterModelKey(product)];
  return Number.isInteger(value) && value >= 0 ? value : (Number(settings.points_per_inverter) || 0);
}

export function computeLoyaltySummary(chalans, redemptions, settings) {
  const pointsPerInverter = Number(settings.points_per_inverter) || 0;
  const bdtPerPoint = Number(settings.bdt_per_point) || 0;
  const startDateMs = settings.points_start_date
    ? new Date(`${String(settings.points_start_date).slice(0, 10)}T00:00:00+06:00`).getTime()
    : 0;

  let totalInverters = 0;
  let totalEarnedPoints = 0;
  let totalSpentBdt = 0;
  let completedOrdersCount = 0;

  const purchases = (chalans || [])
    .filter((ch) => (Number(ch.total_amount) || 0) > 0)
    .map((ch) => {
    const status = String(ch.status || '').toLowerCase();
    const isCounted = status === 'paid' || status === 'completed';
    const chalanTime = ch.created_at ? new Date(ch.created_at).getTime() : 0;
    const isAfterStartDate = !startDateMs || (Number.isFinite(chalanTime) && chalanTime >= startDateMs);

    let chalanInverters = 0;
    let chalanPoints = 0;

    const items = (ch.chalan_items || []).map((item) => {
      const qty = Number(item.quantity) || 0;
      const itemTotal = Number(item.total_price) || 0;
      const isInv = isInverterProduct(item.products);
      const isRep = item.is_replace === true || String(item.is_replace || '').toLowerCase() === 'true';
      const isEligible = isCounted && isAfterStartDate && !isRep && itemTotal > 0 && isInv;
      const itemPoints = isEligible ? qty * inverterPointsPerUnit(item.products, settings) : 0;

      if (isEligible) {
        chalanInverters += qty;
        chalanPoints += itemPoints;
      }

      return {
        id: item.id,
        productName: item.products?.name || 'Product',
        model: item.products?.model || '',
        category: item.products?.category || '',
        quantity: qty,
        unitPrice: Number(item.unit_price) || 0,
        totalPrice: Number(item.total_price) || 0,
        isReplace: isRep,
        isInverter: isInv,
        pointsEarned: itemPoints
      };
    });

    if (isCounted) {
      completedOrdersCount += 1;
      totalInverters += chalanInverters;
      totalEarnedPoints += chalanPoints;
      totalSpentBdt += Number(ch.total_amount) || 0;
    }

    return {
      id: ch.id,
      chalanNo: ch.chalan_no,
      billNo: ch.bill_no,
      status: ch.status,
      paymentMethod: ch.payment_method,
      totalAmount: Number(ch.total_amount) || 0,
      house: ch.house,
      createdAt: ch.created_at,
      inverterCount: chalanInverters,
      pointsEarned: chalanPoints,
      items
    };
  });

  const activeRedemptions = (redemptions || []).filter((r) => r.status !== 'rejected');
  const redeemedPoints = activeRedemptions.reduce((sum, r) => sum + (Number(r.points_used) || 0), 0);
  const availablePoints = Math.max(0, totalEarnedPoints - redeemedPoints);
  const availableCashBdt = Number((availablePoints * bdtPerPoint).toFixed(2));

  const silverTarget = Number(settings.silver_target_points) || 500;
  const goldTarget = Number(settings.gold_target_points) || 1500;
  const diamondTarget = Number(settings.diamond_target_points) || 3000;

  const claimedTiers = new Set(
    activeRedemptions
      .filter((r) => r.claim_type === 'package' && r.package_tier)
      .map((r) => r.package_tier)
  );

  const tierStatus = (tierKey, title, description, target) => {
    const unlocked = totalEarnedPoints >= target;
    const claimRecord = activeRedemptions.find((r) => r.claim_type === 'package' && r.package_tier === tierKey);
    return {
      tier: tierKey,
      title,
      description,
      targetPoints: target,
      unlocked,
      claimed: claimedTiers.has(tierKey),
      claimStatus: claimRecord?.status || null,
      pointsRemaining: Math.max(0, target - totalEarnedPoints)
    };
  };

  const tiers = [
    tierStatus('silver', settings.silver_reward_title, settings.silver_reward_description, silverTarget),
    tierStatus('gold', settings.gold_reward_title, settings.gold_reward_description, goldTarget),
    tierStatus('diamond', settings.diamond_reward_title, settings.diamond_reward_description, diamondTarget)
  ];

  let currentTier = 'starter';
  let nextTier = tiers[0];
  let segmentStart = 0;
  let segmentEnd = silverTarget;
  let congratulationMessage = '';

  if (totalEarnedPoints >= diamondTarget) {
    currentTier = 'diamond';
    nextTier = null;
    segmentStart = goldTarget;
    segmentEnd = diamondTarget;
    congratulationMessage = `অভিনন্দন! আপনি সর্বোচ্চ Diamond টার্গেট (${diamondTarget} পয়েন্ট) সম্পন্ন করেছেন!`;
  } else if (totalEarnedPoints >= goldTarget) {
    currentTier = 'gold';
    nextTier = tiers[2];
    segmentStart = goldTarget;
    segmentEnd = diamondTarget;
    congratulationMessage = `অভিনন্দন! আপনি Gold প্যাকেজ অর্জন করেছেন! এখন Diamond-এর টার্গেট (${diamondTarget} পয়েন্ট) শুরু হয়েছে।`;
  } else if (totalEarnedPoints >= silverTarget) {
    currentTier = 'silver';
    nextTier = tiers[1];
    segmentStart = silverTarget;
    segmentEnd = goldTarget;
    congratulationMessage = `অভিনন্দন! আপনি Silver প্যাকেজ অর্জন করেছেন! এখন Gold-এর টার্গেট (${goldTarget} পয়েন্ট) শুরু হয়েছে।`;
  }

  const progressPercent = nextTier
    ? Math.min(100, Math.max(0, Math.round(((totalEarnedPoints - segmentStart) / Math.max(1, segmentEnd - segmentStart)) * 100)))
    : 100;

  return {
    summary: {
      completedOrdersCount,
      totalInverters,
      totalSpentBdt,
      totalEarnedPoints,
      redeemedPoints,
      availablePoints,
      availableCashBdt,
      pointsPerInverter,
      bdtPerPoint,
      minCashRedeemPoints: Number(settings.min_cash_redeem_points) || 100,
      currentTier,
      nextTier,
      progressPercent,
      congratulationMessage,
      tiers
    },
    purchases
  };
}
