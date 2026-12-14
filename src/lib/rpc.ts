// types.ts qayta yaratilmagan yangi RPC'lar uchun (start_trial, track_funnel, get_funnel, get_my_trial_usage).
import { supabase } from "@/integrations/supabase/client";

type RpcResult<T> = { data: T | null; error: { message: string } | null };
type LooseRpc = (fn: string, args?: Record<string, unknown>) => PromiseLike<RpcResult<unknown>>;

export async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const call = supabase.rpc.bind(supabase) as unknown as LooseRpc;
  const { data, error } = await call(fn, args);
  if (error) throw new Error(error.message);
  return data as T;
}