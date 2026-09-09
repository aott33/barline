import type { Chart } from "@barline/chart-schema";
import { chartHref } from "./route";

/**
 * Your first month (M3-27): twelve catalogue charts in the order a teacher
 * hands them over, so a beginner facing the whole library knows which of the
 * level 1 charts to open first and what comes after it. The drum-coach wrote
 * the order on 9 September 2026: ten at level 1 and two small level 2 steps
 * for the student who gets there early, starting on the quarter-note hi-hat
 * beat rather than the money beat because everyone gets it in the first
 * sitting and nobody fails at chart one.
 *
 * It is one order in one place. The library keeps its by-level list and adds
 * no heading, chip or badge for the sequence, because a chip is a filter and
 * this is not one, and a badge is what Teacher's picks was before it was cut
 * so there would be one answer. The sequence shows on the chart screen (a
 * line in the head and a card at the end of the chart saying what comes
 * next), and the library's first-run block, the Continue card and the
 * finder's Just starting answer all hand the drummer to it.
 */
export const FIRST_MONTH_NAME = "Your first month";

/** The twelve, in order. Ids, so a retitled chart stays in its place. */
export const FIRST_MONTH: readonly string[] = [
  "01J9YC0AQ4HATS1KCK13SNR24X", // Quarter-note hi-hat beat, kick on 1 and 3
  "01J9YG0M0NEYBEAT8THHATS1X0", // The money beat
  "01J9YGPAD8T0NAHAND1ST1CK00", // Eight on a hand, then alternating (the daily warm-up from here on)
  "01J9YC0C40NTHEF100RQTRHAT0", // Four on the floor, quarter-note hi-hat
  "01J9YC0BE8THKCK1AND2SNR240", // Eighth-note beat, kick on 1 and the and of 2
  "01J9YB2G7QZ4N8S5T1KX3M9VWE", // The money beat and five kick variations
  "01J9YC0ECRASH0N1TW0BARPHR0", // Two-bar phrase with a crash on 1
  "01J9YF1BEATSNRF11L1BEAT4X0", // Three bars of beat, then a one-beat snare fill on 4
  "01J9YGHA1FBARSNRF1LL3AND4X", // Three bars of beat, then a half-bar snare fill on 3 and 4
  "01J9YG08BARPHRASEF1LL4AND8", // Eight-bar phrase: money beat with fills in bars 4 and 8
  "01J9YG4S1XTNSNRF11L2BEAT4X", // Three bars of beat, then four sixteenths on the snare on beat 4
  "01J9YC0JHA1FT1MESNARE0N3W0", // Half-time feel, snare on 3
];

/** The first thing after the month: the same beat moved to the ride, with the left foot as the fourth limb. */
export const AFTER_FIRST_MONTH_ID = "01J9YC0DR1DEBEATHHF00T24Z0";

/** The chart the sequence starts on. */
export const FIRST_MONTH_START = FIRST_MONTH[0]!;

/** The warm-up chart, whose card asks the student to keep it. */
const WARM_UP_ID = FIRST_MONTH[2]!;

/** Where a chart sits in the month, one-based, or null when it is not in it. */
export function firstMonthStep(chartId: string): { step: number; total: number } | null {
  const i = FIRST_MONTH.indexOf(chartId);
  return i < 0 ? null : { step: i + 1, total: FIRST_MONTH.length };
}

/** "Your first month, 4 of 12", or null off the sequence. */
export function firstMonthLine(chartId: string): string | null {
  const s = firstMonthStep(chartId);
  return s ? `${FIRST_MONTH_NAME}, ${s.step} of ${s.total}` : null;
}

export interface NextCard {
  /** "Next in your first month", or "After your first month" on the last chart; the head already says which chart of twelve this is. */
  heading: string;
  /** The condition to move on, and what to move on to. */
  body: string;
  button: { label: string; href: string };
}

/**
 * The card at the end of a chart in the month: the coach's signal that the
 * student is ready for the next one, stated and never checked. About a
 * minute of the chart at the written tempo with nothing stopping, which in
 * passes is four for the two and four bar charts and two for the six and
 * eight bar ones, since each pass already has the whole page in it. The
 * card names the next chart; the button does not, because a chart title does
 * not fit a button on a phone. Null off the sequence, and null when the
 * next chart is not in the library handed in (a test with a short list).
 */
export function firstMonthCard(chart: Chart, charts: readonly Chart[]): NextCard | null {
  const s = firstMonthStep(chart.id);
  if (!s) return null;
  const bpm = chart.tempo?.bpm ?? 80;
  if (s.step === s.total) {
    const after = charts.find((c) => c.id === AFTER_FIRST_MONTH_ID);
    if (!after) return null;
    return {
      heading: "After your first month",
      body: `When this is steady at ${bpm} you have a beat, a fill and a crash, which is what a first song asks for. Next is the ride cymbal beat with the hi-hat foot on 2 and 4, your fourth limb.`,
      button: { label: "Open the ride beat", href: chartHref(after.id) },
    };
  }
  const nextId = FIRST_MONTH[s.step]!;
  const next = charts.find((c) => c.id === nextId);
  if (!next) return null;
  const through = chart.bars.length >= 6 ? "twice through" : "four times through";
  const keep = chart.id === WARM_UP_ID ? " and keep it as your warm-up" : "";
  return {
    heading: "Next in your first month",
    body: `When you can play this ${through} at ${bpm} without stopping${keep}, go on to ${next.title}.`,
    button: { label: "Next chart", href: chartHref(next.id) },
  };
}
