import { describe, it, expect } from "vitest";
import { F, type Frac } from "barline-engrave";
import {
  barAt, loopEdgeX, playheadX, loopFromTap, loopLabel, loopShort, loopSpans, moveLoopEnd, nearestBar, nearestBeatBoundary, normalizeLoop, sameLoop, setLoopEnd,
  type BarMeter, type BeatBox,
} from "./loop";

// Four bars of 4/4: beat groups at 0, 1/4, 2/4, 3/4 of the bar.
const ctx: BarMeter = Array.from({ length: 4 }, () => ({ ts: { num: 4, den: 4 } }));
// Two systems of two bars: bars 0-1 at y 0, bars 2-3 at y 100. Positions map linearly across the box.
const box = (index: number, x: number, y: number): BeatBox => ({ index, x, y, w: 100, h: 80, xAt: (pos) => x + pos.toNumber() * 100 });
const boxes: BeatBox[] = [box(0, 40, 0), box(1, 140, 0), box(2, 40, 100), box(3, 140, 100)];

describe("loopFromTap", () => {
  it("selects on the first tap without touching the loop", () => {
    expect(loopFromTap({ loop: null, selected: null }, 2)).toEqual({ loop: null, selected: 2 });
    expect(loopFromTap({ loop: { a: 0, b: 1 }, selected: null }, 2)).toEqual({ loop: { a: 0, b: 1 }, selected: 2 });
  });
  it("loops the range on a second tap, in either order, and clears the selection", () => {
    expect(loopFromTap({ loop: null, selected: 1 }, 3)).toEqual({ loop: { a: 1, b: 3 }, selected: null });
    expect(loopFromTap({ loop: null, selected: 3 }, 1)).toEqual({ loop: { a: 1, b: 3 }, selected: null });
  });
  it("loops one bar when the same bar is tapped twice, dropping any beat trim", () => {
    expect(loopFromTap({ loop: null, selected: 2 }, 2)).toEqual({ loop: { a: 2, b: 2 }, selected: null });
    expect(loopFromTap({ loop: { a: 1, b: 2, aBeat: 2 }, selected: 2 }, 2)).toEqual({ loop: { a: 2, b: 2 }, selected: null });
  });
});

describe("normalizeLoop", () => {
  it("leaves whole-bar and valid beat loops alone", () => {
    expect(normalizeLoop({ a: 1, b: 3 }, ctx)).toEqual({ a: 1, b: 3 });
    expect(normalizeLoop({ a: 1, b: 3, aBeat: 1, bBeat: 2 }, ctx)).toEqual({ a: 1, b: 3, aBeat: 1, bBeat: 2 });
    expect(normalizeLoop({ a: 2, b: 2, aBeat: 1, bBeat: 3 }, ctx)).toEqual({ a: 2, b: 2, aBeat: 1, bBeat: 3 });
  });
  it("removes default beats so old and new representations compare equal", () => {
    expect(normalizeLoop({ a: 2, b: 2, aBeat: 0, bBeat: 4 }, ctx)).toEqual({ a: 2, b: 2 });
    expect(normalizeLoop({ a: 0, b: 3, aBeat: 0 }, ctx)).toEqual({ a: 0, b: 3 });
    expect(sameLoop({ a: 2, b: 2, aBeat: 0 }, { a: 2, b: 2 })).toBe(true);
    expect(sameLoop({ a: 2, b: 2, bBeat: 2 }, { a: 2, b: 2 })).toBe(false);
  });
  it("orders swapped bars and drops their beats", () => {
    expect(normalizeLoop({ a: 3, b: 1, aBeat: 2, bBeat: 1 }, ctx)).toEqual({ a: 1, b: 3 });
  });
  it("drops beats that are out of range or not integers, keeping the loop", () => {
    expect(normalizeLoop({ a: 1, b: 2, aBeat: 4, bBeat: 5 }, ctx)).toEqual({ a: 1, b: 2 });
    expect(normalizeLoop({ a: 1, b: 2, aBeat: -1, bBeat: 0 }, ctx)).toEqual({ a: 1, b: 2 });
    expect(normalizeLoop({ a: 1, b: 2, aBeat: 1.5, bBeat: 2 }, ctx)).toEqual({ a: 1, b: 2, bBeat: 2 });
  });
  it("falls back to the whole bar when the beats leave no length", () => {
    expect(normalizeLoop({ a: 2, b: 2, aBeat: 2, bBeat: 2 }, ctx)).toEqual({ a: 2, b: 2 });
    expect(normalizeLoop({ a: 2, b: 2, aBeat: 3, bBeat: 1 }, ctx)).toEqual({ a: 2, b: 2 });
  });
});

