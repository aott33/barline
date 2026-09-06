import { describe, it, expect } from "vitest";
import { TAP_MAX_GAP, TAP_WINDOW, tapSeriesLive, tapTempo } from "./tapTempo";
import { BPM_MAX, BPM_MIN } from "../settings";

/** Run a series of taps at the given gaps through a fake clock and return the bpm after each. */
function series(gaps: number[], start = 10) {
  let t = start;
  let taps: number[] = [];
  const out: (number | null)[] = [];
  for (const gap of [0, ...gaps]) {
    t += gap;
    const r = tapTempo(taps, t);
    taps = r.taps;
    out.push(r.bpm);
  }
  return { out, taps, t };
}

describe("tapTempo", () => {
  it("needs three taps, then averages the gaps", () => {
    const { out } = series([0.5, 0.5, 0.5, 0.5]);
    expect(out).toEqual([null, null, 120, 120, 120]);
    expect(series([1, 1]).out).toEqual([null, null, 60]);
    // Uneven gaps average: 0.4 and 0.6 make 0.5.
    expect(series([0.4, 0.6]).out[2]).toBe(120);
  });

  it("uses only the last four taps, so the tempo follows a change", () => {
    const { out, taps } = series([1, 1, 1, 0.5, 0.5, 0.5]);
    expect(out.slice(2)).toEqual([60, 60, 72, 90, 120]);
    expect(taps).toHaveLength(TAP_WINDOW);
  });

  it("starts the series again after a gap over two seconds and ignores the long gap", () => {
    const { out, taps } = series([0.5, 0.5, 2.5, 0.5, 0.5]);
    expect(out).toEqual([null, null, 120, null, null, 120]);
    expect(taps).toHaveLength(3);
    // Exactly two seconds still counts; a hair more does not.
    expect(series([TAP_MAX_GAP, TAP_MAX_GAP]).out[2]).toBe(BPM_MIN); // 30 bpm, clamped up
    expect(series([0.5, 0.5, TAP_MAX_GAP + 0.001]).out[3]).toBeNull();
  });

  it("clamps to the tempo range and copes with a clock that jumps backwards or stands still", () => {
    expect(series([0.1, 0.1]).out[2]).toBe(BPM_MAX);
    expect(series([1.9, 1.9]).out[2]).toBe(BPM_MIN);
    expect(series([0, 0]).out[2]).toBeNull();
    // A tap timed before the previous one starts over rather than producing nonsense.
    const r = tapTempo([10, 10.5], 9);
    expect(r).toEqual({ taps: [9], bpm: null });
  });

  it("reports whether a series is still running", () => {
    expect(tapSeriesLive([], 5)).toBe(false);
    expect(tapSeriesLive([10, 10.5], 11)).toBe(true);
    expect(tapSeriesLive([10, 10.5], 12.5)).toBe(true);
    expect(tapSeriesLive([10, 10.5], 12.6)).toBe(false);
  });
});
