import { localDay, type PracticeDaySummary } from "../settings";

/**
 * The words on the practice view, as the drum-coach specified them: one line
 * per day with the day, the passes, the tempo range and the minutes, and one
 * total line above. Plain sentences, no colours, ticks or streaks. The view
 * is there to show whether the tempo can go up, not to chase passes.
 */

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** A YYYY-MM-DD day as a local Date at midnight. */
function dateOf(day: string): Date {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
}

/** "Today", "Yesterday", then "Tuesday 2 Sep"; the year is added when it is not this year. */
export function dayLabel(day: string, today: string): string {
  if (day === today) return "Today";
  const t = dateOf(today);
  if (day === localDay(new Date(t.getFullYear(), t.getMonth(), t.getDate() - 1).getTime())) return "Yesterday";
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

/** One day's line, every device added up: "Tuesday 2 Sep, 14 passes, 88 to 96 bpm, 6 min", with ", finished at 92" only when the last tempo is below the high. */
export function practiceLine(row: PracticeDaySummary, today: string): string {
  const parts = [dayLabel(row.day, today), passesLabel(row.passes), tempoRange(row.bpmLow, row.bpmHigh), minutesLabel(row.seconds)];
  if (row.bpmLast !== row.bpmHigh) parts.push(`finished at ${row.bpmLast}`);
  return parts.join(", ");
}

/** The total line above the list: "42 passes over 6 days, 80 to 100 bpm." */
export function practiceTotal(rows: readonly PracticeDaySummary[]): string {
  const passes = rows.reduce((n, r) => n + r.passes, 0);
  const low = Math.min(...rows.map((r) => r.bpmLow));
  const high = Math.max(...rows.map((r) => r.bpmHigh));
  return `${passesLabel(passes)} over ${daysLabel(rows.length)}, ${tempoRange(low, high)}.`;
}