describe("moveLoopEnd", () => {
  it("moves an end to a bar line and keeps the loop ordered", () => {
    expect(moveLoopEnd({ a: 1, b: 3 }, "a", { bar: 0, beat: 0 }, ctx)).toEqual({ loop: { a: 0, b: 3 }, end: "a" });
    expect(moveLoopEnd({ a: 1, b: 3 }, "b", { bar: 2, beat: 4 }, ctx)).toEqual({ loop: { a: 1, b: 2 }, end: "b" });
    // A bar start and the previous bar's end are the same line.
    expect(moveLoopEnd({ a: 1, b: 3 }, "b", { bar: 3, beat: 0 }, ctx)).toEqual({ loop: { a: 1, b: 2 }, end: "b" });
    expect(moveLoopEnd({ a: 0, b: 3 }, "a", { bar: 0, beat: 4 }, ctx)).toEqual({ loop: { a: 1, b: 3 }, end: "a" });
  });
  it("trims to beats inside a bar", () => {
    expect(moveLoopEnd({ a: 1, b: 1 }, "b", { bar: 1, beat: 2 }, ctx)).toEqual({ loop: { a: 1, b: 1, bBeat: 2 }, end: "b" });
    expect(moveLoopEnd({ a: 1, b: 1, bBeat: 2 }, "a", { bar: 1, beat: 1 }, ctx)).toEqual({ loop: { a: 1, b: 1, aBeat: 1, bBeat: 2 }, end: "a" });
    expect(moveLoopEnd({ a: 1, b: 1, aBeat: 1, bBeat: 2 }, "b", { bar: 1, beat: 4 }, ctx)).toEqual({ loop: { a: 1, b: 1, aBeat: 1 }, end: "b" });
  });
  it("swaps ends when one is dragged past the other", () => {
    expect(moveLoopEnd({ a: 1, b: 2 }, "a", { bar: 3, beat: 1 }, ctx)).toEqual({ loop: { a: 3, b: 3, bBeat: 1 }, end: "b" });
    expect(moveLoopEnd({ a: 1, b: 2 }, "b", { bar: 0, beat: 2 }, ctx)).toEqual({ loop: { a: 0, b: 0, aBeat: 2 }, end: "a" });
    expect(moveLoopEnd({ a: 1, b: 2 }, "b", { bar: 0, beat: 0 }, ctx)).toEqual({ loop: { a: 0, b: 0 }, end: "a" });
  });
  it("stops one beat short instead of letting the ends meet", () => {
    expect(moveLoopEnd({ a: 1, b: 2 }, "a", { bar: 3, beat: 0 }, ctx)).toEqual({ loop: { a: 2, b: 2, aBeat: 3 }, end: "a" });
    expect(moveLoopEnd({ a: 1, b: 1, aBeat: 1 }, "b", { bar: 1, beat: 1 }, ctx)).toEqual({ loop: { a: 1, b: 1, aBeat: 1, bBeat: 2 }, end: "b" });
    expect(moveLoopEnd({ a: 0, b: 0, aBeat: 0 }, "a", { bar: 1, beat: 0 }, ctx)).toEqual({ loop: { a: 0, b: 0, aBeat: 3 }, end: "a" });
  });
});

describe("setLoopEnd", () => {
  it("starts a one-bar loop when there is none", () => {
    expect(setLoopEnd(null, "a", 2)).toEqual({ a: 2, b: 2 });
    expect(setLoopEnd(null, "b", 2)).toEqual({ a: 2, b: 2 });
  });
  it("keeps the other end unless it would invert", () => {
    expect(setLoopEnd({ a: 1, b: 3 }, "a", 0)).toEqual({ a: 0, b: 3 });
    expect(setLoopEnd({ a: 1, b: 3 }, "a", 5)).toEqual({ a: 5, b: 5 });
    expect(setLoopEnd({ a: 1, b: 3 }, "b", 2)).toEqual({ a: 1, b: 2 });
    expect(setLoopEnd({ a: 1, b: 3 }, "b", 0)).toEqual({ a: 0, b: 0 });
  });
  it("sets whole-bar ends, keeping the other end's beat while it still applies", () => {
    expect(setLoopEnd({ a: 1, b: 3, aBeat: 2, bBeat: 1 }, "a", 0)).toEqual({ a: 0, b: 3, bBeat: 1 });
    expect(setLoopEnd({ a: 1, b: 3, aBeat: 2, bBeat: 1 }, "b", 2)).toEqual({ a: 1, b: 2, aBeat: 2 });
    expect(setLoopEnd({ a: 1, b: 3, aBeat: 2, bBeat: 1 }, "a", 3)).toEqual({ a: 3, b: 3, bBeat: 1 });
    expect(setLoopEnd({ a: 1, b: 3, aBeat: 2, bBeat: 1 }, "b", 0)).toEqual({ a: 0, b: 0 });
  });
});

