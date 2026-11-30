import type { Articulation, Bar, Chart, Duration, Event, Note, TimeSignature, Tuplet } from "@barline/chart-schema";
import { isTuplet } from "@barline/chart-schema";
import { F, Frac, SP, barContexts, barLength, beamLevel, bounds, dot, drumDef, engrave, halfRest, line, notehead, percussionClef, countUnit, isCompound, placeVoice, restGlyph, wholeRest, type Shape, type Shapes } from "barline-engrave";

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

/**
 * One entry of the marks legend: a name, a muted second line, and a short bar
 * that shows the mark. The bar is one beat of 4/4 unless `ts` says otherwise:
 * a tie is an eighth held into a quarter in 3/8, a dotted quarter and its
 * eighth fill 2/4. `width` widens the excerpt bar for a figure of several
 * notes, a sextuplet most of all.
 */
export interface MarkItem { label: string; muted: string; bar: Bar; ts?: TimeSignature; width?: number }

/** The meter whose one bar is exactly `len`, with a denominator of at least four so 1/2 reads 2/4 and 1/1 reads 4/4. */
function meterOf(len: Frac): TimeSignature {
  const den = Math.max(len.d, 4);
  return { num: len.n * (den / len.d), den: den as TimeSignature["den"] };
}

const asDuration = (f: Frac): Duration => `${f.n}/${f.d}` as Duration;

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
  items.push(...lengthMarks(chart));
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

/**
 * The marks on a note's length rather than its head, on the coach's ruling
 * (M3-133): a dot, a tie and a tuplet, each a row only when the chart has it,
 * after the head marks and the roll and before who plays it and how loud.
 * Note values themselves stay out of the Key, since length is read by
 * counting and the count row is the tool; these three are signs a beginner
 * reads as a smudge, a slur and a stray number.
 */
