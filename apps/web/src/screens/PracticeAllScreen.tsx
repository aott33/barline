import { useEffect, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { findChart } from "../charts";
import { readMyChart } from "../myCharts";
import { practiceHref } from "../route";
import { listPracticeDays, localDay, safeStorage, subscribeSettings, sumPracticeDays, type PracticeDaySummary, type StorageLike } from "../settings";
import { AppBar } from "../nav/AppBar";
import { chartLine, dayLabel, weekLine } from "./practiceFormat";

/**
 * Your practice across every chart (M3-20): what was practiced, on which
 * days, for how long, newest first, on one screen. A teacher reconstructing
 * a student's week used to open charts one at a time; a beginner asking
 * whether they are improving did the same. The rows already existed and were
 * already summed across devices; this is a screen over them.
 *
 * Grouped by day with one line per chart under it, because a teacher asks
 * "what did you do on Tuesday" and a flat list would print Today three times
 * in a row. One line above for the past week, no tempo (it means nothing
 * across charts), and it is simply absent when the week has nothing rather
 * than saying zero. No all-time total, no graph, no streak, no score: the
 * drum-coach's plain list is the standard and stays.
 */

export interface PracticeDayGroup { day: string; rows: PracticeDaySummary[] }

/** Every chart's days, grouped by day newest first, and within a day the most recent activity first. */
export function groupByDay(rows: readonly PracticeDaySummary[]): PracticeDayGroup[] {
  const byDay = new Map<string, PracticeDaySummary[]>();
  for (const r of rows) (byDay.get(r.day) ?? byDay.set(r.day, []).get(r.day)!).push(r);
  return [...byDay.entries()]
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([day, list]) => ({ day, rows: [...list].sort((x, y) => y.lastAt - x.lastAt) }));
}

/** Every practice day on this device, every chart, re-read whenever the store changes from this device or the account. */
function useAllPracticeDays(storage: StorageLike | null): PracticeDaySummary[] {
  const read = () => sumPracticeDays(listPracticeDays(storage));
  const [rows, setRows] = useState(read);
  useEffect(() => {
    setRows(read());
    return subscribeSettings((change) => { if (change.kind === "practice") setRows(read()); });
  }, [storage]);
  return rows;
}

/** A chart's title from the catalogue or the drummer's own charts; a chart that has left both is named as that. */
export function titleOf(charts: Chart[], storage: StorageLike | null, chartId: string): string {
  return findChart(charts, chartId)?.title ?? readMyChart(storage, chartId)?.chart.title ?? "A chart no longer here";
}

export const PRACTICE_ALL_EMPTY = "Nothing recorded yet. Practice shows here once a pass plays through to the end, the timer runs, or you tap I practiced this today on a chart.";

export function PracticeAllScreen({ charts, today = localDay(Date.now()), storage = safeStorage() }: { charts: Chart[]; today?: string; storage?: StorageLike | null }) {
  const rows = useAllPracticeDays(storage);
  const groups = groupByDay(rows);
  const week = weekLine(rows, today);
  useEffect(() => { document.title = "Practice · Barline"; }, []);
  return (
    <main className="screen practice practice--all">
      <AppBar here="practice" />
      <section className="practice__card" aria-labelledby="practice-title">
        <p className="practice__kicker">Every chart</p>
        <h1 id="practice-title" className="practice__title">Practice</h1>
        {groups.length ? (
          <>
            {week && <p className="practice__total">{week}</p>}
            {groups.map((g) => (
              <section key={g.day} className="practice__group" aria-labelledby={`practice-day-${g.day}`}>
                <h2 id={`practice-day-${g.day}`} className="practice__day-head">{dayLabel(g.day, today)}</h2>
                <ul className="practice__days">
                  {g.rows.map((r) => (
                    <li key={r.chartId} className="practice__day">
                      <a className="practice__chart" href={practiceHref(r.chartId)}>{chartLine(titleOf(charts, storage, r.chartId), r)}</a>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </>
        ) : (
          <div className="practice__empty">
            <p>{PRACTICE_ALL_EMPTY}</p>
          </div>
        )}
      </section>
    </main>
  );
}