describe("hit testing", () => {
  it("barAt is exact", () => {
    expect(barAt(boxes, 50, 10)).toBe(0);
    expect(barAt(boxes, 150, 150)).toBe(3);
    expect(barAt(boxes, 10, 10)).toBeNull();
    expect(barAt(boxes, 50, 90)).toBeNull();
  });
  it("nearestBar snaps to the closest system, then the closest bar", () => {
    expect(nearestBar(boxes, 50, 92)).toBe(2);
    expect(nearestBar(boxes, 50, 85)).toBe(0);
    expect(nearestBar(boxes, 500, 10)).toBe(1);
    expect(nearestBar(boxes, -50, 150)).toBe(2);
    expect(nearestBar([], 0, 0)).toBeNull();
  });
  it("nearestBeatBoundary picks the closest beat line of the nearest bar, including the bar end", () => {
    // Bar 0 spans x 40..140 with beat lines at 40, 65, 90, 115 and the bar end at 140.
    expect(nearestBeatBoundary(boxes, ctx, 45, 10)).toEqual({ bar: 0, beat: 0 });
    expect(nearestBeatBoundary(boxes, ctx, 70, 10)).toEqual({ bar: 0, beat: 1 });
    expect(nearestBeatBoundary(boxes, ctx, 104, 10)).toEqual({ bar: 0, beat: 3 });
    expect(nearestBeatBoundary(boxes, ctx, 132, 10)).toEqual({ bar: 0, beat: 4 });
    // Off the end of the system, or between systems, it follows nearestBar.
    expect(nearestBeatBoundary(boxes, ctx, 500, 10)).toEqual({ bar: 1, beat: 4 });
    expect(nearestBeatBoundary(boxes, ctx, 90, 92)).toEqual({ bar: 2, beat: 2 });
    expect(nearestBeatBoundary([], ctx, 0, 0)).toBeNull();
  });
  it("honours the bar's own beat grouping", () => {
    const six: BarMeter = [{ ts: { num: 6, den: 8 } }];
    // A 6/8 bar is 6/8 of a whole note wide; map that to 100 px so the two dotted-quarter groups give lines at 0, 50 and the end at 100.
    const b: BeatBox[] = [{ index: 0, x: 0, y: 0, w: 100, h: 80, xAt: (pos) => pos.div(F(6, 8)).toNumber() * 100 }];
    expect(nearestBeatBoundary(b, six, 40, 10)).toEqual({ bar: 0, beat: 1 });
    expect(nearestBeatBoundary(b, six, 30, 10)).toEqual({ bar: 0, beat: 1 });
    expect(nearestBeatBoundary(b, six, 20, 10)).toEqual({ bar: 0, beat: 0 });
    expect(loopEdgeX(b[0]!, "b", { a: 0, b: 0, bBeat: 1 }, six)).toBe(50);
  });
});

describe("loopSpans and handle positions", () => {
  it("merges bars of the same system into one span", () => {
    expect(loopSpans(boxes, { a: 0, b: 3 }, ctx)).toEqual([
      { x: 40, y: 0, w: 200, h: 80 },
      { x: 40, y: 100, w: 200, h: 80 },
    ]);
    expect(loopSpans(boxes, { a: 1, b: 2 }, ctx)).toEqual([
      { x: 140, y: 0, w: 100, h: 80 },
      { x: 40, y: 100, w: 100, h: 80 },
    ]);
  });
  it("starts and ends the tint on the beat lines when the loop is trimmed", () => {
    expect(loopSpans(boxes, { a: 0, b: 0, aBeat: 1, bBeat: 3 }, ctx)).toEqual([{ x: 65, y: 0, w: 50, h: 80 }]);
    expect(loopSpans(boxes, { a: 0, b: 3, aBeat: 2, bBeat: 1 }, ctx)).toEqual([
      { x: 90, y: 0, w: 150, h: 80 },
      { x: 40, y: 100, w: 125, h: 80 },
    ]);
  });
  it("puts handles on the box edge for whole bars and on the beat line otherwise", () => {
    expect(loopEdgeX(boxes[1]!, "a", { a: 1, b: 2 }, ctx)).toBe(140);
    expect(loopEdgeX(boxes[2]!, "b", { a: 1, b: 2 }, ctx)).toBe(140);
    expect(loopEdgeX(boxes[1]!, "a", { a: 1, b: 2, aBeat: 1 }, ctx)).toBe(165);
    expect(loopEdgeX(boxes[2]!, "b", { a: 1, b: 2, bBeat: 3 }, ctx)).toBe(115);
    expect(boxes[0]!.xAt(F(1, 4))).toBe(65);
  });
});

