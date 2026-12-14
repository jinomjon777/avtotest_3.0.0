// Sinov limiti (5 variant / 5 mavzu / 5 video) tugaganda butun ilova bo'ylab bitta Premium oynasi ochiladi.
// Test/video komponentlarini o'zgartirmaslik uchun hodisa (CustomEvent) orqali: TrialStarter tinglaydi.
export type WallKind = "variant" | "topic" | "video" | "other";

export const PREMIUM_WALL_EVENT = "smartavto:premium-wall";

export function emitPremiumWall(kind: WallKind): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<WallKind>(PREMIUM_WALL_EVENT, { detail: kind }));
}

export function fileKind(id: string): WallKind {
  if (id.startsWith("v:")) return "variant";
  if (id.startsWith("m:") && id !== "m:31") return "topic";
  return "other";
}