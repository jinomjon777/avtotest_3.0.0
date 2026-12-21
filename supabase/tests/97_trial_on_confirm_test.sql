-- 20261221000000_trial_on_confirm.sql: sh supabase/tests/run.sh supabase/tests/97_trial_on_confirm_test.sql
\set ON_ERROR_STOP 0
CREATE OR REPLACE FUNCTION public.__t(name text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN RAISE NOTICE '% | %', CASE WHEN coalesce(cond,false) THEN 'PASS' ELSE 'FAIL' END, name; END $$;

-- 1. Email/parol: ro'yxatdan o'tganda sinov yo'q, tasdiqlanganda bor
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('e0000000-0000-0000-0000-000000000001', 'p1@q.uz', NULL);
SELECT public.__t('1a. profil trigger bilan yaratildi', EXISTS (SELECT 1 FROM public.profiles WHERE id = 'e0000000-0000-0000-0000-000000000001'));
SELECT public.__t('1b. tasdiqlanmagan — sinov yo''q', (SELECT coalesce(is_trial_used,false) = false AND trial_end_date IS NULL FROM public.profiles WHERE id = 'e0000000-0000-0000-0000-000000000001'));
UPDATE auth.users SET email_confirmed_at = now() WHERE id = 'e0000000-0000-0000-0000-000000000001';
SELECT public.__t('1c. tasdiqlanganda 24 soatlik sinov', (SELECT is_trial_used AND trial_end_date BETWEEN now() + interval '23 hours 59 minutes' AND now() + interval '24 hours 1 minute' FROM public.profiles WHERE id = 'e0000000-0000-0000-0000-000000000001'));

-- 2. Google: yaratilishda tasdiqlangan — darhol sinov
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('e0000000-0000-0000-0000-000000000002', 'g1@q.uz', now());
SELECT public.__t('2a. Google foydalanuvchi darhol sinov oladi', (SELECT is_trial_used FROM public.profiles WHERE id = 'e0000000-0000-0000-0000-000000000002'));

-- 3. Qayta tasdiqlash / boshqa yangilanishlar sinovni qayta bermaydi
UPDATE public.profiles SET trial_end_date = now() - interval '1 hour' WHERE id = 'e0000000-0000-0000-0000-000000000001';
UPDATE auth.users SET email_confirmed_at = NULL WHERE id = 'e0000000-0000-0000-0000-000000000001';
UPDATE auth.users SET email_confirmed_at = now() WHERE id = 'e0000000-0000-0000-0000-000000000001';
SELECT public.__t('3a. ikkinchi marta bermaydi', (SELECT trial_end_date < now() FROM public.profiles WHERE id = 'e0000000-0000-0000-0000-000000000001'));

-- 4. Ilgari to'lagan foydalanuvchi sinov olmaydi
INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('e0000000-0000-0000-0000-000000000003', 'pd@q.uz', NULL);
SELECT public.grant_premium('e0000000-0000-0000-0000-000000000003', 7);
UPDATE auth.users SET email_confirmed_at = now() WHERE id = 'e0000000-0000-0000-0000-000000000003';
SELECT public.__t('4a. to''lagan — sinov yo''q', (SELECT coalesce(is_trial_used,false) = false FROM public.profiles WHERE id = 'e0000000-0000-0000-0000-000000000003'));

-- 5. Brauzer ichki funksiyani chaqira olmaydi
SELECT set_config('request.jwt.claim.sub', 'e0000000-0000-0000-0000-000000000003', false);
SET ROLE authenticated;
DO $$ BEGIN
  PERFORM public.grant_trial_internal('e0000000-0000-0000-0000-000000000003');
  PERFORM public.__t('5a. authenticated grant_trial_internal chaqira olmaydi', false);
EXCEPTION WHEN insufficient_privilege THEN PERFORM public.__t('5a. authenticated grant_trial_internal chaqira olmaydi', true); END $$;
RESET ROLE;

-- 6. Profil bo'lmasa ham ro'yxatdan o'tish buzilmaydi
DO $$ BEGIN
  ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_created;
  INSERT INTO auth.users (id, email, email_confirmed_at) VALUES ('e0000000-0000-0000-0000-000000000004', 'np@q.uz', now());
  PERFORM public.__t('6a. profilsiz insert xatosiz', true);
  ALTER TABLE auth.users ENABLE TRIGGER on_auth_user_created;
EXCEPTION WHEN OTHERS THEN PERFORM public.__t('6a. profilsiz insert xatosiz: ' || SQLERRM, false); END $$;