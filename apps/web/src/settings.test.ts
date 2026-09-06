import { describe, it, expect } from "vitest";
import { DEFAULT_GLOBAL, DEVICE_KEY, FAVOURITES_KEY, LEGACY_PREFS_KEY, LEGACY_STORAGE_KEY, PREFS_KEY, STORAGE_KEY, applyRemoteChartSettings, applyRemoteFavourite, applyRemotePreferences, clampLevel, defaultSettings, isFavourite, listChartRecords, listFavouriteRecords, loadFavourites, loadGlobalSettings, loadSettings, readChartRecord, readFavouriteRecord, readPreferencesRecord, safeStorage, saveGlobalSettings, saveSettings, setFavourite, subscribeSettings, validateRemoteChartSettings, validateRemoteFavourite, validateRemotePreferences, type SettingsChange, type StorageLike } from "./settings";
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
    expect(Object.keys(s.data)).toEqual([PREFS_KEY, DEVICE_KEY]);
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

describe("v2 layout and migration", () => {
  const at = (ms: number) => () => ms;

  it("moves v1 settings and prefs into the v2 records once, stamping them with the migration time, and leaves v1 in place", () => {
    const v1Settings = { a: { loop: { a: 1, b: 2 }, bpm: 100, click: true, counts: true, labels: true, barNumbers: false }, b: { countMode: "beats", labels: false } };
    const v1Prefs = { keepAwake: false, playSide: "left", lastChartId: "b", guideLevel: 40 };
    const s = fakeStorage({ [LEGACY_STORAGE_KEY]: JSON.stringify(v1Settings), [LEGACY_PREFS_KEY]: JSON.stringify(v1Prefs) });
    expect(loadSettings(s, "a", defaults, bars, at(5000))).toEqual({ ...defaults, loop: { a: 1, b: 2 }, bpm: 100, countMode: "click", counts: true, labels: true, barNumbers: false });
    expect(loadSettings(s, "b", defaults, bars, at(6000))).toEqual({ ...defaults, countMode: "beats", labels: false });
    expect(loadGlobalSettings(s, at(7000))).toEqual({ keepAwake: false, playSide: "left", lastChartId: "b", guideLevel: 40 });
    // The v2 records: account fields plus updatedAt, device fields apart, v1 untouched.
    const store = JSON.parse(s.data[STORAGE_KEY]!);
    expect(store.a).toEqual({ loop: { a: 1, b: 2 }, bpm: 100, click: true, counts: true, barNumbers: false, updatedAt: 5000 });
    expect("labels" in store.a).toBe(false);
    expect(store.b.updatedAt).toBe(5000);
    expect(JSON.parse(s.data[PREFS_KEY]!)).toEqual({ guideLevel: 40, lastChartId: "b", updatedAt: 5000 });
    expect(JSON.parse(s.data[DEVICE_KEY]!)).toEqual({ keepAwake: false, playSide: "left", labels: { a: true, b: false } });
    expect(JSON.parse(s.data[LEGACY_STORAGE_KEY]!)).toEqual(v1Settings);
    expect(JSON.parse(s.data[LEGACY_PREFS_KEY]!)).toEqual(v1Prefs);
    // A later change to the v1 key is not picked up: the migration ran once.
    s.data[LEGACY_PREFS_KEY] = JSON.stringify({ guideLevel: 5 });
    expect(loadGlobalSettings(s, at(8000)).guideLevel).toBe(40);
  });

  it("migrates when only one v1 key exists and does nothing on a fresh device", () => {
    const s = fakeStorage({ [LEGACY_PREFS_KEY]: JSON.stringify({ guideLevel: 70 }) });
    expect(loadGlobalSettings(s, at(1)).guideLevel).toBe(70);
    expect(Object.keys(s.data).sort()).toEqual([LEGACY_PREFS_KEY, DEVICE_KEY, PREFS_KEY].sort());
    const fresh = fakeStorage();
    expect(loadSettings(fresh, "a", defaults, bars)).toEqual(defaults);
    expect(Object.keys(fresh.data)).toEqual([]);
  });

  it("stamps updatedAt only when the account fields change", () => {
    const s = fakeStorage();
    saveSettings(s, "a", { ...defaults, bpm: 100 }, at(1000));
    expect(JSON.parse(s.data[STORAGE_KEY]!).a.updatedAt).toBe(1000);
    // Re-saving what was loaded keeps the old stamp.
    saveSettings(s, "a", loadSettings(s, "a", defaults, bars), at(2000));
    expect(JSON.parse(s.data[STORAGE_KEY]!).a.updatedAt).toBe(1000);
    // A device-only change (labels) does not touch the account record.
    saveSettings(s, "a", { ...defaults, bpm: 100, labels: true }, at(2500));
    expect(JSON.parse(s.data[STORAGE_KEY]!).a.updatedAt).toBe(1000);
    expect(JSON.parse(s.data[DEVICE_KEY]!).labels).toEqual({ a: true });
    // A real change is stamped.
    saveSettings(s, "a", { ...defaults, bpm: 104, labels: true }, at(3000));
    expect(JSON.parse(s.data[STORAGE_KEY]!).a).toEqual({ loop: null, bpm: 104, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 3000 });
    saveSettings(s, "a", { ...defaults, bpm: 104, labels: true, loop: { a: 1, b: 2, aBeat: 1 } }, at(4000));
    expect(JSON.parse(s.data[STORAGE_KEY]!).a.updatedAt).toBe(4000);
    saveSettings(s, "a", { ...defaults, bpm: 104, labels: true, loop: { a: 1, b: 2, aBeat: 1 } }, at(5000));
    expect(JSON.parse(s.data[STORAGE_KEY]!).a.updatedAt).toBe(4000);
  });

  it("stamps the preferences record only when guide level or last chart change; device fields never stamp", () => {
    const s = fakeStorage();
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, lastChartId: "a" }, at(10));
    expect(JSON.parse(s.data[PREFS_KEY]!)).toEqual({ guideLevel: 100, lastChartId: "a", updatedAt: 10 });
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, lastChartId: "a", keepAwake: false, playSide: "left" }, at(20));
    expect(JSON.parse(s.data[PREFS_KEY]!).updatedAt).toBe(10);
    expect(JSON.parse(s.data[DEVICE_KEY]!)).toEqual({ keepAwake: false, playSide: "left", labels: {} });
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, lastChartId: "a", guideLevel: 50 }, at(30));
    expect(JSON.parse(s.data[PREFS_KEY]!).updatedAt).toBe(30);
    expect(loadGlobalSettings(s)).toEqual({ keepAwake: true, playSide: "right", lastChartId: "a", guideLevel: 50 });
  });

  it("falls back to the defaults on a corrupt v2 record and does not re-run the migration over it", () => {
    const s = fakeStorage({ [STORAGE_KEY]: "{broken", [LEGACY_STORAGE_KEY]: JSON.stringify({ a: { bpm: 120 } }) });
    expect(loadSettings(s, "a", defaults, bars)).toEqual(defaults);
    expect(s.data[STORAGE_KEY]).toBe("{broken");
    const t = fakeStorage({ [PREFS_KEY]: "[1,2]", [DEVICE_KEY]: "null", [LEGACY_PREFS_KEY]: JSON.stringify({ guideLevel: 5 }) });
    expect(loadGlobalSettings(t)).toEqual(DEFAULT_GLOBAL);
    const u = fakeStorage({ [STORAGE_KEY]: JSON.stringify({ a: { bpm: 100, updatedAt: "yesterday" } }) });
    expect(loadSettings(u, "a", defaults, bars).bpm).toBe(100);
    saveSettings(u, "a", loadSettings(u, "a", defaults, bars), at(99));
    expect(JSON.parse(u.data[STORAGE_KEY]!).a.updatedAt).toBe(99); // a missing stamp is replaced, not kept
  });
});

