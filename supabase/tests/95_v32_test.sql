-- 20261212000000_v32_hardening.sql: sh supabase/tests/run.sh supabase/tests/95_v32_test.sql
\set ON_ERROR_STOP 0
\set F '''f0000000-0000-0000-0000-000000000011'''
\set ADM '''f0000000-0000-0000-0000-0000000000ae'''
CREATE OR REPLACE FUNCTION public.__t(name text, cond boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN RAISE NOTICE '% | %', CASE WHEN coalesce(cond,false) THEN 'PASS' ELSE 'FAIL' END, name; END $$;
GRANT EXECUTE ON FUNCTION public.__t(text, boolean) TO anon, authenticated;

INSERT INTO auth.users (id, email) VALUES (:F,'f11@q.uz'), (:ADM,'adm2@q.uz') ON CONFLICT DO NOTHING;
INSERT INTO public.profiles (id) VALUES (:F), (:ADM) ON CONFLICT DO NOTHING;
INSERT INTO public.user_roles (user_id, role) VALUES (:ADM, 'admin') ON CONFLICT DO NOTHING;
INSERT INTO public.contact_messages (name, subject, message) VALUES ('Ali', 's', 'm');

-- ── 1. Eski sessiya funksiyalari yo'q ─────────────────────────────────────
DO $$ BEGIN
  PERFORM public.__t('1a. verify_and_save_test_result o''chirilgan',
    to_regprocedure('public.verify_and_save_test_result(uuid,integer,integer,integer,integer)') IS NULL);
  PERFORM public.__t('1b. start_test_session o''chirilgan',
    to_regprocedure('public.start_test_session(integer,text,boolean)') IS NULL);
END $$;
SELECT set_config('request.jwt.claim.sub', :F, false);
SET ROLE authenticated;
DO $$ BEGIN
  PERFORM public.__t('1c. submit_test sessiya ID bilan ham validatsiyadan o''tadi',
    (public.submit_test(gen_random_uuid(), 1, 9999, 1, 10, '[]'::jsonb)->>'error') = 'invalid_input');
  PERFORM public.__t('1d. submit_test sessiya ID bilan to''g''ri natijani yozadi',
    (public.submit_test(gen_random_uuid(), 1, 1, 2, 10, '[]'::jsonb)->>'ok')::boolean);
END $$;
RESET ROLE;

-- ── 3. Admin + MFA ────────────────────────────────────────────────────────
SELECT set_config('request.jwt.claim.sub', :ADM, false);
SELECT set_config('request.jwt.claim.aal', 'aal1', false);
SET ROLE authenticated;
DO $$ BEGIN
  PERFORM public.__t('3a. aal1: has_role(admin) = false', NOT public.has_role(auth.uid(), 'admin'));
  PERFORM public.__t('3b. aal1: am_i_admin_candidate = true', public.am_i_admin_candidate());
  PERFORM public.__t('3c. aal1: aloqa xabarlari ko''rinmaydi', (SELECT count(*) FROM public.contact_messages) = 0);
  PERFORM public.__t('3d. aal1: boshqalarning profillari ko''rinmaydi', (SELECT count(*) FROM public.profiles) <= 1);
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.aal', 'aal2', false);
SET ROLE authenticated;
DO $$ BEGIN
  PERFORM public.__t('3e. aal2: has_role(admin) = true', public.has_role(auth.uid(), 'admin'));
  PERFORM public.__t('3f. aal2: aloqa xabarlari ko''rinadi', (SELECT count(*) FROM public.contact_messages) >= 1);
END $$;
RESET ROLE;
SELECT set_config('request.jwt.claim.sub', :F, false);
SET ROLE authenticated;
DO $$ BEGIN
  PERFORM public.__t('3g. oddiy foydalanuvchi: am_i_admin_candidate = false', NOT public.am_i_admin_candidate());
END $$;
RESET ROLE;
DO $$ BEGIN PERFORM public.__t('3h. server kontekstida has_role aal talab qilmaydi',
  public.has_role('f0000000-0000-0000-0000-0000000000ae'::uuid, 'admin')); END $$;

-- ── 4. Aloqa: brauzer to'g'ridan-to'g'ri yoza olmaydi ─────────────────────
SET ROLE anon;
DO $$ BEGIN
  INSERT INTO public.contact_messages (name, subject, message) VALUES ('X', 's', 'm');
  PERFORM public.__t('4a. anon contact_messages ga yoza olmaydi', false);
EXCEPTION WHEN OTHERS THEN PERFORM public.__t('4a. anon contact_messages ga yoza olmaydi', true); END $$;
RESET ROLE;
SET ROLE authenticated;
DO $$ BEGIN
  INSERT INTO public.contact_messages (name, subject, message) VALUES ('X', 's', 'm');
  PERFORM public.__t('4b. authenticated contact_messages ga yoza olmaydi', false);
EXCEPTION WHEN OTHERS THEN PERFORM public.__t('4b. authenticated contact_messages ga yoza olmaydi', true); END $$;
RESET ROLE;

-- ── 5. user_sessions.auth_session_id ─────────────────────────────────────
DO $$ BEGIN PERFORM public.__t('5. user_sessions.auth_session_id mavjud',
  EXISTS (SELECT 1 FROM information_schema.columns
           WHERE table_schema = 'public' AND table_name = 'user_sessions' AND column_name = 'auth_session_id')); END $$;