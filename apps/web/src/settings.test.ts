import { describe, it, expect } from "vitest";
import { STORAGE_KEY, defaultSettings, loadSettings, safeStorage, saveSettings, type StorageLike } from "./settings";

function fakeStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => (k in data ? data[k]! : null), setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}

const defaults = defaultSettings(84, false);

describe("defaultSettings", () => {
  it("turns drum labels on only for wide viewports and clamps the tempo", () => {
    expect(defaultSettings(84, false).labels).toBe(false);
    expect(defaultSettings(84, true).labels).toBe(true);
    expect(defaultSettings(500, true).bpm).toBe(240);
    expect(defaults).toMatchObject({ loop: null, counts: false, barNumbers: true, click: false, countIn: true, bpm: 84 });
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
    expect(loadSettings(fakeStorage(), "x", defaults, 6)).toEqual(defaults);
    expect(loadSettings(null, "x", defaults, 6)).toEqual(defaults);
  });

  it("round-trips one chart and keeps other charts' entries", () => {
    const s = fakeStorage();
    saveSettings(s, "a", { ...defaults, bpm: 100, loop: { a: 1, b: 2 }, counts: true });
    saveSettings(s, "b", { ...defaults, click: true });
    expect(loadSettings(s, "a", defaults, 6)).toEqual({ ...defaults, bpm: 100, loop: { a: 1, b: 2 }, counts: true });
    expect(loadSettings(s, "b", defaults, 6)).toEqual({ ...defaults, click: true });
    expect(Object.keys(JSON.parse(s.data[STORAGE_KEY]!))).toEqual(["a", "b"]);
  });

  it("ignores corrupt JSON and wrong types field by field", () => {
    expect(loadSettings(fakeStorage({ [STORAGE_KEY]: "{not json" }), "a", defaults, 6)).toEqual(defaults);
    const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ a: { bpm: "fast", click: 1, counts: true, loop: "all" } }) });
    expect(loadSettings(s, "a", defaults, 6)).toEqual({ ...defaults, counts: true, loop: null });
  });

  it("drops loops outside the chart and clamps the tempo", () => {
    const s = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ a: { loop: { a: 4, b: 9 }, bpm: 999 }, b: { loop: { a: 3, b: 1 } } }) });
    expect(loadSettings(s, "a", defaults, 6).loop).toBeNull();
    expect(loadSettings(s, "a", defaults, 6).bpm).toBe(240);
    expect(loadSettings(s, "b", defaults, 6).loop).toEqual({ a: 1, b: 3 });
  });

  it("never throws when storage fails", () => {
    const broken: StorageLike = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("quota"); }, removeItem: () => { throw new Error("denied"); } };
    expect(() => saveSettings(broken, "a", defaults)).not.toThrow();
    expect(loadSettings(broken, "a", defaults, 6)).toEqual(defaults);
  });
});
