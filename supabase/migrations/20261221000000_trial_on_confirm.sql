-- ============================================================
-- 2026-12-21 — 24 soatlik sinov serverda beriladi (email tasdiqlanganda)
-- ============================================================
-- Muammo: sinov faqat brauzerdagi TrialStarter orqali boshlanardi. Foydalanuvchi emailni
-- tasdiqlab, saytga qaytib kirmasa (yoki tasdiqlash havolasini boshqa brauzer/ilovada ochsa,
-- yoki birinchi urinish xato bersa) sinov umuman boshlanmasdi.
-- Yechim: auth.users'da email_confirmed_at paydo bo'lgan zahoti (Google orqali kirishda —
-- yaratilish paytida) sinov shu yerning o'zida beriladi. Brauzerdagi start_trial() zaxira
-- sifatida qoladi. Idempotent: qayta ishga tushirish xavfsiz.

-- Ichki: shartlar start_trial() bilan bir xil. Faqat server (trigger) chaqiradi.
CREATE OR REPLACE FUNCTION public.grant_trial_internal(p_uid uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  p record;
BEGIN
  SELECT tariff_days, tariff_start_date, is_trial_used INTO p
    FROM public.profiles WHERE id = p_uid FOR UPDATE;
  IF NOT FOUND THEN
    RETURN false;
  END IF;
  IF coalesce(p.is_trial_used, false) OR p.tariff_start_date IS NOT NULL OR coalesce(p.tariff_days, 0) > 0 THEN
    RETURN false;
  END IF;

  PERFORM set_config('app.trusted_grant', 'on', true);
  UPDATE public.profiles
     SET is_trial_used = true, trial_start_date = now(), trial_end_date = now() + interval '24 hours'
   WHERE id = p_uid;
  PERFORM set_config('app.trusted_grant', '', true);
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.grant_trial_internal(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.on_auth_user_confirmed_trial()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.email_confirmed_at IS NOT NULL
     AND (TG_OP = 'INSERT' OR OLD.email_confirmed_at IS NULL) THEN
    BEGIN
      PERFORM public.grant_trial_internal(NEW.id);
    EXCEPTION WHEN OTHERS THEN
      -- Ro'yxatdan o'tish / tasdiqlash hech qachon sinov sababli buzilmasin
      RAISE WARNING 'trial grant failed for %: %', NEW.id, SQLERRM;
    END;
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.on_auth_user_confirmed_trial() FROM PUBLIC, anon, authenticated;

-- Nomi "on_auth_user_created" dan keyin keladi: triggerlar alifbo tartibida ishlaydi,
-- shuning uchun profil allaqachon yaratilgan bo'ladi.
DROP TRIGGER IF EXISTS on_auth_user_trial ON auth.users;
CREATE TRIGGER on_auth_user_trial
  AFTER INSERT OR UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.on_auth_user_confirmed_trial();