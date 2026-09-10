import { describe, expect, it } from "vitest";
import { REVEAL_AT, systemToShow } from "./follow";

// Four bars on two systems: bars 0 and 1 on the first, 2 and 3 on the second.
const boxes = [{ y: 0 }, { y: 0 }, { y: 120 }, { y: 120 }];

describe("which system to show while a bar plays", () => {
  it("stays on the sounding bar until the playhead is well through it", () => {
    expect(systemToShow({ bar: 1, frac: 0, next: 2 }, boxes)).toBe(1);
    expect(systemToShow({ bar: 1, frac: REVEAL_AT - 0.01, next: 2 }, boxes)).toBe(1);
  });
  it("turns to the next system before the bar on it starts", () => {
    expect(systemToShow({ bar: 1, frac: REVEAL_AT, next: 2 }, boxes)).toBe(2);
    expect(systemToShow({ bar: 1, frac: 0.99, next: 2 }, boxes)).toBe(2);
  });
  it("turns back to the top when the loop wraps to the first bar", () => {
    expect(systemToShow({ bar: 3, frac: 0.8, next: 0 }, boxes)).toBe(0);
  });
  it("does nothing when the next bar is on the same system, or is the same bar looping", () => {
    expect(systemToShow({ bar: 0, frac: 0.9, next: 1 }, boxes)).toBe(0);
    expect(systemToShow({ bar: 2, frac: 0.9, next: 2 }, boxes)).toBe(2);
  });
  it("keeps the sounding bar when the layout has no box for the next one", () => {
    expect(systemToShow({ bar: 3, frac: 0.9, next: 9 }, boxes)).toBe(3);
  });
});
