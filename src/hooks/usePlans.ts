// Tarif narxlari — yagona manba: bazadagi public.plans (admin "Sozlamalar → Tariflar"da o'zgartiradi).
// old_amount — chegirmadan oldingi narx (NULL — chegirma yo'q); promo_ends_at — chegirma tugash vaqti. Server javob bermasa, quyidagi zaxira qiymatlar ko'rsatiladi.
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export interface PlanInfo {
  id: string; days: number; amount: number; label: string;
  old_amount?: number | null; promo_ends_at?: string | null;
}

export const FALLBACK_PLANS: PlanInfo[] = [
  { id: "plan_7", days: 7, amount: 10000, old_amount: 15000, label: "Haftalik" },
  { id: "plan_30", days: 30, amount: 25000, old_amount: 33000, label: "Oylik" },
  { id: "plan_90", days: 90, amount: 60000, old_amount: 83000, label: "3 Oylik" },
];

export function usePlans(): PlanInfo[] {
  const { data } = useQuery({
    queryKey: ["plans"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("plans")
        .select("id, days, amount, label, old_amount, promo_ends_at")
        .eq("is_active", true)
        .order("sort");
      if (error) throw error;
      return (data ?? []) as unknown as PlanInfo[];
    },
    staleTime: 10 * 60_000,
    retry: 1,
  });
  return data && data.length ? data : FALLBACK_PLANS;
}

/** Chegirma foizi (butun songa yaxlitlangan). Chegirma bo'lmasa — null. */
export function discountPercent(p: PlanInfo): number | null {
  const old = p.old_amount ?? 0;
  if (!old || old <= p.amount) return null;
  return Math.round(((old - p.amount) / old) * 100);
}

/** 25000 → "25 000" (ru-RU ajratgichi ko'rinmas bo'shliq; oddiy bo'shliqqa almashtiriladi). */
export function formatSom(n: number): string {
  return n.toLocaleString("ru-RU").replace(/\s/g, " ");
}

/** Eng yaqin tugaydigan (hali tugamagan) chegirma muddati. Yo'q bo'lsa — null. */
export function promoEndsAt(plans: PlanInfo[]): Date | null {
  const now = Date.now();
  let best: number | null = null;
  for (const p of plans) {
    if (!discountPercent(p) || !p.promo_ends_at) continue;
    const t = Date.parse(p.promo_ends_at);
    if (Number.isFinite(t) && t > now && (best === null || t < best)) best = t;
  }
  return best === null ? null : new Date(best);
}