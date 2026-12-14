-- ============================================================
-- 2026-12-14 — O'sish: 24 soatlik sinov, chegirma muddati, sotuv voronkasi
-- ============================================================
-- Idempotent: qayta ishga tushirish xavfsiz.
--
--  1. start_trial(): email tasdiqlangan, hali sinov olmagan va hech qachon to'lamagan foydalanuvchiga
--     24 soatlik Premium sinov. Brauzer o'zi chaqiradi (kirishda); qayta chaqirish hech narsa bermaydi.
--  2. Sinov cheklovi: sinov davomida ko'pi bilan 5 variant, 5 mavzu, 5 video (trial_usage).
--     Avvalgidek to'liq premiumda 5–6 hisob bilan butun baza ko'chirib olinardi.
--  3. plans.promo_ends_at — chegirma tugash vaqti (saytda ortga sanash). Vaqt o'tgach
--     pg_cron eski narxlarni avtomatik qaytaradi (end_expired_promos).
--  4. funnel_events + track_funnel() + get_funnel(): admin panelda sotuv voronkasi.

-- ─────────────────────────────────────────────────────────────
-- 1. SINOV
-- ─────────────────────────────────────────────────────────────
-- Brauzer tarif/sinov maydonlarini o'zgartira olmaydi. Yagona istisno — ishonchli DEFINER funksiya
-- (start_trial) tranzaksiya ichida app.trusted_grant='on' o'rnatgan holat. Brauzer bu sozlamani
-- o'rnata olmaydi: PostgREST faqat request.* sozlamalarini uzatadi, set_config esa ochiq emas.
CREATE OR REPLACE FUNCTION public.protect_tariff_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF public.is_client_context() AND coalesce(current_setting('app.trusted_grant', true), '') <> 'on' THEN
    NEW.id                 := OLD.id;
    NEW.email              := OLD.email;
    NEW.created_at         := OLD.created_at;
    NEW.tariff_days        := OLD.tariff_days;
    NEW.tariff_start_date  := OLD.tariff_start_date;
    NEW.tariff_end_date    := OLD.tariff_end_date;
    NEW.is_trial_used      := OLD.is_trial_used;
    NEW.trial_start_date   := OLD.trial_start_date;
    NEW.trial_end_date     := OLD.trial_end_date;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.start_trial()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_confirmed timestamptz;
  p record;
  v_end timestamptz := now() + interval '24 hours';
BEGIN
  IF v_uid IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_authenticated');
  END IF;
  SELECT email_confirmed_at INTO v_confirmed FROM auth.users WHERE id = v_uid;
  IF v_confirmed IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'email_not_confirmed');
  END IF;

  SELECT tariff_days, tariff_start_date, is_trial_used INTO p
    FROM public.profiles WHERE id = v_uid FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'no_profile');
  END IF;
  IF coalesce(p.is_trial_used, false) OR p.tariff_start_date IS NOT NULL OR coalesce(p.tariff_days, 0) > 0 THEN
    RETURN jsonb_build_object('ok', false, 'error', 'not_eligible');
  END IF;

  PERFORM set_config('app.trusted_grant', 'on', true);
  UPDATE public.profiles
     SET is_trial_used = true, trial_start_date = now(), trial_end_date = v_end
   WHERE id = v_uid;
  PERFORM set_config('app.trusted_grant', '', true);

  RETURN jsonb_build_object('ok', true, 'expires_at', v_end);
END;
$$;
REVOKE ALL ON FUNCTION public.start_trial() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.start_trial() TO authenticated, service_role;

-- Sinov davomida ochilgan variant / mavzu / videolar
CREATE TABLE IF NOT EXISTS public.trial_usage (
  user_id    uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  kind       text NOT NULL CHECK (kind IN ('variant', 'topic', 'video')),
  item       text NOT NULL CHECK (length(item) BETWEEN 1 AND 200),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind, item)
);
ALTER TABLE public.trial_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trial_usage FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.trial_usage TO service_role;

