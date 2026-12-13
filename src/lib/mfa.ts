// Admin uchun ikki bosqichli tasdiqlash (Supabase Auth MFA, TOTP: Google Authenticator, 1Password va h.k.).
// Bazada admin huquqi (has_role) brauzerdan faqat aal2 sessiyada ishlaydi; admin-premium ham aal2 talab qiladi.
import { supabase } from "@/integrations/supabase/client";

export type MfaStatus = "verified" | "needs_challenge" | "needs_enroll";

export interface TotpEnrollment {
  factorId: string;
  qrCode: string; // data:image/svg+xml;... — <img src> uchun
  secret: string;
}

/** Joriy sessiyaning MFA holati. */
export async function mfaStatus(): Promise<MfaStatus> {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) throw error;
  if (data.currentLevel === "aal2") return "verified";
  return data.nextLevel === "aal2" ? "needs_challenge" : "needs_enroll";
}

async function verifiedTotpFactorId(): Promise<string | null> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  return data.totp.find((f) => f.status === "verified")?.id ?? null;
}

/** Yangi TOTP qurilmasini ulash (avvalgi tugallanmagan urinishlar o'chiriladi). */
export async function enrollTotp(): Promise<TotpEnrollment> {
  const { data: list, error: lErr } = await supabase.auth.mfa.listFactors();
  if (lErr) throw lErr;
  for (const f of list.all.filter((x) => x.factor_type === "totp" && x.status === "unverified")) {
    await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `admin-${Date.now()}` });
  if (error) throw error;
  return { factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret };
}

/** 6 xonali kodni tekshiradi; muvaffaqiyatli bo'lsa sessiya aal2 ga ko'tariladi (yangi token). */
export async function verifyTotp(code: string, factorId?: string): Promise<void> {
  const clean = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(clean)) throw new Error("Kod 6 ta raqamdan iborat bo'lishi kerak");
  const id = factorId ?? (await verifiedTotpFactorId());
  if (!id) throw new Error("Autentifikator ulanmagan");
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: id, code: clean });
  if (error) throw new Error("Kod noto'g'ri yoki eskirgan");
}