describe("remote validation", () => {
  const good = { loop: { a: 1, b: 2 }, bpm: 100, countMode: "beats", countIn: false, counts: true, barNumbers: true, updatedAt: 1700000000000 };

  it("accepts a well-formed chart record and applies the local clamps", () => {
    expect(validateRemoteChartSettings(good, bars)).toEqual(good);
    expect(validateRemoteChartSettings({ ...good, bpm: 999 }, bars)?.bpm).toBe(240);
    expect(validateRemoteChartSettings({ ...good, loop: null }, bars)?.loop).toBeNull();
    // Unknown fields are dropped.
    expect(validateRemoteChartSettings({ ...good, extra: 1 }, bars)).toEqual(good);
  });

  it("drops a loop outside the chart but keeps the record, like localStorage does", () => {
    expect(validateRemoteChartSettings({ ...good, loop: { a: 4, b: 9 } }, bars)).toEqual({ ...good, loop: null });
    expect(validateRemoteChartSettings({ ...good, loop: { a: 3, b: 1 } }, bars)?.loop).toEqual({ a: 1, b: 3 });
    expect(validateRemoteChartSettings({ ...good, loop: { a: 1, b: 2, aBeat: 0, bBeat: 4 } }, bars)?.loop).toEqual({ a: 1, b: 2 });
  });

  it("checks the loop shape only when the chart is not to hand", () => {
    expect(validateRemoteChartSettings({ ...good, loop: { a: 40, b: 90, aBeat: 1 } })?.loop).toEqual({ a: 40, b: 90, aBeat: 1 });
    expect(validateRemoteChartSettings({ ...good, loop: { a: -1, b: 2 } })?.loop).toBeNull();
    expect(validateRemoteChartSettings({ ...good, loop: { a: "1", b: 2 } })?.loop).toBeNull();
  });

  it("rejects a record with a missing or wrongly typed field", () => {
    expect(validateRemoteChartSettings(null, bars)).toBeNull();
    expect(validateRemoteChartSettings("{}", bars)).toBeNull();
    expect(validateRemoteChartSettings([], bars)).toBeNull();
    const { loop: _loop, ...noLoop } = good;
    expect(validateRemoteChartSettings(noLoop, bars)).toBeNull();
    expect(validateRemoteChartSettings({ ...good, loop: "all" }, bars)).toBeNull();
    expect(validateRemoteChartSettings({ ...good, bpm: "fast" }, bars)).toBeNull();
    expect(validateRemoteChartSettings({ ...good, countMode: "loud" }, bars)).toBeNull();
    expect(validateRemoteChartSettings({ ...good, countIn: 1 }, bars)).toBeNull();
    expect(validateRemoteChartSettings({ ...good, counts: "yes" }, bars)).toBeNull();
    expect(validateRemoteChartSettings({ ...good, barNumbers: null }, bars)).toBeNull();
    expect(validateRemoteChartSettings({ ...good, updatedAt: -5 }, bars)).toBeNull();
    expect(validateRemoteChartSettings({ ...good, updatedAt: "2026-09-06" }, bars)).toBeNull();
    // The old boolean click is not a remote shape.
    const { countMode: _mode, ...clicky } = good;
    expect(validateRemoteChartSettings({ ...clicky, click: true }, bars)).toBeNull();
  });

  it("validates preferences the same way", () => {
    expect(validateRemotePreferences({ guideLevel: 40, lastChartId: "abc", updatedAt: 5 })).toEqual({ guideLevel: 40, lastChartId: "abc", updatedAt: 5 });
    expect(validateRemotePreferences({ guideLevel: 250, lastChartId: null, updatedAt: 5 })).toEqual({ guideLevel: 100, lastChartId: null, updatedAt: 5 });
    expect(validateRemotePreferences({ guideLevel: 40, lastChartId: "", updatedAt: 5 })?.lastChartId).toBeNull();
    expect(validateRemotePreferences({ guideLevel: "loud", lastChartId: null, updatedAt: 5 })).toBeNull();
    expect(validateRemotePreferences({ guideLevel: 40, lastChartId: 7, updatedAt: 5 })).toBeNull();
    expect(validateRemotePreferences({ guideLevel: 40, lastChartId: null })).toBeNull();
    expect(validateRemotePreferences(undefined)).toBeNull();
  });
});

