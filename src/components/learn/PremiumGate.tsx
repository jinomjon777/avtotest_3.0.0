import { useEffect } from "react";
import { Crown } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { UpsellCard } from "@/components/growth/UpsellCard";
import { useLearnT } from "@/hooks/useLearnT";
import { trackFunnel } from "@/lib/funnel";
import type { FreeKind } from "@/lib/freeLimit";

/** Bepul kunlik limit tugaganda ko'rsatiladi: asosiy CTA — chegirmali Premium taklifi. */
export function PremiumGate({ kind }: { kind: FreeKind }) {
  const tl = useLearnT();
  const nav = useNavigate();
  useEffect(() => { trackFunnel("limit_hit"); }, []);
  return (
    <div className="max-w-xl mx-auto px-4 py-10">
      <Card className="p-6 md:p-8 border-border text-center">
        <div className="w-14 h-14 rounded-2xl bg-primary/10 flex items-center justify-center mx-auto mb-4">
          <Crown className="w-7 h-7 text-primary" />
        </div>
        <h1 className="text-xl font-bold text-foreground mb-2">{tl("limit.title")}</h1>
        <p className="text-muted-foreground mb-1">{tl(`limit.text.${kind}`)}</p>
        <p className="text-sm text-muted-foreground mb-6">{tl("limit.tomorrow")}</p>
        <UpsellCard reason="limit" className="text-left" />
        <Button variant="ghost" className="h-11 rounded-xl mt-3 w-full" onClick={() => nav("/dashboard")}>{tl("practice.toDashboard")}</Button>
      </Card>
    </div>
  );
}