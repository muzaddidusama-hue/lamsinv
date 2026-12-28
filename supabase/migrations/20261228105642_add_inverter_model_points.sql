ALTER TABLE public.loyalty_settings
  ADD COLUMN IF NOT EXISTS inverter_model_points JSONB NOT NULL DEFAULT '{}'::jsonb
  CHECK (jsonb_typeof(inverter_model_points) = 'object');