describe("labels", () => {
  it("are one-based for whole bars", () => {
    expect(loopLabel({ a: 4, b: 5 })).toBe("bars 5 to 6");
    expect(loopLabel({ a: 2, b: 2 })).toBe("bar 3");
    expect(loopShort({ a: 4, b: 5 })).toBe("5–6");
    expect(loopShort({ a: 2, b: 2 })).toBe("3");
  });
  it("name the beats, showing the end as the last beat inside the loop", () => {
    expect(loopLabel({ a: 2, b: 3, aBeat: 1, bBeat: 1 })).toBe("bar 3, beat 2 to bar 4, beat 1");
    expect(loopLabel({ a: 2, b: 3, aBeat: 1 })).toBe("bar 3, beat 2 to bar 4");
    expect(loopLabel({ a: 2, b: 3, bBeat: 2 })).toBe("bar 3 to bar 4, beat 2");
    expect(loopLabel({ a: 2, b: 2, aBeat: 1, bBeat: 3 })).toBe("bar 3, beats 2 to 3");
    expect(loopLabel({ a: 2, b: 2, aBeat: 1 })).toBe("bar 3 from beat 2");
    expect(loopLabel({ a: 2, b: 2, bBeat: 2 })).toBe("bar 3 to beat 2");
    expect(loopShort({ a: 2, b: 3, aBeat: 1, bBeat: 1 })).toBe("3.2–4.1");
    expect(loopShort({ a: 2, b: 2, bBeat: 2 })).toBe("3–3.2");
    expect(loopShort({ a: 2, b: 3, aBeat: 1 })).toBe("3.2–4");
  });
});

describe("loop edges sit between notes", () => {
  // one 4/4 bar, 100px wide from x=100; xAt maps whole-note fractions linearly
  const box = { index: 0, x: 100, y: 0, w: 100, h: 80, xAt: (p: Frac) => 100 + p.toNumber() * 100 };
  const ctx = [{ ts: { num: 4, den: 4 as const } }];
  const eighths = Array.from({ length: 8 }, (_, i) => F(i, 8));
  it("draws a beat edge midway between the previous note and the boundary note", () => {
    // boundary at beat 4 (pos 3/4 -> x 175); previous eighth at 5/8 -> x 162.5; midpoint 168.75
    expect(loopEdgeX(box, "b", { a: 0, b: 0, bBeat: 3 }, ctx, [eighths])).toBeCloseTo(168.75);
    expect(loopEdgeX(box, "a", { a: 0, b: 0, aBeat: 1 }, ctx, [eighths])).toBeCloseTo(118.75);
  });
  it("falls back to a small gap before the boundary when no earlier note exists", () => {
    expect(loopEdgeX(box, "b", { a: 0, b: 0, bBeat: 1 }, ctx, [[F(1, 4), F(1, 2)]])).toBe(125 - 9);
  });
  it("keeps the exact boundary when onsets are not supplied, and bar edges regardless", () => {
    expect(loopEdgeX(box, "b", { a: 0, b: 0, bBeat: 3 }, ctx)).toBe(175);
    expect(loopEdgeX(box, "a", { a: 0, b: 0 }, ctx, [eighths])).toBe(100);
    expect(loopEdgeX(box, "b", { a: 0, b: 0 }, ctx, [eighths])).toBe(200);
  });
  it("holds the playhead inside the drawn edges on the loop's own bars", () => {
    const pb = { ...box, xAtNumber: (f: number) => 100 + f * 100 };
    const loop = { a: 0, b: 0, aBeat: 1, bBeat: 3 };
    // The end of the loop is beat 4's onset (x 175), drawn at 168.75: the playhead stops at the drawing.
    expect(playheadX(pb, 0, 0.75, loop, ctx, [eighths])).toBeCloseTo(168.75);
    expect(playheadX(pb, 0, 0.5, loop, ctx, [eighths])).toBe(150);
    // The start edge is drawn at 118.75 and the loop begins at beat 2 (x 125): never left of the drawing.
    expect(playheadX(pb, 0, 0.25, loop, ctx, [eighths])).toBe(125);
    expect(playheadX(pb, 0, 0.1, loop, ctx, [eighths])).toBeCloseTo(118.75);
    // Another bar, or no loop, is the plain time map.
    expect(playheadX(pb, 1, 0.75, loop, ctx, [eighths])).toBe(175);
    expect(playheadX(pb, 0, 0.75, null, ctx, [eighths])).toBe(175);
  });
});
