ALTER TABLE public.chalan_items
  ADD COLUMN IF NOT EXISTS sms_watt INTEGER
  CHECK (sms_watt BETWEEN 1 AND 9999);
