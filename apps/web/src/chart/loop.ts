import type { TimeSignature } from "@barline/chart-schema";
import { DEFAULT_TS, barLength, beatGroups, type Frac } from "barline-engrave";
import type { LoopRange } from "../playback";

/** The bits of a BarBox the overlays need; kept structural so tests can use plain objects. */
export interface HitBox { index: number; x: number; y: number; w: number; h: number }
/** A HitBox that can also place a position within its bar, for beat-level handles and tints. */
export interface BeatBox extends HitBox { xAt(pos: Frac): number }

/** Per-bar time signatures, in the shape `barContexts(chart)` returns; the loop code needs nothing else from the chart. */
export type BarMeter = readonly { ts: TimeSignature }[];

/** A beat-group boundary inside the chart: `beat` counts groups from the bar start, and `beat === beatCount` is the bar end. */
export interface BeatPoint { bar: number; beat: number }

export type LoopEnd = "a" | "b";

const tsOf = (ctx: BarMeter, bar: number) => ctx[bar]?.ts ?? DEFAULT_TS;

/** Number of beat groups in a bar (quarters in 4/4, dotted quarters in 6/8, or the chart's own beaming). */
export const beatCount = (ctx: BarMeter, bar: number) => beatGroups(tsOf(ctx, bar)).length;

/** Position of a beat-group boundary within its bar, in whole notes; `beat >= beatCount` is the bar end. */
export function beatPos(ctx: BarMeter, bar: number, beat: number): Frac {
  const ts = tsOf(ctx, bar);
  const groups = beatGroups(ts);
  if (beat >= groups.length) return barLength(ts);
  return groups[Math.max(0, beat)]!.start;
}

const cmpPoint = (p: BeatPoint, q: BeatPoint) => (p.bar - q.bar) || (p.beat - q.beat);

/** A bar end and the next bar's start name the same instant; this picks the latter when a next bar exists. */
function canon(p: BeatPoint, ctx: BarMeter): BeatPoint {
  return p.beat >= beatCount(ctx, p.bar) && p.bar + 1 < ctx.length ? { bar: p.bar + 1, beat: 0 } : p;
}

/** Where the loop starts. */
export const loopStart = (loop: LoopRange): BeatPoint => ({ bar: loop.a, beat: loop.aBeat ?? 0 });
/** Where the loop ends (exclusive); a whole-bar loop ends at the bar end. */
export const loopEnd = (loop: LoopRange, ctx: BarMeter): BeatPoint => ({ bar: loop.b, beat: loop.bBeat ?? beatCount(ctx, loop.b) });

/**
 * The loop between a start and an exclusive end, in normal form: no `aBeat` at a
 * bar start, no `bBeat` at a bar end. The start must come before the end.
 */
export function loopBetween(start: BeatPoint, end: BeatPoint, ctx: BarMeter): LoopRange {
  const s = canon(start, ctx);
  // An end at a bar start is the previous bar's end.
  const e = end.beat <= 0 && end.bar > 0 ? { bar: end.bar - 1, beat: beatCount(ctx, end.bar - 1) } : end;
  const out: LoopRange = { a: s.bar, b: e.bar };
  if (s.beat > 0) out.aBeat = s.beat;
  if (e.beat < beatCount(ctx, e.bar)) out.bBeat = e.beat;
  return out;
}

/**
 * Normal form of any loop, so old whole-bar loops and new beat loops compare
 * equal: bars are ordered (beats are dropped when they had to swap), `aBeat`
 * must be an integer in [0, beats), `bBeat` in (0, beats], defaults are
 * removed, and a loop of zero or negative length inside one bar falls back to
 * the whole bar.
 */
export function normalizeLoop(loop: LoopRange, ctx: BarMeter): LoopRange {
  if (loop.a > loop.b) return { a: loop.b, b: loop.a };
  const na = beatCount(ctx, loop.a), nb = beatCount(ctx, loop.b);
  const aBeat = Number.isInteger(loop.aBeat) && loop.aBeat! > 0 && loop.aBeat! < na ? loop.aBeat! : 0;
  const bBeat = Number.isInteger(loop.bBeat) && loop.bBeat! > 0 && loop.bBeat! < nb ? loop.bBeat! : nb;
  if (loop.a === loop.b && aBeat >= bBeat) return { a: loop.a, b: loop.b };
  return loopBetween({ bar: loop.a, beat: aBeat }, { bar: loop.b, beat: bBeat }, ctx);
}

export const sameLoop = (x: LoopRange | null, y: LoopRange | null) =>
  x === y || (!!x && !!y && x.a === y.a && x.b === y.b && (x.aBeat ?? 0) === (y.aBeat ?? 0) && x.bBeat === y.bBeat);

export interface TapState { loop: LoopRange | null; selected: number | null }

