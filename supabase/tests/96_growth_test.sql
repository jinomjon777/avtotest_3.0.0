-- 20261214000000_growth.sql: sh supabase/tests/run.sh supabase/tests/96_growth_test.sql
\set ON_ERROR_STOP 0
\set A '''f0000000-0000-0000-0000-0000000000a1'''
\set B '''f0000000-0000-0000-0000-0000000000b1'''
\set C '''f0000000-0000-0000-0000-0000000000c1'''
\set PAID '''f0000000-0000-0000-0000-0000000000d1'''
\set ADM '''f0000000-0000-0000-0000-0000000000af'''
CREATE OR REPLACE FUNCTION public.__t(name text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN RAISE NOTICE '% | %', CASE WHEN coalesce(cond,false) THEN 'PASS' ELSE 'FAIL' END, name; END $$;
GRANT EXECUTE ON FUNCTION public.__t(text, boolean) TO anon, authenticated;

INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
  (:A, 'a1@q.uz', now()), (:B, 'b1@q.uz', NULL), (:C, 'c1@q.uz', now()), (:PAID, 'd1@q.uz', now()), (:ADM, 'adm3@q.uz', now())
  ON CONFLICT DO NOTHING;
INSERT INTO public.profiles (id) VALUES (:A), (:B), (:C), (:PAID), (:ADM) ON CONFLICT DO NOTHING;
INSERT INTO public.user_roles (user_id, role) VALUES (:ADM, 'admin') ON CONFLICT DO NOTHING;
SELECT public.grant_premium(:PAID, 7);
UPDATE public.profiles SET tariff_end_date = now() - interval '1 day' WHERE id = :PAID;

-- ── 1. Sinovni boshlash ───────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', :A, false);
SET ROLE authenticated;
DO $$ DECLARE r jsonb; r2 jsonb; BEGIN
  r := public.start_trial();
  -- 20261221: sinov endi email tasdiqlanganda trigger bilan beriladi; start_trial() zaxira
  PERFORM public.__t('1a. tasdiqlangan yangi foydalanuvchi sinov oladi', (r->>'ok')::boolean OR r->>'error' = 'not_eligible');
  PERFORM public.__t('1b. holat active_trial', public.get_user_access_state()->>'state' = 'active_trial');
  PERFORM public.__t('1c. muddat ~24 soat',
    (public.get_user_access_state()->>'expires_at')::timestamptz BETWEEN now() + interval '23 hours 59 minutes' AND now() + interval '24 hours 1 minute');
  r2 := public.start_trial();
  PERFORM public.__t('1d. ikkinchi marta bermaydi', r2->>'error' = 'not_eligible');
END $$;
-- Brauzer sinov muddatini o'zi uzaytira olmaydi (himoya saqlangan)
UPDATE public.profiles SET trial_end_date = now() + interval '30 days' WHERE id = 'f0000000-0000-0000-0000-0000000000a1';
DO $$ BEGIN
  PERFORM public.__t('1e. brauzer trial_end_date''ni o''zgartira olmaydi',
    (public.get_user_access_state()->>'expires_at')::timestamptz < now() + interval '25 hours');
END $$;
RESET ROLE;

SELECT set_config('request.jwt.claim.sub', :B, false);
SET ROLE authenticated;
DO $$ BEGIN
  PERFORM public.__t('1g. email tasdiqlanmagan — sinov yo''q', public.start_trial()->>'error' = 'email_not_confirmed');
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', :PAID, false);
SET ROLE authenticated;
DO $$ BEGIN
  PERFORM public.__t('1h. ilgari to''lagan — sinov yo''q', public.start_trial()->>'error' = 'not_eligible');
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
  PERFORM public.start_trial();
  PERFORM public.__t('1i. anon start_trial chaqira olmaydi', false);
EXCEPTION WHEN insufficient_privilege THEN PERFORM public.__t('1i. anon start_trial chaqira olmaydi', true); END $$;
RESET ROLE;

-- ── 2. Sinov cheklovi ─────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', '', false);
DO $$ DECLARE i int; ok boolean; BEGIN
  FOR i IN 1..5 LOOP
    PERFORM public.consume_trial_item('f0000000-0000-0000-0000-0000000000a1', 'variant', 'v:v' || i, 5);
  END LOOP;
  ok := public.consume_trial_item('f0000000-0000-0000-0000-0000000000a1', 'variant', 'v:v6', 5);
  PERFORM public.__t('2a. 6-variant rad etiladi', NOT ok);
  PERFORM public.__t('2b. ochilgan variant qayta ochiladi', public.consume_trial_item('f0000000-0000-0000-0000-0000000000a1', 'variant', 'v:v3', 5));
  PERFORM public.__t('2c. mavzu limiti alohida', public.consume_trial_item('f0000000-0000-0000-0000-0000000000a1', 'topic', 'm:12', 5));
  PERFORM public.__t('2d. noto''g''ri tur rad', NOT public.consume_trial_item('f0000000-0000-0000-0000-0000000000a1', 'file', 'x', 5));
END $$;
DO $$ BEGIN PERFORM public.__t('2e. authenticated consume_trial_item chaqira olmaydi',
  NOT has_function_privilege('authenticated', 'public.consume_trial_item(uuid,text,text,integer)', 'EXECUTE')); END $$;
DO $$ BEGIN PERFORM public.__t('2f. trial_usage brauzerga yopiq',
  NOT has_table_privilege('authenticated', 'public.trial_usage', 'SELECT')); END $$;
SELECT set_config('request.jwt.claim.sub', :A, false);
SET ROLE authenticated;
DO $$ DECLARE u jsonb := public.get_my_trial_usage(); BEGIN
  PERFORM public.__t('2g. o''z hisobi: 5 variant, 1 mavzu, 0 video',
    (u->>'variant')::int = 5 AND (u->>'topic')::int = 1 AND (u->>'video')::int = 0);
END $$;
RESET ROLE;

-- ── 3. Chegirma muddati ───────────────────────────────────────────────────
UPDATE public.plans SET amount = 10000, old_amount = 15000, promo_ends_at = now() - interval '1 minute' WHERE id = 'plan_7';
UPDATE public.plans SET amount = 25000, old_amount = 33000, promo_ends_at = now() + interval '1 day' WHERE id = 'plan_30';
DO $$ DECLARE n int; BEGIN
  n := public.end_expired_promos();
  PERFORM public.__t('3a. faqat muddati o''tgan chegirma tugadi', n = 1);
  PERFORM public.__t('3b. eski narx qaytdi', (SELECT amount = 15000 AND old_amount IS NULL AND promo_ends_at IS NULL FROM public.plans WHERE id = 'plan_7'));
  PERFORM public.__t('3c. muddati kelmagani saqlandi', (SELECT amount = 25000 AND old_amount = 33000 FROM public.plans WHERE id = 'plan_30'));
END $$;
SET ROLE anon;
DO $$ BEGIN PERFORM public.__t('3d. promo_ends_at hammaga ko''rinadi', (SELECT promo_ends_at IS NOT NULL FROM public.plans WHERE id = 'plan_30')); END $$;
RESET ROLE;

-- ── 4. Voronka ────────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', :C, false);
SET ROLE authenticated;
DO $$ BEGIN
  PERFORM public.__t('4a. qadam yoziladi', (public.track_funnel('pro_view')->>'ok')::boolean);
  PERFORM public.__t('4b. 30 daqiqada takror yozilmaydi', (public.track_funnel('pro_view')->>'skipped')::boolean);
  PERFORM public.__t('4c. noma''lum qadam rad', public.track_funnel('hack')->>'error' = 'invalid_step');
  PERFORM public.__t('4d. oddiy foydalanuvchi voronkani ko''rmaydi', public.get_funnel(30)->>'error' = 'forbidden');
END $$;
SELECT public.track_funnel('bot_click');
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', :ADM, false);
SET ROLE authenticated;
DO $$ DECLARE f jsonb := public.get_funnel(30); BEGIN
  PERFORM public.__t('4e. admin voronkani ko''radi', (f->>'ok')::boolean);
  PERFORM public.__t('4f. pro_view 1, bot_click 1', (f->'events'->>'pro_view')::int = 1 AND (f->'events'->>'bot_click')::int = 1);
  PERFORM public.__t('4g. sinov boshlaganlar >= 1', (f->>'trial_started')::int >= 1);
END $$;
RESET ROLE;
SET ROLE anon;
DO $$ BEGIN
  PERFORM public.track_funnel('pro_view');
  PERFORM public.__t('4h. anon track_funnel chaqira olmaydi', false);
EXCEPTION WHEN insufficient_privilege THEN PERFORM public.__t('4h. anon track_funnel chaqira olmaydi', true); END $$;
RESET ROLE;

DROP FUNCTION public.__t(text, boolean);