describe("sync bridge", () => {
  const at = (ms: number) => () => ms;
  const record = (chartId: string, bpm: number, updatedAt: number) =>
    ({ chartId, bpm, loop: null, countMode: "off" as const, countIn: true, counts: false, barNumbers: true, updatedAt });

  it("lists the chart records complete enough to sync, filling old gaps with the defaults and skipping entries without a tempo or stamp", () => {
    const s = fakeStorage();
    saveSettings(s, "a", { ...defaults, bpm: 100, loop: { a: 1, b: 2, aBeat: 1 } }, at(5_000));
    s.data[STORAGE_KEY] = JSON.stringify({
      ...JSON.parse(s.data[STORAGE_KEY]!),
      old: { bpm: 90, click: true, updatedAt: 1_000 },           // a migrated v1 entry: booleans missing, click mapped
      noStamp: { bpm: 90 },                                        // never saved by this build: nothing to compare against
      noTempo: { countMode: "beats", updatedAt: 2_000 },           // no tempo: the row could not be written
      far: { bpm: 90, loop: { a: 40, b: 90 }, updatedAt: 3_000 }, // the loop is checked for shape only here
      "": { bpm: 90, updatedAt: 3_000 },
    });
    expect(listChartRecords(s)).toEqual([
      { chartId: "a", loop: { a: 1, b: 2, aBeat: 1 }, bpm: 100, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 5_000 },
      { chartId: "old", loop: null, bpm: 90, countMode: "click", countIn: true, counts: false, barNumbers: true, updatedAt: 1_000 },
      { chartId: "far", loop: { a: 40, b: 90 }, bpm: 90, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 3_000 },
    ]);
    expect(readChartRecord(s, "old")?.countMode).toBe("click");
    expect(readChartRecord(s, "noStamp")).toBeNull();
    expect(readChartRecord(s, "missing")).toBeNull();
    expect(listChartRecords(null)).toEqual([]);
    expect(listChartRecords(fakeStorage({ [STORAGE_KEY]: "{broken" }))).toEqual([]);
  });

  it("reads the preferences record, null before anything was saved", () => {
    const s = fakeStorage();
    expect(readPreferencesRecord(s)).toBeNull();
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, guideLevel: 40, lastChartId: "a" }, at(7_000));
    expect(readPreferencesRecord(s)).toEqual({ guideLevel: 40, lastChartId: "a", updatedAt: 7_000 });
    expect(readPreferencesRecord(fakeStorage({ [PREFS_KEY]: JSON.stringify({ guideLevel: 40 }) }))).toEqual({ guideLevel: 40, lastChartId: null, updatedAt: 0 });
  });

  it("applies a remote chart record only when it is newer, notifies with source remote, and keeps other charts and device fields", () => {
    const s = fakeStorage();
    saveSettings(s, "a", { ...defaults, bpm: 100, labels: true }, at(5_000));
    saveSettings(s, "b", { ...defaults, bpm: 90 }, at(5_000));
    const changes: SettingsChange[] = [];
    const off = subscribeSettings((c) => { changes.push(c); });
    try {
      expect(applyRemoteChartSettings(s, record("a", 60, 4_000))).toBe(false); // older: ignored
      expect(applyRemoteChartSettings(s, record("a", 100, 5_000))).toBe(false); // same stamp, same content: nothing to do
      expect(applyRemoteChartSettings(s, { ...record("a", 60, 6_000), loop: { a: 1, b: 2 } })).toBe(true);
      expect(changes).toEqual([{ kind: "chart", chartId: "a", source: "remote" }]);
      expect(loadSettings(s, "a", defaults, bars)).toEqual({ ...defaults, bpm: 60, loop: { a: 1, b: 2 }, labels: true });
      expect(JSON.parse(s.data[STORAGE_KEY]!).a.updatedAt).toBe(6_000);
      expect(loadSettings(s, "b", defaults, bars).bpm).toBe(90);
      // A tie with different content: the remote copy wins, as the server stamped it.
      expect(applyRemoteChartSettings(s, record("a", 64, 6_000))).toBe(true);
      expect(loadSettings(s, "a", defaults, bars).bpm).toBe(64);
      // A chart this device never saw is simply added.
      expect(applyRemoteChartSettings(s, record("c", 120, 1))).toBe(true);
      expect(loadSettings(s, "c", defaults, bars).bpm).toBe(120);
      // Anything malformed is refused, never written.
      expect(applyRemoteChartSettings(s, { ...record("a", 70, 9_000), countMode: "loud" as never })).toBe(false);
      expect(applyRemoteChartSettings(s, { ...record("", 70, 9_000) })).toBe(false);
      expect(applyRemoteChartSettings(null, record("a", 70, 9_000))).toBe(false);
      expect(loadSettings(s, "a", defaults, bars).bpm).toBe(64);
      expect(changes).toHaveLength(3);
    } finally {
      off();
    }
  });

  it("applies remote preferences the same way and leaves the device record alone", () => {
    const s = fakeStorage();
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, guideLevel: 40, keepAwake: false }, at(5_000));
    const changes: SettingsChange[] = [];
    const off = subscribeSettings((c) => { changes.push(c); });
    try {
      expect(applyRemotePreferences(s, { guideLevel: 70, lastChartId: "x", updatedAt: 4_000 })).toBe(false);
      expect(applyRemotePreferences(s, { guideLevel: 40, lastChartId: null, updatedAt: 5_000 })).toBe(false);
      expect(applyRemotePreferences(s, { guideLevel: 70, lastChartId: "x", updatedAt: 6_000 })).toBe(true);
      expect(applyRemotePreferences(s, { guideLevel: "loud" as never, lastChartId: "x", updatedAt: 7_000 })).toBe(false);
      expect(changes).toEqual([{ kind: "global", source: "remote" }]);
      expect(loadGlobalSettings(s)).toEqual({ keepAwake: false, playSide: "right", lastChartId: "x", guideLevel: 70 });
      expect(JSON.parse(s.data[PREFS_KEY]!)).toEqual({ guideLevel: 70, lastChartId: "x", updatedAt: 6_000 });
      // A device that never saved preferences takes the account's.
      const fresh = fakeStorage();
      expect(applyRemotePreferences(fresh, { guideLevel: 30, lastChartId: null, updatedAt: 1 })).toBe(true);
      expect(loadGlobalSettings(fresh).guideLevel).toBe(30);
    } finally {
      off();
    }
  });

  it("re-saving unchanged content notifies nobody, so a screen re-saving what it loaded is not a local write", () => {
    const s = fakeStorage();
    const changes: SettingsChange[] = [];
    const off = subscribeSettings((c) => { changes.push(c); });
    try {
      saveSettings(s, "a", { ...defaults, bpm: 100 }, at(5_000));
      saveGlobalSettings(s, { ...DEFAULT_GLOBAL, guideLevel: 40 }, at(5_000));
      expect(changes).toHaveLength(2);
      saveSettings(s, "a", { ...defaults, bpm: 100 }, at(6_000));
      saveGlobalSettings(s, { ...DEFAULT_GLOBAL, guideLevel: 40 }, at(6_000));
      expect(changes).toHaveLength(2);
      expect(JSON.parse(s.data[STORAGE_KEY]!).a.updatedAt).toBe(5_000);
      // Device-only fields still count as a change, without touching the account stamp.
      saveSettings(s, "a", { ...defaults, bpm: 100, labels: true }, at(7_000));
      saveGlobalSettings(s, { ...DEFAULT_GLOBAL, guideLevel: 40, keepAwake: false }, at(7_000));
      expect(changes).toHaveLength(4);
      expect(JSON.parse(s.data[STORAGE_KEY]!).a.updatedAt).toBe(5_000);
      expect(JSON.parse(s.data[PREFS_KEY]!).updatedAt).toBe(5_000);
    } finally {
      off();
    }
  });

  it("with force, adopts an older remote stamp for the same content without notifying, and still applies different content", () => {
    const s = fakeStorage();
    saveSettings(s, "a", { ...defaults, bpm: 100 }, at(9_000));
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, guideLevel: 40 }, at(9_000));
    const changes: SettingsChange[] = [];
    const off = subscribeSettings((c) => { changes.push(c); });
    try {
      expect(applyRemoteChartSettings(s, record("a", 100, 5_000))).toBe(false); // older: ignored without force
      expect(applyRemoteChartSettings(s, record("a", 100, 5_000), Date.now, { force: true })).toBe(true);
      expect(JSON.parse(s.data[STORAGE_KEY]!).a).toMatchObject({ bpm: 100, updatedAt: 5_000 });
      expect(applyRemotePreferences(s, { guideLevel: 40, lastChartId: null, updatedAt: 5_000 }, Date.now, { force: true })).toBe(true);
      expect(JSON.parse(s.data[PREFS_KEY]!).updatedAt).toBe(5_000);
      expect(changes).toEqual([]); // only stamps moved
      expect(applyRemoteChartSettings(s, record("a", 60, 4_000), Date.now, { force: true })).toBe(true);
      expect(changes).toEqual([{ kind: "chart", chartId: "a", source: "remote" }]);
      expect(loadSettings(s, "a", defaults, bars).bpm).toBe(60);
    } finally {
      off();
    }
  });

  it("runs the v1 migration before writing, so an old device is not left with its v1 data shadowed", () => {
    const s = fakeStorage({ [LEGACY_STORAGE_KEY]: JSON.stringify({ a: { bpm: 100, labels: true } }), [LEGACY_PREFS_KEY]: JSON.stringify({ guideLevel: 40 }) });
    expect(applyRemoteChartSettings(s, record("b", 60, 1), at(9_000))).toBe(true);
    expect(loadSettings(s, "a", defaults, bars)).toMatchObject({ bpm: 100, labels: true });
    expect(loadSettings(s, "b", defaults, bars).bpm).toBe(60);
    expect(loadGlobalSettings(s).guideLevel).toBe(40);
  });

  it("never throws on broken storage", () => {
    const broken: StorageLike = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("quota"); }, removeItem: () => { throw new Error("denied"); } };
    expect(applyRemoteChartSettings(broken, record("a", 60, 1))).toBe(false);
    expect(applyRemotePreferences(broken, { guideLevel: 1, lastChartId: null, updatedAt: 1 })).toBe(false);
    expect(listChartRecords(broken)).toEqual([]);
  });
});

