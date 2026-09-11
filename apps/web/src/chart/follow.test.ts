import { describe, expect, it } from "vitest";
import { systemToShow } from "./follow";

// Four bars on two systems: bars 0 and 1 on the first, 2 and 3 on the second.
const boxes = [{ y: 0 }, { y: 0 }, { y: 120 }, { y: 120 }];

describe("which system to show while a bar plays", () => {
  it("stays on the sounding bar until the next is within the set time", () => {
    expect(systemToShow({ bar: 1, next: 2, left: 3 }, boxes, 1)).toBe(1);
    expect(systemToShow({ bar: 1, next: 2, left: 1.01 }, boxes, 1)).toBe(1);
  });
  it("turns to the next system that many seconds before the bar on it starts", () => {
    expect(systemToShow({ bar: 1, next: 2, left: 1 }, boxes, 1)).toBe(2);
    expect(systemToShow({ bar: 1, next: 2, left: 0.2 }, boxes, 1)).toBe(2);
    expect(systemToShow({ bar: 1, next: 2, left: 2.9 }, boxes, 3)).toBe(2);
  });
  it("at zero turns the page as the bar starts, not before", () => {
    expect(systemToShow({ bar: 1, next: 2, left: 0.1 }, boxes, 0)).toBe(1);
    expect(systemToShow({ bar: 1, next: 2, left: 0 }, boxes, 0)).toBe(2);
  });
  it("turns back to the top when the loop wraps to the first bar", () => {
    expect(systemToShow({ bar: 3, next: 0, left: 0.5 }, boxes, 1)).toBe(0);
  });
  it("does nothing when the next bar is on the same system, or is the same bar looping", () => {
    expect(systemToShow({ bar: 0, next: 1, left: 0.1 }, boxes, 1)).toBe(0);
    expect(systemToShow({ bar: 2, next: 2, left: 0.1 }, boxes, 1)).toBe(2);
  });
  it("keeps the sounding bar when the layout has no box for the next one", () => {
    expect(systemToShow({ bar: 3, next: 9, left: 0.1 }, boxes, 1)).toBe(3);
  });
});
