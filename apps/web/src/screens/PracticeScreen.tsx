import { useEffect, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { chartHref } from "../route";
import { localDay, readPracticeDays, safeStorage, subscribeSettings, type PracticeDaySummary } from "../settings";
import { ChevronLeftIcon } from "../icons";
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
  useEffect(() => { document.title = `Practice · ${chart.title} · Barline`; }, [chart.title]);
  return (
    <main className="screen practice">
      <header className="practice__head">
        <a className="btn btn--quiet practice__back" href={chartHref(chart.id)}><ChevronLeftIcon /><span>Chart</span></a>
      </header>
      <section className="practice__card" aria-labelledby="practice-title">
        <p className="practice__kicker">Practice</p>
        <h1 id="practice-title" className="practice__title">{chart.title}</h1>
        {rows.length ? (
          <>
            <p className="practice__total">{practiceTotal(rows)}</p>
            <ul className="practice__days" aria-label="Practice days">
              {rows.map((r) => <li key={r.day} className="practice__day">{practiceLine(r, today)}</li>)}
            </ul>
          </>
        ) : (
          <div className="practice__empty">
            <p>Nothing recorded yet. Set a loop and press Play.</p>
            <p className="muted">Press Play. A pass counts each time the chart or the loop plays through to the end.</p>
          </div>
        )}
      </section>
    </main>
  );
}
