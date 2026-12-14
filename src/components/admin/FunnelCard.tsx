import { useEffect, useState } from "react";
import { rpc } from "@/lib/rpc";
import { errorMessage } from "@/lib/utils";

const C = { card: "#FFFFFF", border: "#E2E8F0", accent: "#4F46E5", text: "#0F172A", muted: "#64748B", hint: "#94A3B8", bad: "#EF4444" };

interface Funnel {
  ok: boolean; error?: string; days: number;
  signed_up: number; trial_started: number; tested: number; paid: number; revenue: number;
  events: Partial<Record<"limit_hit" | "trial_limit" | "upsell_view" | "upsell_click" | "pro_view" | "bot_click", number>>;
}

/** Sotuv voronkasi: ro'yxatdan o'tish → sinov → test → Premium taklifi → Telegram bot → to'lov. */
export function FunnelCard({ days }: { days: number }) {
  const [f, setF] = useState<Funnel | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setErr(null);
    rpc<Funnel>("get_funnel", { p_days: days })
      .then((r) => { if (!alive) return; if (!r?.ok) throw new Error(r?.error ?? "Bo'sh javob"); setF(r); })
      .catch((e) => { if (alive) { setF(null); setErr(/get_funnel|schema cache|does not exist/i.test(String((e as Error)?.message)) ? "Voronka migratsiyasi (20261214000000_growth.sql) hali qo'llanmagan." : errorMessage(e, "Xatolik")); } });
    return () => { alive = false; };
  }, [days]);

  const rows: [string, number][] = f ? [
    ["Ro'yxatdan o'tdi", f.signed_up],
    ["Sinov boshladi", f.trial_started],
    ["Test yechdi", f.tested],
    ["Limitga yetdi (bepul / sinov)", (f.events.limit_hit ?? 0) + (f.events.trial_limit ?? 0)],
    ["Premium taklifini ko'rdi", f.events.upsell_view ?? 0],
    ["Taklifni bosdi", f.events.upsell_click ?? 0],
    ["Premium sahifasini ochdi", f.events.pro_view ?? 0],
    ["Telegram botga o'tdi", f.events.bot_click ?? 0],
    ["To'ladi (tasdiqlangan chek)", f.paid],
  ] : [];
  const max = Math.max(1, ...rows.map((r) => r[1]));

  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: 16 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: C.text, marginBottom: 12 }}>Sotuv voronkasi ({days} kun)</div>
      {err && <div style={{ color: C.bad, fontSize: 13 }}>{err}</div>}
      {!err && !f && <div style={{ color: C.muted, fontSize: 13 }}>Yuklanmoqda...</div>}
      {f && (
        <>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {rows.map(([label, n]) => (
              <div key={label} style={{ display: "grid", gridTemplateColumns: "minmax(150px, 220px) 1fr 52px", alignItems: "center", gap: 10, fontSize: 13 }}>
                <span style={{ color: C.text }}>{label}</span>
                <div style={{ background: "#EEF2FF", borderRadius: 4, height: 14 }}>
                  <div style={{ width: `${Math.max(n ? 2 : 0, (n / max) * 100)}%`, height: "100%", background: C.accent, borderRadius: 4 }} />
                </div>
                <span style={{ fontWeight: 700, color: C.text, textAlign: "right" }}>{n}</span>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: 12, color: C.muted, marginTop: 12 }}>
            <span>Tushum: <b style={{ color: C.text }}>{f.revenue.toLocaleString("ru-RU")} so'm</b></span>
            <span>Ro'yxatdan → to'lov: <b style={{ color: C.text }}>{f.signed_up ? `${((100 * f.paid) / f.signed_up).toFixed(1)}%` : "–"}</b></span>
          </div>
          <div style={{ fontSize: 11, color: C.hint, marginTop: 8 }}>Har qadamda noyob foydalanuvchilar soni. Sayt qadamlari shu yangilanish deploy qilingandan keyin hisoblanadi.</div>
        </>
      )}
    </div>
  );
}