-- Customer Loyalty, Tiered Rewards & OTP Portal Migration

CREATE TABLE IF NOT EXISTS public.loyalty_settings (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  points_per_inverter INTEGER NOT NULL DEFAULT 100,
  bdt_per_point NUMERIC(10, 2) NOT NULL DEFAULT 1.00,
  min_cash_redeem_points INTEGER NOT NULL DEFAULT 100,
  silver_target_points INTEGER NOT NULL DEFAULT 500,
  silver_reward_title TEXT NOT NULL DEFAULT 'Silver Tier Reward',
  silver_reward_description TEXT NOT NULL DEFAULT 'Special Silver member gift package',
  gold_target_points INTEGER NOT NULL DEFAULT 1500,
  gold_reward_title TEXT NOT NULL DEFAULT 'Gold Tier Reward',
  gold_reward_description TEXT NOT NULL DEFAULT 'Special Gold member gift package',
  diamond_target_points INTEGER NOT NULL DEFAULT 3000,
  diamond_reward_title TEXT NOT NULL DEFAULT 'Diamond Tier Reward',
  diamond_reward_description TEXT NOT NULL DEFAULT 'Special Diamond member gift package',
  order_sms_enabled BOOLEAN NOT NULL DEFAULT true,
  points_start_date DATE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.loyalty_settings
  ADD COLUMN IF NOT EXISTS points_start_date DATE;

INSERT INTO public.loyalty_settings (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.customer_otps (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_normalized TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('login', 'redeem')),
  otp_hash TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  is_used BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customer_otps_phone_purpose
  ON public.customer_otps (phone_normalized, purpose, created_at DESC);

CREATE TABLE IF NOT EXISTS public.customer_redemptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_phone TEXT NOT NULL,
  customer_name TEXT,
  claim_type TEXT NOT NULL CHECK (claim_type IN ('cash', 'package')),
  package_tier TEXT CHECK (package_tier IN ('silver', 'gold', 'diamond')),
  package_title TEXT,
  points_used INTEGER NOT NULL DEFAULT 0,
  cash_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'completed', 'rejected')),
  note TEXT,
  admin_note TEXT,
  otp_verified BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_customer_redemptions_phone
  ON public.customer_redemptions (customer_phone, created_at DESC);

ALTER TABLE public.loyalty_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_redemptions ENABLE ROW LEVEL SECURITY;
