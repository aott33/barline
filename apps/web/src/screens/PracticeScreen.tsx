import { useEffect, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { PRACTICE_HREF, chartHref } from "../route";
import { localDay, readPracticeDays, safeStorage, subscribeSettings, type PracticeDaySummary } from "../settings";
import { AppBar } from "../nav/AppBar";
import { practiceLine, practiceTotal } from "./practiceFormat";

/** One chart's practice days, every device added up per day, newest first, re-read whenever the store changes from this device or the account. */
function usePracticeDays(chartId: string): PracticeDaySummary[] {
  const [rows, setRows] = useState(() => readPracticeDays(safeStorage(), chartId));
  useEffect(() => {
    setRows(readPracticeDays(safeStorage(), chartId));
    return subscribeSettings((change) => {
      if (change.kind === "practice" && change.chartId === chartId) setRows(readPracticeDays(safeStorage(), chartId));
    });
  }, [chartId]);
  return rows;
}

/**
 * The practice view for one chart: what was played on it, day by day, newest
 * first, with one total line above. A list and nothing else; no graphs,
 * streaks or best-day marks. Reached from the chart screen's Practice button.
 */
export function PracticeScreen({ chart, today = localDay(Date.now()) }: { chart: Chart; today?: string }) {
  const rows = usePracticeDays(chart.id);
  useEffect(() => { document.title = `Practice · ${chart.title} · Bar Line`; }, [chart.title]);
  return (
    <main className="screen practice">
      <AppBar back={{ href: chartHref(chart.id), label: "Chart" }} />
      <section className="practice__card" aria-labelledby="practice-title">
        <p className="practice__kicker">Practice</p>
        <h1 id="practice-title" className="practice__title">{chart.title}</h1>
        {rows.length ? (
          <>
            <p className="practice__total">{practiceTotal(rows)}</p>
            <ul className="practice__days" aria-label="Practice days">
              {rows.map((r) => <li key={r.day} className="practice__day">{practiceLine(r, today)}</li>)}
            </ul>
            <p className="practice__all-link"><a className="btn" href={PRACTICE_HREF}>Every chart</a></p>
          </>
        ) : (
          <div className="practice__empty">
            <p>Nothing recorded yet. A pass counts each time the chart or a loop plays through to the end, the timer counts minutes, and I practiced today counts the day.</p>
          </div>
        )}
      </section>
    </main>
  );
}
