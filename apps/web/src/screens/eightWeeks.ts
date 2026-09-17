import type { PracticeDaySummary } from "../settings";
import { daysBefore, daysLabel, minutesLabel } from "./practiceFormat";

/**
 * The last eight weeks as squares (M3-50): the numbers, and the words the
 * drum-coach wrote for them on 9 September 2026.
 *
 * The coach's ruling shapes every number here. The window is 56 days ending
 * today, and it is the whole of it: no year view. A day is one of three
 * things. Empty. Logged by hand with no minutes, which is a claim rather than a
 * measurement, so it is its own kind and never a step on the scale. Or
 * practised, banded by minutes on an absolute scale, 1 to 9, 10 to 19, 20 to
 * 29 and 30 or more, full heat at 30, and never scaled to the drummer's own
 * best day, because one ninety minute Sunday would wash every honest twenty
 * minute day cold. Minutes are summed across charts, since the square is the
 * day and not the chart. Nothing here counts a run of days: a grid is a
 * record and a streak is a score you can break.
 */

export const WINDOW_DAYS = 56;
export const WEEK_DAYS = 7;
export const WEEKS = WINDOW_DAYS / WEEK_DAYS;

/** Where each band starts, in whole minutes. Band 1 is 1 to 9, band 4 is 30 or more. */
export const BAND_STARTS = [1, 10, 20, 30] as const;

export type CellKind = "empty" | "logged" | "practised";

export interface DayCell {
  day: string;
  kind: CellKind;
  /** Whole minutes on the day, every chart added up; 0 unless practised. Anything under a minute and a half reads as 1. */
  minutes: number;
  /** 0 unless practised, then 1 to 4. */
  band: 0 | 1 | 2 | 3 | 4;
}

/** The 56 days ending on `today`, oldest first. */
export function windowDays(today: string): string[] {
  const out: string[] = [];
  for (let n = WINDOW_DAYS - 1; n >= 0; n--) out.push(daysBefore(today, n));
  return out;
}

/** The band a number of minutes falls in. */
export function bandOf(minutes: number): 1 | 2 | 3 | 4 {
  if (minutes >= BAND_STARTS[3]) return 4;
  if (minutes >= BAND_STARTS[2]) return 3;
  if (minutes >= BAND_STARTS[1]) return 2;
  return 1;
}

/** Whether a day's row is a measurement: a pass or the timer, not a tap alone. */
const measured = (r: PracticeDaySummary): boolean => r.passes > 0 || r.seconds > 0;

/** One cell per day of the window, oldest first, from every chart's days. Rows outside the window are ignored. */
export function dayCells(rows: readonly PracticeDaySummary[], today: string): DayCell[] {
  const seconds = new Map<string, number>();
  const logged = new Set<string>();
  const practised = new Set<string>();
  for (const r of rows) {
    if (measured(r)) { practised.add(r.day); seconds.set(r.day, (seconds.get(r.day) ?? 0) + r.seconds); }
    else if (r.logged) logged.add(r.day);
  }
  return windowDays(today).map((day) => {
    if (practised.has(day)) {
      const minutes = Math.max(1, Math.round((seconds.get(day) ?? 0) / 60));
      return { day, kind: "practised", minutes, band: bandOf(minutes) };
    }
    if (logged.has(day)) return { day, kind: "logged", minutes: 0, band: 0 };
    return { day, kind: "empty", minutes: 0, band: 0 };
  });
}

/**
 * The cells as the grid draws them: seven rows, one per weekday, each holding
 * the eight weeks oldest first. The bottom row is today's weekday and the
 * last cell of it is today, so the row labels are true weekday names.
 */
