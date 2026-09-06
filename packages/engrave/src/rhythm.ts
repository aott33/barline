import type { Bar, Chart, Duration, Event, Note, Notehead, Tempo, TimeSignature, Voice } from "@barline/chart-schema";
import { isTuplet } from "@barline/chart-schema";
import { Frac, F } from "./rational";

// ---- Standard drum key ---------------------------------------------------
// staffPosition: staff spaces from the top line; integers on lines, .5 in
// spaces, negatives above the staff.
export interface DrumDef { label: string; short: string; staffPosition: number; notehead: Notehead; midi: number }

export const KEY: Record<string, DrumDef> = {
  china:      { label: "China",         short: "CH", staffPosition: -1.5, notehead: "x",        midi: 52 },
  crash:      { label: "Crash",         short: "CR", staffPosition: -1,   notehead: "x",        midi: 49 },
  crash2:     { label: "Crash 2",       short: "C2", staffPosition: -1,   notehead: "x",        midi: 57 },
  splash:     { label: "Splash",        short: "SP", staffPosition: -1,   notehead: "x",        midi: 55 },
  cowbell:    { label: "Cowbell",       short: "CB", staffPosition: -1,   notehead: "triangle", midi: 56 },
  tambourine: { label: "Tambourine",    short: "TB", staffPosition: -1,   notehead: "diamond",  midi: 54 },
  hihat:      { label: "Hi-hat",        short: "HH", staffPosition: -0.5, notehead: "x",        midi: 42 },
  ride:       { label: "Ride",          short: "RD", staffPosition: 0,    notehead: "x",        midi: 51 },
  tom1:       { label: "High tom",      short: "T1", staffPosition: 0.5,  notehead: "normal",   midi: 48 },
  tom2:       { label: "Mid tom",       short: "T2", staffPosition: 1,    notehead: "normal",   midi: 47 },
  snare:      { label: "Snare",         short: "SD", staffPosition: 1.5,  notehead: "normal",   midi: 38 },
  clap:       { label: "Clap",          short: "CL", staffPosition: 1.5,  notehead: "slash",    midi: 39 },
  tom3:       { label: "Low tom",       short: "T3", staffPosition: 2,    notehead: "normal",   midi: 45 },
  floor:      { label: "Floor tom",     short: "FT", staffPosition: 2.5,  notehead: "normal",   midi: 43 },
  floor2:     { label: "Floor tom 2",   short: "F2", staffPosition: 3,    notehead: "normal",   midi: 41 },
  kick:       { label: "Kick",          short: "BD", staffPosition: 3.5,  notehead: "normal",   midi: 36 },
  kick2:      { label: "Kick 2",        short: "B2", staffPosition: 3.5,  notehead: "normal",   midi: 35 },
  hhfoot:     { label: "Hi-hat foot",   short: "HF", staffPosition: 4.5,  notehead: "x",        midi: 44 },
  aux1:       { label: "Aux 1",         short: "A1", staffPosition: -1,   notehead: "triangle", midi: 75 },
  aux2:       { label: "Aux 2",         short: "A2", staffPosition: 4,    notehead: "triangle", midi: 76 },
};

export function drumDef(chart: Chart, id: string): DrumDef {
  const base = KEY[id];
  const o = chart.kit?.[id];
  if (!base && !o) throw new Error(`unknown drum ${id}`);
  return {
    label: o?.label ?? base?.label ?? id,
    short: base?.short ?? id.slice(0, 2).toUpperCase(),
    staffPosition: o?.staffPosition ?? base?.staffPosition ?? 1.5,
    notehead: o?.notehead ?? base?.notehead ?? "normal",
    midi: o?.midiNote ?? base?.midi ?? 38,
  };
}

// ---- Time signatures -----------------------------------------------------
export const DEFAULT_TS: TimeSignature = { num: 4, den: 4 };

export const barLength = (ts: TimeSignature): Frac => F(ts.num, ts.den);

export const isCompound = (ts: TimeSignature) => ts.den >= 8 && ts.num % 3 === 0 && ts.num > 3;

/** Beat groups in whole-note fractions: [start, end) per beaming group. */
export function beatGroups(ts: TimeSignature): { start: Frac; end: Frac }[] {
  const unit = F(1, ts.den);
  let sizes: number[];
  if (ts.beaming && ts.beaming.length) sizes = ts.beaming;
  else if (isCompound(ts)) sizes = Array(ts.num / 3).fill(3);
  else sizes = Array(ts.num).fill(1);
  const out: { start: Frac; end: Frac }[] = [];
  let pos = Frac.zero;
  for (const s of sizes) {
    const end = pos.add(unit.mul(s));
    out.push({ start: pos, end });
    pos = end;
  }
  return out;
}

