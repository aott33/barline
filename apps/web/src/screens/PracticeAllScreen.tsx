import { Fragment, useEffect, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { findChart } from "../charts";
import { readMyChart } from "../myCharts";
import { LIBRARY_HREF, practiceHref } from "../route";
import { ChevronRightIcon } from "../icons";
import { isEightWeeksShown, listPracticeDays, localDay, safeStorage, setEightWeeksShown, subscribeSettings, sumPracticeDays, type PracticeDaySummary, type StorageLike } from "../settings";
import { AppBar } from "../nav/AppBar";
import { dayLabel, practiceTail, weekLine } from "./practiceFormat";
import { WEEKS_CAPTION, WEEKS_HEADING, WEEKS_HIDE, WEEKS_SHOW, dayCells, daysWithAnything, returningLine, weekdayLabels, weekdayRows, weeksAriaLabel, weeksSummary, type DayCell } from "./eightWeeks";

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
 * than saying zero. No all-time total, no streak, no score: the drum-coach's
 * plain list is the standard and stays.
 *
 * Under the list, and only there, the last eight weeks as squares (M3-50),
 * off until the drummer turns them on and remembered on this device only. The
 * coach ruled on every part of it (the window, the scale, the words, and that
 * no streak of any kind hangs off it); eightWeeks.ts carries the numbers and
 * the words. On the owner's call the grid spans the card and a square with
 * anything on it opens a card for its day, the same lines the list carries;
 * an empty day stays plain and is not a control, so there is never a card
 * that says nothing. At that size the coach ruled again: weekday names down
 * the left in three letters. The coach also ruled that an empty day should
 * draw nothing, since fifty-six tiles with a few lit are the denominator
 * drawn by area; the owner overrode that on seeing it, and every day is a
 * faint tile with a thin edge, the way a contribution graph draws them. In
 * the week line's place, a drummer back after two weeks
 * away reads the tempo they left at rather than the days they were gone,
 * whether the squares are on or off.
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

export const PRACTICE_ALL_EMPTY = "Nothing recorded yet. Practice shows here once a pass plays through to the end, the timer runs, or you tap I practiced today on a chart, behind the handle above Play.";

export function PracticeAllScreen({ charts, today = localDay(Date.now()), storage = safeStorage() }: { charts: Chart[]; today?: string; storage?: StorageLike | null }) {
  const rows = useAllPracticeDays(storage);
  const groups = groupByDay(rows);
  const title = (chartId: string) => titleOf(charts, storage, chartId);
  // The week line when the week has anything; otherwise, after a gap, the tempo you left at. Never both: a gap means the week is empty.
  const head = weekLine(rows, today) ?? returningLine(rows, today, title);
  useEffect(() => { document.title = "Practice · Bar Line"; }, []);
  return (
    <main className="screen practice practice--all">
      <AppBar back={{ href: LIBRARY_HREF, label: "Library" }} here="practice" />
      <section className="practice__card" aria-labelledby="practice-title">
        <p className="practice__kicker">Practice</p>
        <h1 id="practice-title" className="practice__title">Every chart</h1>
        {groups.length ? (
          <>
            {head && <p className="practice__total">{head}</p>}
            {groups.map((g) => (
              <section key={g.day} className="practice__group" aria-labelledby={`practice-day-${g.day}`}>
                <h2 id={`practice-day-${g.day}`} className="practice__day-head">{dayLabel(g.day, today)}</h2>
                <ChartRows rows={g.rows} titleOf={title} />
              </section>
            ))}
            <EightWeeks rows={rows} groups={groups} today={today} storage={storage} titleOf={title} />
          </>
        ) : (
          <div className="practice__empty">
            <p>{PRACTICE_ALL_EMPTY}</p>
            <p><a className="btn" href={LIBRARY_HREF}>Go to the library</a></p>
          </div>
        )}
      </section>
    </main>
  );
}

/** One chart's line under a day, the title over the record with a chevron, on the list and on a day's card alike. */
function ChartRows({ rows, titleOf: title }: { rows: readonly PracticeDaySummary[]; titleOf: (chartId: string) => string }) {
  return (
    <ul className="practice__days">
      {rows.map((r) => (
        <li key={r.chartId} className="practice__day">
          {/* The title on its own line and the record under it: a title with commas followed by a record with commas read as one run-on. */}
          <a className="practice__chart" href={practiceHref(r.chartId)}>
            <span className="practice__chart-body">
              <span className="practice__chart-title">{title(r.chartId)}</span>
              <span className="practice__chart-record">{practiceTail(r)}</span>
            </span>
            <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
          </a>
        </li>
      ))}
    </ul>
  );
}

const cellClass = (c: DayCell, picked: boolean): string => {
  const base = c.kind === "practised" ? `practice__cell practice__cell--${c.band}`
    : c.kind === "logged" ? "practice__cell practice__cell--logged"
    : "practice__cell practice__cell--empty";
  return picked ? `${base} practice__cell--picked` : base;
};

/** What a square says of its day before it is opened: the day and the minutes, or that it was logged by hand. */
const cellLabel = (c: DayCell, today: string): string =>
  c.kind === "logged" ? `${dayLabel(c.day, today)}, logged by hand` : `${dayLabel(c.day, today)}, ${c.minutes} min`;

/**
 * The squares and their one control. Off, it is the button alone; on, the
 * heading, the grid (a group of buttons, one per day with anything on it, so
 * a square opens its day), the card for the day picked (a second tap, another
 * square, Escape or the toggle put it away; it needs no Close of its own),
 * the caption that orients it, the coach's summary sentence, and the button
 * now reading Hide. The button's label is its state, so it carries no
 * aria-pressed: "Hide the squares, pressed" would say the same thing twice.
 */
function EightWeeks({ rows, groups, today, storage, titleOf: title }: { rows: readonly PracticeDaySummary[]; groups: readonly PracticeDayGroup[]; today: string; storage: StorageLike | null; titleOf: (chartId: string) => string }) {
  const [on, setOn] = useState(() => isEightWeeksShown(storage));
  const [picked, setPicked] = useState<string | null>(null);
  const toggle = () => { setEightWeeksShown(storage, !on); setOn(!on); setPicked(null); };
  const cells = on ? dayCells(rows, today) : null;
  const summary = cells ? weeksSummary(cells, rows, today, title) : null;
  const pickedRows = picked ? groups.find((g) => g.day === picked)?.rows ?? [] : [];
  return (
    <div className="practice__weeks">
      {cells && (
        <>
          <h2 className="practice__weeks-head">{WEEKS_HEADING}</h2>
          <div className="practice__grid" role="group" aria-label={weeksAriaLabel(daysWithAnything(cells))} onKeyDown={(e) => { if (e.key === "Escape") setPicked(null); }}>
            {weekdayRows(cells).map((row, r) => (
              <Fragment key={row[0]!.day}>
                <span className="practice__grid-label" aria-hidden="true">{weekdayLabels(today)[r]!.slice(0, 3)}</span>
                {row.map((c) => c.kind === "empty"
                  ? <span key={c.day} className={cellClass(c, false)} data-day={c.day} aria-hidden="true" />
                  : (
                    <button
                      key={c.day}
                      type="button"
                      className={cellClass(c, picked === c.day)}
                      data-day={c.day}
                      aria-label={cellLabel(c, today)}
                      aria-pressed={picked === c.day}
                      onClick={() => setPicked(picked === c.day ? null : c.day)}
                    />
                  ))}
              </Fragment>
            ))}
          </div>
          {/* The scale, the way a contribution graph shows it: the empty tile and the four bands, less to more. Decoration to a screen reader; the caption says it in words. */}
          <div className="practice__legend" aria-hidden="true">
            <span className="practice__legend-word">Less</span>
            <span className="practice__cell practice__cell--empty" />
            <span className="practice__cell practice__cell--1" />
            <span className="practice__cell practice__cell--2" />
            <span className="practice__cell practice__cell--3" />
            <span className="practice__cell practice__cell--4" />
            <span className="practice__legend-word">More</span>
          </div>
          {picked && pickedRows.length > 0 && (
            <div className="practice__day-card">
              <h3 className="practice__day-head">{dayLabel(picked, today)}</h3>
              <ChartRows rows={pickedRows} titleOf={title} />
            </div>
          )}
          <p className="practice__weeks-line muted">{WEEKS_CAPTION}</p>
          {summary && <p className="practice__weeks-line">{summary}</p>}
        </>
      )}
      <button type="button" className="btn practice__weeks-toggle" onClick={toggle}>{on ? WEEKS_HIDE : WEEKS_SHOW}</button>
    </div>
  );
}
