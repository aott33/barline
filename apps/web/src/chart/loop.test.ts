import { describe, it, expect } from "vitest";
import { barAt, clampLoop, loopFromTap, loopLabel, loopShort, loopSpans, moveLoopEnd, nearestBar, setLoopEnd, type HitBox } from "./loop";

// Two systems of two bars: bars 0-1 at y 0, bars 2-3 at y 100.
const boxes: HitBox[] = [
  { index: 0, x: 40, y: 0, w: 100, h: 80 },
  { index: 1, x: 140, y: 0, w: 100, h: 80 },
  { index: 2, x: 40, y: 100, w: 100, h: 80 },
  { index: 3, x: 140, y: 100, w: 100, h: 80 },
];

describe("loopFromTap", () => {
  it("selects on the first tap without touching the loop", () => {
    expect(loopFromTap({ loop: null, selected: null }, 2)).toEqual({ loop: null, selected: 2 });
    expect(loopFromTap({ loop: { a: 0, b: 1 }, selected: null }, 2)).toEqual({ loop: { a: 0, b: 1 }, selected: 2 });
  });
  it("loops the range on a second tap, in either order, and clears the selection", () => {
    expect(loopFromTap({ loop: null, selected: 1 }, 3)).toEqual({ loop: { a: 1, b: 3 }, selected: null });
    expect(loopFromTap({ loop: null, selected: 3 }, 1)).toEqual({ loop: { a: 1, b: 3 }, selected: null });
  });
  it("loops one bar when the same bar is tapped twice", () => {
    expect(loopFromTap({ loop: null, selected: 2 }, 2)).toEqual({ loop: { a: 2, b: 2 }, selected: null });
  });
});

describe("moveLoopEnd", () => {
  it("moves an end and keeps the loop ordered", () => {
    expect(moveLoopEnd({ a: 1, b: 3 }, "a", 0)).toEqual({ loop: { a: 0, b: 3 }, end: "a" });
    expect(moveLoopEnd({ a: 1, b: 3 }, "b", 2)).toEqual({ loop: { a: 1, b: 2 }, end: "b" });
  });
  it("swaps ends when one is dragged past the other", () => {
    expect(moveLoopEnd({ a: 1, b: 2 }, "a", 3)).toEqual({ loop: { a: 2, b: 3 }, end: "b" });
    expect(moveLoopEnd({ a: 1, b: 2 }, "b", 0)).toEqual({ loop: { a: 0, b: 1 }, end: "a" });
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
});

describe("clampLoop", () => {
  it("drops loops outside the chart and trims those that overlap the end", () => {
    expect(clampLoop(null, 4)).toBeNull();
    expect(clampLoop({ a: 4, b: 6 }, 4)).toBeNull();
    expect(clampLoop({ a: 2, b: 9 }, 4)).toEqual({ a: 2, b: 3 });
    expect(clampLoop({ a: 3, b: 1 }, 4)).toEqual({ a: 1, b: 3 });
    expect(clampLoop({ a: 0, b: 0 }, 0)).toBeNull();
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
});

describe("loopSpans and labels", () => {
  it("merges bars of the same system into one span", () => {
    expect(loopSpans(boxes, { a: 0, b: 3 })).toEqual([
      { x: 40, y: 0, w: 200, h: 80 },
      { x: 40, y: 100, w: 200, h: 80 },
    ]);
    expect(loopSpans(boxes, { a: 1, b: 2 })).toEqual([
      { x: 140, y: 0, w: 100, h: 80 },
      { x: 40, y: 100, w: 100, h: 80 },
    ]);
  });
  it("labels are one-based", () => {
    expect(loopLabel({ a: 4, b: 5 })).toBe("bars 5 to 6");
    expect(loopLabel({ a: 2, b: 2 })).toBe("bar 3");
    expect(loopShort({ a: 4, b: 5 })).toBe("5–6");
    expect(loopShort({ a: 2, b: 2 })).toBe("3");
  });
});
