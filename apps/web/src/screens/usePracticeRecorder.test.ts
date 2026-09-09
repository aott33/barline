// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, renderHook } from "@testing-library/react";
import type { Chart } from "@barline/chart-schema";
import teacherJson from "@barline/chart-schema/fixtures/teacher-beats.chart.json";
import { createTransport, createNoopKit, type TransportState } from "../playback";
import { fakeClock } from "../playback/fakeClock";
import { PRACTICE_KEY, localDay, readPracticeDays, type CompletedPass, type StorageLike } from "../settings";
import { createPassRecorder, usePracticeRecorder } from "./usePracticeRecorder";

const teacher = teacherJson as Chart; // 6 bars, 4/4, 80 bpm

function fakeStorage(): StorageLike & { data: Record<string, string> } {
  const data: Record<string, string> = {};
  return { data, getItem: (k) => (k in data ? data[k]! : null), setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}

afterEach(cleanup);

describe("createPassRecorder driven by the real transport on a fake clock", () => {
  /** The transport with the recorder wired to its state feed; the wall clock is the audio clock in milliseconds. */
  function setup() {
    const clock = fakeClock();
    const passes: CompletedPass[] = [];
    let bpm = 80;
    const recorder = createPassRecorder({ now: () => clock.now() * 1000, record: (p) => passes.push(p) });
    const transport = createTransport({
      chart: teacher, kit: createNoopKit(), now: clock.now,
      setInterval: clock.setInterval, clearInterval: clock.clearInterval,
      requestAnimationFrame: clock.requestAnimationFrame, cancelAnimationFrame: clock.cancelAnimationFrame,
      onState: (s: TransportState) => recorder.observe(s, bpm),
      onFrame: () => undefined,
    });
    return { clock, passes, transport, setBpm: (b: number) => { bpm = b; } };
  }

  it("records one pass per wrap with its seconds and the tempo it began at, and not the pass Stop cuts short", () => {
    const { clock, passes, transport, setBpm } = setup();
    transport.setLoop({ a: 0, b: 1 }); // two bars of 4/4 at 80 bpm: 6 s a pass
    transport.setCountIn(true);        // four beats: 3 s, and nothing is recorded for them
    transport.play();
    clock.advance(3 + 6 * 2 + 0.1);    // two passes done, the third under way
    expect(passes).toHaveLength(2);
    setBpm(88);                        // the dial moves during pass 3: pass 3 keeps the tempo it began at
    clock.advance(6);
    expect(passes).toHaveLength(3);
    expect(passes.map((p) => p.bpm)).toEqual([80, 80, 80]);
    setBpm(96);
    clock.advance(6 * 2);              // passes 4 and 5 begin at 88 and 96
    expect(passes).toHaveLength(5);
    expect(passes.map((p) => p.bpm)).toEqual([80, 80, 80, 88, 96]);
    for (const p of passes) {
      expect(p.seconds).toBeGreaterThanOrEqual(6 - 0.02);
      expect(p.seconds).toBeLessThanOrEqual(6 + 0.02);
    }
    expect(passes.map((p) => p.at)).toEqual([...passes.map((p) => p.at)].sort((x, y) => x - y));
    clock.advance(2);                  // pass 6 is 2 s in
    transport.stop();
    clock.advance(1);
    expect(passes).toHaveLength(5);    // the cut-short pass did not count
    // Playing again starts a fresh count; the first wrap is a new pass.
    transport.setCountIn(false);
    transport.play();
    clock.advance(6.1);
    expect(passes).toHaveLength(6);
  });

  it("a loop change mid-play forgets the pass in flight and counts the new loop's wraps; whole-chart playback wraps with the chart", () => {
    const { clock, passes, transport } = setup();
    transport.setLoop({ a: 0, b: 1 });
    transport.play();
    clock.advance(6 * 1 + 3);          // one pass done, the second half way
    expect(passes).toHaveLength(1);
    transport.setLoop({ a: 2, b: 3 }); // the counter goes back to 1
    clock.advance(0.5);
    expect(passes).toHaveLength(1);    // the half pass did not count
    clock.advance(6.2);                // the new loop's first wrap
    expect(passes).toHaveLength(2);
    transport.stop();

    const whole = setup();
    whole.transport.play();            // six bars: 18 s a pass, no count-in
    whole.clock.advance(18 * 2 + 0.2);
    expect(whole.passes).toHaveLength(2);
    expect(whole.passes[0]!.seconds).toBeCloseTo(18, 0); // the first pass also carries the 50 ms start lead
  });

  it("shares the time between passes when several wraps arrive in one look, as they do when a hidden tab catches up", () => {
    const passes: CompletedPass[] = [];
    let now = 1_000_000;
    const recorder = createPassRecorder({ now: () => now, record: (p) => passes.push(p) });
    recorder.observe({ playing: true, pass: 0 }, 80); // count-in
    recorder.observe({ playing: true, pass: 1 }, 80);
    now += 12_000;
    recorder.observe({ playing: true, pass: 3 }, 84);
    expect(passes).toEqual([{ seconds: 6, bpm: 80, at: 1_012_000 }, { seconds: 6, bpm: 80, at: 1_012_000 }]);
    recorder.observe({ playing: true, pass: 3 }, 90); // the same pass again, a tempo nudge: nothing
    recorder.observe({ playing: false, pass: 0 }, 90);
    recorder.observe({ playing: false, pass: 0 }, 90);
    expect(passes).toHaveLength(2);
  });
});

describe("usePracticeRecorder", () => {

  const idle: TransportState = { playing: false, countIn: 0, seq: -1, bar: -1, pass: 0 };
  const at = (pass: number, bar = 0): TransportState => ({ playing: true, countIn: 0, seq: bar, bar, pass });

  it("says when a pass could not be kept, which a full device used to swallow", () => {
    const storage = fakeStorage();
    storage.setItem = () => { throw new Error("QuotaExceededError"); };
    const { result, rerender } = renderHook(({ state, bpm }) => usePracticeRecorder("c1", state, bpm, storage), { initialProps: { state: idle, bpm: 80 } });
    expect(result.current).toBe(false);
    rerender({ state: at(1), bpm: 80 });
    rerender({ state: at(2), bpm: 80 });
    expect(result.current).toBe(true);
  });

  it("writes each completed pass into today's row for the chart, and nothing for a pass cut short", () => {
    const storage = fakeStorage();
    const { rerender } = renderHook(({ state, bpm }) => usePracticeRecorder("c1", state, bpm, storage), { initialProps: { state: idle, bpm: 80 } });
    rerender({ state: at(1), bpm: 80 });
    rerender({ state: at(1, 1), bpm: 80 });   // the bar moved, the pass did not
    rerender({ state: at(2), bpm: 84 });      // pass 1 done at 80; pass 2 begins at 84
    rerender({ state: at(3), bpm: 84 });      // pass 2 done at 84
    rerender({ state: idle, bpm: 84 });       // pass 3 cut short
    const rows = readPracticeDays(storage, "c1");
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ chartId: "c1", day: localDay(Date.now()), passes: 2, bpmLow: 80, bpmHigh: 84, bpmLast: 84 });
    expect(rows[0]!.seconds).toBeGreaterThanOrEqual(0);
    expect(Object.keys(JSON.parse(storage.data[PRACTICE_KEY]!))).toEqual(["c1"]);
  });

  it("records the pass and its tempo but none of its seconds while the timer owns the minutes", () => {
    const storage = fakeStorage();
    const { rerender } = renderHook(({ state, bpm, timer }) => usePracticeRecorder("c1", state, bpm, storage, timer), { initialProps: { state: idle, bpm: 80, timer: true } });
    rerender({ state: at(1), bpm: 80, timer: true });
    rerender({ state: at(2), bpm: 80, timer: true });
    rerender({ state: at(3), bpm: 84, timer: false }); // the timer stopped mid-play: this pass's seconds count
    const rows = readPracticeDays(storage, "c1");
    expect(rows[0]).toMatchObject({ passes: 2, seconds: 0, bpmLow: 80, bpmHigh: 80 });
    rerender({ state: at(4), bpm: 84, timer: false });
    expect(readPracticeDays(storage, "c1")[0]).toMatchObject({ passes: 3, bpmHigh: 84 });
  });
});
