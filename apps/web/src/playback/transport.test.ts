import { describe, it, expect } from "vitest";
import type { Chart } from "@barline/chart-schema";
import teacherJson from "@barline/chart-schema/fixtures/teacher-beats.chart.json";
import ghostJson from "@barline/chart-schema/fixtures/example-ghost-groove.chart.json";
import { createTransport, HIDDEN_LOOKAHEAD, LOOKAHEAD, START_LEAD } from "./transport";
import type { PlayheadFrame, TransportState, VisibilitySource } from "./transport";
import type { Kit } from "./kit";
import { createNoopKit } from "./noopKit";
import { fakeClock } from "./fakeClock";

const teacher = teacherJson as Chart; // 6 bars, 4/4, 80 bpm, straight eighths on the hi-hat
const ghost = ghostJson as Chart;     // bars 0-1 repeated 3x, then fill and out; 84 bpm

const EIGHTH = 60 / 80 / 2; // 0.375 s at 80 bpm

function setup(chart: Chart, visibility?: VisibilitySource) {
  const clock = fakeClock();
  const kit = createNoopKit();
  const states: TransportState[] = [];
  const frames: (PlayheadFrame | null)[] = [];
  // Audio time of every scheduled call that was already in the past when it was made.
  const late: number[] = [];
  const watched: Kit = {
    hit(drum, time, velocity, art) { if (time < clock.now() - 1e-9) late.push(time); kit.hit(drum, time, velocity, art); },
    click(time, accent) { if (time < clock.now() - 1e-9) late.push(time); kit.click(time, accent); },
    dispose() { kit.dispose(); },
  };
  const transport = createTransport({
    chart, kit: watched, now: clock.now,
    setInterval: clock.setInterval, clearInterval: clock.clearInterval,
    requestAnimationFrame: clock.requestAnimationFrame, cancelAnimationFrame: clock.cancelAnimationFrame,
    onState: (s) => states.push(s),
    onFrame: (f) => frames.push(f),
    visibility,
  });
  return { clock, kit, states, frames, late, transport };
}

/** A visibility source the test flips by hand. */
function fakeVisibility() {
  let hidden = false;
  let listener: (() => void) | null = null;
  let unsubscribed = 0;
  const source: VisibilitySource = {
    hidden: () => hidden,
    onChange(cb) { listener = cb; return () => { unsubscribed++; listener = null; }; },
  };
  return {
    source,
    set(h: boolean) { hidden = h; listener?.(); },
    get unsubscribed() { return unsubscribed; },
    get listening() { return listener !== null; },
  };
}

