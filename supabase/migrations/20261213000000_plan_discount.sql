-- ============================================================
-- 2026-12-13 — Premium tariflariga chegirma
-- ============================================================
-- plans.old_amount — chegirmadan oldingi narx. NULL bo'lsa chegirma yo'q.
-- Sayt (Premium sahifasi) old_amount bo'lsa eski narxni chizib, burchakda "-N%" ko'rsatadi.
-- Telegram bot va admin panel avvalgidek `amount` (yangi narx) bilan ishlaydi.
--
-- Chegirmani tugatish (SQL Editor):
--   UPDATE public.plans SET amount = old_amount, old_amount = NULL, updated_at = now() WHERE old_amount IS NOT NULL;
--
-- Idempotent: qayta ishga tushirish xavfsiz.

ALTER TABLE public.plans ADD COLUMN IF NOT EXISTS old_amount integer;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'plans_old_amount_check') THEN
    ALTER TABLE public.plans ADD CONSTRAINT plans_old_amount_check CHECK (old_amount IS NULL OR old_amount > 0);
  END IF;
END $$;

-- Yangi narxlar: haftalik 15 000 → 10 000, oylik 33 000 → 25 000, 3 oylik 83 000 → 60 000
UPDATE public.plans SET old_amount = NULL WHERE id IN ('plan_7', 'plan_30', 'plan_90');
UPDATE public.plans SET amount = 10000, old_amount = 15000, updated_at = now() WHERE id = 'plan_7';
UPDATE public.plans SET amount = 25000, old_amount = 33000, updated_at = now() WHERE id = 'plan_30';
UPDATE public.plans SET amount = 60000, old_amount = 83000, updated_at = now() WHERE id = 'plan_90';

GRANT SELECT ON public.plans TO anon, authenticated;