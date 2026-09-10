import type { Articulation, Bar, Chart, Event, Note } from "@barline/chart-schema";
import { isTuplet } from "@barline/chart-schema";
import { SP, bounds, drumDef, engrave, line, notehead, percussionClef, type Shape, type Shapes } from "barline-engrave";

/** Every event in the chart, tuplets flattened, with the bar it belongs to. */
export function eachEvent(chart: Chart, fn: (e: Event, bar: Bar) => void): void {
  for (const bar of chart.bars) for (const v of bar.voices) for (const item of v.events) {
    for (const e of isTuplet(item) ? item.events : [item]) fn(e, bar);
  }
}

/** Every note in the chart, tuplets included. */
export function eachNote(chart: Chart, fn: (n: Note) => void): void {
  eachEvent(chart, (e) => { for (const n of e.notes ?? []) fn(n); });
}

/**
 * Drum ids struck anywhere in the chart, in first-seen order: the same list as
 * `engrave(chart).drums`, for callers that do not engrave the chart.
 */
export function usedDrums(chart: Chart): string[] {
  const out: string[] = [];
  eachNote(chart, (n) => { if (!out.includes(n.drum)) out.push(n.drum); });
  return out;
}

const ART_ORDER: Articulation[] = ["accent", "marcato", "ghost", "flam", "drag", "ruff", "rimshot", "crossStick", "rim", "open", "halfOpen", "closed", "bell", "edge", "choke", "dead"];

export const ART_LABEL: Record<Articulation, string> = {
  accent: "Accent", marcato: "Marcato", ghost: "Ghost note", flam: "Flam", drag: "Drag", ruff: "Ruff",
  rimshot: "Rimshot", crossStick: "Cross stick", rim: "Rim", open: "Open", halfOpen: "Half open", closed: "Closed",
  bell: "Bell", edge: "Edge", choke: "Choke", dead: "Dead stroke",
};

const DYNAMIC_WORD: Record<string, string> = {
  ppp: "As soft as possible", pp: "Very soft", p: "Soft", mp: "Fairly soft",
  mf: "Fairly loud", f: "Loud", ff: "Very loud", fff: "As loud as possible",
};

/** Articulations present in the chart with the drum they were first seen on, in notation order. */
export function usedArticulations(chart: Chart): { art: Articulation; drum: string }[] {
  const seen = new Map<Articulation, string>();
  eachNote(chart, (n) => { for (const a of n.art ?? []) if (!seen.has(a)) seen.set(a, n.drum); });
  return ART_ORDER.filter((a) => seen.has(a)).map((art) => ({ art, drum: seen.get(art)! }));
}

/** One entry of the marks legend: a name, a muted second line, and a one-beat bar that shows the mark. */
export interface MarkItem { label: string; muted: string; bar: Bar }

const oneNote = (drum: string, extra: Partial<Event> = {}, art?: Articulation[]): Bar => ({
  voices: [{ stem: "up", events: [{ dur: "1/4", notes: [{ drum, ...(art ? { art } : {}) }], ...extra }] }],
});

/**
 * Every mark the chart uses, in reading order: articulations first, then rolls,
 * sticking and dynamics. Each comes with a tiny bar the legend engraves.
 */
export function usedMarks(chart: Chart): MarkItem[] {
  const items: MarkItem[] = usedArticulations(chart).map(({ art, drum }) => ({
    label: ART_LABEL[art], muted: drumDef(chart, drum).label, bar: oneNote(drum, {}, [art]),
  }));

  let roll: { n: 1 | 2 | 3; drum: string } | null = null;
  let stickingDrum: string | null = null;
  const dynamics: string[] = [];
  eachEvent(chart, (e, bar) => {
    if (bar.dynamic && !dynamics.includes(bar.dynamic)) dynamics.push(bar.dynamic);
    const first = e.notes?.[0];
    if (e.tremolo && first && !roll) roll = { n: e.tremolo, drum: first.drum };
    for (const n of e.notes ?? []) if (n.sticking && !stickingDrum) stickingDrum = n.drum;
  });

  if (roll) {
    const r: { n: 1 | 2 | 3; drum: string } = roll;
    items.push({ label: r.n >= 3 ? "Buzz roll" : "Roll", muted: drumDef(chart, r.drum).label, bar: oneNote(r.drum, { tremolo: r.n }) });
  }
  if (stickingDrum) {
    const d: string = stickingDrum;
    items.push({
      label: "Sticking", muted: "R right, L left",
      bar: { voices: [{ stem: "up", events: [{ dur: "1/8", notes: [{ drum: d, sticking: "R" }] }, { dur: "1/8", notes: [{ drum: d, sticking: "L" }] }] }] },
    });
  }
  const drums = usedDrums(chart);
  const snare = drums.includes("snare") ? "snare" : drums[0] ?? "snare";
  for (const dyn of dynamics) {
    items.push({ label: "Dynamic", muted: `${DYNAMIC_WORD[dyn] ?? dyn} (${dyn})`, bar: { ...oneNote(snare), dynamic: dyn as Bar["dynamic"] } });
  }
  return items;
}