function lengthMarks(chart: Chart): MarkItem[] {
  const items: MarkItem[] = [];
  let dotted: { dur: Frac; dots: number; drum: string } | null = null;
  let tied: string | null = null;
  eachEvent(chart, (e) => {
    const first = e.notes?.[0];
    if (!first) return;
    if (e.dots && !dotted) dotted = { dur: Frac.parse(e.dur), dots: e.dots, drum: first.drum };
    if (e.tie && !tied) tied = first.drum;
  });
  if (dotted) {
    // The dotted note and the short note that fills out its bar, on the drum first seen: the pair the student sees.
    // The bar is twice the plain value, so the filler is what the dots leave (an eighth after a dotted quarter, a
    // sixteenth after a double dotted one).
    const d: { dur: Frac; dots: number; drum: string } = dotted;
    const real = d.dur.mul(2).sub(d.dur.div(2 ** d.dots));
    const filler = d.dur.mul(2).sub(real);
    items.push({
      label: "Dot", muted: drumDef(chart, d.drum).label, ts: meterOf(d.dur.mul(2)), width: 96,
      bar: { voices: [{ stem: "up", events: [{ dur: asDuration(d.dur), dots: d.dots, notes: [{ drum: d.drum }] }, { dur: asDuration(filler), notes: [{ drum: d.drum }] }] }] },
    });
  }
  if (tied) {
    // An eighth held into a quarter, the figure the app itself writes for a cymbal on the and held through the beat.
    const drum: string = tied;
    items.push({
      label: "Tie", muted: drumDef(chart, drum).label, ts: { num: 3, den: 8 }, width: 96,
      bar: { voices: [{ stem: "up", events: [{ dur: "1/8", notes: [{ drum }], tie: true }, { dur: "1/4", notes: [{ drum }] }] }] },
    });
  }
  // One row per tuplet shape, drawn as the chart's own first one of that shape that has no rest in it, so a shuffle
  // shows the quarter and eighth under the 3 the student is looking at. A tuplet with a rest is drawn as even notes;
  // the rest has its own row.
  const shapes = new Map<string, { tuplet: Tuplet["tuplet"]; events: Event[] | null; drum: string }>();
  for (const bar of chart.bars) for (const v of bar.voices) for (const item of v.events) {
    if (!isTuplet(item)) continue;
    const key = `${item.tuplet.actual}:${item.tuplet.normal}:${item.tuplet.base}`;
    const clean = item.events.every((e) => !e.rest);
    const drum = item.events.find((e) => e.notes?.length)?.notes?.[0]?.drum ?? "snare";
    const had = shapes.get(key);
    if (!had) shapes.set(key, { tuplet: item.tuplet, events: clean ? item.events : null, drum });
    else if (!had.events && clean) had.events = item.events;
  }
  for (const { tuplet, events, drum } of shapes.values()) {
    const { actual, normal, base } = tuplet;
    const label = actual === 3 && base === "1/4" ? "Quarter-note triplet" : actual === 3 ? "Triplet" : actual === 6 ? "Sextuplet" : "Tuplet";
    // The glossary's triplet is three in a beat; a quarter-note triplet spans two, so its row says so itself.
    const muted = label === "Tuplet" ? `${actual} in the space of ${normal}`
      : label === "Quarter-note triplet" ? `${drumDef(chart, drum).label}, three notes over two beats` : drumDef(chart, drum).label;
    const even: Event[] = Array.from({ length: actual }, () => ({ dur: base, notes: [{ drum }] }));
    items.push({
      label, muted, ts: meterOf(Frac.parse(base).mul(normal)), width: actual >= 6 ? 120 : 96,
      bar: { voices: [{ stem: "up", events: [{ tuplet, events: events ?? even }] }] },
    });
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

/** A bar of nothing in `ts`, as the lead-in of an excerpt: one rest of the bar's length, dotted where the meter needs it. */
function wholeBarRest(ts: TimeSignature): Bar {
  const len = barLength(ts);
  const dotted = len.mul(2).div(3);
  const dur = [F(1, 1), F(1, 2), F(1, 4), F(1, 8), F(1, 16)].find((d) => d.eq(len) || d.eq(dotted));
  const dots = dur && dur.eq(dotted) ? { dots: 1 } : {};
  return { voices: [{ stem: "up", events: [{ dur: asDuration(dur ?? len), ...dots, rest: true }] }] };
}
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
function excerpt(chart: Chart, items: { label: string; muted: string; bar: Bar; ts?: TimeSignature }[], barWidth: number, labelChars: number, keep: (s: Shape) => boolean, withLabels = true): Legend | null {
  if (!items.length) return null;
  // One beat of 4/4 unless an item says otherwise. Each item's bar carries its own meter, so a row of several items
  // with different meters still draws every note; the meter glyph is a header shape and the marks crop drops it.
  const ts = items[0]!.ts ?? { num: 1, den: 4 };
  const mini: Chart = {
    schemaVersion: "1.0", id: "legend", title: "legend",
    timeSignature: ts, tempo: { bpm: 100 }, kit: chart.kit,
    bars: [wholeBarRest(ts), ...items.map((it) => (it.ts ? { ...it.bar, timeSignature: it.ts } : it.bar))],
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
function rows(chart: Chart, items: { label: string; muted: string; bar: Bar; ts?: TimeSignature; width?: number }[], barWidth: number, keep: (s: Shape) => boolean): LegendRow[] {
  return items.flatMap((it) => {
    const legend = excerpt(chart, [it], it.width ?? barWidth, LABEL_CHARS, keep, false);
    return legend ? [{ label: it.label, muted: it.muted, legend }] : [];
  });
}

/** The marks in this chart, one per row. Narrower bars than the old scrolling row: a mark is one note, and the words beside it need the width. */
export const markRows = (chart: Chart): LegendRow[] => rows(chart, usedMarks(chart), 64, (s) => s.k === undefined);

/** The structural signs in this chart, one per row. Wider, since a repeat sign is a bar with dots at both ends. */
export const signRows = (chart: Chart): LegendRow[] =>
  rows(chart, usedSigns(chart), 120, (s) => s.k === undefined || s.k === "barline" || s.k === "header");

/**
 * One rest value the chart draws, classified the way the engraver draws it
 * rather than by its written duration: a voice that is one rest of its bar's
 * length prints a whole rest whatever the value says, and so does a written
 * 1/1, so both are the whole rest here and carry no dot.
 */
export interface RestItem { label: string; muted: string; written: Frac; dots: number; whole: boolean }

const REST_NAME: [Frac, string][] = [[F(1, 2), "Half"], [F(1, 4), "Quarter"], [F(1, 8), "Eighth"], [F(1, 16), "Sixteenth"], [F(1, 32), "Thirty-second"], [F(1, 64), "Sixty-fourth"]];

/** The teacher's name for a rest: "Quarter rest", "Dotted eighth rest", "Whole rest". */
function restLabel(written: Frac, dots: number, whole: boolean): string {
  if (whole) return "Whole rest";
  const name = REST_NAME.find(([w]) => w.eq(written))?.[1] ?? "";
  const word = dots >= 2 ? `Double dotted ${name.toLowerCase()}` : dots === 1 ? `Dotted ${name.toLowerCase()}` : name;
  return `${word} rest`.trim();
}

/**
 * How long to wait, in the chart's own counting, on the coach's words: beats
 * where the count row counts quarters, counts where it counts eighths (6/8,
 * 12/8, 7/8), since a quarter rest there is two of the numbers the student is
 * saying. The unit is the count row's own (`countUnit`), so the sheet and the
 * numbers over the staff come from one rule. Keyed by the rest's real length
 * in that unit, tuplets included, so an eighth rest inside a triplet says a
 * third of a beat. A length with no words leaves the name to stand alone.
 */
const WAIT_IN_BEATS: Record<string, string> = {
  "1/1": "Wait one beat", "2/1": "Wait two beats", "3/1": "Wait three beats", "1/2": "Wait half a beat",
  "1/4": "Wait a quarter of a beat", "3/2": "Wait a beat and a half", "3/4": "Wait three sixteenths",
  "1/3": "Wait a third of a beat", "1/6": "Wait a sixth of a beat",
};
const WAIT_IN_COUNTS: Record<string, string> = {
  "1/1": "Wait one count", "2/1": "Wait two counts", "3/1": "Wait three counts", "4/1": "Wait four counts",
  "6/1": "Wait six counts", "1/2": "Wait half a count", "3/2": "Wait a count and a half",
};

function restWait(len: Frac, whole: boolean, ts: TimeSignature): string {
  if (whole) return "Wait the whole bar";
  const unit = countUnit(ts);
  const units = len.div(unit);
  const key = `${units.n}/${units.d}`;
  if (unit.eq(F(1, 4))) return WAIT_IN_BEATS[key] ?? "";
  // In 6/8 and 12/8 three counts are the beat, and the dotted quarter rest is the one place both words are needed.
  if (key === "3/1" && isCompound(ts)) return "Wait one beat, three counts";
  return WAIT_IN_COUNTS[key] ?? "";
}

/** The rest values the chart draws, longest first with the dotted value before its plain one, the whole rest always leading. */
export function usedRests(chart: Chart): RestItem[] {
  const seen = new Map<string, RestItem & { real: Frac; inTuplet: boolean }>();
  // The meter each bar is in, carried forward from the last change the way the engraver carries it.
  const ctx = barContexts(chart);
  chart.bars.forEach((bar, i) => {
    const ts = ctx[i]!.ts;
    const len = barLength(ts);
    for (const v of bar.voices) {
      const placed = placeVoice(v);
      for (const p of placed) {
        if (!p.rest) continue;
        const whole = (placed.length === 1 && p.len.eq(len)) || p.written.gte(F(1, 1));
        const key = whole ? "whole" : `${p.written.n}/${p.written.d}:${p.dots}`;
        const inTuplet = !whole && !!p.tuplet;
        const had = seen.get(key);
        // One row per written value. A plain occurrence outranks one inside a tuplet for the length words, so a
        // chart with both says the plain length.
        if (had && (inTuplet || !had.inTuplet)) continue;
        const dots = whole ? 0 : p.dots;
        seen.set(key, {
          label: restLabel(p.written, dots, whole), muted: restWait(p.len, whole, ts),
          written: p.written, dots, whole, real: whole ? F(8, 1) : p.len, inTuplet,
        });
      }
    }
  });
  return [...seen.values()].sort((a, b) => b.real.cmp(a.real)).map(({ real: _real, inTuplet: _t, ...it }) => it);
}

/**
 * The rest at the single-voice height the engraver uses, its dictionary form:
 * the whole rest hanging from the second line, the half rest sitting on the
 * middle line, the others centred on it, a dot in the space above. Drawn
 * directly rather than through `excerpt`, because a lone rest that fills its
 * excerpt bar prints as a whole rest whatever it is called. The heights mirror
 * `engrave.ts` and a test holds them to it.
 */
export function restShapes(S: Shapes, it: { written: Frac; dots: number; whole: boolean }, x: number, top: number): void {
  const mid = top + 2 * SP;
  if (it.whole) { wholeRest(S, x, top + SP); return; }
  if (it.written.gte(F(1, 2))) halfRest(S, x, mid);
  else restGlyph(S, beamLevel(it.written), x, mid);
  if (it.dots) dot(S, x + 9, mid - SP / 2, 1.8);
}

/** The same width as a marks row, so the two staffs scale alike inside the 132px art column. */
const REST_W = 176;

/** The rests in this chart, one per row: the picture on a bare staff, no clef, the words beside it in HTML. */
export function restRows(chart: Chart): LegendRow[] {
  return usedRests(chart).map((it) => {
    const top = 10;
    const S: Shapes = [];
    for (let i = 0; i < 5; i++) line(S, 6, top + i * SP, REST_W - 6, top + i * SP, 1, undefined, "staff");
    restShapes(S, it, REST_W / 2, top);
    return { label: it.label, muted: it.muted, legend: { shapes: S, width: REST_W, height: top + 4 * SP + 10, dx: 0, labels: [] } };
  });
}

export const ONE_VOICE_RESTS = "Keep counting through a rest.";
export const TWO_VOICE_RESTS = "Rests low on the staff belong to the feet, the notes with stems down. Rests high up belong to the hands. The other line keeps playing, so keep counting.";

/**
 * The line under the rests heading, on the coach's ruling: one sentence when
 * the chart is one voice, and the two heights explained when any bar writes
 * the hands and the feet on their own stems with a rest in either. Null when
 * the chart has no rest.
 */
export function restsNote(chart: Chart): string | null {
  let any = false, two = false;
  for (const bar of chart.bars) for (const v of bar.voices) {
    if (!placeVoice(v).some((p) => p.rest)) continue;
    any = true;
    if (bar.voices.length > 1) two = true;
  }
  return !any ? null : two ? TWO_VOICE_RESTS : ONE_VOICE_RESTS;
}
