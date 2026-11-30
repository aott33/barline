import type { Chart, Note } from "@barline/chart-schema";
import { Frac, F } from "./rational";
import { barContexts, barLength, placeVoice, beatGroups } from "./rhythm";

/**
 * Expand repeat signs and endings into the sequence of bar indices played.
 * A `repeatEnd` with no open `repeatStart` repeats from the bar after the
 * previous passage, or from the first bar (rule 6 allows an implicit start
 * there). Nested repeats are not supported.
 */
export function expandRepeats(chart: Chart): number[] {
  const bars = chart.bars;
  const out: number[] = [];
  let i = 0, start = 0, pass = 1, inRepeat = false, resume = 0;
  let guard = 0;
  while (i < bars.length && guard++ < 10000) {
    const b = bars[i]!;
    // Past the last ending, or past the repeatEnd on the final pass: the passage is done.
    if (inRepeat && pass > 1 && i > start && !b.ending && (bars[i - 1]?.ending || bars[i - 1]?.repeatEnd)) { inRepeat = false; pass = 1; resume = i; }
    if (b.repeatStart && !inRepeat) { start = i; inRepeat = true; pass = 1; }
    if (b.repeatEnd && !inRepeat) { start = resume; inRepeat = true; pass = 1; }
    if (b.ending && b.ending !== pass) { i++; continue; }
    out.push(i);
    if (b.repeatEnd && pass < b.repeatEnd) { pass++; i = start; continue; }
    i++;
  }
  return out;
}

export interface TimelineEvent { seq: number; bar: number; pos: Frac; time: number; notes: Note[] }
export interface TimelineBar { seq: number; bar: number; start: number; length: number; beats: number[] }
export interface Timeline { events: TimelineEvent[]; bars: TimelineBar[]; total: number }

/** Absolute times in seconds for every struck note and every beat, following repeats. */
export function buildTimeline(chart: Chart): Timeline {
  const ctx = barContexts(chart);
  const order = expandRepeats(chart);
  const events: TimelineEvent[] = [];
  const bars: TimelineBar[] = [];
  let t = 0;
  order.forEach((bi, seq) => {
    const { ts, bpm } = ctx[bi]!;
    const secPerWhole = (60 / bpm) * 4;
    const len = barLength(ts);
    // A beat is a beat group, not a written unit: the dotted quarter in 6/8 and 12/8, the
    // long and short groups of 7/8. The click and the spoken beats follow this list, on the
    // drum-coach's ruling, and the counts mode keeps every syllable from countLabels.
    const beats: number[] = beatGroups(ts).map((g) => t + g.start.toNumber() * secPerWhole);
    chart.bars[bi]!.voices.forEach((v) => placeVoice(v).forEach((p) => {
      if (p.rest || !p.notes.length) return;
      events.push({ seq, bar: bi, pos: p.pos, time: t + p.pos.toNumber() * secPerWhole, notes: p.notes });
    }));
    const length = len.toNumber() * secPerWhole;
    bars.push({ seq, bar: bi, start: t, length, beats });
    t += length;
  });
  events.sort((a, b) => a.time - b.time);
  return { events, bars, total: t };
}
