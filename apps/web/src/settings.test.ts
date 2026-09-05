import { describe, it, expect } from "vitest";
import { DEFAULT_GLOBAL, PREFS_KEY, STORAGE_KEY, clampLevel, defaultSettings, loadGlobalSettings, loadSettings, safeStorage, saveGlobalSettings, saveSettings, type StorageLike } from "./settings";
import type { BarMeter } from "./chart/loop";

function fakeStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => (k in data ? data[k]! : null), setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}

const defaults = defaultSettings(84, false);
// Six bars of 4/4, as barContexts would report them.
const bars: BarMeter = Array.from({ length: 6 }, () => ({ ts: { num: 4, den: 4 } }));

describe("defaultSettings", () => {
  it("turns drum labels on only for wide viewports and clamps the tempo", () => {
    expect(defaultSettings(84, false).labels).toBe(false);
    expect(defaultSettings(84, true).labels).toBe(true);
    expect(defaultSettings(500, true).bpm).toBe(240);
    expect(defaults).toMatchObject({ loop: null, counts: false, barNumbers: true, countMode: "off", countIn: true, bpm: 84 });
  });
});

describe("safeStorage", () => {
  it("probes the storage it finds and leaves no key behind", () => {
    const g = globalThis as { localStorage?: StorageLike };
    const had = "localStorage" in g;
    const prev = g.localStorage;
    const s = fakeStorage();
    g.localStorage = s;
    try {
      expect(safeStorage()).toBe(s);
      expect(Object.keys(s.data)).toEqual([]);
      g.localStorage = { ...s, setItem: () => { throw new Error("denied"); } };
      expect(safeStorage()).toBeNull();
      delete g.localStorage;
      expect(safeStorage()).toBeNull();
    } finally {
      if (had) g.localStorage = prev; else delete g.localStorage;
    }
  });
});

describe("loadSettings and saveSettings", () => {
  it("returns the defaults when nothing is stored or storage is missing", () => {
    expect(loadSettings(fakeStorage(), "x", defaults, bars)).toEqual(defaults);
    expect(loadSettings(null, "x", defaults, bars)).toEqual(defaults);
  });

  it("round-trips one chart and keeps other charts' entries", () => {
    const s = fakeStorage();
    saveSettings(s, "a", { ...defaults, bpm: 100, loop: { a: 1, b: 2 }, counts: true });
    saveSettings(s, "b", { ...defaults, countMode: "counts" });
    expect(loadSettings(s, "a", defaults, bars)).toEqual({ ...defaults, bpm: 100, loop: { a: 1, b: 2 }, counts: true });
    expect(loadSettings(s, "b", defaults, bars)).toEqual({ ...defaults, countMode: "counts" });
    expect(Object.keys(JSON.parse(s.data[STORAGE_KEY]!))).toEqual(["a", "b"]);
  });

  it("ignores corrupt JSON and wrong types field by field", () => {
    expect(loadSettings(fakeStorage({ [STORAGE_KEY]: "{not json" }), "a", defaults, bars)).toEqual(defaults);
    const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ a: { bpm: "fast", click: 1, countMode: "loud", counts: true, loop: "all" } }) });
    expect(loadSettings(s, "a", defaults, bars)).toEqual({ ...defaults, counts: true, loop: null });
  });

  it("migrates the old boolean click setting onto the count mode", () => {
    const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify({
      a: { click: true },
      b: { click: false },
      c: { click: true, countMode: "beats" }, // a stored mode wins over the old flag
      d: {},
    }) });
    expect(loadSettings(s, "a", defaults, bars).countMode).toBe("click");
    expect(loadSettings(s, "b", defaults, bars).countMode).toBe("off");
    expect(loadSettings(s, "c", defaults, bars).countMode).toBe("beats");
    expect(loadSettings(s, "d", { ...defaults, countMode: "counts" }, bars).countMode).toBe("counts");
    // Saving writes the new shape and drops the old key.
    saveSettings(s, "a", loadSettings(s, "a", defaults, bars));
    const stored = JSON.parse(s.data[STORAGE_KEY]!).a;
    expect(stored.countMode).toBe("click");
    expect("click" in stored).toBe(false);
  });

  it("drops loops outside the chart and clamps the tempo", () => {
    const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ a: { loop: { a: 4, b: 9 }, bpm: 999 }, b: { loop: { a: 3, b: 1 } } }) });
    expect(loadSettings(s, "a", defaults, bars).loop).toBeNull();
    expect(loadSettings(s, "a", defaults, bars).bpm).toBe(240);
    expect(loadSettings(s, "b", defaults, bars).loop).toEqual({ a: 1, b: 3 });
  });

  it("round-trips beat loops and validates the beats against the bar", () => {
    const s = fakeStorage();
    saveSettings(s, "a", { ...defaults, loop: { a: 1, b: 2, aBeat: 1, bBeat: 3 } });
    expect(loadSettings(s, "a", defaults, bars).loop).toEqual({ a: 1, b: 2, aBeat: 1, bBeat: 3 });
    const stored = fakeStorage({ [STORAGE_KEY]: JSON.stringify({
      a: { loop: { a: 1, b: 2, aBeat: 0, bBeat: 4 } },     // defaults spelled out: normalised away
      b: { loop: { a: 1, b: 2, aBeat: 7, bBeat: -2 } },    // out of range: beats dropped, loop kept
      c: { loop: { a: 1, b: 2, aBeat: "2", bBeat: 1.5 } }, // wrong types: beats dropped, loop kept
      d: { loop: { a: 2, b: 2, aBeat: 3, bBeat: 1 } },     // no length: whole bar
      e: { loop: { a: 2, b: 2, aBeat: 1, bBeat: 3 } },
    }) });
    expect(loadSettings(stored, "a", defaults, bars).loop).toEqual({ a: 1, b: 2 });
    expect(loadSettings(stored, "b", defaults, bars).loop).toEqual({ a: 1, b: 2 });
    expect(loadSettings(stored, "c", defaults, bars).loop).toEqual({ a: 1, b: 2 });
    expect(loadSettings(stored, "d", defaults, bars).loop).toEqual({ a: 2, b: 2 });
    expect(loadSettings(stored, "e", defaults, bars).loop).toEqual({ a: 2, b: 2, aBeat: 1, bBeat: 3 });
  });

  it("never throws when storage fails", () => {
    const broken: StorageLike = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("quota"); }, removeItem: () => { throw new Error("denied"); } };
    expect(() => saveSettings(broken, "a", defaults)).not.toThrow();
    expect(loadSettings(broken, "a", defaults, bars)).toEqual(defaults);
  });
});

