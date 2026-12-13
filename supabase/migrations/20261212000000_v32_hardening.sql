-- ============================================================
-- 2026-12-12 — 3.2.0: ikkinchi audit natijalari
-- ============================================================
-- Idempotent: qayta ishga tushirish xavfsiz. Production sxemasida ham ishlaydi (schema drift).
--
--  1. Eski verify_and_save_test_result() / start_test_session() o'chirildi
--     (yangi bazada istalgan natijani tekshiruvsiz yozish mumkin edi)
--  2. (bazada o'zgarish yo'q) bepul hisoblar endi faqat qat'iy bepul to'plamni oladi — get-questions
--  3. Admin huquqi brauzer kontekstida faqat MFA (aal2) bilan: has_role() + jwt_aal()
--  4. Qurilma Supabase Auth sessiyasiga bog'lanadi: user_sessions.auth_session_id
--  5. Aloqa xabarlari faqat `contact` edge funksiyasi orqali (Turnstile + IP limiti)
-- ============================================================

-- ─────────────────────────────────────────────────────────────
-- 1. ESKI SESSIYA FUNKSIYALARI
--    submit_test() ularni to_regprocedure() bilan tekshiradi — o'chirilgach natija
--    to'g'ridan-to'g'ri (validatsiya va 60/soat limiti bilan) yoziladi.
-- ─────────────────────────────────────────────────────────────
DROP FUNCTION IF EXISTS public.verify_and_save_test_result(uuid, integer, integer, integer, integer);
DROP FUNCTION IF EXISTS public.start_test_session(integer, text, boolean);

-- ─────────────────────────────────────────────────────────────
-- 3. ADMIN = rol + MFA (aal2)
--    PostgREST JWT da'volarini request.jwt.claims (JSON) ga qo'yadi; eski uslub
--    (request.jwt.claim.<nom>) ham qo'llab-quvvatlanadi.
-- ─────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.jwt_aal()
RETURNS text
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'aal',
    nullif(current_setting('request.jwt.claim.aal', true), '')
  );
$$;
REVOKE ALL ON FUNCTION public.jwt_aal() FROM PUBLIC, anon, authenticated;

-- Brauzerdan: faqat o'z roli; 'admin' roli faqat aal2 (MFA o'tilgan) sessiyada.
-- Server (service_role, SQL Editor) uchun cheklov yo'q — edge funksiya aal'ni o'zi tekshiradi.
-- Imzo (_role turi) production'dagi user_roles.role turiga moslashadi.
DO $do$
DECLARE
  v_type text;
BEGIN
  SELECT format_type(a.atttypid, a.atttypmod) INTO v_type
    FROM pg_attribute a
   WHERE a.attrelid = 'public.user_roles'::regclass AND a.attname = 'role' AND NOT a.attisdropped;
  IF v_type IS NULL THEN
    RAISE EXCEPTION 'public.user_roles.role ustuni topilmadi';
  END IF;
  EXECUTE format($f$
    CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role %s)
    RETURNS boolean
    LANGUAGE sql
    STABLE
    SECURITY DEFINER
    SET search_path = public, pg_temp
    AS $b$
      SELECT CASE
        WHEN public.is_client_context() AND _user_id IS DISTINCT FROM auth.uid() THEN false
        WHEN public.is_client_context() AND _role::text = 'admin'
             AND public.jwt_aal() IS DISTINCT FROM 'aal2' THEN false
        ELSE EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role::text = _role::text)
      END;
    $b$$f$, v_type);
END
$do$;

-- MFA'gacha bo'lgan bosqich: "bu hisob adminmi?" (faqat o'zi uchun, aal talab qilinmaydi).
-- Admin login sahifasi parol → shu tekshiruv → MFA tartibida ishlaydi.
CREATE OR REPLACE FUNCTION public.am_i_admin_candidate()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT auth.uid() IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role::text = 'admin');
$$;
REVOKE ALL ON FUNCTION public.am_i_admin_candidate() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.am_i_admin_candidate() TO authenticated;

-- ─────────────────────────────────────────────────────────────
-- 4. QURILMA ↔ AUTH SESSIYA
--    Brauzer tanlaydigan device_id'ni boshqa brauzerga nusxalash endi foyda bermaydi:
--    get-questions/get-video-url JWT'dagi session_id ro'yxatdagisi bilan mos kelishini talab qiladi.
-- ─────────────────────────────────────────────────────────────
ALTER TABLE public.user_sessions ADD COLUMN IF NOT EXISTS auth_session_id uuid;

-- ─────────────────────────────────────────────────────────────
-- 5. ALOQA XABARLARI: brauzerdan to'g'ridan-to'g'ri yozish yopiladi
--    (avval barcha mehmonlar bitta umumiy 5/daqiqa limitini bo'lishardi — bitta spammer
--    formani hammaga yopib qo'yardi). Endi `contact` funksiyasi: Turnstile + IP bo'yicha limit.
-- ─────────────────────────────────────────────────────────────
DROP POLICY IF EXISTS "contact_insert_anyone" ON public.contact_messages;
REVOKE INSERT ON public.contact_messages FROM anon, authenticated;

NOTIFY pgrst, 'reload schema';