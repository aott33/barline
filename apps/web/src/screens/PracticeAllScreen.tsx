import { Fragment, useEffect, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { findChart } from "../charts";
import { readMyChart } from "../myCharts";
import { LIBRARY_HREF, practiceHref } from "../route";
import { ChevronRightIcon } from "../icons";
import { listPracticeDays, localDay, safeStorage, subscribeSettings, sumPracticeDays, type PracticeDaySummary, type StorageLike } from "../settings";
import { AppBar } from "../nav/AppBar";
import { dayLabel, practiceTail, weekLine } from "./practiceFormat";
import { WEEKS_CAPTION, WEEKS_HEADING, WEEKS_LOGGED_LINE, dayCells, daysWithAnything, returningLine, weekdayLabels, weekdayRows, weeksAriaLabel, weeksSummary, type DayCell } from "./eightWeeks";

/**
 * Your practice across every chart (M3-20, reshaped by M3-136): the last
 * eight weeks as squares, one per day, and a day opens for what you played.
 * A teacher reconstructing a student's week used to open charts one at a
 * time; a beginner asking whether they are improving did the same. The rows
 * already existed and were already summed across devices; this is a picture
 * over them.
 *
 * It was a list first: every day from newest, one line per chart under each
 * day, with the squares (M3-50) folded away under a Show button. The owner,
 * using it daily, read the list as busy and unreadable and scrolled past it
 * every time to reach the squares, which say the same thing in a glance and
 * carry the same lines inside a day. So the list went and the squares are
 * the screen, with no control to turn them off: a picture nobody has to read
 * beats a record nobody reads.
 *
 * One line above for the past week, no tempo (it means nothing across
 * charts), simply absent when the week has nothing rather than saying zero,
 * and in its place, for a drummer back after two weeks away, the tempo they
 * left at rather than the days they were gone. No all-time total, no streak,
 * no score.
 *
 * The coach ruled on every part of the squares (the window, the scale, the
 * words, and that no streak of any kind hangs off them); eightWeeks.ts
 * carries the numbers and the words. The grid spans the card and a square
 * with anything on it opens a card for its day, the chart lines each a link
 * to that chart's own history at `/chart/<id>/practice`, which is where one
 * chart's record lives and always did; an empty day stays plain and is not a
 * control, so there is never a card that says nothing. Weekday names down
 * the left in three letters, on the coach's ruling. The coach also ruled that
 * an empty day should draw nothing, since fifty-six tiles with a few lit are
 * the denominator drawn by area; the owner overrode that on seeing it, and
 * every day is a faint tile with a thin edge, the way a contribution graph
 * draws them.
 */

/** One day's charts, the most recent activity first, for the card a square opens. */
export function dayRows(rows: readonly PracticeDaySummary[], day: string): PracticeDaySummary[] {
  return rows.filter((r) => r.day === day).sort((x, y) => y.lastAt - x.lastAt);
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

export const PRACTICE_ALL_EMPTY = "Nothing recorded yet. A day shows here as a square once a pass plays through to the end, the timer runs, or you tap I practiced today on a chart, behind the handle above Play.";
/**
 * The other empty state, and a different fact: there is a record, it is simply
 * all older than the window. The coach ruled the two must read differently.
 * Telling a drummer with two years of days how a pass gets counted would read
 * as if the record had been wiped, which is the one wrong belief this screen
 * can create and the belief that stops somebody sitting down again. So this
 * line says the window is genuinely empty, which is not a failing, and where
 * the record is: on each chart, unbounded, behind History.
 */
export const PRACTICE_WINDOW_EMPTY = "These eight weeks have nothing on them. Each chart still keeps every day it was played, under History on the chart.";

export function PracticeAllScreen({ charts, today = localDay(Date.now()), storage = safeStorage() }: { charts: Chart[]; today?: string; storage?: StorageLike | null }) {
  const rows = useAllPracticeDays(storage);
  const title = (chartId: string) => titleOf(charts, storage, chartId);
  const cells = dayCells(rows, today);
  // Nothing inside the window draws no grid, whether the record is empty or older than eight weeks: fifty-six
  // blank tiles are the denominator drawn by area, which the coach's M3-50 ruling banned, and the label under
  // them would count the days at zero.
  const inWindow = daysWithAnything(cells) > 0;
  // The week line when the week has anything; otherwise, after a gap, the tempo you left at. Never both: a gap means the week is empty.
  const head = weekLine(rows, today) ?? returningLine(rows, today, title);
  useEffect(() => { document.title = "Practice · Bar Line"; }, []);
  return (
    <main className="screen practice practice--all">
      <AppBar back={{ href: LIBRARY_HREF, label: "Library" }} here="practice" />
      <section className="practice__card" aria-labelledby="practice-title">
        <p className="practice__kicker">Practice</p>
        <h1 id="practice-title" className="practice__title">{WEEKS_HEADING}</h1>
        {rows.length === 0 ? (
          <div className="practice__empty">
            <p>{PRACTICE_ALL_EMPTY}</p>
            <p><a className="btn" href={LIBRARY_HREF}>Go to the library</a></p>
          </div>
        ) : (
          <>
            {head && <p className="practice__total">{head}</p>}
            {inWindow ? <EightWeeks rows={rows} cells={cells} today={today} titleOf={title} /> : (
              <div className="practice__empty">
                <p>{PRACTICE_WINDOW_EMPTY}</p>
                <p><a className="btn" href={LIBRARY_HREF}>Go to the library</a></p>
              </div>
            )}
          </>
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
 * The squares: the grid (a group of buttons, one per day with anything on it,
 * so a square opens its day), the legend, the card for the day picked (a
 * second tap, another square or Escape puts it away; it needs no Close of its
 * own), the caption that orients it and the coach's summary sentence.
 */
function EightWeeks({ rows, cells, today, titleOf: title }: { rows: readonly PracticeDaySummary[]; cells: readonly DayCell[]; today: string; titleOf: (chartId: string) => string }) {
  const [picked, setPicked] = useState<string | null>(null);
  const summary = weeksSummary(cells, rows, today, title);
  const pickedRows = picked ? dayRows(rows, picked) : [];
  return (
    <div className="practice__weeks">
      {/* Orient first, tap second: the caption sits above the grid, where a drummer reads it before reaching for a square. */}
      <p className="practice__weeks-line muted">{WEEKS_CAPTION}</p>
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
      <p className="practice__weeks-line muted">{WEEKS_LOGGED_LINE}</p>
      {picked && pickedRows.length > 0 && (
        <div className="practice__day-card">
          <h2 className="practice__day-head">{dayLabel(picked, today)}</h2>
          <ChartRows rows={pickedRows} titleOf={title} />
        </div>
      )}
      {summary && <p className="practice__weeks-line">{summary}</p>}
    </div>
  );
}