export interface LegendLabel { x: number; y: number; lines: string[]; muted?: string }
export interface Legend { shapes: Shape[]; width: number; height: number; /** translate applied to shapes */ dx: number; labels: LegendLabel[] }

const COL = 72;
const LABEL_CHARS = 10;

/** Split a label into at most two lines that fit a column. */
function wrapLabel(s: string, max = LABEL_CHARS): string[] {
  if (s.length <= max) return [s];
  const words = s.split(" ");
  if (words.length === 1) return [s];
  let first = words[0]!;
  let i = 1;
  while (i < words.length && (first + " " + words[i]!).length <= max) first += " " + words[i++]!;
  return [first, words.slice(i).join(" ")];
}

function ledgers(S: Shapes, x: number, y: number, pos: number) {
  if (pos <= -1) for (let l = -1; l >= pos; l--) line(S, x - 8, y + (l - pos) * SP, x + 8, y + (l - pos) * SP, 1);
  if (pos >= 5) for (let l = 5; l <= pos; l++) line(S, x - 8, y - (pos - l) * SP, x + 8, y - (pos - l) * SP, 1);
}

/** The drums this chart uses, each at its staff position with its name beneath, low drums first. */
export function drumKeyRow(chart: Chart): Legend {
  const drums = usedDrums(chart)
    .map((id) => ({ id, def: drumDef(chart, id) }))
    .sort((p, q) => q.def.staffPosition - p.def.staffPosition);
  const top = 28;
  const x0 = 12 + 24 + 6;
  const width = x0 + drums.length * COL + 8;
  const S: Shapes = [];
  for (let i = 0; i < 5; i++) line(S, 8, top + i * SP, width - 8, top + i * SP, 1, undefined, "staff");
  percussionClef(S, 14, top);
  const labelY = top + 4 * SP + 30;
  const labels: LegendLabel[] = drums.map((d, i) => {
    const x = x0 + i * COL + COL / 2;
    const y = top + d.def.staffPosition * SP;
    ledgers(S, x, y, d.def.staffPosition);
    notehead(S, d.def.notehead, x, y);
    return { x, y: labelY, lines: wrapLabel(d.def.label) };
  });
  return { shapes: S, width, height: labelY + 22, dx: 0, labels };
}

/** A structural sign the chart uses, shown as one short bar with a plain-language label. */
export interface SignItem { label: string; muted: string; bar: Bar }

const quarterRest = (): Bar => ({ voices: [{ stem: "up", events: [{ dur: "1/4", rest: true }] }] });
const snareHit = (): Bar => ({ voices: [{ stem: "up", events: [{ dur: "1/4", notes: [{ drum: "snare" }] }] }] });

/** Structural signs present in the chart: the repeat-bar sign, repeat sections with their count, endings. */
export function usedSigns(chart: Chart): SignItem[] {
  const out: SignItem[] = [];
  if (chart.bars.some((b) => b.simile)) out.push({ label: "Repeat bar", muted: "play the bar before it again", bar: { ...quarterRest(), simile: true } });
  if (chart.bars.some((b) => b.ending)) out.push({ label: "Endings", muted: "play 1. the first time, 2. instead of it the second", bar: { ...snareHit(), ending: 1 } });
  const times = Math.max(0, ...chart.bars.map((b) => b.repeatEnd ?? 0));
  if (times >= 2) out.push({ label: "Repeat sign", muted: `go back to the opening sign, ${times} times in total`, bar: { ...snareHit(), repeatStart: true, repeatEnd: times } });
  return out;
}

