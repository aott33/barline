import { describe, it, expect } from "vitest";
import type { Chart } from "@barline/chart-schema";
import teacherJson from "@barline/chart-schema/fixtures/teacher-beats.chart.json";
import ghostJson from "@barline/chart-schema/fixtures/example-ghost-groove.chart.json";
import { createTransport, LOOKAHEAD, START_LEAD } from "./transport";
import type { PlayheadFrame, TransportState } from "./transport";
import { createNoopKit } from "./noopKit";
import { fakeClock } from "./fakeClock";

const teacher = teacherJson as Chart; // 6 bars, 4/4, 80 bpm, straight eighths on the hi-hat
const ghost = ghostJson as Chart;     // bars 0-1 repeated 3x, then fill and out; 84 bpm

const EIGHTH = 60 / 80 / 2; // 0.375 s at 80 bpm

function setup(chart: Chart) {
  const clock = fakeClock();
  const kit = createNoopKit();
  const states: TransportState[] = [];
  const frames: (PlayheadFrame | null)[] = [];
  const transport = createTransport({
    chart, kit, now: clock.now,
    setInterval: clock.setInterval, clearInterval: clock.clearInterval,
    requestAnimationFrame: clock.requestAnimationFrame, cancelAnimationFrame: clock.cancelAnimationFrame,
    onState: (s) => states.push(s),
    onFrame: (f) => frames.push(f),
  });
  return { clock, kit, states, frames, transport };
}

const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) < eps;

describe("transport", () => {
  it("schedules the six-bar single-voice fixture at chart tempo", () => {
    const { clock, kit, transport } = setup(teacher);
    const t0 = clock.now() + START_LEAD;
    transport.play();
    clock.advance(18);
    const hh = kit.hits().filter((h) => h.drum === "hihat" && h.time < t0 + 18 - 1e-6);
    expect(hh).toHaveLength(48);
    expect(near(hh[0]!.time, t0)).toBe(true);
    expect(near(hh[1]!.time, t0 + EIGHTH)).toBe(true);
    expect(near(hh[47]!.time, t0 + 47 * EIGHTH)).toBe(true);
    // Whole-chart loop wraps: bar 0 starts again at t0 + 18.
    const wrap = kit.hits().find((h) => h.time >= t0 + 18 - 1e-6);
    expect(wrap && near(wrap.time, t0 + 18)).toBe(true);
    // Hits are never scheduled beyond the look-ahead horizon.
    for (const h of kit.hits()) expect(h.time).toBeLessThan(clock.now() + LOOKAHEAD + 1e-9);
    // No click by default.
    expect(kit.clicks()).toHaveLength(0);
  });

  it("loops a chart-bar range following repeats and wraps", () => {
    const { clock, states, transport } = setup(ghost);
    transport.setLoop({ a: 0, b: 1 });
    transport.play();
    const barLen = (60 / 84) * 4;
    clock.advance(barLen * 7 + 0.1);
    const seqs = states.filter((s) => s.playing).map((s) => s.seq);
    const distinct = seqs.filter((s, i) => i === 0 || s !== seqs[i - 1]);
    expect(distinct.slice(0, 8)).toEqual([0, 1, 2, 3, 4, 5, 0, 1]);
    const bars = states.filter((s) => s.playing).map((s) => s.bar);
    expect(new Set(bars)).toEqual(new Set([0, 1]));
  });

  it("plays a count-in before the first hit and reports beats remaining", () => {
    const { clock, kit, states, transport } = setup(teacher);
    const t0 = clock.now() + START_LEAD;
    transport.setCountIn(true);
    transport.play();
    clock.advance(4);
    const firstHit = kit.hits()[0]!;
    const clicks = kit.clicks().filter((c) => c.time < firstHit.time);
    expect(clicks).toHaveLength(4);
    expect(clicks.map((c) => c.accent)).toEqual([true, false, false, false]);
    clicks.forEach((c, k) => expect(near(c.time, t0 + k * 2 * EIGHTH)).toBe(true));
    expect(near(firstHit.time, t0 + 4 * 2 * EIGHTH)).toBe(true);
    const counts = states.map((s) => s.countIn).filter((c, i, a) => i === 0 || c !== a[i - 1]);
    expect(counts).toEqual([4, 3, 2, 1, 0]);
    // Count-in ticks are not the metronome: no further clicks without setClick(true).
    expect(kit.clicks().length).toBe(4);
  });

  it("clicks on every beat with an accent on beat one when enabled", () => {
    const { clock, kit, transport } = setup(teacher);
    transport.setClick(true);
    transport.play();
    clock.advance(3);
    const clicks = kit.clicks().filter((c) => c.time < clock.now());
    expect(clicks.length).toBe(4);
    expect(clicks.map((c) => c.accent)).toEqual([true, false, false, false]);
  });

  it("halves the remaining spacing after setRate(2)", () => {
    const { clock, kit, transport } = setup(teacher);
    transport.play();
    clock.advance(1);
    const switchAt = clock.now();
    transport.setRate(2);
    clock.advance(3);
    const after = kit.hits().filter((h) => h.drum === "hihat" && h.time > switchAt + LOOKAHEAD + 0.05);
    expect(after.length).toBeGreaterThan(8);
    for (let i = 1; i < after.length; i++) expect(near(after[i]!.time - after[i - 1]!.time, EIGHTH / 2)).toBe(true);
    const before = kit.hits().filter((h) => h.drum === "hihat" && h.time < switchAt);
    for (let i = 1; i < before.length; i++) expect(near(before[i]!.time - before[i - 1]!.time, EIGHTH)).toBe(true);
  });

  it("reports playhead frames while playing and null on stop", () => {
    const { clock, frames, states, transport } = setup(teacher);
    transport.play();
    clock.advance(1.5);
    const live = frames.filter((f): f is PlayheadFrame => f !== null);
    expect(live.length).toBeGreaterThan(0);
    expect(live[0]!.seq).toBe(0);
    expect(live[0]!.bar).toBe(0);
    const last = live[live.length - 1]!;
    expect(last.frac).toBeGreaterThan(0.4);
    expect(last.frac).toBeLessThanOrEqual(0.5);
    for (let i = 1; i < live.length; i++) expect(live[i]!.frac).toBeGreaterThanOrEqual(live[i - 1]!.frac);
    transport.stop();
    expect(frames[frames.length - 1]).toBeNull();
    expect(transport.state).toEqual({ playing: false, countIn: 0, seq: -1, bar: -1 });
    expect(states[states.length - 1]!.playing).toBe(false);
    // Nothing runs after stop.
    const n = frames.length;
    clock.advance(1);
    expect(frames.length).toBe(n);
  });

  it("applies articulation velocities to hits", () => {
    const { clock, kit, transport } = setup(ghost);
    transport.play();
    clock.advance(1);
    const snares = kit.hits().filter((h) => h.drum === "snare");
    expect(snares[0]!.velocity).toBeCloseTo(0.3);   // ghost
    expect(snares[1]!.velocity).toBeCloseTo(1.2);   // accent
    expect(snares[1]!.art).toEqual(["accent"]);
  });

  it("is safe to play, stop and dispose repeatedly and with an empty chart", () => {
    const { clock, kit, transport } = setup(teacher);
    transport.stop();
    transport.play();
    transport.play();
    clock.advance(0.2);
    transport.dispose();
    transport.dispose();
    expect(kit.calls.filter((c) => c.type === "dispose")).toHaveLength(2);
    const empty = setup({ ...teacher, bars: [] });
    empty.transport.play();
    expect(empty.transport.state.playing).toBe(false);
    expect(empty.states).toHaveLength(0);
  });
});
