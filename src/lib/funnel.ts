// Sotuv voronkasi (admin paneldagi "Voronka"). Faqat tizimga kirganlar; xato foydalanuvchini to'xtatmaydi.
// Server bir xil qadamni 30 daqiqada bir marta yozadi; bu yerda ham sahifa yangilanishlarida takrorlamaymiz.
import { supabase } from "@/integrations/supabase/client";
import { rpc } from "./rpc";

export type FunnelStep = "limit_hit" | "trial_limit" | "upsell_view" | "upsell_click" | "pro_view" | "bot_click";

const sent = new Map<FunnelStep, number>();

export function trackFunnel(step: FunnelStep): void {
  const last = sent.get(step) ?? 0;
  if (Date.now() - last < 30 * 60_000) return;
  sent.set(step, Date.now());
  void (async () => {
    try {
      const { data } = await supabase.auth.getSession();
      if (!data.session) { sent.delete(step); return; }
      await rpc("track_funnel", { p_step: step });
    } catch {
      sent.delete(step);
    }
  })();
}