/**
 * Tap-to-loop: the first tap selects a bar (outlined, loop unchanged); a
 * second tap on another bar loops the range between them; a second tap on the
 * same bar loops that bar alone. Either way the selection clears afterwards.
 * Taps always make whole-bar loops.
 */
export function loopFromTap(state: TapState, bar: number): TapState {
  const { loop, selected } = state;
  if (selected === null) return { loop, selected: bar };
  if (selected === bar) return { loop: { a: bar, b: bar }, selected: null };
  return { loop: { a: Math.min(selected, bar), b: Math.max(selected, bar) }, selected: null };
}

const prevBoundary = (p: BeatPoint, ctx: BarMeter): BeatPoint =>
  p.beat > 0 ? { bar: p.bar, beat: p.beat - 1 } : p.bar > 0 ? { bar: p.bar - 1, beat: beatCount(ctx, p.bar - 1) - 1 } : p;
const nextBoundary = (p: BeatPoint, ctx: BarMeter): BeatPoint => canon({ bar: p.bar, beat: p.beat + 1 }, ctx);

/**
 * Drag one end of the loop to a beat boundary. If it crosses the other end the
 * ends swap, as they always did for bars, and `end` says which one the pointer
 * now holds. The two ends never meet: a handle dragged exactly onto the other
 * end stops one beat short, so the loop always keeps at least one beat.
 */
export function moveLoopEnd(loop: LoopRange, end: LoopEnd, to: BeatPoint, ctx: BarMeter): { loop: LoopRange; end: LoopEnd } {
  const p = canon(to, ctx);
  if (end === "a") {
    const e = canon(loopEnd(loop, ctx), ctx);
    const c = cmpPoint(p, e);
    if (c < 0) return { loop: loopBetween(p, e, ctx), end: "a" };
    if (c === 0) return { loop: loopBetween(prevBoundary(e, ctx), e, ctx), end: "a" };
    return { loop: loopBetween(e, p, ctx), end: "b" };
  }
  const s = canon(loopStart(loop), ctx);
  const c = cmpPoint(p, s);
  if (c > 0) return { loop: loopBetween(s, p, ctx), end: "b" };
  if (c === 0) return { loop: loopBetween(s, nextBoundary(s, ctx), ctx), end: "b" };
  return { loop: loopBetween(p, s, ctx), end: "a" };
}

/** Set one end at a whole bar, keeping the other end (and its beat) when there is one (the `[` and `]` keys). */
export function setLoopEnd(loop: LoopRange | null, end: LoopEnd, bar: number): LoopRange {
  if (!loop) return { a: bar, b: bar };
  if (end === "a") {
    const out: LoopRange = { a: bar, b: Math.max(bar, loop.b) };
    if (loop.b >= bar && loop.bBeat !== undefined) out.bBeat = loop.bBeat;
    return out;
  }
  const out: LoopRange = { a: Math.min(bar, loop.a), b: bar };
  if (loop.a <= bar && loop.aBeat !== undefined) out.aBeat = loop.aBeat;
  return out;
}

// Beats are shown one-based; the end is shown as the last beat still inside the loop.
const startText = (loop: LoopRange) => `bar ${loop.a + 1}${loop.aBeat ? `, beat ${loop.aBeat + 1}` : ""}`;
const endText = (loop: LoopRange) => `bar ${loop.b + 1}${loop.bBeat ? `, beat ${loop.bBeat}` : ""}`;

/** Plain-language range: "bar 3", "bars 3 to 4", "bar 3, beat 2 to bar 4, beat 1", "bar 3, beats 2 to 3". */
export function loopLabel(loop: LoopRange): string {
  if (loop.a !== loop.b) return loop.aBeat || loop.bBeat ? `${startText(loop)} to ${endText(loop)}` : `bars ${loop.a + 1} to ${loop.b + 1}`;
  if (loop.aBeat && loop.bBeat) return `bar ${loop.a + 1}, beats ${loop.aBeat + 1} to ${loop.bBeat}`;
  if (loop.aBeat) return `bar ${loop.a + 1} from beat ${loop.aBeat + 1}`;
  if (loop.bBeat) return `bar ${loop.a + 1} to beat ${loop.bBeat}`;
  return `bar ${loop.a + 1}`;
}

/** Compact range for the dock: "3", "3–4", "3.2–4.1". */
export function loopShort(loop: LoopRange): string {
  if (loop.a === loop.b && !loop.aBeat && !loop.bBeat) return `${loop.a + 1}`;
  return `${loop.a + 1}${loop.aBeat ? `.${loop.aBeat + 1}` : ""}–${loop.b + 1}${loop.bBeat ? `.${loop.bBeat}` : ""}`;
}

/** Exact hit test: the bar whose box contains the point, else null. */
export function barAt(boxes: readonly HitBox[], x: number, y: number): number | null {
  for (const b of boxes) if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return b.index;
  return null;
}