// ---- Placed events -------------------------------------------------------
export interface TupletInfo { id: number; actual: number; normal: number; base: Duration; index: number; count: number; bracket: boolean }

export interface Placed {
  pos: Frac;          // start within the bar
  len: Frac;          // real length (tuplet-scaled)
  written: Frac;      // written value without dots
  dots: number;
  rest: boolean;
  notes: Note[];
  tie: boolean;
  tremolo: number;
  stemless: boolean;
  tuplet?: TupletInfo;
}

const dotted = (base: Frac, dots: number): Frac => {
  let total = base, add = base;
  for (let i = 0; i < dots; i++) { add = add.div(2); total = total.add(add); }
  return total;
};

export const writtenLen = (e: Event): Frac => dotted(Frac.parse(e.dur), e.dots ?? 0);

/** Flatten a voice into placed events with exact positions. Tuplet ids are unique within the voice. */
export function placeVoice(voice: Voice): Placed[] {
  const out: Placed[] = [];
  let pos = Frac.zero;
  let tupletSeq = 0;
  const push = (e: Event, scale: Frac, tuplet?: TupletInfo) => {
    const written = Frac.parse(e.dur);
    const len = writtenLen(e).mul(scale);
    out.push({
      pos, len, written, dots: e.dots ?? 0, rest: !!e.rest, notes: e.notes ?? [],
      tie: !!e.tie, tremolo: e.tremolo ?? 0, stemless: !!e.stemless, tuplet,
    });
    pos = pos.add(len);
  };
  for (const item of voice.events) {
    if (isTuplet(item)) {
      const t = item.tuplet;
      const scale = F(t.normal, t.actual);
      const id = ++tupletSeq;
      item.events.forEach((e, i) => push(e, scale, { id, actual: t.actual, normal: t.normal, base: t.base, index: i, count: item.events.length, bracket: t.bracket ?? true }));
    } else push(item, F(1));
  }
  return out;
}

export const voiceLength = (voice: Voice): Frac => {
  const p = placeVoice(voice);
  const last = p[p.length - 1];
  return last ? last.pos.add(last.len) : Frac.zero;
};

/** Beam level from the written value: 1/8 -> 1, 1/16 -> 2, 1/32 -> 3. 0 means no beam. */
export const beamLevel = (written: Frac): number => {
  if (written.gte(F(1, 4))) return 0;
  return Math.round(Math.log2(written.d)) - 2;
};

/**
 * Beaming rules (chart-model.md, "Beaming"):
 * - group by beat (or by the meter's beaming array / compound groups);
 * - in simple quarter meters with an even number of beats (2/4, 4/4), merge
 *   two adjacent beat groups when both hold only plain eighth notes, so
 *   straight eighths beam across the half bar;
 * - odd quarter meters (3/4, 5/4) have no half bar, so they beam per beat;
 * - sixteenths stay per beat because the merge requires eighths only.
 */
export function beamGroups(placed: Placed[], ts: TimeSignature): Placed[][] {
  const beats = beatGroups(ts);
  const groups: Placed[][] = beats.map(() => []);
  for (const p of placed) {
    const i = beats.findIndex((b) => p.pos.gte(b.start) && p.pos.lt(b.end));
    if (i >= 0) groups[i]!.push(p);
  }
  const halfBar = ts.den === 4 && ts.num % 2 === 0;
  if (isCompound(ts) || ts.beaming || !halfBar) return groups;
  const plainEighths = (g: Placed[]) => g.length > 0 && g.every((p) => !p.rest && !p.tuplet && p.dots === 0 && p.written.eq(F(1, 8)));
  const merged: Placed[][] = [];
  for (let i = 0; i < groups.length; i += 2) {
    const a = groups[i]!, b = groups[i + 1];
    if (b && plainEighths(a) && plainEighths(b)) merged.push(a.concat(b));
    else { merged.push(a); if (b) merged.push(b); }
  }
  return merged;
}

// ---- Counts --------------------------------------------------------------
/** One count above the staff: an exact position within the bar and the word to print or speak. */
export interface CountLabel { pos: Frac; label: string }

/**
 * The unit a bar is counted in. When every beat group is exactly a quarter
 * (2/4, 3/4, 4/4, or a beaming array that only yields quarters) the count
 * unit is the quarter. Otherwise (compound meters, 7/8 [2,2,3], 5/8 [3,2])
 * every 1/den is counted, so 7/8 counts "1 2 3 4 5 6 7".
 */
export function countUnit(ts: TimeSignature): Frac {
  const quarter = F(1, 4);
  return beatGroups(ts).every((g) => g.end.sub(g.start).eq(quarter)) ? quarter : F(1, ts.den);
}

