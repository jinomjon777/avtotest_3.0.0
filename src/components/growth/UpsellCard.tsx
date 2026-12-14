import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { Crown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { PromoCountdown } from "@/components/growth/PromoCountdown";
import { discountPercent, formatSom, promoEndsAt, usePlans } from "@/hooks/usePlans";
import { useLearnT } from "@/hooks/useLearnT";
import { trackFunnel } from "@/lib/funnel";
import { cn } from "@/lib/utils";

export type UpsellReason = "limit" | "result" | "exam" | "trial" | "trialEnded";

/**
 * Kerakli paytdagi Premium taklifi: sabab matni + oylik tarif narxi (chegirma bilan) + muddat.
 * Ko'rsatilishi va bosilishi voronkaga yoziladi.
 */
export function UpsellCard({ reason, className, onNavigate }: { reason: UpsellReason; className?: string; onNavigate?: () => void }) {
  const tl = useLearnT();
  const nav = useNavigate();
  const plans = usePlans();
  const plan = plans.find((p) => p.days === 30) ?? plans[0];
  const pct = plan ? discountPercent(plan) : null;
  const until = promoEndsAt(plans);

  useEffect(() => { trackFunnel("upsell_view"); }, []);

  const go = () => {
    trackFunnel("upsell_click");
    onNavigate?.();
    nav("/pro");
  };

  return (
    <Card className={cn("p-5 border-primary/30 bg-gradient-to-br from-primary/10 to-transparent", className)}>
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-primary/15 flex items-center justify-center shrink-0">
          <Crown className="w-5 h-5 text-primary" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="font-semibold text-foreground">{tl(`upsell.${reason}.title`)}</div>
          <p className="text-sm text-muted-foreground mt-1">{tl(`upsell.${reason}.text`)}</p>
        </div>
      </div>
      {plan && (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 mt-4">
          <span className="text-sm text-muted-foreground">{tl("upsell.monthly")}</span>
          {pct && plan.old_amount ? (
            <span className="text-sm text-muted-foreground line-through">{formatSom(plan.old_amount)}</span>
          ) : null}
          <span className="text-lg font-bold text-foreground">{formatSom(plan.amount)} {tl("upsell.som")}</span>
          {pct ? <span className="text-xs font-bold text-white bg-red-500 rounded-full px-2 py-0.5">-{pct}%</span> : null}
        </div>
      )}
      {until && <PromoCountdown until={until} className="text-sm text-red-600 mt-2" />}
      <Button className="w-full h-12 rounded-xl mt-4 text-base" onClick={go}>
        <Crown className="w-4 h-4 mr-2" />{tl("upsell.cta")}
      </Button>
    </Card>
  );
}