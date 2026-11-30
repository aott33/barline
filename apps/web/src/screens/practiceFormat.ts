import { localDay, type PracticeDaySummary } from "../settings";

/**
 * The words on the practice views, as the drum-coach specified them: one line
 * per day with the day, the passes, the tempo range and the minutes, and one
 * total line above. Plain sentences, no colours, ticks or streaks. The view
 * is there to show whether the tempo can go up, not to chase passes.
 *
 * Since 1.1 a day can be counted with Play never pressed, and the coach's
 * rule is that each line says only what it knows: a pass is a measurement,
 * so it has a tempo; the timer is a clock, so a timed day reads "12 min on
 * the timer"; a tap is a claim, so a day logged by hand reads exactly that.
 * A tap on a day that also has passes is absorbed, because the passes prove
 * it. Days count every day with anything on it; passes count passes only.
 * Never a denominator, never a zero, never the word missed.
 */

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A YYYY-MM-DD day as a local Date at midnight. */
function dateOf(day: string): Date {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
}

/** The day `n` days before `day`, as YYYY-MM-DD. */
export function daysBefore(day: string, n: number): string {
  const t = dateOf(day);
  return localDay(new Date(t.getFullYear(), t.getMonth(), t.getDate() - n).getTime());
}

/** "Today", "Yesterday", then "Tuesday 2 Sep"; the year is added when it is not this year. */
export function dayLabel(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === daysBefore(today, 1)) return "Yesterday";
  const t = dateOf(today);
  const d = dateOf(day);
  const base = `${WEEKDAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  return d.getFullYear() === t.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

export const passesLabel = (n: number): string => (n === 1 ? "1 pass" : `${n} passes`);

export const daysLabel = (n: number): string => (n === 1 ? "1 day" : `${n} days`);

/** "88 to 96 bpm", or "92 bpm" when the day stayed on one tempo. */
export function tempoRange(low: number, high: number): string {
  return low === high ? `${low} bpm` : `${low} to ${high} bpm`;
}

/** Whole minutes, never "0 min": anything under a minute and a half reads as 1 min. */
export function minutesLabel(seconds: number): string {
  return `${Math.max(1, Math.round(seconds / 60))} min`;
}

/**
 * What one day says after its name, every device added up: "14 passes, 88 to
 * 96 bpm, 6 min", with ", finished at 92" only when the last tempo is below
 * the high; "12 min on the timer" for a timed day with no passes; "logged by
 * hand" for a tapped day with nothing else.
 */
export function practiceTail(row: PracticeDaySummary): string {
  if (row.passes > 0 && row.bpmLow !== null && row.bpmHigh !== null) {
    const parts = [passesLabel(row.passes), tempoRange(row.bpmLow, row.bpmHigh), minutesLabel(row.seconds)];
    if (row.bpmLast !== null && row.bpmLast !== row.bpmHigh) parts.push(`finished at ${row.bpmLast} bpm`);
    return parts.join(", ");
  }
  if (row.seconds > 0) return `${minutesLabel(row.seconds)} on the timer`;
  return "logged by hand";
}

/** One day's line on a chart's own view: "Tuesday 2 Sep, 14 passes, 88 to 96 bpm, 6 min". */
export function practiceLine(row: PracticeDaySummary, today: string): string {
  return `${dayLabel(row.day, today)}, ${practiceTail(row)}`;
}

/** One chart's line under a day on the all-charts view: "Money beat, 14 passes, 88 to 96 bpm, 6 min". */
export function chartLine(title: string, row: PracticeDaySummary): string {
  return `${title}, ${practiceTail(row)}`;
}

/** The passes, seconds and tempo range over a set of days, with how many of the days had a pass. */
function totals(rows: readonly PracticeDaySummary[]) {
  let passes = 0, seconds = 0, low: number | null = null, high: number | null = null;
  for (const r of rows) {
    passes += r.passes;
    seconds += r.seconds;
    if (r.bpmLow !== null) low = low === null ? r.bpmLow : Math.min(low, r.bpmLow);
    if (r.bpmHigh !== null) high = high === null ? r.bpmHigh : Math.max(high, r.bpmHigh);
  }
  return { passes, seconds, low, high };
}

/**
 * The total line above a chart's list: "42 passes over 6 days, 80 to 100 bpm,
 * 48 min." With no passes anywhere, "48 min over 3 days."; with nothing but
 * taps, "Logged by hand on 3 days."
 */
export function practiceTotal(rows: readonly PracticeDaySummary[]): string {
  const t = totals(rows);
  const days = daysLabel(rows.length);
  if (t.passes > 0 && t.low !== null && t.high !== null) return `${passesLabel(t.passes)} over ${days}, ${tempoRange(t.low, t.high)}, ${minutesLabel(t.seconds)}.`;
  if (t.seconds > 0) return `${minutesLabel(t.seconds)} over ${days}.`;
  return `Logged by hand on ${days}.`;
}

/** Whether the day is within the past week: today and the six days before it. */
export const inPastWeek = (day: string, today: string): boolean => day <= today && day >= daysBefore(today, 6);

/**
 * The one line above the all-charts list, for the past seven days across
 * every chart: "Past week: 3 days practiced, 48 min, 20 passes." Days, then
 * minutes, then passes: a parent reads the first two and stops, and passes
 * are the drummer's number. A day is counted once however many charts it
 * touched. No tempo, which means nothing across different charts, and null
 * when the week has nothing rather than a zero.
 */
export function weekLine(rows: readonly PracticeDaySummary[], today: string): string | null {
  const week = rows.filter((r) => inPastWeek(r.day, today));
  if (week.length === 0) return null;
  const days = new Set(week.map((r) => r.day)).size;
  const t = totals(week);
  const practiced = `${daysLabel(days)} practiced`;
  if (t.passes > 0) return `Past week: ${practiced}, ${minutesLabel(t.seconds)}, ${passesLabel(t.passes)}.`;
  if (t.seconds > 0) return `Past week: ${practiced}, ${minutesLabel(t.seconds)}.`;
  return `Past week: ${practiced}, logged by hand.`;
}
