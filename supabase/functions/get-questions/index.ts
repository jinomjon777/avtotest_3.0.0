// Supabase Edge Function (Deno).
//
// Premium savollar (mavzuli testlar, variantlar, "barcha savollar") faqat shu funksiya orqali beriladi:
//
//   action "file"   {file:"m:31"|"v:v12"}             — butun fayl. Premium; 24 soatlik sinovda esa ko'pi bilan
//                    TRIAL_MAX ta variant (v:*) va TRIAL_MAX ta mavzu (m:*, "Barcha savollar"siz) — consume_trial_item.
//   action "sample" {source:"all"|"barcha"|"<mavzu>", n, kind} — tasodifiy n ta savol (bepul n<=40, premium n<=60).
//                    premium — cheksiz; bepul — bugun shu tur uchun claim_free_session olingan
//                    bo'lsa, ko'pi bilan 3 ta to'plam (consume_free_sample).
//                    Bepul foydalanuvchiga savollar FAQAT qat'iy "bepul to'plam"dan beriladi: har mavzudan
//                    FREE_POOL_PER_TOPIC ta (kalit xeshi bo'yicha, hamma uchun bir xil). Avval har kuni 360 ta
//                    tasodifiy premium savol berilardi — ~10 ta bepul hisob bir kunda bazaning ~95% ini
//                    (javoblar va izohlar bilan) yig'ib olardi. Endi hisoblar soni ahamiyatsiz: bepul
//                    hisoblar orqali faqat shu to'plamni olish mumkin.
//   action "keys"   {keys:[...]}                      — aniq savollar (Xatolarim, saqlanganlar).
//                    premium — istalgan; bepul — faqat SERVER ILGARI BERGAN savollar (served_questions).
//
// Bepul foydalanuvchiga berilgan har bir savol kaliti served_questions'ga yoziladi. Avval egalik
// "saqlangan/javob berilgan" savollar bo'yicha aniqlanardi va bu ochiq question_locator.json'dagi
// kalitlar bilan butun premium bazani olishga imkon berardi.
//
// Har so'rovda: JWT, qurilma (x-device-id + Auth sessiyasi) va premium holati (bazadagi access_state()) tekshiriladi.
// Paket (data/*.json) `node scripts/build-question-index.mjs` bilan yaratiladi.

import locator from "./data/locator.json" with { type: "json" };
import bankPacked from "./data/bank.gz.json" with { type: "json" };
import fileIndex from "./data/files.json" with { type: "json" };
import bankKeysJson from "./data/bank_keys.json" with { type: "json" };
import { jsonResponse, preflight } from "../_shared/cors.ts";
import { accessState, adminClient, getAuth } from "../_shared/supabase.ts";
import { checkDevice } from "../_shared/device.ts";

type Raw = Record<string, unknown>;
type Item = { raw: Raw; key: string | null };

const KEY_RE = /^[0-9a-f]{16}$/;
const MAX_KEYS = 300;
const MAX_SAMPLE_FREE = 40;
const MAX_SAMPLE_PREMIUM = 60; // "Test ishlash" 50 talik rejimi
const FREE_KINDS = new Set(["practice", "topic", "exam"]);
const FREE_POOL_PER_TOPIC = Math.max(0, Math.floor(Number(Deno.env.get("FREE_POOL_PER_TOPIC") ?? "12") || 0));
// Tuzni o'zgartirish bepul to'plamni almashtiradi (= ko'proq savol oshkor bo'ladi) — kamdan-kam o'zgartiring
const FREE_POOL_SALT = Deno.env.get("FREE_POOL_SALT") ?? "v1";
// Sinov davomida ochiladigan variant / mavzular soni (har biri alohida)
const TRIAL_MAX = Math.max(0, Math.floor(Number(Deno.env.get("TRIAL_MAX_ITEMS") ?? "5") || 0));

// files.json: { "m:31": [[bankIndeks, task_info?], ...] } — asl fayl tartibi saqlanadi
const files = fileIndex as unknown as Record<string, [number, unknown?][]>;
const bankKeys = bankKeysJson as unknown as (string | null)[];
const loc = locator as unknown as Record<string, string>;

