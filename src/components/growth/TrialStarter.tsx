import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { UpsellCard } from "@/components/growth/UpsellCard";
import { useAuth } from "@/contexts/AuthContext";
import { useAccessState } from "@/hooks/useAccessState";
import { useLearnT } from "@/hooks/useLearnT";
import { toast } from "@/hooks/use-toast";
import { trackFunnel } from "@/lib/funnel";
import { PREMIUM_WALL_EVENT, type WallKind } from "@/lib/premiumWall";
import { rpc } from "@/lib/rpc";

const TRIED_KEY = (uid: string) => `smartavto:trial-tried:${uid}`;

function readTried(uid: string): boolean {
  try { return localStorage.getItem(TRIED_KEY(uid)) === "1"; } catch { return false; }
}
function markTried(uid: string): void {
  try { localStorage.setItem(TRIED_KEY(uid), "1"); } catch { /* private rejim */ }
}

/**
 * 1) Email tasdiqlangan, hali sinov olmagan bepul foydalanuvchiga kirganda avtomatik 24 soatlik sinov
 *    (server start_trial() shartlarni o'zi tekshiradi; qayta chaqiruv hech narsa bermaydi).
 * 2) Sinov limiti (5 variant / 5 mavzu / 5 video) tugaganda — Premium oynasi.
 */
export function TrialStarter() {
  const { user } = useAuth();
  const access = useAccessState();
  const tl = useLearnT();
  const qc = useQueryClient();
  const busy = useRef(false);
  const [wall, setWall] = useState<WallKind | null>(null);

  const uid = user?.id ?? null;
  const confirmed = !!user?.email_confirmed_at;

  useEffect(() => {
    if (!uid || !confirmed || busy.current) return;
    if (access.loading || !access.backendConfirmed || access.state !== "free_logged_in") return;
    if (readTried(uid)) return;
    busy.current = true;
    void (async () => {
      try {
        const r = await rpc<{ ok: boolean; error?: string }>("start_trial");
        // Faqat yakuniy natijada belgilaymiz: no_profile / email_not_confirmed kabi
        // vaqtinchalik xatolarda keyingi kirishda yana urinadi.
        if (r?.ok || r?.error === "not_eligible") markTried(uid);
        if (r?.ok) {
          await access.refresh();
          void qc.invalidateQueries({ queryKey: ["learn"] });
          toast({ title: tl("trial.started.title"), description: tl("trial.started.text") });
        }
      } catch {
        // Tarmoq xatosi — keyingi safar yana urinadi
      } finally {
        busy.current = false;
      }
    })();
  }, [uid, confirmed, access.loading, access.backendConfirmed, access.state]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const on = (e: Event) => {
      const kind = (e as CustomEvent<WallKind>).detail ?? "other";
      trackFunnel("trial_limit");
      setWall(kind);
    };
    window.addEventListener(PREMIUM_WALL_EVENT, on);
    return () => window.removeEventListener(PREMIUM_WALL_EVENT, on);
  }, []);

  return (
    <AlertDialog open={wall !== null} onOpenChange={(o) => { if (!o) setWall(null); }}>
      <AlertDialogContent className="max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>{tl("trial.limit.title")}</AlertDialogTitle>
          <AlertDialogDescription>{tl(`trial.limit.${wall ?? "other"}`)}</AlertDialogDescription>
        </AlertDialogHeader>
        <UpsellCard reason="trial" onNavigate={() => setWall(null)} />
        <AlertDialogFooter>
          <AlertDialogCancel>{tl("trial.limit.later")}</AlertDialogCancel>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}