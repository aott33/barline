import type { AccountState } from "../sync/useAccount";
import { entriesFor, readOutbox } from "../sync/engine";
import type { StorageLike } from "../settings";

/**
 * Where one of the drummer's own charts lives (M3-21). Signed out, or on a
 * build without the API, a chart written at a lesson exists on exactly one
 * phone and nothing said so; a teacher who loses one lesson's work does not
 * write a second. Three states, read from what the app already knows: the
 * account, and whether the chart's write is still in the sync queue.
 */
export type ChartHome = "device" | "waiting" | "account";

export const CHART_HOME_LINE: Record<ChartHome, string> = {
  device: "On this device only",
  waiting: "Saving to your account",
  account: "In your account",
};

export function chartHome(storage: StorageLike | null | undefined, account: AccountState, chartId: string): ChartHome {
  if (account.status !== "signed_in" || !account.chartSync || !account.user) return "device";
  const queued = entriesFor(readOutbox(storage), account.user.id).some((e) => e.type === "chartDoc" && e.record.id === chartId);
  return queued ? "waiting" : "account";
}