const distinctSeqs = (states: TransportState[]) => {
  const seqs = states.filter((s) => s.playing).map((s) => s.seq);
  return seqs.filter((s, i) => i === 0 || s !== seqs[i - 1]);
};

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

  it("restarts from the new loop start, one gap later, when the sounding bar leaves the loop", () => {
    const { clock, kit, states, late, transport } = setup(teacher);
    transport.play();
    clock.advance(1);
    const before = kit.hits();
    const last = before[before.length - 1]!;
    transport.setLoop({ a: 3, b: 4 });
    clock.advance(10);
    const after = kit.hits().slice(before.length);
    // The next item is the bar cue of bar 3, exactly one eighth after the last scheduled hit.
    expect(near(after[0]!.time, last.time + EIGHTH)).toBe(true);
    // Bar 3 of the fixture kicks on eighths 0, 3 and 4 (bar 0 kicks on 0 and 4 only).
    const kicks = after.filter((h) => h.drum === "kick" && h.time < after[0]!.time + 8 * EIGHTH - 1e-6)
      .map((h) => Math.round((h.time - after[0]!.time) / EIGHTH));
    expect(kicks).toEqual([0, 3, 4]);
    const hh = kit.hits().filter((h) => h.drum === "hihat");
    for (let i = 1; i < hh.length; i++) expect(near(hh[i]!.time - hh[i - 1]!.time, EIGHTH)).toBe(true);
    expect(distinctSeqs(states).slice(0, 5)).toEqual([0, 3, 4, 3, 4]);
    expect(late).toEqual([]);
  });

  it("keeps its place in the sounding bar when it is inside the new loop", () => {
    const { clock, kit, states, transport } = setup(teacher);
    transport.play();
    clock.advance(1);
    const n = kit.hits().length;
    const last = kit.hits()[n - 1]!;
    transport.setLoop({ a: 0, b: 1 });
    clock.advance(10);
    expect(near(kit.hits()[n]!.time, last.time + EIGHTH)).toBe(true);
    const hh = kit.hits().filter((h) => h.drum === "hihat");
    for (let i = 1; i < hh.length; i++) expect(near(hh[i]!.time - hh[i - 1]!.time, EIGHTH)).toBe(true);
    expect(distinctSeqs(states).slice(0, 4)).toEqual([0, 1, 0, 1]);
  });

  it("halves the remaining count-in spacing after setRate(2)", () => {
    const { clock, kit, late, transport } = setup(teacher);
    const t0 = clock.now() + START_LEAD;
    const beat = 2 * EIGHTH;
    transport.setCountIn(true);
    transport.play();
    clock.advance(0.5);
    expect(kit.clicks()).toHaveLength(1);
    const switchAt = clock.now();
    transport.setRate(2);
    clock.advance(3);
    const firstHit = kit.hits()[0]!;
    const clicks = kit.clicks().filter((c) => c.time < firstHit.time);
    expect(clicks).toHaveLength(4);
    expect(near(clicks[0]!.time, t0)).toBe(true);
    // The part of the beat already elapsed stays at the old rate; the rest runs at double speed.
    expect(near(clicks[1]!.time, switchAt + (beat - (switchAt - t0)) / 2)).toBe(true);
    expect(near(clicks[2]!.time - clicks[1]!.time, beat / 2)).toBe(true);
    expect(near(clicks[3]!.time - clicks[2]!.time, beat / 2)).toBe(true);
    expect(near(firstHit.time - clicks[3]!.time, beat / 2)).toBe(true);
    expect(late).toEqual([]);
  });

  it("never schedules into the past when setRate runs after the last scheduled item", () => {
    const { clock, kit, late, transport } = setup(teacher);
    transport.play();
    clock.advance(0.2);
    const scheduled = kit.hits();
    const last = scheduled[scheduled.length - 1]!;
    const switchAt = clock.now();
    expect(last.time).toBeLessThan(switchAt);
    transport.setRate(1.5);
    clock.advance(2);
    const after = kit.hits().slice(scheduled.length).filter((h) => h.drum === "hihat");
    expect(after.length).toBeGreaterThan(4);
    // Only the unplayed remainder of the gap is rescaled.
    expect(near(after[0]!.time, switchAt + (EIGHTH - (switchAt - last.time)) / 1.5)).toBe(true);
    for (let i = 1; i < after.length; i++) expect(near(after[i]!.time - after[i - 1]!.time, EIGHTH / 1.5)).toBe(true);
    for (const h of kit.hits()) expect(h.time).toBeGreaterThanOrEqual(switchAt - 0.2 - 1e-9);
    expect(late).toEqual([]);
  });

  it("widens the look-ahead while the page is hidden and narrows it back when shown", () => {
    const vis = fakeVisibility();
    const { clock, kit, transport } = setup(teacher, vis.source);
    const ahead = () => Math.max(...kit.hits().map((h) => h.time)) - clock.now();
    transport.play();
    clock.advance(1);
    expect(ahead()).toBeLessThan(LOOKAHEAD + 1e-9);
    // Hiding fills the wide horizon at once, before any throttled tick.
    vis.set(true);
    expect(ahead()).toBeGreaterThan(HIDDEN_LOOKAHEAD - EIGHTH - 1e-9);
    expect(ahead()).toBeLessThan(HIDDEN_LOOKAHEAD + 1e-9);
    clock.advance(1);
    expect(ahead()).toBeGreaterThan(LOOKAHEAD);
    expect(ahead()).toBeLessThan(HIDDEN_LOOKAHEAD + 1e-9);
    // Back to the short horizon once what was already queued has played.
    vis.set(false);
    clock.advance(HIDDEN_LOOKAHEAD + 0.5);
    expect(ahead()).toBeLessThan(LOOKAHEAD + 1e-9);
    const hh = kit.hits().filter((h) => h.drum === "hihat");
    for (let i = 1; i < hh.length; i++) expect(near(hh[i]!.time - hh[i - 1]!.time, EIGHTH)).toBe(true);
    expect(vis.listening).toBe(true);
    transport.dispose();
    expect(vis.unsubscribed).toBe(1);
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