/**
 * The counts a teacher writes above a bar, one entry per syllable, as exact
 * positions within the bar. The units from countUnit are numbered 1..N across
 * the bar. Within a quarter unit: a triplet gives [n, "trip", "let"] at
 * thirds; a written sixteenth or shorter (outside a tuplet) gives
 * [n, "e", "+", "a"] at quarters; an eighth-level onset (any event in any
 * voice starting at the unit midpoint, or any written value of an eighth or
 * shorter) gives [n, "+"]; nothing shorter than a quarter gives [n] alone, so
 * a bar of quarter notes counts "1 2 3 4". When one quarter mixes a
 * non-tuplet sixteenth with a triplet-family tuplet (3 or 6) there is no one
 * syllable scheme that fits both, so the beat gets its number and a "+" at
 * the midpoint only when some voice actually plays there; nothing is printed
 * over a point where no voice has an onset. Within an eighth unit a written
 * sixteenth gives [n, "+"] at the midpoint; otherwise [n] alone. The
 * engraver's counts row and the spoken counts both come from here, so they
 * can never disagree.
 */
export function countLabels(bar: Bar, ts: TimeSignature): CountLabel[] {
  const out: CountLabel[] = [];
  const unit = countUnit(ts);
  const units = barLength(ts).div(unit);
  const count = Math.ceil(units.toNumber());
  const placedAll = bar.voices.flatMap((v) => placeVoice(v));
  for (let k = 0; k < count; k++) {
    const start = unit.mul(k), end = start.add(unit);
    const inUnit = placedAll.filter((p) => p.pos.gte(start) && p.pos.lt(end));
    const n = String(k + 1);
    let labels: string[];
    if (unit.gte(F(1, 4))) {
      const mid = start.add(unit.div(2));
      const hasTriplet = inUnit.some((p) => p.tuplet && p.tuplet.actual === 3);
      const hasTripletFamily = inUnit.some((p) => p.tuplet && p.tuplet.actual % 3 === 0);
      const hasSixteenth = inUnit.some((p) => !p.tuplet && p.written.lte(unit.div(4)));
      const hasEighth = inUnit.some((p) => p.pos.eq(mid) || p.written.lte(unit.div(2)));
      const onsetAtMid = inUnit.some((p) => p.pos.eq(mid));
      if (hasSixteenth && hasTripletFamily) labels = onsetAtMid ? [n, "+"] : [n];
      else labels = hasTriplet ? [n, "trip", "let"] : hasSixteenth ? [n, "e", "+", "a"] : hasEighth ? [n, "+"] : [n];
    } else {
      const hasHalf = inUnit.some((p) => !p.tuplet && p.written.lte(unit.div(2)));
      labels = hasHalf ? [n, "+"] : [n];
    }
    labels.forEach((label, i) => out.push({ pos: start.add(unit.mul(F(i, labels.length))), label }));
  }
  return out;
}

/** The written metronome mark: `bpm` counts one `unit` with its `dots`. */
export interface TempoMark { bpm: number; unit: Duration; dots: number }

/** The tempo in effect at the start of the chart, with the defaults filled in (quarter = 100). */
export const tempoMarkOf = (t: Tempo | undefined): TempoMark => ({ bpm: t?.bpm ?? 100, unit: t?.unit ?? "1/4", dots: t?.dots ?? 0 });

/**
 * The mark as quarter notes per minute: bpm times the unit's written length
 * over a quarter. The ratio is an exact rational (dotted quarter 64 is 3/2
 * times 64, so 96); only the final multiply touches a float.
 */
export function quarterBpm(t: TempoMark): number {
  const ratio = dotted(Frac.parse(t.unit), t.dots).div(F(1, 4));
  return (t.bpm * ratio.n) / ratio.d;
}

/** Time signature and tempo in effect for each bar; `bpm` is normalised to quarter notes, `tempo` is the mark as written. */
export function barContexts(chart: Chart): { ts: TimeSignature; bpm: number; tempo: TempoMark; tsChanged: boolean; tempoChanged: boolean }[] {
  let ts = chart.timeSignature ?? DEFAULT_TS;
  let tempo = tempoMarkOf(chart.tempo);
  return chart.bars.map((bar: Bar, i) => {
    const tsChanged = !!bar.timeSignature || i === 0;
    const tempoChanged = !!bar.tempo || i === 0;
    if (bar.timeSignature) ts = bar.timeSignature;
    // A bar's tempo change keeps the unit in force unless it names one.
    if (bar.tempo) tempo = { bpm: bar.tempo.bpm, unit: bar.tempo.unit ?? tempo.unit, dots: bar.tempo.dots ?? (bar.tempo.unit ? 0 : tempo.dots) };
    return { ts, bpm: quarterBpm(tempo), tempo, tsChanged, tempoChanged };
  });
}
