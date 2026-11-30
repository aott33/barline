import { describe, it, expect } from "vitest";
import type { Chart } from "@barline/chart-schema";
import teacherJson from "@barline/chart-schema/fixtures/teacher-beats.chart.json";
import ghostJson from "@barline/chart-schema/fixtures/example-ghost-groove.chart.json";
import { createTransport, HIDDEN_LOOKAHEAD, LOOKAHEAD, START_LEAD, MAX_SPOKEN_BEAT, countInTimes } from "./transport";
import type { PlayheadFrame, TransportState, VisibilitySource } from "./transport";
import type { Kit } from "./kit";
import { createNoopKit } from "./noopKit";
import { fakeClock } from "./fakeClock";

const teacher = teacherJson as Chart; // 6 bars, 4/4, 80 bpm, straight eighths on the hi-hat
const ghost = ghostJson as Chart;     // bars 0-1 repeated 3x, then fill and out; 84 bpm

const EIGHTH = 60 / 80 / 2; // 0.375 s at 80 bpm

function setup(chart: Chart, visibility?: VisibilitySource, outputLatency?: () => number) {
  const clock = fakeClock();
  const kit = createNoopKit();
  const states: TransportState[] = [];
  const frames: (PlayheadFrame | null)[] = [];
  // Audio time of every scheduled call that was already in the past when it was made.
  const late: number[] = [];
  const watched: Kit = {
    hit(drum, time, velocity, art) { if (time < clock.now() - 1e-9) late.push(time); kit.hit(drum, time, velocity, art); },
    click(time, accent) { if (time < clock.now() - 1e-9) late.push(time); kit.click(time, accent); },
    say(word, time, accent) { if (time < clock.now() - 1e-9) late.push(time); kit.say(word, time, accent); },
    setGuideLevel(level) { kit.setGuideLevel(level); },
    setDrumLevel(level) { kit.setDrumLevel(level); },
    setDrumLevels(levels) { kit.setDrumLevels(levels); },
    dispose() { kit.dispose(); },
  };
  const counts: (string | null)[] = [];
  // Clock time at which each state in `states` arrived.
  const stamps: number[] = [];
  const transport = createTransport({
    chart, kit: watched, now: clock.now,
    setInterval: clock.setInterval, clearInterval: clock.clearInterval,
    requestAnimationFrame: clock.requestAnimationFrame, cancelAnimationFrame: clock.cancelAnimationFrame,
    onState: (s) => { states.push(s); stamps.push(clock.now()); },
    onFrame: (f) => frames.push(f),
    onCount: (l) => counts.push(l),
    visibility,
    outputLatency,
  });
  return { clock, kit, states, frames, late, counts, transport, stamps };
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

  it("tells each frame which chart bar plays next, through repeats and round the loop back to the top", () => {
    for (const chart of [teacher, ghost]) {
      const { clock, frames, transport } = setup(chart);
      transport.play();
      clock.advance(chart === teacher ? 24 : 40); // more than one full pass
      const live = frames.filter((f): f is PlayheadFrame => f !== null);
      // Every change of bar was announced by the frame before it.
      let changes = 0;
      for (let i = 1; i < live.length; i++) {
        if (live[i]!.seq === live[i - 1]!.seq) continue;
        expect(live[i - 1]!.next).toBe(live[i]!.bar);
        changes++;
      }
      expect(changes).toBeGreaterThan(chart.bars.length);
      // Each frame counts down the seconds to that bar, never below zero, reaching under a frame at the change.
      for (let i = 1; i < live.length; i++) {
        expect(live[i]!.left).toBeGreaterThanOrEqual(0);
        if (live[i]!.seq === live[i - 1]!.seq) expect(live[i]!.left).toBeLessThanOrEqual(live[i - 1]!.left + 1e-9);
        else expect(live[i - 1]!.left).toBeLessThan(0.05);
      }
      // The last bar points back at the first, so the view can turn to the top before the loop wraps.
      const last = live.find((f) => f.bar === chart.bars.length - 1)!;
      expect(last.next).toBe(0);
      // A repeat sends the bar before the closing sign back to the opening one until the passes are done.
      if (chart === ghost) expect(live.filter((f) => f.bar === 1).map((f) => f.next).some((n) => n === 0)).toBe(true);
    }
  });

  it("loops two beats inside one bar, wrapping every 1.5 s", () => {
    const { clock, kit, states, frames, late, transport } = setup(teacher);
    const t0 = clock.now() + START_LEAD;
    transport.setLoop({ a: 1, b: 1, aBeat: 1, bBeat: 3 });
    transport.setCountMode("click");
    transport.play();
    clock.advance(4.6);
    // Bar 1, beats 2 and 3: eighths 2..5 of the bar. Hi-hat on all four, snare on 2, kicks on 4 and 5.
    const pass = kit.hits().filter((h) => h.time < t0 + 1.5 - 1e-6);
    expect(pass.filter((h) => h.drum === "hihat").map((h) => Math.round((h.time - t0) / EIGHTH))).toEqual([0, 1, 2, 3]);
    expect(pass.filter((h) => h.drum === "snare").map((h) => Math.round((h.time - t0) / EIGHTH))).toEqual([0]);
    expect(pass.filter((h) => h.drum === "kick").map((h) => Math.round((h.time - t0) / EIGHTH))).toEqual([2, 3]);
    expect(near(pass[0]!.time, t0)).toBe(true);
    // Three passes so far, each 1.5 s, and the fourth begins on time.
    const hh = kit.hits().filter((h) => h.drum === "hihat");
    expect(hh.filter((h) => h.time < t0 + 4.5 - 1e-6)).toHaveLength(12);
    expect(near(hh[4]!.time, t0 + 1.5)).toBe(true);
    expect(near(hh[8]!.time, t0 + 3)).toBe(true);
    expect(near(hh[12]!.time, t0 + 4.5)).toBe(true);
    // Clicks only on the beats inside the range, never an accent (beat one is outside).
    const clicks = kit.clicks().filter((c) => c.time < t0 + 3 - 1e-6);
    expect(clicks.map((c) => Math.round((c.time - t0) / EIGHTH))).toEqual([0, 2, 4, 6]);
    expect(clicks.every((c) => !c.accent)).toBe(true);
    // Only bar 1 sounds, and the playhead runs from a quarter to three quarters of the bar.
    expect(new Set(states.filter((s) => s.playing).map((s) => s.bar))).toEqual(new Set([1]));
    const live = frames.filter((f): f is PlayheadFrame => f !== null);
    expect(live.every((f) => f.bar === 1 && f.seq === 1)).toBe(true);
    expect(live[0]!.frac).toBeGreaterThanOrEqual(0.25);
    expect(live[0]!.frac).toBeLessThan(0.3);
    expect(Math.max(...live.map((f) => f.frac))).toBeLessThanOrEqual(0.75 + 1e-9);
    expect(Math.max(...live.map((f) => f.frac))).toBeGreaterThan(0.7);
    expect(late).toEqual([]);
  });

  it("places the first hit of a beat loop after the count-in", () => {
    const { clock, kit, transport } = setup(teacher);
    const t0 = clock.now() + START_LEAD;
    transport.setLoop({ a: 1, b: 1, aBeat: 1, bBeat: 3 });
    transport.setCountIn(true);
    transport.play();
    clock.advance(5);
    const clicks = kit.clicks();
    expect(clicks).toHaveLength(4);
    clicks.forEach((c, k) => expect(near(c.time, t0 + k * 2 * EIGHTH)).toBe(true));
    const first = kit.hits()[0]!;
    expect(near(first.time, t0 + 4 * 2 * EIGHTH)).toBe(true);
    expect(first.drum).toBe("hihat");
    expect(kit.hits().filter((h) => h.time < first.time + 1.5 - 1e-6 && h.drum === "hihat")).toHaveLength(4);
  });

  it("loops across a bar line from beat 3 of bar 1 to the end of beat 1 of bar 2", () => {
    const { clock, kit, states, frames, late, transport } = setup(teacher);
    const t0 = clock.now() + START_LEAD;
    transport.setLoop({ a: 0, aBeat: 2, b: 1, bBeat: 1 });
    transport.play();
    clock.advance(5);
    // Bar 0 eighths 4..7 then bar 1 eighths 0..1: six hi-hats, 2.25 s per pass.
    const hh = kit.hits().filter((h) => h.drum === "hihat");
    expect(hh.filter((h) => h.time < t0 + 2.25 - 1e-6)).toHaveLength(6);
    for (let i = 1; i < hh.length; i++) expect(near(hh[i]!.time - hh[i - 1]!.time, EIGHTH)).toBe(true);
    expect(near(hh[6]!.time, t0 + 2.25)).toBe(true);
    // Bar 0 second half: kick, -, snare, -; bar 1 first beat: kick, -.
    const pass = kit.hits().filter((h) => h.time < t0 + 2.25 - 1e-6 && h.drum !== "hihat")
      .map((h) => `${h.drum}@${Math.round((h.time - t0) / EIGHTH)}`);
    expect(pass).toEqual(["kick@0", "snare@2", "kick@4"]);
    expect(distinctSeqs(states).slice(0, 4)).toEqual([0, 1, 0, 1]);
    // The playhead starts half way through bar 0 and ends a quarter of the way through bar 1.
    const live = frames.filter((f): f is PlayheadFrame => f !== null);
    const inBar0 = live.filter((f) => f.bar === 0), inBar1 = live.filter((f) => f.bar === 1);
    expect(Math.min(...inBar0.map((f) => f.frac))).toBeGreaterThanOrEqual(0.5);
    expect(Math.max(...inBar0.map((f) => f.frac))).toBeLessThanOrEqual(1);
    expect(Math.min(...inBar1.map((f) => f.frac))).toBeGreaterThanOrEqual(0);
    expect(Math.max(...inBar1.map((f) => f.frac))).toBeLessThanOrEqual(0.25 + 1e-9);
    expect(Math.max(...inBar1.map((f) => f.frac))).toBeGreaterThan(0.2);
    expect(late).toEqual([]);
  });

  it("treats spelled-out default beats like a whole-bar loop", () => {
    const whole = setup(teacher), spelled = setup(teacher);
    whole.transport.setLoop({ a: 2, b: 3 });
    spelled.transport.setLoop({ a: 2, b: 3, aBeat: 0, bBeat: 4 });
    whole.transport.play();
    spelled.transport.play();
    whole.clock.advance(7);
    spelled.clock.advance(7);
    expect(spelled.kit.calls).toEqual(whole.kit.calls);
    expect(spelled.states).toEqual(whole.states);
  });

  it("halves the spacing of a beat loop after setRate(2) and keeps the loop length in chart time", () => {
    const { clock, kit, late, transport } = setup(teacher);
    const t0 = clock.now() + START_LEAD;
    transport.setLoop({ a: 1, b: 1, aBeat: 1, bBeat: 3 });
    transport.play();
    clock.advance(1.5 + 0.2);
    const switchAt = clock.now();
    transport.setRate(2);
    clock.advance(3);
    const hh = kit.hits().filter((h) => h.drum === "hihat");
    const after = hh.filter((h) => h.time > switchAt + LOOKAHEAD + 0.05);
    expect(after.length).toBeGreaterThan(8);
    // Within a pass hits are one eighth apart at the new rate; the wrap gap is also one eighth (the loop is 4 eighths long).
    for (let i = 1; i < after.length; i++) expect(near(after[i]!.time - after[i - 1]!.time, EIGHTH / 2)).toBe(true);
    expect(near(hh[4]!.time, t0 + 1.5)).toBe(true);
    expect(late).toEqual([]);
  });

  it("cuts every playing of a repeated bar, not only the last", () => {
    const { clock, kit, states, late, transport } = setup(ghost);
    const t0 = clock.now() + START_LEAD;
    const BAR84 = (60 / 84) * 4;
    // Bars 0 and 1 are the 3x passage, so this loop holds the repeat rather than cutting it and
    // bar 1 comes round three times. Cutting only the last playing left the two before it whole.
    transport.setLoop({ a: 0, b: 1, bBeat: 2 });
    transport.play();
    clock.advance(BAR84 * 6);
    // Each way round is bar 0 whole then the front half of bar 1, so 1.5 bars, three times a pass.
    const times = kit.hits().map((h) => +((h.time - t0) / BAR84).toFixed(4));
    const first = times.filter((x) => x < 1.5 - 1e-9);
    expect(first.length).toBeGreaterThan(0);
    for (let round = 1; round < 3; round++) {
      const at = times.filter((x) => x >= round * 1.5 - 1e-9 && x < (round + 1) * 1.5 - 1e-9)
        .map((x) => +(x - round * 1.5).toFixed(4));
      expect(at).toEqual(first);
    }
    // Nothing from the back half of bar 1 sounds on any of the three playings.
    const inBarOne = times.map((x) => x % 1.5).filter((x) => x >= 1 - 1e-9);
    expect(inBarOne.every((x) => x < 1.5 - 1e-9)).toBe(true);
    expect(new Set(states.filter((s) => s.playing).map((s) => s.bar))).toEqual(new Set([0, 1]));
    expect(late).toEqual([]);
  });

  it("counts a pass for each way round a loop that cuts into a repeat, and one for a loop that holds it", () => {
    const BAR84 = (60 / 84) * 4;
    const gap = (loop: { a: number; b: number }) => {
      const { clock, states, stamps, transport } = setup(ghost);
      transport.setLoop(loop);
      transport.play();
      clock.advance(BAR84 * 14);
      const starts: number[] = [];
      let seen = 0;
      states.forEach((s, i) => { if (s.playing && s.pass > seen) { seen = s.pass; starts.push(stamps[i]!); } });
      // Between the second and the third: the first carries the count-in's lead.
      return +((starts[2]! - starts[1]!) / BAR84).toFixed(2);
    };
    // Bar 0 alone is inside the 3x passage, so the drummer has overridden the chart's form for it:
    // one bar played is one pass, and ten times round reads ten rather than three.
    expect(gap({ a: 0, b: 0 })).toBe(1);
    // Bars 0 to 1 are the whole passage, so it plays as written and the three times through are one pass.
    expect(gap({ a: 0, b: 1 })).toBe(6);
  });

  it("moves into a beat loop mid-play without a gap and back out again", () => {
    const { clock, kit, states, late, transport } = setup(teacher);
    transport.play();
    clock.advance(1);
    const n = kit.hits().length;
    const last = kit.hits()[n - 1]!;
    // Bar 0 is sounding; trimming it to beats 2..3 keeps the place, the next item is one eighth later.
    transport.setLoop({ a: 0, b: 0, aBeat: 1, bBeat: 3 });
    clock.advance(4);
    const after = kit.hits().slice(n);
    expect(near(after[0]!.time, last.time + EIGHTH)).toBe(true);
    const hh = kit.hits().filter((h) => h.drum === "hihat");
    for (let i = 1; i < hh.length; i++) expect(near(hh[i]!.time - hh[i - 1]!.time, EIGHTH)).toBe(true);
    // Every later pass is beats 2 and 3 only: the kick on eighth 4 sounds, the kick on eighth 0 never does again.
    const kicks = after.filter((h) => h.drum === "kick" && h.time > after[0]!.time + 1.5);
    expect(kicks.length).toBeGreaterThan(0);
    const m = kit.hits().length;
    const lastIn = kit.hits()[m - 1]!;
    transport.setLoop(null);
    clock.advance(4);
    const out = kit.hits().slice(m);
    expect(near(out[0]!.time, lastIn.time + EIGHTH)).toBe(true);
    const hh2 = kit.hits().filter((h) => h.drum === "hihat");
    for (let i = 1; i < hh2.length; i++) expect(near(hh2[i]!.time - hh2[i - 1]!.time, EIGHTH)).toBe(true);
    expect(new Set(states.filter((s) => s.playing).map((s) => s.bar)).size).toBeGreaterThan(1);
    expect(late).toEqual([]);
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
    // Count-in ticks are not the metronome: no further clicks in "off" mode.
    expect(kit.clicks().length).toBe(4);
  });

  it("counts in and clicks on the beat groups in compound and odd meters, never on the eighths", () => {
    // 12/8 at dotted quarter 64: four beats a bar (M3-65), a four-click count-in of one bar.
    expect(countInTimes({ num: 12, den: 8 }, 3.75)).toEqual([-3.75, -2.8125, -1.875, -0.9375]);
    // 6/8: two beats a bar, so the count-in is two bars (1 2 1 2), never two clicks alone.
    expect(countInTimes({ num: 6, den: 8 }, 1.5)).toEqual([-3, -2.25, -1.5, -0.75]);
    // 2/4 the same way; 3/4 is one bar of three; 7/8 as 2+2+3 is three uneven clicks.
    expect(countInTimes({ num: 2, den: 4 }, 1.5)).toEqual([-3, -2.25, -1.5, -0.75]);
    expect(countInTimes({ num: 3, den: 4 }, 3)).toEqual([-3, -2, -1]);
    const seven = countInTimes({ num: 7, den: 8, beaming: [2, 2, 3] }, 3.5);
    expect(seven.map((s) => Number(s.toFixed(3)))).toEqual([-3.5, -2.5, -1.5]);
  });

  it("clicks four times a bar in 12/8, on the dotted quarters", () => {
    const twelve: Chart = { ...teacher, timeSignature: { num: 12, den: 8 }, tempo: { bpm: 64, unit: "1/4", dots: 1 }, bars: [{ voices: [{ stem: "up", events: Array.from({ length: 12 }, () => ({ dur: "1/8" as const, notes: [{ drum: "hihat" }] })) }] }] };
    const { clock, kit, transport } = setup(twelve);
    transport.setCountMode("click");
    transport.play();
    clock.advance(3.7);
    const clicks = kit.clicks().filter((c) => c.time < clock.now());
    expect(clicks.length).toBe(4);
    expect(clicks.map((c) => c.accent)).toEqual([true, false, false, false]);
  });

  it("clicks on every beat with an accent on beat one when enabled", () => {
    const { clock, kit, transport } = setup(teacher);
    transport.setCountMode("click");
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

  it("moves the bar on screen when the sound reaches the ear, not when it was scheduled", () => {
    // play() reports the first bar at once; the second bar's report is the one the clock times.
    const firstBar = (h: ReturnType<typeof setup>) => h.stamps[h.states.findIndex((s) => s.playing && s.seq === 1)]!;
    const plain = setup(teacher);
    const late = setup(teacher, undefined, () => 0.1);
    plain.transport.play();
    late.transport.play();
    plain.clock.advance(3.5);
    late.clock.advance(3.5);
    // The screen waits for the phone's output delay; the sound itself is scheduled at the same audio times.
    expect(firstBar(late) - firstBar(plain)).toBeCloseTo(0.1, 1);
    expect(late.kit.hits()[0]!.time).toBeCloseTo(plain.kit.hits()[0]!.time);
    expect(late.late).toEqual([]);
    // A frame at the same clock time sits earlier in the bar by the same delay.
    const at = (h: ReturnType<typeof setup>) => h.frames.filter((f): f is PlayheadFrame => f !== null).pop()!.frac;
    expect(at(plain) - at(late)).toBeCloseTo(0.1 / 3, 1);
    // Nonsense from the context (NaN, negative, a second) is bounded or ignored.
    for (const bad of [Number.NaN, -1, () => { throw new Error("no"); }] as const) {
      const h = setup(teacher, undefined, typeof bad === "function" ? bad : () => bad);
      h.transport.play();
      h.clock.advance(3.5);
      expect(firstBar(h)).toBeCloseTo(firstBar(plain), 2);
    }
    const huge = setup(teacher, undefined, () => 5);
    huge.transport.play();
    huge.clock.advance(4);
    expect(firstBar(huge) - firstBar(plain)).toBeCloseTo(0.5, 1);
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
    expect(transport.state).toEqual({ playing: false, countIn: 0, seq: -1, bar: -1, pass: 0 });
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

describe("pass counter", () => {
  /** Clock time at which the state first reported each pass number, in order of first appearance. */
  const passStarts = (states: TransportState[], stamps: number[]) => {
    const out: { pass: number; at: number }[] = [];
    states.forEach((s, i) => { if (s.playing && !out.some((o) => o.pass === s.pass)) out.push({ pass: s.pass, at: stamps[i]! }); });
    return out;
  };
  const STEP = 0.005; // the fake clock's frame step: a cue is seen within one step of its audio time

  it("starts at 1 when the first pass begins after the count-in and steps up exactly at each wrap", () => {
    const { clock, states, stamps, transport } = setup(teacher);
    const t0 = clock.now() + START_LEAD;
    transport.setLoop({ a: 0, b: 1 }); // two bars of 4/4 at 80 bpm: 6 s a pass
    transport.setCountIn(true);        // four beats: 3 s
    transport.play();
    expect(transport.state.pass).toBe(0);
    clock.advance(3 + 6 * 3 + 0.5);
    const starts = passStarts(states, stamps);
    expect(starts.map((p) => p.pass)).toEqual([0, 1, 2, 3, 4]);
    // The count-in reports pass 0; pass 1 arrives with the first bar, then one more every 6 s.
    for (const [pass, expected] of [[1, 3], [2, 9], [3, 15], [4, 21]] as const) {
      const at = starts.find((p) => p.pass === pass)!.at - t0;
      expect(at, `pass ${pass}`).toBeGreaterThanOrEqual(expected - 1e-9);
      expect(at, `pass ${pass}`).toBeLessThanOrEqual(expected + STEP + 1e-9);
    }
    // The pass never goes down while playing and stop takes it back to 0.
    const live = states.filter((s) => s.playing).map((s) => s.pass);
    for (let i = 1; i < live.length; i++) expect(live[i]).toBeGreaterThanOrEqual(live[i - 1]!);
    transport.stop();
    expect(transport.state.pass).toBe(0);
    expect(states[states.length - 1]!.pass).toBe(0);
  });

  it("counts whole-chart playback too, wrapping with the chart", () => {
    const { clock, states, stamps, transport } = setup(teacher); // six bars: 18 s
    const t0 = clock.now() + START_LEAD;
    transport.play();
    expect(transport.state.pass).toBe(1);
    clock.advance(18 * 2 + 0.5);
    const starts = passStarts(states, stamps);
    expect(starts.map((p) => p.pass)).toEqual([1, 2, 3]);
    expect(starts[1]!.at - t0).toBeGreaterThanOrEqual(18 - 1e-9);
    expect(starts[1]!.at - t0).toBeLessThanOrEqual(18 + STEP + 1e-9);
    expect(starts[2]!.at - t0).toBeGreaterThanOrEqual(36 - 1e-9);
    expect(starts[2]!.at - t0).toBeLessThanOrEqual(36 + STEP + 1e-9);
  });

  it("goes back to 1 when the loop changes mid-play, then counts the new loop's wraps", () => {
    const { clock, states, stamps, transport } = setup(teacher);
    transport.setLoop({ a: 0, b: 1 });
    transport.play();
    clock.advance(13); // 6 s a pass: into the third pass
    expect(transport.state.pass).toBe(3);
    const n = states.length;
    transport.setLoop({ a: 2, b: 3 });
    expect(transport.state.pass).toBe(1);
    expect(states[n]!.pass).toBe(1);
    // Nothing already queued from the old loop reports the old count.
    clock.advance(0.5);
    for (const s of states.slice(n)) expect(s.pass).toBe(1);
    // The new loop's first bar cue is one gap after the switch; its first wrap comes 6 s after that.
    const switched = states.slice(n).find((s) => s.bar === 2)!;
    const firstBar2 = stamps[states.indexOf(switched)]!;
    clock.advance(12);
    const later = states.slice(n);
    const stampsLater = stamps.slice(n);
    const pass2 = later.findIndex((s) => s.pass === 2);
    expect(pass2).toBeGreaterThan(0);
    expect(stampsLater[pass2]! - firstBar2).toBeGreaterThanOrEqual(6 - STEP - 1e-9);
    expect(stampsLater[pass2]! - firstBar2).toBeLessThanOrEqual(6 + STEP + 1e-9);
    expect(new Set(later.map((s) => s.bar))).toEqual(new Set([0, 2, 3]));
    // Turning the loop off mid-play resets too, even while counting in.
    transport.stop();
    transport.setCountIn(true);
    transport.play();
    clock.advance(1);
    expect(transport.state.pass).toBe(0);
    transport.setLoop(null);
    expect(transport.state.pass).toBe(0);
    clock.advance(2.5);
    expect(transport.state.pass).toBe(1);
  });
});

describe("count modes", () => {
  const QUARTER84 = 60 / 84;
  /** Spoken words before `until`, as "word@beats" with the offset in the given unit, plus the accent flags. */
  const spokenUpTo = (kit: ReturnType<typeof createNoopKit>, t0: number, until: number, unit: number) =>
    kit.says().filter((c) => c.time < t0 + until - 1e-6).map((c) => `${c.word}@${Math.round(((c.time - t0) / unit) * 12) / 12}`);

  it("speaks the beat numbers in beats mode and nothing else", () => {
    const { clock, kit, late, transport } = setup(teacher);
    const t0 = clock.now() + START_LEAD;
    transport.setCountMode("beats");
    transport.play();
    clock.advance(6.1);
    expect(spokenUpTo(kit, t0, 6, 2 * EIGHTH)).toEqual(["1@0", "2@1", "3@2", "4@3", "1@4", "2@5", "3@6", "4@7"]);
    expect(kit.says().slice(0, 8).map((c) => c.accent)).toEqual([true, false, false, false, true, false, false, false]);
    expect(kit.clicks()).toHaveLength(0);
    expect(late).toEqual([]);
  });

  it("speaks the written counts of straight eighths: 1 + 2 + 3 + 4 +", () => {
    const { clock, kit, transport } = setup(teacher);
    const t0 = clock.now() + START_LEAD;
    transport.setCountMode("counts");
    transport.play();
    clock.advance(3.1);
    const says = kit.says().filter((c) => c.time < t0 + 3 - 1e-6);
    expect(says.map((c) => c.word)).toEqual(["1", "+", "2", "+", "3", "+", "4", "+"]);
    says.forEach((c, k) => expect(near(c.time, t0 + k * EIGHTH)).toBe(true));
    expect(near(says[1]!.time, t0 + 0.375)).toBe(true);
    expect(near(says[2]!.time, t0 + 0.75)).toBe(true);
    expect(says.map((c) => c.accent)).toEqual([true, false, false, false, false, false, false, false]);
    expect(kit.clicks()).toHaveLength(0);
  });

  it("speaks 1 e + a on a beat with sixteenths and 4 + where there are none", () => {
    const { clock, kit, late, transport } = setup(ghost);
    const t0 = clock.now() + START_LEAD;
    transport.setLoop({ a: 0, b: 0 });
    transport.setCountMode("counts");
    transport.play();
    clock.advance(4 * QUARTER84 + 0.1);
    expect(spokenUpTo(kit, t0, 4 * QUARTER84, QUARTER84)).toEqual([
      "1@0", "e@0.25", "+@0.5", "a@0.75",
      "2@1", "e@1.25", "+@1.5", "a@1.75",
      "3@2", "e@2.25", "+@2.5", "a@2.75",
      "4@3", "+@3.5",
    ]);
    expect(late).toEqual([]);
  });

  it("speaks 2 trip let at exact thirds on the triplet beats", () => {
    const { clock, kit, late, transport } = setup(ghost);
    const t0 = clock.now() + START_LEAD;
    transport.setLoop({ a: 2, b: 2 });
    transport.setCountMode("counts");
    transport.play();
    clock.advance(4 * QUARTER84 + 0.1);
    const words = spokenUpTo(kit, t0, 4 * QUARTER84, QUARTER84);
    expect(words.slice(0, 5)).toEqual(["1@0", "+@0.5", "2@1", `trip@${4 / 3}`, `let@${5 / 3}`]);
    // The fixture's fill bar has triplets on beats 2 and 3 and a tremolo quarter on beat 4,
    // so beat 4 counts as a bare "4": nothing shorter than a quarter happens in it.
    expect(words.slice(5)).toEqual([`3@2`, `trip@${7 / 3}`, `let@${8 / 3}`, "4@3"]);
    const trip = kit.says().find((c) => c.word === "trip")!;
    expect(near(trip.time, t0 + QUARTER84 * (4 / 3))).toBe(true);
    expect(late).toEqual([]);
  });

  it("speaks the count-in in spoken modes and clicks it in off and click modes", () => {
    for (const mode of ["beats", "counts"] as const) {
      const { clock, kit, transport } = setup(teacher);
      const t0 = clock.now() + START_LEAD;
      transport.setCountIn(true);
      transport.setCountMode(mode);
      transport.play();
      clock.advance(3.2);
      const first = kit.hits()[0]!;
      const says = kit.says().filter((c) => c.time < first.time);
      expect(says.map((c) => c.word), mode).toEqual(["1", "2", "3", "4"]);
      expect(says.map((c) => c.accent), mode).toEqual([true, false, false, false]);
      says.forEach((c, k) => expect(near(c.time, t0 + k * 2 * EIGHTH)).toBe(true));
      expect(kit.clicks().filter((c) => c.time < first.time), mode).toHaveLength(0);
    }
    for (const mode of ["off", "click"] as const) {
      const { clock, kit, transport } = setup(teacher);
      transport.setCountIn(true);
      transport.setCountMode(mode);
      transport.play();
      clock.advance(3.2);
      const first = kit.hits()[0]!;
      expect(kit.clicks().filter((c) => c.time < first.time), mode).toHaveLength(4);
      expect(kit.says(), mode).toHaveLength(0);
    }
  });

  it("reports each count word as the clock reaches it, in click mode too, and null on stop", () => {
    const { clock, counts, transport } = setup(teacher);
    transport.setCountMode("counts");
    transport.play();
    clock.advance(1.6);
    expect(counts).toEqual(["1", "+", "2", "+", "3"]);
    transport.stop();
    expect(counts[counts.length - 1]).toBeNull();
    const click = setup(teacher);
    click.transport.setCountMode("click");
    click.transport.play();
    click.clock.advance(1.6);
    expect(click.counts).toEqual(["1", "2", "3"]);
    const off = setup(teacher);
    off.transport.play();
    off.clock.advance(1.6);
    expect(off.counts).toEqual([]);
  });

  it("falls back to the click for beats past the last voice clip", () => {
    const rests = Array.from({ length: 16 }, () => ({ dur: "1/4" as const, rest: true }));
    const wide: Chart = { ...teacher, timeSignature: { num: 16, den: 4 }, bars: [{ voices: [{ stem: "up", events: rests }] }] };
    const { clock, kit, transport } = setup(wide);
    const t0 = clock.now() + START_LEAD;
    transport.setCountMode("beats");
    transport.play();
    clock.advance(16 * 0.75 - 0.1);
    const pass = (c: { time: number }) => c.time < t0 + 16 * 0.75 - 1e-6;
    expect(kit.says().filter(pass).map((c) => c.word)).toEqual(Array.from({ length: MAX_SPOKEN_BEAT }, (_, i) => String(i + 1)));
    expect(kit.clicks().filter(pass)).toHaveLength(16 - MAX_SPOKEN_BEAT);
    expect(kit.clicks().filter(pass).every((c) => !c.accent)).toBe(true);
  });

  it("switches modes mid-play without touching the drum hits", () => {
    const { clock, kit, transport } = setup(teacher);
    transport.play();
    clock.advance(1);
    transport.setCountMode("beats");
    clock.advance(1);
    transport.setCountMode("off");
    clock.advance(1);
    expect(kit.says().length).toBeGreaterThan(0);
    expect(kit.says().length).toBeLessThan(4);
    const hh = kit.hits().filter((h) => h.drum === "hihat");
    for (let i = 1; i < hh.length; i++) expect(near(hh[i]!.time - hh[i - 1]!.time, EIGHTH)).toBe(true);
  });
});