describe("global settings", () => {
  it("defaults to keeping the screen on, Play on the right, no last chart and full guide level, and round-trips", () => {
    const s = fakeStorage();
    expect(loadGlobalSettings(s)).toEqual(DEFAULT_GLOBAL);
    expect(loadGlobalSettings(null)).toEqual(DEFAULT_GLOBAL);
    expect(DEFAULT_GLOBAL).toEqual({ keepAwake: true, playSide: "right", lastChartId: null, guideLevel: 100 });
    saveGlobalSettings(s, { keepAwake: false, playSide: "left", lastChartId: "abc", guideLevel: 35 });
    expect(loadGlobalSettings(s)).toEqual({ keepAwake: false, playSide: "left", lastChartId: "abc", guideLevel: 35 });
    expect(Object.keys(s.data)).toEqual([PREFS_KEY]);
  });

  it("ignores corrupt or wrongly typed preferences and never throws", () => {
    expect(loadGlobalSettings(fakeStorage({ [PREFS_KEY]: "nope" }))).toEqual(DEFAULT_GLOBAL);
    expect(loadGlobalSettings(fakeStorage({ [PREFS_KEY]: JSON.stringify({ keepAwake: "yes", playSide: "up", lastChartId: 7, guideLevel: "loud" }) }))).toEqual(DEFAULT_GLOBAL);
    // An empty id is no id; the level is clamped to whole percentages.
    expect(loadGlobalSettings(fakeStorage({ [PREFS_KEY]: JSON.stringify({ lastChartId: "", guideLevel: 250 }) }))).toMatchObject({ lastChartId: null, guideLevel: 100 });
    expect(loadGlobalSettings(fakeStorage({ [PREFS_KEY]: JSON.stringify({ guideLevel: -3 }) })).guideLevel).toBe(0);
    expect(loadGlobalSettings(fakeStorage({ [PREFS_KEY]: JSON.stringify({ guideLevel: 62.6 }) })).guideLevel).toBe(63);
    expect(loadGlobalSettings(fakeStorage({ [PREFS_KEY]: JSON.stringify({ guideLevel: Infinity }) })).guideLevel).toBe(100);
    const broken: StorageLike = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("quota"); }, removeItem: () => { throw new Error("denied"); } };
    expect(() => saveGlobalSettings(broken, { ...DEFAULT_GLOBAL, keepAwake: false })).not.toThrow();
    expect(loadGlobalSettings(broken)).toEqual(DEFAULT_GLOBAL);
  });

  it("clamps guide levels to 0..100 whole percentages", () => {
    expect(clampLevel(-1)).toBe(0);
    expect(clampLevel(100.4)).toBe(100);
    expect(clampLevel(49.5)).toBe(50);
  });
});