/** FNV-1a (32 bit) — bepul to'plamni deterministik tanlash uchun (kriptografik emas). */
function fnv1a(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

// Bepul to'plam: har bir mavzu faylidan (m:*, "Barcha savollar" m:31 dan tashqari) FREE_POOL_PER_TOPIC ta kalit.
// Bank yuklanmasdan, faqat indekslardan hisoblanadi.
const freeKeys: Set<string> = (() => {
  const out = new Set<string>();
  for (const [id, rows] of Object.entries(files)) {
    if (!id.startsWith("m:") || id === "m:31") continue;
    const keys = [...new Set(rows.map(([i]) => bankKeys[i]).filter((k): k is string => !!k))];
    keys.sort((a, b) => fnv1a(FREE_POOL_SALT + a) - fnv1a(FREE_POOL_SALT + b));
    for (const k of keys.slice(0, FREE_POOL_PER_TOPIC)) out.add(k);
  }
  return out;
})();

function hasFile(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(files, id);
}

// bank.gz.json: { gz: base64(gzip(JSON)) } — deploy hajmi uchun siqilgan; birinchi so'rovda bir marta ochiladi
let bankPromise: Promise<Raw[]> | null = null;
function getBank(): Promise<Raw[]> {
  if (!bankPromise) {
    bankPromise = (async () => {
      const bin = Uint8Array.from(atob((bankPacked as { gz: string }).gz), (c) => c.charCodeAt(0));
      const stream = new Blob([bin]).stream().pipeThrough(new DecompressionStream("gzip"));
      return JSON.parse(await new Response(stream).text()) as Raw[];
    })();
  }
  return bankPromise;
}

const fileCache = new Map<string, Item[]>();
async function loadFile(id: string): Promise<Item[] | null> {
  const hit = fileCache.get(id);
  if (hit) return hit;
  if (!hasFile(id)) return null;
  const bank = await getBank();
  const arr: Item[] = files[id].map(([i, ti]) => ({
    raw: ti === undefined ? bank[i] : { task_info: ti, ...bank[i] },
    key: bankKeys[i] ?? null,
  }));
  fileCache.set(id, arr);
  return arr;
}

// "all" = barcha mavzu fayllari birlashmasi (31.json "Barcha savollar" EMAS: unda izohlar yo'q).
// Bir xil savol (kalit) bir nechta faylda bo'lsa, bir marta olinadi.
let allPool: Item[] | null = null;
async function loadAll(): Promise<Item[]> {
  if (allPool) return allPool;
  const seen = new Set<string>();
  const out: Item[] = [];
  for (const id of Object.keys(files).filter((k) => k.startsWith("m:") && k !== "m:31").sort()) {
    for (const it of (await loadFile(id)) ?? []) {
      const sig = it.key ?? JSON.stringify(it.raw);
      if (seen.has(sig)) continue;
      seen.add(sig);
      out.push(it);
    }
  }
  allPool = out;
  return out;
}

function topicFileId(source: string): string | null {
  if (source === "all") return "all";
  if (source === "barcha") return hasFile("b:barcha") ? "b:barcha" : null;
  if (!/^[0-9a-z]{1,12}$/.test(source)) return null;
  const id = source === "34" ? "m:34tengaxamiyatli" : `m:${source}`;
  return hasFile(id) ? id : null;
}

function sample<T>(arr: T[], n: number): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

async function recordServed(uid: string, items: Item[]): Promise<void> {
  const keys = [...new Set(items.map((i) => i.key).filter((k): k is string => !!k && KEY_RE.test(k)))];
  if (keys.length === 0) return;
  const { error } = await adminClient().rpc("record_served_questions", { p_uid: uid, p_keys: keys });
  if (error) throw error;
}

Deno.serve(async (req) => {
  const pf = preflight(req);
  if (pf) return pf;
  if (req.method !== "POST") return jsonResponse(req, { error: "method_not_allowed" }, 405);

  try {
    // ── 1. Foydalanuvchi va qurilma ────────────────────────────────────
    const auth = await getAuth(req);
    if (!auth) return jsonResponse(req, { error: "not_authenticated" }, 401);
    const { user } = auth;

    const sb = adminClient();
    const device = await checkDevice(sb, user.id, req, auth.sessionId);
    if (device !== "ok") return jsonResponse(req, { error: device }, 403);

    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return jsonResponse(req, { error: "bad_request" }, 400);
    }
    const action = body?.action;

    // ── 2. Premium holati (server vaqti, yagona ta'rif) ────────────────
    // Sinov (active_trial) to'liq premium EMAS: butun baza bir necha sinov hisobi bilan ko'chirilmasin.
    const st = await accessState(user.id);
    const trial = st.state === "active_trial";
    const premium = st.is_premium && !trial;

    // ── 3. Butun fayl: premium; sinovda — limit ichida ─────────────────
    if (action === "file") {
      const id = String(body.file ?? "");
      if (!hasFile(id)) return jsonResponse(req, { error: "not_found" }, 404);
      if (!premium) {
        const kind = id.startsWith("v:") ? "variant" : id.startsWith("m:") && id !== "m:31" ? "topic" : null;
        if (!trial) return jsonResponse(req, { error: "premium_required" }, 403);
        if (!kind) return jsonResponse(req, { error: "trial_limit", kind: "other" }, 403);
        const { data: ok, error } = await sb.rpc("consume_trial_item", { p_uid: user.id, p_kind: kind, p_item: id, p_max: TRIAL_MAX });
        if (error) throw error;
        if (!ok) return jsonResponse(req, { error: "trial_limit", kind }, 403);
      }
      const items = (await loadFile(id)) ?? [];
      await recordServed(user.id, items);
      return jsonResponse(req, { ok: true, items: items.map((i) => i.raw) });
    }

    // ── 4. Tasodifiy to'plam: premium; sinov — bepul to'plamdan, kunlik limitsiz; bepul — bugungi limit ──
    if (action === "sample") {
      const id = topicFileId(String(body.source ?? ""));
      if (!id) return jsonResponse(req, { error: "not_found" }, 404);
      const n = Math.min(Math.max(Math.floor(Number(body.n)) || 20, 1), premium ? MAX_SAMPLE_PREMIUM : MAX_SAMPLE_FREE);
      if (!premium && !trial) {
        const kind = String(body.kind ?? "");
        if (!FREE_KINDS.has(kind)) return jsonResponse(req, { error: "premium_required" }, 403);
        const { data: allowed, error } = await sb.rpc("consume_free_sample", { p_uid: user.id, p_kind: kind });
        if (error) throw error;
        if (!allowed) return jsonResponse(req, { error: "daily_limit" }, 429);
      }
      const pool = id === "all" ? await loadAll() : ((await loadFile(id)) ?? []);
      const picked = sample(premium ? pool : pool.filter((it) => !!it.key && freeKeys.has(it.key)), n);
      if (picked.length === 0) return jsonResponse(req, trial ? { error: "trial_limit", kind: "other" } : { error: "premium_required" }, 403);
      await recordServed(user.id, picked);
      return jsonResponse(req, { ok: true, items: picked.map((i) => i.raw) });
    }

    // ── 5. Aniq savollar: premium — hammasi; bepul — faqat ilgari berilganlari ──
    if (action === "keys") {
      const keys: string[] = Array.isArray(body.keys)
        ? [...new Set((body.keys as unknown[]).filter((k): k is string => typeof k === "string" && KEY_RE.test(k)))].slice(0, MAX_KEYS)
        : [];
      if (keys.length === 0) return jsonResponse(req, { ok: true, items: {} });

      let allowed = keys;
      if (!premium) {
        const { data, error } = await sb.rpc("owned_question_keys", { p_uid: user.id, p_keys: keys });
        if (error) throw error;
        allowed = Array.isArray(data) ? data : [];
      }

      const items: Record<string, { kind: string; raw: Raw }> = {};
      for (const key of allowed) {
        const spec = loc[key];
        if (!spec) continue;
        const [kind, stem, idx] = spec.split(":");
        const arr = await loadFile(`${kind}:${stem}`);
        const it = arr?.[Number(idx)];
        if (it) items[key] = { kind, raw: it.raw };
      }
      if (premium) await recordServed(user.id, Object.keys(items).map((key) => ({ key, raw: {} })));
      return jsonResponse(req, { ok: true, items });
    }

    return jsonResponse(req, { error: "bad_request" }, 400);
  } catch (e) {
    console.error("get-questions:", e);
    return jsonResponse(req, { error: "server_error" }, 500);
  }
});