/**
 * Engrave a row of short bars with the real engraver: a throwaway chart of
 * one-beat bars, one item per bar, with the clef, time signature and lead-in
 * bar cropped away so only the item remains. `keep` picks which shape kinds
 * survive the crop (notes only for marks; barlines and header text too for signs).
 */
function excerpt(chart: Chart, items: { label: string; muted: string; bar: Bar }[], barWidth: number, labelChars: number, keep: (s: Shape) => boolean, withLabels = true): Legend | null {
  if (!items.length) return null;
  const mini: Chart = {
    schemaVersion: "1.0", id: "legend", title: "legend",
    timeSignature: { num: 1, den: 4 }, tempo: { bpm: 100 }, kit: chart.kit,
    bars: [quarterRest(), ...items.map((it) => it.bar)],
  };
  // Every bar has to land on one system, or the crop keeps the next line's clef and time signature: with one
  // item the two bars fit tightly, so the canvas widens until they do rather than being guessed at once.
  const base = 52 + barWidth * (items.length + 1);
  let e = engrave(mini, { width: base, counts: false, labels: false, barNumbers: false });
  for (const factor of [1.5, 2, 3]) {
    if (e.boxes.every((b) => b.y === e.boxes[0]!.y)) break;
    e = engrave(mini, { width: Math.round(base * factor), counts: false, labels: false, barNumbers: false });
  }
  const first = e.boxes[1], last = e.boxes[e.boxes.length - 1];
  if (!first || !last || !e.boxes.every((b) => b.y === first.y)) return null;
  const x0 = first.x;
  const shapes = e.shapes.filter((s) => keep(s) && bounds([s]).minX >= x0 - 1);
  const S: Shapes = [];
  const xEnd = last.x + last.w;
  for (let i = 0; i < 5; i++) line(S, x0 - 6, first.staffTop + i * SP, xEnd, first.staffTop + i * SP, 1, undefined, "staff");
  const dx = 8 - x0 + 6;
  const labelY = first.y + first.h + 18;
  // A list draws the picture alone and says the words beside it in HTML, so the label band is left off.
  if (!withLabels) return { shapes: [...S, ...shapes], width: xEnd + dx + 8, height: first.y + first.h + 6, dx, labels: [] };
  const labels: LegendLabel[] = e.boxes.slice(1).map((b, i) => ({
    x: b.x + b.w / 2 + dx, y: labelY, lines: wrapLabel(items[i]!.label, labelChars), muted: items[i]!.muted,
  }));
  const extraLines = Math.max(0, ...labels.map((l) => l.lines.length - 1));
  return { shapes: [...S, ...shapes], width: xEnd + dx + 8, height: labelY + 22 + extraLines * 14, dx, labels };
}

/** Marks present in the chart (accents, ghost notes, flams, ...), one per short bar, notes only. */
export function marksExcerpt(chart: Chart): Legend | null {
  return excerpt(chart, usedMarks(chart), 120, LABEL_CHARS, (s) => s.k === undefined);
}

/** Structural signs present in the chart, keeping barlines and header text so repeat dots and counts show. */
export function signsExcerpt(chart: Chart): Legend | null {
  return excerpt(chart, usedSigns(chart), 170, 22, (s) => s.k === undefined || s.k === "barline" || s.k === "header");
}

/** One row of the Key: the mark or sign drawn on its own, with the words that go beside it. */
export interface LegendRow { label: string; muted: string; legend: Legend }

/** Each item drawn on its own line, for a list that can say what the mark means beside the picture. */
function rows(chart: Chart, items: { label: string; muted: string; bar: Bar }[], barWidth: number, keep: (s: Shape) => boolean): LegendRow[] {
  return items.flatMap((it) => {
    const legend = excerpt(chart, [it], barWidth, LABEL_CHARS, keep, false);
    return legend ? [{ label: it.label, muted: it.muted, legend }] : [];
  });
}

/** The marks in this chart, one per row. Narrower bars than the old scrolling row: a mark is one note, and the words beside it need the width. */
export const markRows = (chart: Chart): LegendRow[] => rows(chart, usedMarks(chart), 64, (s) => s.k === undefined);

/** The structural signs in this chart, one per row. Wider, since a repeat sign is a bar with dots at both ends. */
export const signRows = (chart: Chart): LegendRow[] =>
  rows(chart, usedSigns(chart), 120, (s) => s.k === undefined || s.k === "barline" || s.k === "header");