-- true — ruxsat (ilgari ochilgan yoki limit ichida, yozib qo'yiladi); false — limit tugagan
CREATE OR REPLACE FUNCTION public.consume_trial_item(p_uid uuid, p_kind text, p_item text, p_max integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF p_uid IS NULL OR p_kind NOT IN ('variant', 'topic', 'video') OR coalesce(p_item, '') = '' THEN
    RETURN false;
  END IF;
  -- Bir vaqtdagi parallel so'rovlar limitdan oshib ketmasin
  PERFORM pg_advisory_xact_lock(hashtext('trial:' || p_uid::text || ':' || p_kind));
  IF EXISTS (SELECT 1 FROM public.trial_usage WHERE user_id = p_uid AND kind = p_kind AND item = p_item) THEN
    RETURN true;
  END IF;
  IF (SELECT count(*) FROM public.trial_usage WHERE user_id = p_uid AND kind = p_kind) >= greatest(p_max, 0) THEN
    RETURN false;
  END IF;
  INSERT INTO public.trial_usage (user_id, kind, item) VALUES (p_uid, p_kind, left(p_item, 200));
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.consume_trial_item(uuid, text, text, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.consume_trial_item(uuid, text, text, integer) TO service_role;

-- Brauzer uchun: o'z sinovidan qancha ishlatilgani
CREATE OR REPLACE FUNCTION public.get_my_trial_usage()
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'variant', count(*) FILTER (WHERE kind = 'variant'),
    'topic',   count(*) FILTER (WHERE kind = 'topic'),
    'video',   count(*) FILTER (WHERE kind = 'video'))
  FROM public.trial_usage WHERE user_id = auth.uid();
$$;
REVOKE ALL ON FUNCTION public.get_my_trial_usage() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_trial_usage() TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 2. CHEGIRMA MUDDATI
-- ─────────────────────────────────────────────────────────────
ALTER TABLE public.plans ADD COLUMN IF NOT EXISTS promo_ends_at timestamptz;
UPDATE public.plans SET promo_ends_at = timestamptz '2026-12-31 23:59:59+05'
 WHERE old_amount IS NOT NULL AND promo_ends_at IS NULL;

-- Muddati o'tgan chegirmalar: eski narx qaytadi (pg_cron har soatda chaqiradi)
CREATE OR REPLACE FUNCTION public.end_expired_promos()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE n integer;
BEGIN
  UPDATE public.plans
     SET amount = old_amount, old_amount = NULL, promo_ends_at = NULL, updated_at = now()
   WHERE old_amount IS NOT NULL AND promo_ends_at IS NOT NULL AND promo_ends_at <= now();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.end_expired_promos() FROM PUBLIC, anon, authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'end-expired-promos';
    PERFORM cron.schedule('end-expired-promos', '5 * * * *', 'SELECT public.end_expired_promos()');
  END IF;
END $$;

-- ─────────────────────────────────────────────────────────────
-- 3. SOTUV VORONKASI
-- ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.funnel_events (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  step       text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_funnel_events_time ON public.funnel_events (created_at);
CREATE INDEX IF NOT EXISTS idx_funnel_events_user_step ON public.funnel_events (user_id, step, created_at DESC);
ALTER TABLE public.funnel_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.funnel_events FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.track_funnel(p_step text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE v_uid uuid := auth.uid();
BEGIN
  IF v_uid IS NULL THEN RETURN jsonb_build_object('ok', false, 'error', 'not_authenticated'); END IF;
  IF p_step IS NULL OR p_step NOT IN ('limit_hit', 'trial_limit', 'upsell_view', 'upsell_click', 'pro_view', 'bot_click') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_step');
  END IF;
  -- Bir xil qadam 30 daqiqada bir marta yoziladi (sahifa yangilanishlari voronkani buzmasin)
  IF EXISTS (SELECT 1 FROM public.funnel_events
              WHERE user_id = v_uid AND step = p_step AND created_at > now() - interval '30 minutes') THEN
    RETURN jsonb_build_object('ok', true, 'skipped', true);
  END IF;
  INSERT INTO public.funnel_events (user_id, step) VALUES (v_uid, p_step);
  RETURN jsonb_build_object('ok', true);
END;
$$;
REVOKE ALL ON FUNCTION public.track_funnel(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.track_funnel(text) TO authenticated;

-- Admin: so'nggi p_days kundagi voronka (har qadamda noyob foydalanuvchilar soni) va tushum
CREATE OR REPLACE FUNCTION public.get_funnel(p_days integer DEFAULT 30)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_from timestamptz := now() - make_interval(days => least(greatest(coalesce(p_days, 30), 1), 365));
  v_ev jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'forbidden');
  END IF;
  SELECT coalesce(jsonb_object_agg(step, n), '{}'::jsonb) INTO v_ev FROM (
    SELECT step, count(DISTINCT user_id) AS n FROM public.funnel_events WHERE created_at >= v_from GROUP BY step
  ) s;
  RETURN jsonb_build_object(
    'ok', true,
    'days', least(greatest(coalesce(p_days, 30), 1), 365),
    'signed_up',     (SELECT count(*) FROM public.profiles WHERE created_at >= v_from),
    'trial_started', (SELECT count(*) FROM public.profiles WHERE trial_start_date >= v_from),
    'tested',        (SELECT count(DISTINCT user_id) FROM public.test_results WHERE completed_at >= v_from),
    'events',        v_ev,
    'paid',          (SELECT count(DISTINCT coalesce(user_id::text, email)) FROM public.chek
                       WHERE status = 'approved' AND coalesce(reviewed_at, created_at) >= v_from),
    'revenue',       (SELECT coalesce(sum(amount), 0) FROM public.chek
                       WHERE status = 'approved' AND coalesce(reviewed_at, created_at) >= v_from)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.get_funnel(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_funnel(integer) TO authenticated;