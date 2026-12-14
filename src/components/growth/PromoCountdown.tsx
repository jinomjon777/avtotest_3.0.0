import { useEffect, useState } from "react";
import { Timer } from "lucide-react";
import { useLearnT } from "@/hooks/useLearnT";
import { cn } from "@/lib/utils";

const pad = (n: number) => String(n).padStart(2, "0");

/** "Chegirma tugashiga: 12 kun 04:31:09". Muddat o'tsa — hech narsa ko'rsatmaydi. */
export function PromoCountdown({ until, className }: { until: Date; className?: string }) {
  const tl = useLearnT();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const left = Math.max(0, Math.floor((until.getTime() - now) / 1000));
  if (left === 0) return null;
  const d = Math.floor(left / 86400);
  const h = Math.floor((left % 86400) / 3600);
  const m = Math.floor((left % 3600) / 60);
  const s = left % 60;
  const clock = `${pad(h)}:${pad(m)}:${pad(s)}`;
  return (
    <span className={cn("inline-flex items-center gap-1.5 font-semibold tabular-nums", className)}>
      <Timer className="w-4 h-4 shrink-0" />
      {tl("promo.endsIn")} {d > 0 ? tl("promo.days", { n: d }) + " " : ""}{clock}
    </span>
  );
}