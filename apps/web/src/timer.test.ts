import { describe, expect, it, vi } from "vitest";
import { DEVICE_KEY, localDay, readPracticeDays, type StorageLike } from "./settings";
import { TIMER_DEFAULT_MINUTES, TIMER_KEY, TIMER_MAX_SECONDS, dismissForgotten, readTimer, setTimerTarget, splitByDay, startTimer, stopTimer, subscribeTimer, tickTimer, timerDone, timerLine } from "./timer";

function fakeStorage(seed: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...seed };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}

const T0 = Date.UTC(2026, 8, 9, 10, 0, 0);
const s = () => fakeStorage({ [DEVICE_KEY]: JSON.stringify({ id: "device-me" }) });
const at = (ms: number) => () => ms;
const MIN = 60_000;

describe("the practice timer", () => {
  it("defaults to ten minutes with nothing running, and remembers any whole minute from 1 to 120", () => {
    const storage = s();
    expect(readTimer(storage)).toEqual({ target: TIMER_DEFAULT_MINUTES, running: null });
    setTimerTarget(storage, 20);
    expect(readTimer(storage).target).toBe(20);
    setTimerTarget(storage, 7);
    expect(readTimer(storage).target).toBe(7);
    setTimerTarget(storage, 500);
    expect(readTimer(storage).target).toBe(120);
    setTimerTarget(storage, 0);
    expect(readTimer(storage).target).toBe(1);
    setTimerTarget(storage, 12.4);
    expect(readTimer(storage).target).toBe(12);
    setTimerTarget(storage, Number.NaN);
    expect(readTimer(storage).target).toBe(12);
    expect(readTimer(fakeStorage({ [TIMER_KEY]: JSON.stringify({ target: 121 }) })).target).toBe(10);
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
      expect(readTimer(storage).running).toEqual({ chartId: "c1", chartTitle: "Money beat", startedAt: T0, written: 0, chimed: false });
      tickTimer(storage, at(T0 + 59_000), () => undefined);
      expect(readPracticeDays(storage, "c1")).toEqual([]);
      tickTimer(storage, at(T0 + MIN), () => undefined);
      expect(readPracticeDays(storage, "c1")).toMatchObject([{ passes: 0, seconds: 60, bpmLow: null, logged: false, lastAt: T0 + MIN }]);
      // The phone slept: one look after three minutes writes the two minutes it missed at once.
      tickTimer(storage, at(T0 + 3 * MIN + 20_000), () => undefined);
      expect(readPracticeDays(storage, "c1")[0]!.seconds).toBe(180);
      expect(readTimer(storage).running!.written).toBe(180);
      // Stop writes the leftover seconds and clears the timer.
      stopTimer(storage, at(T0 + 3 * MIN + 45_000));
      expect(readPracticeDays(storage, "c1")[0]!.seconds).toBe(225);
      expect(readTimer(storage).running).toBeNull();
      expect(readTimer(storage).target).toBe(10);
      expect(seen.length).toBeGreaterThan(0);
    } finally { off(); }
  });

  it("writes nothing for a timer stopped under a minute", () => {
    const storage = s();
    startTimer(storage, "c1", "Money beat", at(T0));
    stopTimer(storage, at(T0 + 40_000));
    expect(readPracticeDays(storage, "c1")).toEqual([]);
    expect(readTimer(storage).running).toBeNull();
    stopTimer(storage, at(T0 + 50_000)); // nothing running: nothing happens
  });

  it("belongs to one chart: starting on another stops the first and writes its minutes", () => {
    const storage = s();
    startTimer(storage, "c1", "Money beat", at(T0));
    startTimer(storage, "c2", "Half-time feel", at(T0 + 2 * MIN + 30_000));
    expect(readPracticeDays(storage, "c1")[0]!.seconds).toBe(150);
    expect(readTimer(storage).running).toMatchObject({ chartId: "c2", startedAt: T0 + 2 * MIN + 30_000, written: 0 });
    expect(readPracticeDays(storage, "c2")).toEqual([]);
  });

  it("says the minutes so far, then that the target is done, sounding once and counting on", () => {
    const storage = s();
    setTimerTarget(storage, 5);
    startTimer(storage, "c1", "Money beat", at(T0));
    expect(timerLine(readTimer(storage), T0 + 4 * MIN + 59_000)).toBe("4 of 5 min");
    expect(timerDone(readTimer(storage), T0 + 4 * MIN + 59_000)).toBe(false);
    const chime = vi.fn();
    tickTimer(storage, at(T0 + 5 * MIN), chime);
    expect(chime).toHaveBeenCalledTimes(1);
    expect(timerLine(readTimer(storage), T0 + 5 * MIN)).toBe("5 minutes done.");
    tickTimer(storage, at(T0 + 6 * MIN), chime);
    expect(chime).toHaveBeenCalledTimes(1);
    expect(timerLine(readTimer(storage), T0 + 7 * MIN + 10_000)).toBe("5 minutes done.");
    stopTimer(storage, at(T0 + 7 * MIN + 10_000));
    expect(readPracticeDays(storage, "c1")[0]!.seconds).toBe(430);
    expect(timerLine(readTimer(storage), T0)).toBeNull();
  });

  it("puts each minute on the day it was played, splitting at midnight when the phone slept across it", () => {
    const storage = s();
    // 23:50 local on one day to 00:10 on the next: ten minutes each side.
    const night = new Date(2026, 8, 9, 23, 50).getTime();
    startTimer(storage, "c1", "Money beat", at(night));
    tickTimer(storage, at(night + 20 * MIN), () => undefined);
    const days = readPracticeDays(storage, "c1");
    expect(days.map((d) => [d.day, d.seconds])).toEqual([["2026-09-10", 600], ["2026-09-09", 600]]);
    expect(splitByDay(night, night + 20 * MIN).map((p) => [localDay(p.at), p.seconds])).toEqual([["2026-09-09", 600], ["2026-09-10", 600]]);
    expect(splitByDay(T0, T0 + 90_000)).toEqual([{ at: T0 + 90_000, seconds: 90 }]);
    expect(splitByDay(T0, T0)).toEqual([]);
  });

  it("stops itself after four hours, writes the four hours and says so until OK or the next start", () => {
    const storage = s();
    startTimer(storage, "c1", "Money beat", at(T0));
    tickTimer(storage, at(T0 + 10 * MIN), () => undefined);
    // Two days later: a forgotten phone, not a session.
    tickTimer(storage, at(T0 + 48 * 60 * MIN), () => undefined);
    expect(readTimer(storage)).toEqual({ target: 10, running: null, forgotten: true });
    expect(readPracticeDays(storage, "c1").reduce((n, d) => n + d.seconds, 0)).toBe(TIMER_MAX_SECONDS);
    expect(timerLine(readTimer(storage), T0)).toBeNull();
    dismissForgotten(storage);
    expect(readTimer(storage).forgotten).toBeUndefined();
    startTimer(storage, "c2", "Half-time feel", at(T0 + 49 * 60 * MIN));
    expect(readTimer(storage).forgotten).toBeUndefined();
  });
});