export function weekdayRows(cells: readonly DayCell[]): DayCell[][] {
  const rows: DayCell[][] = [];
  for (let r = 0; r < WEEK_DAYS; r++) {
    const row: DayCell[] = [];
    for (let c = 0; c < WEEKS; c++) row.push(cells[c * WEEK_DAYS + r]!);
    rows.push(row);
  }
  return rows;
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/**
 * The weekday names down the left, top to bottom: the day after today's
 * weekday first, today's weekday last. Drawn as three letters, on the
 * coach's ruling once the squares grew: one letter fails because the rows
 * rotate to end on today, so a column reading T F S S M T W has no Monday
 * to count from, and the habit reading is "Tue, Tue, Tue" along a row.
 */
export function weekdayLabels(today: string): string[] {
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const end = new Date(y, m - 1, d).getDay();
  const out: string[] = [];
  for (let r = 1; r <= WEEK_DAYS; r++) out.push(WEEKDAYS[(end + r) % WEEK_DAYS]!);
  return out;
}

/** How many days of the window have anything on them, a tap included. Never a denominator. */
export const daysWithAnything = (cells: readonly DayCell[]): number => cells.filter((c) => c.kind !== "empty").length;

/** How one chart's tempo moved inside the window, from the finishing tempo of its first played day to that of its last. */
export interface TempoMove {
  chartId: string;
  /** The finishing tempo on the first and last days in the window with a pass. Equal when only one day, or when it came back to where it started. */
  from: number;
  to: number;
  /** Days in the window with a pass on this chart. */
  playedDays: number;
  /** Passes in the window. */
  passes: number;
  /** When the chart was last touched in the window. */
  lastAt: number;
  firstDay: string;
  lastDay: string;
}

/**
 * Per chart, how the tempo moved across the window, most recently played
 * first. A chart with no pass in the window has no tempo and is not here.
 * The finishing tempo (`bpmLast`) is the one compared, not the day's high,
 * because the high is the tempo you tried and the last is the tempo you
 * ended on, which is the one you can hold.
 */
export function tempoMoves(rows: readonly PracticeDaySummary[], today: string): TempoMove[] {
  const first = windowDays(today)[0]!;
  const byChart = new Map<string, PracticeDaySummary[]>();
  for (const r of rows) {
    if (r.day < first || r.day > today || r.passes === 0 || r.bpmLast === null) continue;
    (byChart.get(r.chartId) ?? byChart.set(r.chartId, []).get(r.chartId)!).push(r);
  }
  const out: TempoMove[] = [];
  for (const [chartId, list] of byChart) {
    const days = [...list].sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    const a = days[0]!, b = days[days.length - 1]!;
    out.push({
      chartId,
      from: a.bpmLast!,
      to: b.bpmLast!,
      playedDays: days.length,
      passes: days.reduce((n, r) => n + r.passes, 0),
      lastAt: Math.max(...days.map((r) => r.lastAt)),
      firstDay: a.day,
      lastDay: b.day,
    });
  }
  return out.sort((x, y) => y.lastAt - x.lastAt);
}

/** The most recent day with anything on it, across every chart and any window, with the chart last touched that day. */
export interface LastPractice { day: string; daysAgo: number; chartId: string; bpmLast: number | null }

/** When the drummer last practised, or null with nothing recorded. `daysAgo` is 0 for today. */
export function lastPractice(rows: readonly PracticeDaySummary[], today: string): LastPractice | null {
  let best: PracticeDaySummary | null = null;
  for (const r of rows) {
    if (r.day > today) continue;
    if (!best || r.day > best.day || (r.day === best.day && r.lastAt > best.lastAt)) best = r;
  }
  if (!best) return null;
  let daysAgo = 0;
  while (daysAgo < 100000 && daysBefore(today, daysAgo) !== best.day) daysAgo++;
  return { day: best.day, daysAgo, chartId: best.chartId, bpmLast: best.bpmLast };
}

// ---- The words, as the coach wrote them ----------------------------------

/** The screen's own heading: the window, which is the one thing the picture cannot say about itself. Drawn once, as the h1, and never again over the grid. */
export const WEEKS_HEADING = "Last eight weeks";
/**
 * The caption, which sits above the grid now that the grid is the screen: you
 * orient before you tap, not after. Where today is, and that a square opens
 * its day. The scale is the legend's job, and the one thing the legend cannot
 * draw follows it in `WEEKS_LOGGED_LINE`.
 */
export const WEEKS_CAPTION = "One square a day, today at the bottom right. Tap a square to see what you played.";
/** Under the legend: the shape the scale cannot show. Every tile carries a hairline ring since the contribution graph change, so "an outline" alone no longer reads true. */
export const WEEKS_LOGGED_LINE = "A day you logged by hand is outlined, not filled.";
/** Days between today and the last day with anything on it before the returning line shows: a week off is an ordinary week, at two the hands have dropped a notch. */
export const RETURNING_AFTER_DAYS = 14;

/**
 * What a screen reader hears for the grid, which is one image to it. Each day
 * with anything on it is a button inside that says its own day and minutes,
 * and opens that day. Only ever built for a window with something in it: the
 * screen draws no grid otherwise, so the zero this would count never reaches
 * anybody.
 */
export const weeksAriaLabel = (days: number): string =>
  `Squares for the last eight weeks, one per day, ${daysLabel(days)} practiced. Each day with practice on it is a button that opens that day.`;

/**
 * Which chart the summary names: the most days with passes in the window,
 * then the most recently played. Never by pass count, since a two bar groove
 * racks up passes four times faster than an eight bar chart. `moves` arrives
 * most recent first, so the first of the most played days wins the tie.
 */
function pick(moves: readonly TempoMove[]): TempoMove | null {
  let best: TempoMove | null = null;
  for (const m of moves) if (!best || m.playedDays > best.playedDays) best = m;
  return best;
}

/**
 * The sentence under the squares. It states tempo movement rather than
 * minutes alone, on the coach's ruling: "22 days practiced. Money beat went
 * from 72 to 88 bpm." A chart moved when it has passes on two different days
 * in the window and finished them at different tempos; either direction
 * reads the same. With no chart moved, the named chart "held at" its tempo
 * over two or more days, or "is at" it after one. With no pass anywhere, the
 * timer's minutes or "logged by hand". Null with nothing in the window, never
 * a zero, and never a denominator.
 */
export function weeksSummary(
  cells: readonly DayCell[],
  rows: readonly PracticeDaySummary[],
  today: string,
  titleOf: (chartId: string) => string,
): string | null {
  const days = daysWithAnything(cells);
  if (days === 0) return null;
  const practiced = `${daysLabel(days)} practiced`;
  const moves = tempoMoves(rows, today);
  const moved = moves.filter((m) => m.playedDays >= 2 && m.from !== m.to);
  if (moved.length) {
    const t = pick(moved)!;
    const others = moved.length - 1;
    const tail = others ? `, and ${others} other chart${others === 1 ? "" : "s"} changed tempo` : "";
    return `${practiced}. ${titleOf(t.chartId)} went from ${t.from} to ${t.to} bpm${tail}.`;
  }
  const held = moves.filter((m) => m.playedDays >= 2);
  if (held.length) {
    const t = pick(held)!;
    return `${practiced}. ${titleOf(t.chartId)} held at ${t.to} bpm.`;
  }
  if (moves.length) {
    const t = pick(moves)!;
    return `${practiced}. ${titleOf(t.chartId)} is at ${t.to} bpm.`;
  }
  const first = windowDays(today)[0]!;
  const seconds = rows.filter((r) => r.day >= first && r.day <= today).reduce((n, r) => n + r.seconds, 0);
  if (seconds > 0) return `${practiced}, ${minutesLabel(seconds)} on the timer.`;
  return `${practiced}, logged by hand.`;
}

/**
 * The line for a drummer coming back after a gap, which names the tempo they
 * left at rather than the days they missed. It reads the whole record, not
 * the window, and shows whether the squares are on or off: it is a coach's
 * note about the record, not part of the picture. Null until the gap is
 * RETURNING_AFTER_DAYS, and null again as soon as today has anything on it.
 */
export function returningLine(rows: readonly PracticeDaySummary[], today: string, titleOf: (chartId: string) => string): string | null {
  const last = lastPractice(rows, today);
  if (!last || last.daysAgo < RETURNING_AFTER_DAYS) return null;
  if (last.bpmLast !== null) return `Last time you finished ${titleOf(last.chartId)} at ${last.bpmLast} bpm. Start a little under that.`;
  return `Last time was ${titleOf(last.chartId)}. Start at a tempo you can play clean.`;
}
