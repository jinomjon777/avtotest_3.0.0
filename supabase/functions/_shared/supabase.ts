// Umumiy Supabase klienti va autentifikatsiya yordamchilari.
import { createClient, type SupabaseClient, type User } from "npm:@supabase/supabase-js@2.49.4";

export const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
export const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
// Avval funksiyalarda turli nomlar ishlatilgan (SB_SERVICE_ROLE_KEY / SUPABASE_SERVICE_ROLE_KEY) —
// endi ikkalasi ham qabul qilinadi, birinchisi ustun.
export const SERVICE_KEY =
  Deno.env.get("SB_SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

let admin: SupabaseClient | null = null;
/** service_role klienti (RLS chetlab o'tiladi — chaqiruvchi tekshiruvini O'ZINGIZ qiling). */
export function adminClient(): SupabaseClient {
  if (!admin) {
    if (!SERVICE_KEY) throw new Error("SB_SERVICE_ROLE_KEY sozlanmagan");
    admin = createClient(SUPABASE_URL, SERVICE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return admin;
}

function bearer(req: Request): string | null {
  const h = req.headers.get("Authorization") ?? "";
  if (!h.startsWith("Bearer ")) return null;
  const token = h.slice(7).trim();
  return token || null;
}

/** Authorization: Bearer <JWT> dan foydalanuvchini aniqlaydi. Yaroqsiz bo'lsa null. */
export async function getUser(req: Request): Promise<User | null> {
  return (await getAuth(req))?.user ?? null;
}

export interface AuthInfo {
  user: User;
  /** Supabase Auth sessiyasi (har bir kirish — yangi sessiya; token yangilanganda o'zgarmaydi). */
  sessionId: string | null;
  /** "aal1" — faqat parol; "aal2" — MFA'dan o'tilgan. */
  aal: string | null;
  /** Autentifikatsiya usullari va vaqti (soniya): [{method:"password"|"totp"|"oauth", timestamp}] */
  amr: { method: string; timestamp: number }[];
}

/**
 * JWT'ni Auth serverida tekshiradi (auth.getUser) va undan keyingina da'volarni o'qiydi.
 * Imzo tekshiruvi getUser'da bo'lgani uchun payload'ni dekodlash xavfsiz.
 */
export async function getAuth(req: Request): Promise<AuthInfo | null> {
  const token = bearer(req);
  if (!token) return null;
  const { data, error } = await adminClient().auth.getUser(token);
  if (error || !data?.user) return null;
  const claims = decodeClaims(token);
  return {
    user: data.user,
    sessionId: typeof claims.session_id === "string" ? claims.session_id : null,
    aal: typeof claims.aal === "string" ? claims.aal : null,
    amr: Array.isArray(claims.amr)
      ? (claims.amr as unknown[]).flatMap((a) => {
        const o = a as { method?: unknown; timestamp?: unknown };
        return typeof o?.method === "string" && typeof o?.timestamp === "number"
          ? [{ method: o.method, timestamp: o.timestamp }] : [];
      })
      : [],
  };
}

function decodeClaims(token: string): Record<string, unknown> {
  try {
    const part = token.split(".")[1] ?? "";
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    const json = new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
    const obj = JSON.parse(json);
    return obj && typeof obj === "object" ? obj as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

/** Yagona premium ta'rifi — bazadagi access_state() (server vaqti). */
export async function accessState(uid: string): Promise<{ state: string; is_premium: boolean; expires_at: string | null }> {
  const { data, error } = await adminClient().rpc("access_state", { p_uid: uid });
  if (error) throw error;
  return data;
}

/** Sekin "oyna" limiti (bazadagi check_rate_limit). true — ruxsat. */
export async function rateLimit(identifier: string, action: string, maxHits: number, windowMin: number): Promise<boolean> {
  const { data, error } = await adminClient().rpc("check_rate_limit", {
    p_identifier: identifier, p_action: action, p_max_hits: maxHits, p_window_min: windowMin,
  });
  if (error) throw error;
  return data !== false;
}

/** Mijoz IP manzili (Supabase Edge: x-forwarded-for ning birinchi qiymati). */
export function clientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for") ?? "";
  return (xff.split(",")[0] || req.headers.get("cf-connecting-ip") || "unknown").trim().slice(0, 64);
}