import type { MeResponse } from "@repo/types";
import type { Loaded } from "@/lib/admin-data";

/**
 * Where a signed-in privileged session belongs. Fails closed: the app opens
 * only when the API says this account was provisioned.
 */
export type Gate = "open" | "setting-up" | "denied" | "unknown";

export function gateFor(me: Loaded<Pick<MeResponse, "access">>): Gate {
  if (!me.ok) return "unknown";
  if (me.data.access === "GRANTED") return "open";
  return me.data.access === "SETTING_UP" ? "setting-up" : "denied";
}
