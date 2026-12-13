// Cloudflare Turnstile tokenini server tomonida tekshirish.
// TURNSTILE_SECRET_KEY o'rnatilmagan bo'lsa tekshiruv o'tkazib yuboriladi (lokal ishlab chiqish).
const SECRET = Deno.env.get("TURNSTILE_SECRET_KEY") ?? "";

export const turnstileEnabled = !!SECRET;

export async function verifyTurnstile(token: unknown, ip: string): Promise<boolean> {
  if (!SECRET) return true;
  if (typeof token !== "string" || token.length < 10 || token.length > 4096) return false;
  const form = new FormData();
  form.append("secret", SECRET);
  form.append("response", token);
  if (ip && ip !== "unknown") form.append("remoteip", ip);
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
    const data = await res.json() as { success?: boolean };
    return data.success === true;
  } catch (e) {
    console.error("turnstile:", e);
    return false;
  }
}