describe("favourites", () => {
  const at = (ms: number) => () => ms;

  it("starts empty, marks and unmarks a chart, and stamps only when the flag changes", () => {
    const s = fakeStorage();
    const changes: SettingsChange[] = [];
    const off = subscribeSettings((c) => { changes.push(c); });
    try {
      expect(loadFavourites(s)).toEqual(new Set());
      expect(isFavourite(s, "a")).toBe(false);
      expect(loadFavourites(null)).toEqual(new Set());
      setFavourite(s, "a", true, at(1_000));
      setFavourite(s, "b", true, at(2_000));
      expect(loadFavourites(s)).toEqual(new Set(["a", "b"]));
      expect(isFavourite(s, "a")).toBe(true);
      // Marking again is not a change: no new stamp, no notification.
      setFavourite(s, "a", true, at(3_000));
      expect(readFavouriteRecord(s, "a")).toEqual({ chartId: "a", favourite: true, updatedAt: 1_000 });
      // Unmarking keeps the entry as false with a new stamp, so removal syncs as a write.
      setFavourite(s, "a", false, at(4_000));
      expect(loadFavourites(s)).toEqual(new Set(["b"]));
      expect(readFavouriteRecord(s, "a")).toEqual({ chartId: "a", favourite: false, updatedAt: 4_000 });
      expect(listFavouriteRecords(s)).toEqual([
        { chartId: "a", favourite: false, updatedAt: 4_000 },
        { chartId: "b", favourite: true, updatedAt: 2_000 },
      ]);
      // Unmarking a chart that was never a favourite writes nothing.
      setFavourite(s, "c", false, at(5_000));
      expect(readFavouriteRecord(s, "c")).toBeNull();
      expect(changes).toEqual([
        { kind: "favourite", chartId: "a", source: "local" },
        { kind: "favourite", chartId: "b", source: "local" },
        { kind: "favourite", chartId: "a", source: "local" },
      ]);
      expect(JSON.parse(s.data[FAVOURITES_KEY]!)).toEqual({ a: { favourite: false, updatedAt: 4_000 }, b: { favourite: true, updatedAt: 2_000 } });
    } finally {
      off();
    }
  });

  it("validates each stored entry on read and never throws on broken storage", () => {
    const s = fakeStorage({ [FAVOURITES_KEY]: JSON.stringify({
      good: { favourite: true, updatedAt: 1 },
      off: { favourite: false, updatedAt: 1 },
      noStamp: { favourite: true },
      wrongType: { favourite: "yes", updatedAt: 1 },
      list: [true],
      "": { favourite: true, updatedAt: 1 },
    }) });
    expect(loadFavourites(s)).toEqual(new Set(["good"]));
    expect(listFavouriteRecords(s)).toEqual([{ chartId: "good", favourite: true, updatedAt: 1 }, { chartId: "off", favourite: false, updatedAt: 1 }]);
    expect(isFavourite(s, "noStamp")).toBe(false);
    expect(loadFavourites(fakeStorage({ [FAVOURITES_KEY]: "{broken" }))).toEqual(new Set());
    const broken: StorageLike = { getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); }, removeItem: () => {} };
    expect(() => setFavourite(broken, "a", true)).not.toThrow();
    expect(loadFavourites(broken)).toEqual(new Set());
    expect(applyRemoteFavourite(broken, { chartId: "a", favourite: true, updatedAt: 1 })).toBe(false);
    setFavourite(s, "", true);
    expect(JSON.parse(s.data[FAVOURITES_KEY]!)[""]).toEqual({ favourite: true, updatedAt: 1 }); // untouched
  });

  it("validates a remote record strictly", () => {
    expect(validateRemoteFavourite({ chartId: "a", favourite: true, updatedAt: 5 })).toEqual({ chartId: "a", favourite: true, updatedAt: 5 });
    expect(validateRemoteFavourite({ chartId: "a", favourite: true, updatedAt: -1 })).toBeNull();
    expect(validateRemoteFavourite({ chartId: "", favourite: true, updatedAt: 5 })).toBeNull();
    expect(validateRemoteFavourite({ chartId: "a", favourite: 1, updatedAt: 5 })).toBeNull();
    expect(validateRemoteFavourite({ chartId: "a", favourite: true })).toBeNull();
    expect(validateRemoteFavourite(null)).toBeNull();
    expect(validateRemoteFavourite([])).toBeNull();
  });

  it("applies a remote favourite only when newer, ties to remote when the flag differs, notifies as remote, and adopts a stamp with force", () => {
    const s = fakeStorage();
    setFavourite(s, "a", true, at(5_000));
    const changes: SettingsChange[] = [];
    const off = subscribeSettings((c) => { changes.push(c); });
    try {
      expect(applyRemoteFavourite(s, { chartId: "a", favourite: false, updatedAt: 4_000 })).toBe(false); // older: ignored
      expect(isFavourite(s, "a")).toBe(true);
      expect(applyRemoteFavourite(s, { chartId: "a", favourite: true, updatedAt: 5_000 })).toBe(false); // same stamp, same flag: nothing to do
      expect(applyRemoteFavourite(s, { chartId: "a", favourite: false, updatedAt: 5_000 })).toBe(true); // a tie with a different flag: remote wins
      expect(isFavourite(s, "a")).toBe(false);
      expect(applyRemoteFavourite(s, { chartId: "a", favourite: true, updatedAt: 6_000 })).toBe(true);
      expect(readFavouriteRecord(s, "a")).toEqual({ chartId: "a", favourite: true, updatedAt: 6_000 });
      expect(applyRemoteFavourite(s, { chartId: "new", favourite: true, updatedAt: 1 })).toBe(true); // a chart this device never saw
      expect(loadFavourites(s)).toEqual(new Set(["a", "new"]));
      expect(changes).toEqual([
        { kind: "favourite", chartId: "a", source: "remote" },
        { kind: "favourite", chartId: "a", source: "remote" },
        { kind: "favourite", chartId: "new", source: "remote" },
      ]);
      // With force, an older stamp for the same flag is adopted quietly; different content is still applied and notified.
      expect(applyRemoteFavourite(s, { chartId: "a", favourite: true, updatedAt: 2_000 }, { force: true })).toBe(true);
      expect(readFavouriteRecord(s, "a")).toEqual({ chartId: "a", favourite: true, updatedAt: 2_000 });
      expect(changes).toHaveLength(3);
      expect(applyRemoteFavourite(s, { chartId: "a", favourite: false, updatedAt: 1_000 }, { force: true })).toBe(true);
      expect(changes).toHaveLength(4);
      // Malformed records are refused, never written.
      expect(applyRemoteFavourite(s, { chartId: "a", favourite: "yes" as never, updatedAt: 9_000 })).toBe(false);
      expect(applyRemoteFavourite(null, { chartId: "a", favourite: true, updatedAt: 9_000 })).toBe(false);
      expect(isFavourite(s, "a")).toBe(false);
    } finally {
      off();
    }
  });
});
