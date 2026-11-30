import { describe, expect, it } from "vitest";
import type { TimeSignature } from "@barline/chart-schema";
import { RESOLUTION_WORD, isBeatSlot, slotCountLabel, slotName } from "./GridPad";

const four = { num: 4, den: 4 } as TimeSignature;
const three = { num: 3, den: 4 } as TimeSignature;
const six = { num: 6, den: 8 } as TimeSignature;

describe("the words on the pad's cells", () => {
  it("names a triplet cell the way the count is said, on any simple meter", () => {
    expect([0, 1, 2, 3].map((slot) => slotName(four, "1/12", slot))).toEqual(["beat 1", "beat 1 trip", "beat 1 let", "beat 2"]);
    expect([0, 1, 2, 3].map((slot) => slotCountLabel(four, "1/12", slot))).toEqual(["1", "trip", "let", "2"]);
    // 3/4 is nine cells; the last is beat 3 let.
    expect(slotName(three, "1/12", 8)).toBe("beat 3 let");
    expect(slotCountLabel(three, "1/12", 8)).toBe("let");
    expect([0, 3, 6].map((slot) => isBeatSlot(three, "1/12", slot))).toEqual([true, true, true]);
    expect([1, 2, 4].map((slot) => isBeatSlot(three, "1/12", slot))).toEqual([false, false, false]);
  });

  it("keeps the eighth and sixteenth words as they were, in four and in six", () => {
    expect([0, 1, 2].map((slot) => slotName(four, "1/8", slot))).toEqual(["beat 1", "beat 1 and", "beat 2"]);
    expect([0, 1, 2, 3].map((slot) => slotCountLabel(four, "1/16", slot))).toEqual(["1", "e", "+", "a"]);
    expect([0, 1, 2].map((slot) => slotName(six, "1/8", slot))).toEqual(["count 1", "count 2", "count 3"]);
    expect(RESOLUTION_WORD).toEqual({ "1/8": "8ths", "1/16": "16ths", "1/12": "Trips" });
  });
});
