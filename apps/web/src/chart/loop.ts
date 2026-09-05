import type { LoopRange } from "../playback";

/** The bits of a BarBox the overlays need; kept structural so tests can use plain objects. */
export interface HitBox { index: number; x: number; y: number; w: number; h: number }

export type LoopEnd = "a" | "b";

export const normalizeLoop = (a: number, b: number): LoopRange => ({ a: Math.min(a, b), b: Math.max(a, b) });

export interface TapState { loop: LoopRange | null; selected: number | null }

/**
 * Tap-to-loop: the first tap selects a bar (outlined, loop unchanged); a
 * second tap on another bar loops the range between them; a second tap on the
 * same bar loops that bar alone. Either way the selection clears afterwards.
 */
export function loopFromTap(state: TapState, bar: number): TapState {
  const { loop, selected } = state;
  if (selected === null) return { loop, selected: bar };
  if (selected === bar) return { loop: { a: bar, b: bar }, selected: null };
  return { loop: normalizeLoop(selected, bar), selected: null };
}

/** Drag one end of the loop to `bar`. If it crosses the other end the ends swap, and `end` says which one the pointer now holds. */
export function moveLoopEnd(loop: LoopRange, end: LoopEnd, bar: number): { loop: LoopRange; end: LoopEnd } {
  const other = end === "a" ? loop.b : loop.a;
  if (end === "a") return bar <= other ? { loop: { a: bar, b: other }, end: "a" } : { loop: { a: other, b: bar }, end: "b" };
  return bar >= other ? { loop: { a: other, b: bar }, end: "b" } : { loop: { a: bar, b: other }, end: "a" };
}

/** Set one end at `bar`, keeping the other end when there is one (the `[` and `]` keys). */
export function setLoopEnd(loop: LoopRange | null, end: LoopEnd, bar: number): LoopRange {
  if (!loop) return { a: bar, b: bar };
  return end === "a" ? { a: bar, b: Math.max(bar, loop.b) } : { a: Math.min(bar, loop.a), b: bar };
}

/** A loop restricted to [0, barCount), or null when nothing of it survives. */
export function clampLoop(loop: LoopRange | null, barCount: number): LoopRange | null {
  if (!loop || barCount <= 0) return null;
  const { a, b } = normalizeLoop(loop.a, loop.b);
  if (a >= barCount || b < 0) return null;
  return { a: Math.max(0, a), b: Math.min(barCount - 1, b) };
}

export const loopLabel = (loop: LoopRange) => (loop.a === loop.b ? `bar ${loop.a + 1}` : `bars ${loop.a + 1} to ${loop.b + 1}`);
export const loopShort = (loop: LoopRange) => (loop.a === loop.b ? `${loop.a + 1}` : `${loop.a + 1}–${loop.b + 1}`);

/** Exact hit test: the bar whose box contains the point, else null. */
export function barAt(boxes: HitBox[], x: number, y: number): number | null {
  for (const b of boxes) if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return b.index;
  return null;
}

/** Forgiving hit test for drags: the nearest system vertically, then the nearest bar horizontally. */
export function nearestBar(boxes: HitBox[], x: number, y: number): number | null {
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

export interface Span { x: number; y: number; w: number; h: number }

/** One rectangle per system the loop crosses, so the tint reads as a continuous region. */
export function loopSpans(boxes: HitBox[], loop: LoopRange): Span[] {
  const out: Span[] = [];
  for (const b of boxes) {
    if (b.index < loop.a || b.index > loop.b) continue;
    const last = out[out.length - 1];
    if (last && last.y === b.y) last.w = b.x + b.w - last.x;
    else out.push({ x: b.x, y: b.y, w: b.w, h: b.h });
  }
  return out;
}