/** Forgiving hit test for drags: the nearest system vertically, then the nearest bar horizontally. */
export function nearestBar(boxes: readonly HitBox[], x: number, y: number): number | null {
  if (!boxes.length) return null;
  let bestDy = Infinity;
  let rowY = boxes[0]!.y;
  for (const b of boxes) {
    const dy = y < b.y ? b.y - y : y > b.y + b.h ? y - (b.y + b.h) : 0;
    if (dy < bestDy) { bestDy = dy; rowY = b.y; }
  }
  let best: HitBox | null = null, bestDx = Infinity;
  for (const b of boxes) {
    if (b.y !== rowY) continue;
    const dx = x < b.x ? b.x - x : x > b.x + b.w ? x - (b.x + b.w) : 0;
    if (dx < bestDx) { bestDx = dx; best = b; }
  }
  return best ? best.index : null;
}

/**
 * The beat boundary nearest the pointer: among the beat-group starts of the bar
 * under (or nearest) the pointer, plus that bar's end as `{ bar, beat: groups.length }`.
 */
export function nearestBeatBoundary(boxes: readonly BeatBox[], ctx: BarMeter, x: number, y: number): BeatPoint | null {
  const bar = nearestBar(boxes, x, y);
  if (bar === null) return null;
  const box = boxes.find((b) => b.index === bar);
  if (!box) return null;
  const n = beatCount(ctx, bar);
  let best = 0, bestDx = Infinity;
  for (let k = 0; k <= n; k++) {
    const dx = Math.abs(box.xAt(beatPos(ctx, bar, k)) - x);
    if (dx < bestDx) { bestDx = dx; best = k; }
  }
  return { bar, beat: best };
}

/** Note onsets per bar (exact positions, any voice), so a loop edge can be drawn between notes. */
export type BarOnsets = readonly (readonly Frac[])[];

/** Fallback gap before a boundary note when the bar has no earlier note to sit between. */
const EDGE_GAP = 9;

/**
 * x for a beat boundary inside a bar. The boundary itself is where the first
 * note outside (or, for a start, inside) the loop sits, so drawing there runs
 * a line through that notehead. With onsets known, the edge is drawn midway
 * between the previous note in the bar and the boundary, in the gap between notes.
 */
function boundaryX(box: BeatBox, pos: Frac, onsets?: readonly Frac[]): number {
  const bx = box.xAt(pos);
  if (!onsets) return bx;
  let prev: Frac | undefined;
  for (const o of onsets) if (o.lt(pos) && (!prev || o.cmp(prev) > 0)) prev = o;
  return prev ? (box.xAt(prev) + bx) / 2 : bx - EDGE_GAP;
}

/** x of a loop edge in its bar's box: the box edge for a whole bar, between notes at a beat boundary. */
export function loopEdgeX(box: BeatBox, end: LoopEnd, loop: LoopRange, ctx: BarMeter, onsets?: BarOnsets): number {
  if (end === "a") return loop.aBeat ? boundaryX(box, beatPos(ctx, loop.a, loop.aBeat), onsets?.[loop.a]) : box.x;
  return loop.bBeat ? boundaryX(box, beatPos(ctx, loop.b, loop.bBeat), onsets?.[loop.b]) : box.x + box.w;
}

/**
 * x for the playhead at `frac` through a bar. The loop's edges are drawn between
 * notes (loopEdgeX), but the loop's time boundary is the note itself, so a
 * playhead mapped straight from time runs on past the tint to that notehead and
 * back. On the loop's own bars it is held inside the drawn edges instead.
 */
export function playheadX(box: BeatBox & { xAtNumber(frac: number): number }, bar: number, frac: number, loop: LoopRange | null, ctx: BarMeter, onsets?: BarOnsets): number {
  let x = box.xAtNumber(frac);
  if (!loop) return x;
  if (bar === loop.a && loop.aBeat) x = Math.max(x, loopEdgeX(box, "a", loop, ctx, onsets));
  if (bar === loop.b && loop.bBeat) x = Math.min(x, loopEdgeX(box, "b", loop, ctx, onsets));
  return x;
}

export interface Span { x: number; y: number; w: number; h: number }

/** One rectangle per system the loop crosses, so the tint reads as a continuous region. */
export function loopSpans(boxes: readonly BeatBox[], loop: LoopRange, ctx: BarMeter, onsets?: BarOnsets): Span[] {
  const out: Span[] = [];
  for (const b of boxes) {
    if (b.index < loop.a || b.index > loop.b) continue;
    const x0 = b.index === loop.a ? loopEdgeX(b, "a", loop, ctx, onsets) : b.x;
    const x1 = b.index === loop.b ? loopEdgeX(b, "b", loop, ctx, onsets) : b.x + b.w;
    const last = out[out.length - 1];
    if (last && last.y === b.y) last.w = x1 - last.x;
    else out.push({ x: x0, y: b.y, w: x1 - x0, h: b.h });
  }
  return out;
}
