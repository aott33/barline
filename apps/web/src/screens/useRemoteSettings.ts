import { useEffect, useRef } from "react";
import { subscribeSettings } from "../settings";

/**
 * Re-reads settings the sync engine wrote from the account. A change to this
 * chart is applied at once when stopped; while playing it is remembered and
 * applied when playback stops, so a loop or tempo never moves under a
 * running transport. Global preferences apply at once either way. Local
 * saves are ignored: the screen made them and already holds them. A data
 * file being imported counts as remote here: the screen did not make it.
 * Favourite changes are not settings and are left to the screen's own
 * subscription.
 */
export function useRemoteSettings(chartId: string, playing: boolean, rereadChart: () => void, rereadGlobal: () => void): void {
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const pending = useRef(false);
  useEffect(() => subscribeSettings((change) => {
    if (change.source === "local") return;
    if (change.kind === "global") {
      rereadGlobal();
      return;
    }
    if (change.kind !== "chart" || change.chartId !== chartId) return;
    if (playingRef.current) pending.current = true;
    else rereadChart();
  }), [chartId, rereadChart, rereadGlobal]);
  useEffect(() => {
    if (!playing && pending.current) {
      pending.current = false;
      rereadChart();
    }
  }, [playing, rereadChart]);
}
