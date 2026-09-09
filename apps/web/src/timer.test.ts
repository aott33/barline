import { describe, expect, it, vi } from "vitest";
import { DEVICE_KEY, localDay, readPracticeDays, type StorageLike } from "./settings";
import { TIMER_DEFAULT_MINUTES, TIMER_KEY, dismissForgotten, forgottenLine, pauseTimer, readTimer, resetTimer, setTimerTarget, splitByDay, startTimer, subscribeTimer, tickTimer, timerClock, timerDone, timerLine, undoForgotten } from "./timer";

function fakeStorage(seed: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...seed };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}

const T0 = Date.UTC(2026, 8, 9, 10, 0, 0);
const s = () => fakeStorage({ [DEVICE_KEY]: JSON.stringify({ id: "device-me" }) });
const at = (ms: number) => () => ms;
const MIN = 60_000;
const quiet = () => undefined;
const seconds = (storage: StorageLike, chartId: string) => readPracticeDays(storage, chartId).reduce((n, d) => n + d.seconds, 0);

describe("the practice timer", () => {
  it("defaults to ten minutes with nothing running, and remembers any whole minute from 1 to 60", () => {
    const storage = s();
    expect(readTimer(storage)).toEqual({ target: TIMER_DEFAULT_MINUTES, running: null });
    setTimerTarget(storage, 20);
    expect(readTimer(storage).target).toBe(20);
    setTimerTarget(storage, 7);
    expect(readTimer(storage).target).toBe(7);
    setTimerTarget(storage, 500);
    expect(readTimer(storage).target).toBe(60);
    setTimerTarget(storage, 0);
    expect(readTimer(storage).target).toBe(1);
    setTimerTarget(storage, 12.4);
    expect(readTimer(storage).target).toBe(12);
    setTimerTarget(storage, Number.NaN);
    expect(readTimer(storage).target).toBe(12);
    expect(readTimer(fakeStorage({ [TIMER_KEY]: JSON.stringify({ target: 61 }) })).target).toBe(10);
    expect(readTimer(fakeStorage({ [TIMER_KEY]: "{broken" }))).toEqual({ target: 10, running: null });
    expect(readTimer(fakeStorage({ [TIMER_KEY]: JSON.stringify({ target: 15, running: { chartId: "" } }) }))).toEqual({ target: 15, running: null });
    expect(readTimer(null)).toEqual({ target: 10, running: null });
  });

  it("counts from the start, writes each whole minute as it completes and nothing under a minute", () => {
    const storage = s();
    const seen: string[] = [];
    const off = subscribeTimer(() => seen.push("changed"));
    try {
      startTimer(storage, "c1", "Money beat", at(T0));
      expect(readTimer(storage).running).toEqual({ chartId: "c1", chartTitle: "Money beat", banked: 0, segmentStart: T0, written: 0, writes: [], chimed: false });
      tickTimer(storage, at(T0 + 59_000), quiet);
      expect(readPracticeDays(storage, "c1")).toEqual([]);
      tickTimer(storage, at(T0 + MIN), quiet);
      expect(readPracticeDays(storage, "c1")).toMatchObject([{ passes: 0, seconds: 60, bpmLow: null, logged: false, lastAt: T0 + MIN }]);
      // The phone slept: one look after three minutes writes the two minutes it missed at once.
      tickTimer(storage, at(T0 + 3 * MIN + 20_000), quiet);
      expect(seconds(storage, "c1")).toBe(180);
      expect(readTimer(storage).running!.written).toBe(180);
      // Reset writes the leftover seconds and clears the timer.
      resetTimer(storage, at(T0 + 3 * MIN + 45_000));
      expect(seconds(storage, "c1")).toBe(225);
      expect(readTimer(storage)).toEqual({ target: 10, running: null });
      expect(seen.length).toBeGreaterThan(0);
    } finally { off(); }
  });

  it("writes nothing for a timer reset under a minute", () => {
    const storage = s();
    startTimer(storage, "c1", "Money beat", at(T0));
    resetTimer(storage, at(T0 + 40_000));
    expect(readPracticeDays(storage, "c1")).toEqual([]);
    expect(readTimer(storage).running).toBeNull();
    resetTimer(storage, at(T0 + 50_000)); // nothing running: nothing happens
  });

  it("pauses and starts again: paused time does not count, and the line says so", () => {
    const storage = s();
    startTimer(storage, "c1", "Money beat", at(T0));
    pauseTimer(storage, at(T0 + 90_000));
    expect(readTimer(storage).running).toMatchObject({ banked: 90, segmentStart: null });
    expect(timerLine(readTimer(storage), T0 + 90_000)).toBe("8:30 left, paused");
    expect(timerClock(readTimer(storage), T0 + 90_000)).toEqual({ clock: "8:30", label: "10 min, paused" });
    // A tick while paused writes nothing and changes nothing.
    tickTimer(storage, at(T0 + 10 * MIN), quiet);
    expect(readPracticeDays(storage, "c1")).toEqual([]);
    expect(timerLine(readTimer(storage), T0 + 10 * MIN)).toBe("8:30 left, paused");
    // Start on the same chart resumes from where it paused.
    startTimer(storage, "c1", "Money beat", at(T0 + 10 * MIN));
    expect(readTimer(storage).running).toMatchObject({ banked: 90, segmentStart: T0 + 10 * MIN, written: 0 });
    tickTimer(storage, at(T0 + 10 * MIN + 30_000), quiet);
    expect(seconds(storage, "c1")).toBe(120); // 90 banked plus 30, two whole minutes
    expect(timerLine(readTimer(storage), T0 + 10 * MIN + 30_000)).toBe("8:00 left");
    resetTimer(storage, at(T0 + 10 * MIN + 45_000));
    expect(seconds(storage, "c1")).toBe(135);
  });

  it("belongs to one chart: starting on another closes the first and writes its minutes", () => {
    const storage = s();
    startTimer(storage, "c1", "Money beat", at(T0));
    startTimer(storage, "c2", "Half-time feel", at(T0 + 2 * MIN + 30_000));
    expect(seconds(storage, "c1")).toBe(150);
    expect(readTimer(storage).running).toMatchObject({ chartId: "c2", segmentStart: T0 + 2 * MIN + 30_000, banked: 0, written: 0 });
    expect(readPracticeDays(storage, "c2")).toEqual([]);
  });

  it("counts down to the target, then up past it, sounding once at the target and counting on", () => {
    const storage = s();
    setTimerTarget(storage, 5);
    startTimer(storage, "c1", "Money beat", at(T0));
    expect(timerClock(readTimer(storage), T0)).toEqual({ clock: "5:00", label: "5 min" });
    expect(timerClock(readTimer(storage), T0 + 4 * MIN + 59_000)).toEqual({ clock: "0:01", label: "5 min" });
    expect(timerLine(readTimer(storage), T0 + 4 * MIN + 59_000)).toBe("0:01 left");
    expect(timerDone(readTimer(storage), T0 + 4 * MIN + 59_000)).toBe(false);
    const chime = vi.fn();
    tickTimer(storage, at(T0 + 5 * MIN), chime);
    expect(chime).toHaveBeenCalledTimes(1);
    expect(timerClock(readTimer(storage), T0 + 5 * MIN)).toEqual({ clock: "+0:00", label: "5 min done" });
    expect(timerLine(readTimer(storage), T0 + 5 * MIN)).toBe("5 min done, +0:00");
    tickTimer(storage, at(T0 + 6 * MIN), chime);
    expect(chime).toHaveBeenCalledTimes(1);
    expect(timerLine(readTimer(storage), T0 + 7 * MIN + 10_000)).toBe("5 min done, +2:10");
    resetTimer(storage, at(T0 + 7 * MIN + 10_000));
    expect(seconds(storage, "c1")).toBe(430);
    expect(timerLine(readTimer(storage), T0)).toBeNull();
  });

  it("puts each minute on the day it was played, splitting at midnight when the phone slept across it", () => {
    const storage = s();
    // 23:50 local on one day to 00:10 on the next: ten minutes each side.
    const night = new Date(2026, 8, 9, 23, 50).getTime();
    startTimer(storage, "c1", "Money beat", at(night));
    tickTimer(storage, at(night + 20 * MIN), quiet);
    const days = readPracticeDays(storage, "c1");
    expect(days.map((d) => [d.day, d.seconds])).toEqual([["2026-09-10", 600], ["2026-09-09", 600]]);
    expect(splitByDay(night, night + 20 * MIN).map((p) => [localDay(p.at), p.seconds])).toEqual([["2026-09-09", 600], ["2026-09-10", 600]]);
    expect(splitByDay(T0, T0 + 90_000)).toEqual([{ at: T0 + 90_000, seconds: 90 }]);
    expect(splitByDay(T0, T0)).toEqual([]);
  });

  it("stops itself at twice the target, writes those minutes, and can take them back or keep them", () => {
    const storage = s();
    setTimerTarget(storage, 5);
    startTimer(storage, "c1", "Money beat", at(T0));
    tickTimer(storage, at(T0 + 3 * MIN), quiet);
    // Two days later: a forgotten phone, not a session. Ten minutes went on the day it started, no more.
    tickTimer(storage, at(T0 + 48 * 60 * MIN), quiet);
    const state = readTimer(storage);
    expect(state.running).toBeNull();
    expect(state.forgotten).toMatchObject({ chartId: "c1", chartTitle: "Money beat", minutes: 10 });
    expect(seconds(storage, "c1")).toBe(600);
    expect(forgottenLine(state.forgotten!)).toBe("The timer was left running and stopped itself at 10 minutes, twice its target. Those minutes went on the day.");
    expect(timerLine(state, T0)).toBeNull();
    // Take them off: exactly what the timer wrote comes back off the row, and the note goes.
    undoForgotten(storage);
    expect(seconds(storage, "c1")).toBe(0);
    expect(readPracticeDays(storage, "c1")).toEqual([]);
    expect(readTimer(storage).forgotten).toBeUndefined();
    // Or keep them.
    startTimer(storage, "c2", "Half-time feel", at(T0));
    tickTimer(storage, at(T0 + 11 * MIN), quiet);
    expect(readTimer(storage).forgotten).toMatchObject({ chartId: "c2", minutes: 10 });
    dismissForgotten(storage);
    expect(readTimer(storage).forgotten).toBeUndefined();
    expect(seconds(storage, "c2")).toBe(600);
    // A new start clears the note too.
    tickTimer(storage, at(T0 + 11 * MIN), quiet);
  });
});
