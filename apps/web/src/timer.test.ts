import { describe, expect, it, vi } from "vitest";
import { DEVICE_KEY, localDay, readPracticeDays, type StorageLike } from "./settings";
import { TIMER_DEFAULT_MINUTES, TIMER_KEY, readTimer, setTimerTarget, startTimer, stopTimer, subscribeTimer, tickTimer, timerDone, timerLine } from "./timer";

function fakeStorage(seed: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...seed };
  return { data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}

const T0 = Date.UTC(2026, 8, 9, 10, 0, 0);
const s = () => fakeStorage({ [DEVICE_KEY]: JSON.stringify({ id: "device-me" }) });
const at = (ms: number) => () => ms;
const MIN = 60_000;

describe("the practice timer", () => {
  it("defaults to ten minutes with nothing running, remembers a target from the list and ignores one off it", () => {
    const storage = s();
    expect(readTimer(storage)).toEqual({ target: TIMER_DEFAULT_MINUTES, running: null });
    setTimerTarget(storage, 20);
    expect(readTimer(storage).target).toBe(20);
    setTimerTarget(storage, 7);
    expect(readTimer(storage).target).toBe(20);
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

  it("puts the minutes on the day they were written, by the device's calendar", () => {
    const storage = s();
    startTimer(storage, "c1", "Money beat", at(T0));
    tickTimer(storage, at(T0 + 2 * MIN), () => undefined);
    expect(readPracticeDays(storage, "c1")[0]!.day).toBe(localDay(T0 + 2 * MIN));
  });
});
