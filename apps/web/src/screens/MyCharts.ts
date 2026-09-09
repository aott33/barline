import { useEffect, useState } from "react";
import type { PrivateChartRecord } from "../sync/backend";
import { MY_CHARTS_CAP, listMyCharts } from "../myCharts";
import { safeStorage, subscribeSettings } from "../settings";

/**
 * My charts: the charts the drummer wrote. They are not a screen and not a
 * section any more. They are one value of the library's filter row (Mine, see
 * `MINE_FILTER`), so the drummer chooses which list they are looking at
 * instead of scrolling past one to reach the other. They open at
 * `#/chart/<id>` like any other chart, so the dock, the loop, the tempo, the
 * heart and the practice history all work on them by id.
 *
 * What is left here is what the library needs: the store as a hook, and the
 * two lines New chart says when it cannot make one.
 *
 * New chart lives in the library's filter block beside Help me choose, so it
 * is on screen whichever chip is pressed. It makes a starting point (one bar
 * of 4/4 with hi-hat eighths) and opens it in the editor, so the fastest beat
 * is six taps: New chart, kick on 1 and 3, snare on 2 and 4, Save. The editor
 * is where a chart is renamed and where it is deleted.
 */

/** The charts on this device, re-read whenever one is written here or arrives from the account. */
export function useMyCharts(): PrivateChartRecord[] {
  const [charts, setCharts] = useState(() => listMyCharts(safeStorage()));
  useEffect(() => {
    setCharts(listMyCharts(safeStorage()));
    return subscribeSettings((change) => {
      if (change.kind === "chart_doc") setCharts(listMyCharts(safeStorage()));
    });
  }, []);
  return charts;
}

/** The line the library shows when a new chart cannot be made. */
export const MY_CHARTS_FULL = `You have ${MY_CHARTS_CAP} charts, which is as many as one account holds. Delete one to make another.`;
export const MY_CHARTS_NO_STORAGE = "This browser will not let Bar Line save anything, so a new chart cannot be kept.";
