// Supabase Edge Function (Deno): "Aloqa" formasi.
//
// Avval brauzer contact_messages ga to'g'ridan-to'g'ri yozardi va spamga qarshi limit BARCHA mehmonlar
// uchun bitta edi (5/daqiqa): bitta spammer formani hammaga yopib qo'yardi. Endi:
//   * Cloudflare Turnstile (TURNSTILE_SECRET_KEY);
//   * IP bo'yicha limit: 10 daqiqada 3 ta, sutkada 20 ta; tizimga kirgan foydalanuvchi uchun ham alohida;
//   * maydonlar serverda tekshiriladi, yozish service_role bilan (brauzerda INSERT huquqi yo'q).

import { jsonResponse, preflight } from "../_shared/cors.ts";
import { adminClient, clientIp, getUser, rateLimit } from "../_shared/supabase.ts";
import { verifyTurnstile } from "../_shared/turnstile.ts";

const PHONE_RE = /^\+998\d{9}$/;
const TG_RE = /^@[A-Za-z0-9_]{4,40}$/;

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.trim().slice(0, max) : "";
}

Deno.serve(async (req) => {
  const pf = preflight(req);
  if (pf) return pf;
  if (req.method !== "POST") return jsonResponse(req, { error: "method_not_allowed" }, 405);

  try {
    let body: Record<string, unknown>;
    try { body = await req.json(); } catch { return jsonResponse(req, { error: "bad_request" }, 400); }

    const name = str(body.name, 120);
    const message = str(body.message, 4000);
    const method = body.contact_method === "telegram" ? "telegram" : "phone";
    const phone = method === "phone" ? str(body.phone, 32) : "";
    const telegram = method === "telegram" ? str(body.telegram_username, 41) : "";
    if (!name || !message) return jsonResponse(req, { error: "invalid_input" }, 400);
    if (method === "phone" && !PHONE_RE.test(phone)) return jsonResponse(req, { error: "invalid_phone" }, 400);
    if (method === "telegram" && !TG_RE.test(telegram)) return jsonResponse(req, { error: "invalid_telegram" }, 400);

    const ip = clientIp(req);
    if (!(await verifyTurnstile(body.captcha_token, ip))) return jsonResponse(req, { error: "captcha_failed" }, 403);

    const user = await getUser(req); // anon kalit bilan kelsa — null
    const okIp = await rateLimit(`ip:${ip}`, "contact", 3, 10) && await rateLimit(`ip:${ip}`, "contact_day", 20, 1440);
    const okUser = user ? await rateLimit(`u:${user.id}`, "contact", 5, 60) : true;
    if (!okIp || !okUser) return jsonResponse(req, { error: "rate_limited" }, 429);

    const { error } = await adminClient().from("contact_messages").insert({
      user_id: user?.id ?? null,
      name,
      contact_method: method,
      phone: phone || null,
      telegram_username: telegram || null,
      subject: `Aloqa: ${method.toUpperCase()}`,
      message,
    });
    if (error) throw error;
    return jsonResponse(req, { ok: true });
  } catch (e) {
    console.error("contact:", e);
    return jsonResponse(req, { error: "server_error" }, 500);
  }
});