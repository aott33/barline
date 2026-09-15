import { describe, it, expect } from "vitest";
import { isEightWeeksShown, setEightWeeksShown, DEFAULT_GLOBAL, DEVICE_KEY, clampNudge, FAVOURITES_KEY, LEGACY_PREFS_KEY, LEGACY_STORAGE_KEY, PREFS_KEY, STORAGE_KEY, applyRemoteChartSettings, applyRemoteFavourite, applyRemotePreferences, clampLevel, defaultSettings, isFavourite, listChartRecords, listFavouriteRecords, loadFavourites, loadGlobalSettings, loadSettings, readChartRecord, readFavouriteRecord, readPreferencesRecord, safeStorage, saveGlobalSettings, saveSettings, setFavourite, subscribeSettings, validateRemoteChartSettings, validateRemoteFavourite, validateRemotePreferences, type SettingsChange, type StorageLike, LAST_CHART_KEY, PRACTICE_KEY, applyRemoteLastChart, applyRemotePracticeDay, deviceId, latestPracticeByChart, listPracticeDays, localDay, mergePracticeDays, readLastChartRecord, readPracticeDay, readPracticeDays, recordPass, samePracticeContent, sumPracticeDays, validateRemoteLastChart, validateRemotePracticeDay, addPracticeSeconds, emptyPracticeDay, DRUM_LEVELS, stepDrumLevel, logPracticeDay, unlogPracticeDay, clearFinderAnswers, closeDownloadOffer, isDownloadOfferDone, readFinderAnswers, readFinderPad, saveFinderAnswers, saveFinderPad, type PracticeDayRecord } from "./settings";
import type { BarMeter } from "./chart/loop";

function fakeStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => (k in data ? data[k]! : null), setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}

const defaults = defaultSettings(84, false);
// Six bars of 4/4, as barContexts would report them.
const bars: BarMeter = Array.from({ length: 6 }, () => ({ ts: { num: 4, den: 4 } }));

describe("defaultSettings", () => {
  it("opens a beginner chart with the counts and the drum names showing at any width, the way the reference render looks", () => {
    expect(defaultSettings(80, false, true)).toMatchObject({ counts: true, labels: true });
    expect(defaultSettings(80, true, true)).toMatchObject({ counts: true, labels: true });
    expect(defaultSettings(80, false, false)).toMatchObject({ counts: false, labels: false });
    expect(defaultSettings(80, true)).toMatchObject({ counts: false, labels: true });
  });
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
    expect(DEFAULT_GLOBAL).toEqual({ keepAwake: true, playSide: "right", lastChartId: null, guideLevel: 100, drumLevel: 100, voiceNudgeMs: 0, screenNudgeMs: 0, turnEarlyMs: 1000 });
    saveGlobalSettings(s, { keepAwake: false, playSide: "left", lastChartId: "abc", guideLevel: 35, drumLevel: 100, voiceNudgeMs: 0, screenNudgeMs: 0, turnEarlyMs: 1000 });
    expect(loadGlobalSettings(s)).toEqual({ keepAwake: false, playSide: "left", lastChartId: "abc", guideLevel: 35, drumLevel: 100, voiceNudgeMs: 0, screenNudgeMs: 0, turnEarlyMs: 1000 });
    expect(Object.keys(s.data)).toEqual([PREFS_KEY, LAST_CHART_KEY, DEVICE_KEY]);
  });

  it("ignores corrupt or wrongly typed preferences and never throws", () => {
    expect(loadGlobalSettings(fakeStorage({ [PREFS_KEY]: "nope" }))).toEqual(DEFAULT_GLOBAL);
    expect(loadGlobalSettings(fakeStorage({ [PREFS_KEY]: JSON.stringify({ keepAwake: "yes", playSide: "up", guideLevel: "loud" }), [LAST_CHART_KEY]: JSON.stringify({ chartId: 7 }) }))).toEqual(DEFAULT_GLOBAL);
    // An empty id is no id; the level is clamped to whole percentages.
    expect(loadGlobalSettings(fakeStorage({ [PREFS_KEY]: JSON.stringify({ guideLevel: 250 }), [LAST_CHART_KEY]: JSON.stringify({ chartId: "" }) }))).toMatchObject({ lastChartId: null, guideLevel: 100 });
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
    expect(loadGlobalSettings(s, at(7000))).toEqual({ keepAwake: false, playSide: "left", lastChartId: "b", guideLevel: 40, drumLevel: 100, voiceNudgeMs: 0, screenNudgeMs: 0, turnEarlyMs: 1000 });
    // The v2 records: account fields plus updatedAt, device fields apart, v1 untouched.
    const store = JSON.parse(s.data[STORAGE_KEY]!);
    expect(store.a).toEqual({ loop: { a: 1, b: 2 }, bpm: 100, click: true, counts: true, barNumbers: false, updatedAt: 5000 });
    expect("labels" in store.a).toBe(false);
    expect(store.b.updatedAt).toBe(5000);
    expect(JSON.parse(s.data[PREFS_KEY]!)).toEqual({ guideLevel: 40, updatedAt: 5000 });
    expect(JSON.parse(s.data[LAST_CHART_KEY]!)).toEqual({ chartId: "b", updatedAt: 5000 });
    expect(JSON.parse(s.data[DEVICE_KEY]!)).toEqual({ keepAwake: false, playSide: "left", labels: { a: true, b: false } });
    expect(JSON.parse(s.data[LEGACY_STORAGE_KEY]!)).toEqual(v1Settings);
    expect(JSON.parse(s.data[LEGACY_PREFS_KEY]!)).toEqual(v1Prefs);
    // A later change to the v1 key is not picked up: the migration ran once.
    s.data[LEGACY_PREFS_KEY] = JSON.stringify({ guideLevel: 5 });
    expect(loadGlobalSettings(s, at(8000)).guideLevel).toBe(40);
  });

  it("keeps each chart's drum levels on the device, only the drums off the kit's balance, snapped to the scale", () => {
    const s = fakeStorage();
    const defaults = defaultSettings(80, true);
    expect(DRUM_LEVELS).toEqual([0, 35, 100, 125, 150, 175, 200]);
    expect(stepDrumLevel(100, -1)).toBe(35);
    expect(stepDrumLevel(35, -1)).toBe(0);
    expect(stepDrumLevel(0, -5)).toBe(0);
    expect(stepDrumLevel(100, 1)).toBe(125);
    expect(stepDrumLevel(200, 5)).toBe(200);
    expect(loadSettings(s, "a", defaults, bars).drumLevels).toEqual({});
    saveSettings(s, "a", { ...defaults, drumLevels: { kick: 0, snare: 47, hihat: 100, tom1: 160 } });
    expect(loadSettings(s, "a", defaults, bars).drumLevels).toEqual({ kick: 0, snare: 35, tom1: 150 });
    expect(JSON.parse(s.data[DEVICE_KEY]!).drumLevels).toEqual({ a: { kick: 0, snare: 35, tom1: 150 } });
    expect(JSON.parse(s.data[STORAGE_KEY]!).a).not.toHaveProperty("drumLevels"); // never in the account record
    // Another chart is untouched, and a chart back at full loses its entry, and the field with it.
    expect(loadSettings(s, "b", defaults, bars).drumLevels).toEqual({});
    saveSettings(s, "a", { ...defaults, drumLevels: { kick: 100 } });
    expect(JSON.parse(s.data[DEVICE_KEY]!)).not.toHaveProperty("drumLevels");
    // Nonsense in the record is a drum at full, never a silent one.
    s.data[DEVICE_KEY] = JSON.stringify({ drumLevels: { a: { kick: "quiet", snare: 20, tom1: 500 } } });
    expect(loadSettings(s, "a", defaults, bars).drumLevels).toEqual({ snare: 35, tom1: 200 });
  });

  it("keeps how early the next line turns on the device in tenths of a second, absent at the default second, held from 0 to 3 s", () => {
    const s = fakeStorage();
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, turnEarlyMs: 1500 });
    expect(loadGlobalSettings(s)).toMatchObject({ turnEarlyMs: 1500 });
    expect(JSON.parse(s.data[DEVICE_KEY]!)).toMatchObject({ turnEarlyMs: 1500 });
    expect(JSON.parse(s.data[PREFS_KEY]!)).not.toHaveProperty("turnEarlyMs");
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, turnEarlyMs: 1000 });
    expect(JSON.parse(s.data[DEVICE_KEY]!)).not.toHaveProperty("turnEarlyMs");
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, turnEarlyMs: 9999 });
    expect(loadGlobalSettings(s)).toMatchObject({ turnEarlyMs: 3000 });
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, turnEarlyMs: -250 });
    expect(loadGlobalSettings(s)).toMatchObject({ turnEarlyMs: 0 });
    s.data[DEVICE_KEY] = JSON.stringify({ turnEarlyMs: "soon" });
    expect(loadGlobalSettings(s)).toMatchObject({ turnEarlyMs: 1000 });
  });

  it("keeps the timing nudges on the device in tens of milliseconds, absent at zero, held to 300 either way", () => {
    const s = fakeStorage();
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, voiceNudgeMs: 20, screenNudgeMs: -40 });
    expect(loadGlobalSettings(s)).toMatchObject({ voiceNudgeMs: 20, screenNudgeMs: -40 });
    expect(JSON.parse(s.data[DEVICE_KEY]!)).toMatchObject({ voiceNudgeMs: 20, screenNudgeMs: -40 });
    expect(JSON.parse(s.data[PREFS_KEY]!)).not.toHaveProperty("voiceNudgeMs");
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, voiceNudgeMs: 0, screenNudgeMs: 0, turnEarlyMs: 1000 });
    expect(JSON.parse(s.data[DEVICE_KEY]!)).not.toHaveProperty("voiceNudgeMs");
    expect(JSON.parse(s.data[DEVICE_KEY]!)).not.toHaveProperty("screenNudgeMs");
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, voiceNudgeMs: 999, screenNudgeMs: -13 });
    expect(loadGlobalSettings(s)).toMatchObject({ voiceNudgeMs: 300, screenNudgeMs: -10 });
    expect(clampNudge(Number.NaN)).toBe(0);
    expect(clampNudge(-310)).toBe(-300);
  });

  it("keeps the drum level on the device, absent at full so an untouched record stays as it was", () => {
    const s = fakeStorage();
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, drumLevel: 40, voiceNudgeMs: 0, screenNudgeMs: 0, turnEarlyMs: 1000 });
    expect(loadGlobalSettings(s).drumLevel).toBe(40);
    expect(JSON.parse(s.data[DEVICE_KEY]!).drumLevel).toBe(40);
    // The account record knows nothing of it.
    expect(JSON.parse(s.data[PREFS_KEY]!)).not.toHaveProperty("drumLevel");
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, drumLevel: 100, voiceNudgeMs: 0, screenNudgeMs: 0, turnEarlyMs: 1000 });
    expect(JSON.parse(s.data[DEVICE_KEY]!)).not.toHaveProperty("drumLevel");
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, drumLevel: 250, voiceNudgeMs: 0, screenNudgeMs: 0, turnEarlyMs: 1000 });
    expect(loadGlobalSettings(s).drumLevel).toBe(100);
    expect(JSON.parse(s.data[DEVICE_KEY]!)).not.toHaveProperty("drumLevel");
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, drumLevel: -3.7 });
    expect(loadGlobalSettings(s).drumLevel).toBe(0);
    // A malformed stored value is full, not silence.
    expect(loadGlobalSettings(fakeStorage({ [DEVICE_KEY]: JSON.stringify({ keepAwake: true, playSide: "right", labels: {}, drumLevel: "loud" }) })).drumLevel).toBe(100);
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

  it("stamps the preferences record only when the guide level changes and the last chart record only when the chart changes; device fields never stamp", () => {
    const s = fakeStorage();
    const changes: SettingsChange[] = [];
    const off = subscribeSettings((c) => { changes.push(c); });
    try {
      saveGlobalSettings(s, { ...DEFAULT_GLOBAL, lastChartId: "a" }, at(10));
      expect(JSON.parse(s.data[PREFS_KEY]!)).toEqual({ guideLevel: 100, updatedAt: 10 });
      expect(JSON.parse(s.data[LAST_CHART_KEY]!)).toEqual({ chartId: "a", updatedAt: 10 });
      expect(changes).toEqual([{ kind: "global", source: "local" }, { kind: "lastChart", source: "local" }]);
      saveGlobalSettings(s, { ...DEFAULT_GLOBAL, lastChartId: "a", keepAwake: false, playSide: "left" }, at(20));
      expect(JSON.parse(s.data[PREFS_KEY]!).updatedAt).toBe(10);
      expect(JSON.parse(s.data[LAST_CHART_KEY]!).updatedAt).toBe(10);
      expect(JSON.parse(s.data[DEVICE_KEY]!)).toEqual({ keepAwake: false, playSide: "left", labels: {} });
      // Opening another chart stamps the last chart alone; the guide level stamp stays where it was.
      saveGlobalSettings(s, { ...DEFAULT_GLOBAL, lastChartId: "b" }, at(25));
      expect(JSON.parse(s.data[PREFS_KEY]!).updatedAt).toBe(10);
      expect(JSON.parse(s.data[LAST_CHART_KEY]!)).toEqual({ chartId: "b", updatedAt: 25 });
      expect(changes.at(-1)).toEqual({ kind: "lastChart", source: "local" });
      // And a guide level change stamps the preferences alone.
      saveGlobalSettings(s, { ...DEFAULT_GLOBAL, lastChartId: "b", guideLevel: 50 }, at(30));
      expect(JSON.parse(s.data[PREFS_KEY]!).updatedAt).toBe(30);
      expect(JSON.parse(s.data[LAST_CHART_KEY]!).updatedAt).toBe(25);
      expect(changes.at(-1)).toEqual({ kind: "global", source: "local" });
      expect(loadGlobalSettings(s)).toEqual({ keepAwake: true, playSide: "right", lastChartId: "b", guideLevel: 50, drumLevel: 100, voiceNudgeMs: 0, screenNudgeMs: 0, turnEarlyMs: 1000 });
      // A null last chart never erases the record: there is no way to un-open a chart.
      saveGlobalSettings(s, { ...DEFAULT_GLOBAL, guideLevel: 50 }, at(40));
      expect(loadGlobalSettings(s).lastChartId).toBe("b");
    } finally {
      off();
    }
  });

  it("moves an existing lastChartId out of the v2 preferences into its own key once, stamped 0 so any account copy wins, and never over a record already there", () => {
    const s = fakeStorage({ [PREFS_KEY]: JSON.stringify({ guideLevel: 40, lastChartId: "old", updatedAt: 3_000 }) });
    expect(loadGlobalSettings(s)).toMatchObject({ lastChartId: "old", guideLevel: 40 });
    expect(JSON.parse(s.data[PREFS_KEY]!)).toEqual({ guideLevel: 40, updatedAt: 3_000 });
    // Stamp 0, not 3000: that stamp was the guide level's as much as the chart's. Any remote last chart beats it, and an account with none still gets it (the bridge pushes a local-only record whatever its stamp).
    expect(JSON.parse(s.data[LAST_CHART_KEY]!)).toEqual({ chartId: "old", updatedAt: 0 });
    expect(readLastChartRecord(s)).toEqual({ chartId: "old", updatedAt: 0 });
    // The field is gone, so a later value someone puts back is not picked up again... and a record already in the new key wins.
    const t = fakeStorage({ [PREFS_KEY]: JSON.stringify({ guideLevel: 40, lastChartId: "old", updatedAt: 3_000 }), [LAST_CHART_KEY]: JSON.stringify({ chartId: "new", updatedAt: 9_000 }) });
    expect(loadGlobalSettings(t).lastChartId).toBe("new");
    expect("lastChartId" in JSON.parse(t.data[PREFS_KEY]!)).toBe(false);
    // The bridge reads the record too, and a null id does not migrate.
    const u = fakeStorage({ [PREFS_KEY]: JSON.stringify({ guideLevel: 40, lastChartId: null, updatedAt: 3_000 }) });
    expect(readLastChartRecord(u)).toBeNull();
    expect(JSON.parse(u.data[PREFS_KEY]!)).toEqual({ guideLevel: 40, updatedAt: 3_000 });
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
    expect(validateRemotePreferences({ guideLevel: 40, updatedAt: 5 })).toEqual({ guideLevel: 40, updatedAt: 5 });
    expect(validateRemotePreferences({ guideLevel: 250, updatedAt: 5 })).toEqual({ guideLevel: 100, updatedAt: 5 });
    expect(validateRemotePreferences({ guideLevel: 40, lastChartId: "abc", updatedAt: 5 })).toEqual({ guideLevel: 40, updatedAt: 5 }); // an old row's extra field is ignored
    expect(validateRemotePreferences({ guideLevel: "loud", updatedAt: 5 })).toBeNull();
    expect(validateRemotePreferences({ guideLevel: 40 })).toBeNull();
    expect(validateRemotePreferences(undefined)).toBeNull();
  });

  it("validates a last chart record strictly", () => {
    expect(validateRemoteLastChart({ chartId: "abc", updatedAt: 5 })).toEqual({ chartId: "abc", updatedAt: 5 });
    expect(validateRemoteLastChart({ chartId: "", updatedAt: 5 })).toBeNull();
    expect(validateRemoteLastChart({ chartId: null, updatedAt: 5 })).toBeNull();
    expect(validateRemoteLastChart({ chartId: "abc" })).toBeNull();
    expect(validateRemoteLastChart({ chartId: "abc", updatedAt: -1 })).toBeNull();
    expect(validateRemoteLastChart(null)).toBeNull();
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
    expect(readPreferencesRecord(s)).toEqual({ guideLevel: 40, updatedAt: 7_000 });
    expect(readLastChartRecord(s)).toEqual({ chartId: "a", updatedAt: 7_000 });
    expect(readPreferencesRecord(fakeStorage({ [PREFS_KEY]: JSON.stringify({ guideLevel: 40 }) }))).toEqual({ guideLevel: 40, updatedAt: 0 });
    expect(readLastChartRecord(fakeStorage())).toBeNull();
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
      expect(applyRemotePreferences(s, { guideLevel: 70, updatedAt: 4_000 })).toBe(false);
      expect(applyRemotePreferences(s, { guideLevel: 40, updatedAt: 5_000 })).toBe(false);
      expect(applyRemotePreferences(s, { guideLevel: 70, updatedAt: 6_000 })).toBe(true);
      expect(applyRemotePreferences(s, { guideLevel: "loud" as never, updatedAt: 7_000 })).toBe(false);
      expect(changes).toEqual([{ kind: "global", source: "remote" }]);
      expect(loadGlobalSettings(s)).toEqual({ keepAwake: false, playSide: "right", lastChartId: null, guideLevel: 70, drumLevel: 100, voiceNudgeMs: 0, screenNudgeMs: 0, turnEarlyMs: 1000 });
      expect(JSON.parse(s.data[PREFS_KEY]!)).toEqual({ guideLevel: 70, updatedAt: 6_000 });
      // A device that never saved preferences takes the account's.
      const fresh = fakeStorage();
      expect(applyRemotePreferences(fresh, { guideLevel: 30, updatedAt: 1 })).toBe(true);
      expect(loadGlobalSettings(fresh).guideLevel).toBe(30);
      // The last chart record follows the same rule, on its own stamp, and is what the Continue card reads.
      saveGlobalSettings(s, { ...DEFAULT_GLOBAL, keepAwake: false, guideLevel: 70, lastChartId: "a" }, at(5_000));
      changes.length = 0;
      expect(applyRemoteLastChart(s, { chartId: "x", updatedAt: 4_000 })).toBe(false);
      expect(applyRemoteLastChart(s, { chartId: "a", updatedAt: 5_000 })).toBe(false);
      expect(applyRemoteLastChart(s, { chartId: "x", updatedAt: 6_000 })).toBe(true);
      expect(applyRemoteLastChart(s, { chartId: "", updatedAt: 7_000 })).toBe(false);
      expect(changes).toEqual([{ kind: "lastChart", source: "remote" }]);
      expect(loadGlobalSettings(s).lastChartId).toBe("x");
      expect(JSON.parse(s.data[PREFS_KEY]!).updatedAt).toBe(6_000); // the guide level stamp did not move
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
      expect(applyRemotePreferences(s, { guideLevel: 40, updatedAt: 5_000 }, Date.now, { force: true })).toBe(true);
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
    expect(applyRemotePreferences(broken, { guideLevel: 1, updatedAt: 1 })).toBe(false);
    expect(applyRemoteLastChart(broken, { chartId: "a", updatedAt: 1 })).toBe(false);
    expect(listChartRecords(broken)).toEqual([]);
  });
});

describe("practice days", () => {
  const at = (ms: number) => () => ms;
  // A fixed moment: the day is whatever the test machine's calendar says, read through the same helper the store uses.
  const T0 = Date.UTC(2026, 8, 1, 12, 0, 0);
  const day = localDay(T0);
  /** This device, as the tests seed it, and another one. */
  const ME = "device-me", OTHER = "device-other";
  const mine = () => fakeStorage({ [DEVICE_KEY]: JSON.stringify({ id: ME }) });
  const row = (over: Partial<PracticeDayRecord> = {}): PracticeDayRecord =>
    ({ chartId: "c1", day, deviceId: OTHER, passes: 3, seconds: 90, bpmLow: 80, bpmHigh: 88, bpmLast: 88, logged: false, lastAt: T0, updatedAt: T0, ...over });

  it("names the local calendar day as YYYY-MM-DD", () => {
    expect(localDay(new Date(2026, 8, 2, 23, 59).getTime())).toBe("2026-09-02");
    expect(localDay(new Date(2026, 0, 5, 0, 0).getTime())).toBe("2026-01-05");
  });

  it("gives the device one id, made on first use and kept beside the other device fields, never in a synced record", () => {
    const s = fakeStorage();
    const id = deviceId(s);
    expect(id).toMatch(/^[0-9a-z-]{16,}$/i);
    expect(deviceId(s)).toBe(id);
    expect(JSON.parse(s.data[DEVICE_KEY]!)).toEqual({ id, keepAwake: true, playSide: "right", labels: {} });
    // Other device writes keep it; a settings save and a global save both pass it through.
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, keepAwake: false }, at(1));
    saveSettings(s, "a", { ...defaults, labels: true }, at(1));
    expect(JSON.parse(s.data[DEVICE_KEY]!)).toEqual({ id, keepAwake: false, playSide: "right", labels: { a: true } });
    expect(loadGlobalSettings(s).keepAwake).toBe(false);
    // Two devices never share an id, and no storage means a throwaway one (nothing can be recorded there anyway).
    expect(deviceId(fakeStorage())).not.toBe(id);
    expect(deviceId(null)).toMatch(/^[0-9a-z-]{16,}$/i);
    const broken: StorageLike = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("quota"); }, removeItem: () => { throw new Error("denied"); } };
    expect(deviceId(broken)).toMatch(/^[0-9a-z-]{16,}$/i);
    // A stored id that is not a string is ignored and replaced.
    const t = fakeStorage({ [DEVICE_KEY]: JSON.stringify({ id: 7, keepAwake: false }) });
    expect(deviceId(t)).toMatch(/^[0-9a-z-]{16,}$/i);
    expect(JSON.parse(t.data[DEVICE_KEY]!).keepAwake).toBe(false);
  });

  it("adds each completed pass to this device's row for today, creating it, widening the range and moving the last tempo", () => {
    const s = mine();
    const changes: SettingsChange[] = [];
    const off = subscribeSettings((c) => { changes.push(c); });
    try {
      expect(readPracticeDays(s, "c1")).toEqual([]);
      recordPass(s, "c1", { seconds: 6.4, bpm: 88, at: T0 }, at(T0 + 1));
      expect(readPracticeDay(s, "c1", day, ME)).toEqual({ chartId: "c1", day, deviceId: ME, passes: 1, seconds: 6, bpmLow: 88, bpmHigh: 88, bpmLast: 88, logged: false, lastAt: T0, updatedAt: T0 + 1 });
      expect(readPracticeDays(s, "c1")).toEqual([{ chartId: "c1", day, passes: 1, seconds: 6, bpmLow: 88, bpmHigh: 88, bpmLast: 88, logged: false, lastAt: T0 }]);
      recordPass(s, "c1", { seconds: 6.4, bpm: 92, at: T0 + 6_400 }, at(T0 + 6_401));
      recordPass(s, "c1", { seconds: 6, bpm: 84, at: T0 + 12_400 }, at(T0 + 12_401));
      expect(readPracticeDay(s, "c1", day, ME)).toEqual({ chartId: "c1", day, deviceId: ME, passes: 3, seconds: 18, bpmLow: 84, bpmHigh: 92, bpmLast: 84, logged: false, lastAt: T0 + 12_400, updatedAt: T0 + 12_401 });
      const change = { kind: "practice", chartId: "c1", day, deviceId: ME, source: "local" };
      expect(changes).toEqual([change, change, change]);
      // Another chart and another day are their own rows; newest day first.
      recordPass(s, "c2", { seconds: 4, bpm: 100, at: T0 }, at(T0));
      const tomorrow = T0 + 24 * 3_600_000;
      recordPass(s, "c1", { seconds: 4, bpm: 96, at: tomorrow }, at(tomorrow));
      expect(readPracticeDays(s, "c1").map((r) => [r.day, r.passes])).toEqual([[localDay(tomorrow), 1], [day, 3]]);
      expect(listPracticeDays(s)).toHaveLength(3);
      expect(latestPracticeByChart(s)).toEqual(new Map([["c1", { day: localDay(tomorrow), lastAt: tomorrow }], ["c2", { day, lastAt: T0 }]]));
      // The stored shape: per chart, per day, per device, without repeating the keys.
      expect(JSON.parse(s.data[PRACTICE_KEY]!).c2[day]).toEqual({ [ME]: { passes: 1, seconds: 4, bpmLow: 100, bpmHigh: 100, bpmLast: 100, logged: false, lastAt: T0, updatedAt: T0 } });
      // A device that never recorded anything gets its id on the first pass.
      const fresh = fakeStorage();
      recordPass(fresh, "c1", { seconds: 4, bpm: 100, at: T0 }, at(T0));
      expect(readPracticeDay(fresh, "c1", day, deviceId(fresh))?.passes).toBe(1);
    } finally {
      off();
    }
  });

  it("writes only this device's row: another device's row for the same day is left as it came, and the two are added up for display", () => {
    const s = mine();
    expect(applyRemotePracticeDay(s, row({ passes: 5, seconds: 150, bpmLow: 84, bpmHigh: 96, bpmLast: 92, lastAt: T0 + 60_000 }))).toBe(true);
    recordPass(s, "c1", { seconds: 6, bpm: 80, at: T0 }, at(T0));
    recordPass(s, "c1", { seconds: 6, bpm: 88, at: T0 + 6_000 }, at(T0 + 6_000));
    recordPass(s, "c1", { seconds: 6, bpm: 88, at: T0 + 12_000 }, at(T0 + 12_000));
    expect(readPracticeDay(s, "c1", day, OTHER)).toEqual(row({ passes: 5, seconds: 150, bpmLow: 84, bpmHigh: 96, bpmLast: 92, lastAt: T0 + 60_000 }));
    expect(readPracticeDay(s, "c1", day, ME)).toMatchObject({ deviceId: ME, passes: 3, seconds: 18, bpmLow: 80, bpmHigh: 88, bpmLast: 88, lastAt: T0 + 12_000 });
    expect(listPracticeDays(s)).toHaveLength(2);
    // 5 and 3 make 8; the range is the widest; the last tempo is the other device's, whose last pass completed later.
    expect(readPracticeDays(s, "c1")).toEqual([{ chartId: "c1", day, passes: 8, seconds: 168, bpmLow: 80, bpmHigh: 96, bpmLast: 92, logged: false, lastAt: T0 + 60_000 }]);
  });

  it("sums rows per day across devices in either order, and the same device's row seen twice does not inflate", () => {
    const a = row({ deviceId: "a", passes: 5, seconds: 150, bpmLow: 84, bpmHigh: 96, bpmLast: 92, lastAt: T0 + 60_000 });
    const b = row({ deviceId: "b", passes: 3, seconds: 90, bpmLow: 80, bpmHigh: 88, bpmLast: 88, lastAt: T0 + 12_000 });
    const summed = { chartId: "c1", day, passes: 8, seconds: 240, bpmLow: 80, bpmHigh: 96, bpmLast: 92, logged: false, lastAt: T0 + 60_000 };
    expect(sumPracticeDays([a, b])).toEqual([summed]);
    expect(sumPracticeDays([b, a])).toEqual([summed]);
    expect(sumPracticeDays([a])).toEqual([{ ...summed, passes: 5, seconds: 150, bpmLow: 84 }]);
    expect(sumPracticeDays([])).toEqual([]);
    // The same instant for the last pass: the higher tempo, whatever the order.
    const c = row({ deviceId: "c", bpmLast: 84, lastAt: T0 }), d = row({ deviceId: "d", bpmLast: 90, lastAt: T0 });
    expect(sumPracticeDays([c, d])[0]!.bpmLast).toBe(90);
    expect(sumPracticeDays([d, c])[0]!.bpmLast).toBe(90);
    // Days and charts stay apart, newest day first.
    const tomorrow = localDay(T0 + 24 * 3_600_000);
    expect(sumPracticeDays([a, row({ deviceId: "a", day: tomorrow, passes: 1 }), row({ chartId: "c2", deviceId: "a", passes: 2 })]).map((r) => [r.chartId, r.day, r.passes]))
      .toEqual([[ "c1", tomorrow, 1], ["c1", day, 5], ["c2", day, 2]]);
    // Through the store: applying a device's row again, in either order with the other device's, leaves 8.
    for (const order of [[a, b, a], [b, a, b, a]]) {
      const s = fakeStorage();
      for (const r of order) applyRemotePracticeDay(s, r);
      expect(readPracticeDays(s, "c1")).toEqual([summed]);
      expect(listPracticeDays(s)).toHaveLength(2);
    }
  });

  it("refuses nonsense and never throws", () => {
    const s = fakeStorage();
    recordPass(s, "", { seconds: 4, bpm: 100, at: T0 });
    recordPass(s, "c1", { seconds: NaN, bpm: 100, at: T0 });
    recordPass(s, "c1", { seconds: 4, bpm: 100, at: -5 });
    recordPass(null, "c1", { seconds: 4, bpm: 100, at: T0 });
    expect(Object.keys(s.data)).toEqual([]);
    const broken: StorageLike = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("quota"); }, removeItem: () => { throw new Error("denied"); } };
    expect(() => recordPass(broken, "c1", { seconds: 4, bpm: 100, at: T0 })).not.toThrow();
    expect(listPracticeDays(broken)).toEqual([]);
    expect(applyRemotePracticeDay(broken, row())).toBe(false);
    // Malformed stored entries are skipped, not repaired: a row without a device level, a bad day, low above high, junk.
    const t = fakeStorage({ [PRACTICE_KEY]: JSON.stringify({
      c1: { [day]: { passes: 2, seconds: 10, bpmLow: 80, bpmHigh: 80, bpmLast: 80, lastAt: 1, updatedAt: 1 }, "not a day": { d: row() }, "2026-09-03": { d: { passes: 1, seconds: 10, bpmLow: 90, bpmHigh: 80, bpmLast: 80, lastAt: 1, updatedAt: 1 } } },
      c2: "junk",
    }) });
    expect(listPracticeDays(t)).toEqual([]);
    expect(listPracticeDays(fakeStorage({ [PRACTICE_KEY]: "{broken" }))).toEqual([]);
  });

  it("validates a remote practice row strictly, device id included, and clamps its tempos like the dial", () => {
    expect(validateRemotePracticeDay(row())).toEqual(row());
    expect(validateRemotePracticeDay(row({ bpmLow: 10, bpmHigh: 999, bpmLast: 500 }))).toEqual(row({ bpmLow: 40, bpmHigh: 240, bpmLast: 240 }));
    expect(validateRemotePracticeDay(row({ bpmLow: 100, bpmHigh: 90 }))).toBeNull();
    expect(validateRemotePracticeDay(row({ passes: -1 }))).toBeNull();
    expect(validateRemotePracticeDay(row({ passes: 1.5 }))).toBeNull();
    expect(validateRemotePracticeDay(row({ seconds: "long" as never }))).toBeNull();
    expect(validateRemotePracticeDay(row({ day: "2026-9-1" }))).toBeNull();
    expect(validateRemotePracticeDay(row({ day: "2026-13-01" }))).toBeNull();
    expect(validateRemotePracticeDay(row({ chartId: "" }))).toBeNull();
    expect(validateRemotePracticeDay(row({ deviceId: "" }))).toBeNull();
    expect(validateRemotePracticeDay({ ...row(), deviceId: undefined })).toBeNull();
    expect(validateRemotePracticeDay({ ...row(), deviceId: 4 })).toBeNull();
    expect(validateRemotePracticeDay({ ...row(), lastAt: undefined })).toBeNull();
    expect(validateRemotePracticeDay({ ...row(), updatedAt: "now" })).toBeNull();
    expect(validateRemotePracticeDay([])).toBeNull();
  });

  it("merges two copies of one device's row by larger totals, wider range and later last tempo, the same in either order and with itself", () => {
    const a = row({ passes: 5, seconds: 150, bpmLow: 80, bpmHigh: 88, bpmLast: 88, lastAt: T0 + 1_000, updatedAt: T0 + 1_000 });
    const b = row({ passes: 3, seconds: 200, bpmLow: 84, bpmHigh: 96, bpmLast: 92, lastAt: T0 + 5_000, updatedAt: T0 + 500 });
    const merged = row({ passes: 5, seconds: 200, bpmLow: 80, bpmHigh: 96, bpmLast: 92, lastAt: T0 + 5_000, updatedAt: T0 + 1_000 });
    expect(mergePracticeDays(a, b)).toEqual(merged);
    expect(mergePracticeDays(b, a)).toEqual(merged);
    expect(mergePracticeDays(a, a)).toEqual(a);
    expect(mergePracticeDays(merged, a)).toEqual(merged);
    expect(mergePracticeDays(merged, b)).toEqual(merged);
    expect(mergePracticeDays(a, b).deviceId).toBe(OTHER);
    // The same instant for the last pass: the higher tempo, so the order of the arguments still does not matter.
    const c = row({ bpmLast: 84, lastAt: T0 }), d = row({ bpmLast: 90, lastAt: T0 });
    expect(mergePracticeDays(c, d).bpmLast).toBe(90);
    expect(mergePracticeDays(d, c).bpmLast).toBe(90);
    expect(samePracticeContent(a, { ...a, updatedAt: 1 })).toBe(true);
    expect(samePracticeContent(a, { ...a, passes: 6 })).toBe(false);
    expect(samePracticeContent(a, { ...a, deviceId: "elsewhere" })).toBe(false); // rows of two devices never say the same thing
  });

  it("applies a remote copy of this device's row by merging into the stored one, notifies only when the content grew, and stores an unseen row whole", () => {
    const s = mine();
    recordPass(s, "c1", { seconds: 30, bpm: 80, at: T0 }, at(T0));
    recordPass(s, "c1", { seconds: 30, bpm: 88, at: T0 + 30_000 }, at(T0 + 30_000));
    const local = readPracticeDay(s, "c1", day, ME)!;
    expect(local).toMatchObject({ passes: 2, seconds: 60, bpmLow: 80, bpmHigh: 88, bpmLast: 88 });
    const changes: SettingsChange[] = [];
    const off = subscribeSettings((c) => { changes.push(c); });
    try {
      // The account's copy of this device's row somehow holds more (a push that landed before its reply was lost, say) but ends earlier.
      const remote = row({ deviceId: ME, passes: 5, seconds: 40, bpmLow: 76, bpmHigh: 92, bpmLast: 92, lastAt: T0 + 10_000, updatedAt: T0 + 10_000 });
      expect(applyRemotePracticeDay(s, remote)).toBe(true);
      expect(readPracticeDay(s, "c1", day, ME)).toEqual(row({ deviceId: ME, passes: 5, seconds: 60, bpmLow: 76, bpmHigh: 92, bpmLast: 88, lastAt: T0 + 30_000, updatedAt: T0 + 30_000 }));
      expect(changes).toEqual([{ kind: "practice", chartId: "c1", day, deviceId: ME, source: "remote" }]);
      // Applying the same thing again, or something the merge already covers, changes and notifies nothing.
      expect(applyRemotePracticeDay(s, remote)).toBe(false);
      expect(applyRemotePracticeDay(s, local)).toBe(false);
      expect(changes).toHaveLength(1);
      // A row this device never saw is stored as it came, and the remote copy is validated first.
      expect(applyRemotePracticeDay(s, row({ chartId: "c9", passes: 1 }))).toBe(true);
      expect(readPracticeDay(s, "c9", day, OTHER)).toEqual(row({ chartId: "c9", passes: 1 }));
      expect(applyRemotePracticeDay(s, row({ chartId: "c9", bpmLow: 300, bpmHigh: 10 }))).toBe(false);
      expect(applyRemotePracticeDay(null, row())).toBe(false);
      expect(changes).toHaveLength(2);
      expect(changes[1]).toEqual({ kind: "practice", chartId: "c9", day, deviceId: OTHER, source: "remote" });
      // Both orders reach the same store.
      const x = fakeStorage(), y = fakeStorage();
      const p = row({ passes: 2, bpmLow: 80, bpmHigh: 84, bpmLast: 84, lastAt: T0 + 1 }), q = row({ passes: 4, bpmLow: 90, bpmHigh: 96, bpmLast: 90, lastAt: T0 + 2 });
      applyRemotePracticeDay(x, p); applyRemotePracticeDay(x, q);
      applyRemotePracticeDay(y, q); applyRemotePracticeDay(y, p);
      expect(readPracticeDay(x, "c1", day, OTHER)).toEqual(readPracticeDay(y, "c1", day, OTHER));
      expect(readPracticeDay(x, "c1", day, OTHER)).toMatchObject({ passes: 4, bpmLow: 80, bpmHigh: 96, bpmLast: 90 });
    } finally {
      off();
    }
  });

  it("marks today by hand in one tap, writing no pass, no seconds and no tempo, and only once", () => {
    const s = mine();
    const changes: SettingsChange[] = [];
    const off = subscribeSettings((c) => { changes.push(c); });
    try {
      expect(logPracticeDay(s, "c1", T0, at(T0 + 1))).toBe(true);
      expect(readPracticeDay(s, "c1", day, ME)).toEqual({ chartId: "c1", day, deviceId: ME, passes: 0, seconds: 0, bpmLow: null, bpmHigh: null, bpmLast: null, logged: true, lastAt: T0, updatedAt: T0 + 1 });
      expect(readPracticeDays(s, "c1")).toEqual([{ chartId: "c1", day, passes: 0, seconds: 0, bpmLow: null, bpmHigh: null, bpmLast: null, logged: true, lastAt: T0 }]);
      expect(changes).toEqual([{ kind: "practice", chartId: "c1", day, deviceId: ME, source: "local" }]);
      // A second tap the same day changes nothing and tells nobody.
      expect(logPracticeDay(s, "c1", T0 + 5_000, at(T0 + 5_001))).toBe(false);
      expect(changes).toHaveLength(1);
      // A pass later that day keeps the mark and brings the tempo with it; the mark is then absorbed by the line.
      recordPass(s, "c1", { seconds: 6, bpm: 88, at: T0 + 9_000 }, at(T0 + 9_001));
      expect(readPracticeDay(s, "c1", day, ME)).toMatchObject({ passes: 1, seconds: 6, bpmLow: 88, bpmHigh: 88, bpmLast: 88, logged: true, lastAt: T0 + 9_000 });
      // A tap on a day already played keeps everything the passes wrote, the last pass's time included.
      recordPass(s, "c2", { seconds: 6, bpm: 90, at: T0 }, at(T0));
      expect(logPracticeDay(s, "c2", T0 + 1, at(T0 + 2))).toBe(true);
      expect(readPracticeDay(s, "c2", day, ME)).toMatchObject({ passes: 1, bpmLast: 90, logged: true, lastAt: T0 });
      // Nowhere to write, or no chart: refused, never thrown.
      expect(logPracticeDay(null, "c1", T0)).toBe(false);
      expect(logPracticeDay(s, "", T0)).toBe(false);
      expect(logPracticeDay(s, "c1", Number.NaN)).toBe(false);
    } finally { off(); }
  });

  it("takes the mark off again, and a row left saying nothing is skipped by the screens and the library", () => {
    const s = mine();
    logPracticeDay(s, "c1", T0, at(T0 + 1));
    expect(latestPracticeByChart(s)).toEqual(new Map([["c1", { day, lastAt: T0 }]]));
    expect(unlogPracticeDay(s, "c1", day, at(T0 + 2))).toBe(true);
    const row = readPracticeDay(s, "c1", day, ME)!;
    expect(row).toMatchObject({ logged: false, passes: 0, seconds: 0, updatedAt: T0 + 2 });
    expect(emptyPracticeDay(row)).toBe(true);
    expect(readPracticeDays(s, "c1")).toEqual([]);
    expect(latestPracticeByChart(s)).toEqual(new Map());
    expect(sumPracticeDays([row])).toEqual([]);
    // Undoing what is not there changes nothing; a day that was played keeps its passes.
    expect(unlogPracticeDay(s, "c1", day, at(T0 + 3))).toBe(false);
    recordPass(s, "c1", { seconds: 6, bpm: 88, at: T0 + 100 }, at(T0 + 100));
    logPracticeDay(s, "c1", T0 + 200, at(T0 + 200));
    expect(unlogPracticeDay(s, "c1", day, at(T0 + 300))).toBe(true);
    expect(readPracticeDays(s, "c1")).toEqual([{ chartId: "c1", day, passes: 1, seconds: 6, bpmLow: 88, bpmHigh: 88, bpmLast: 88, logged: false, lastAt: T0 + 100 }]);
  });

  it("keeps the last pass's time across devices when a tap comes later, so the last tempo is the later pass's", () => {
    // Device A played at 84 then tapped later; device B played at 92 in between. The day finished at 92.
    const a = mine();
    recordPass(a, "c1", { seconds: 6, bpm: 84, at: T0 + 6_000 }, at(T0 + 6_000));
    logPracticeDay(a, "c1", T0 + 9_000, at(T0 + 9_000));
    applyRemotePracticeDay(a, row({ passes: 1, seconds: 6, bpmLow: 92, bpmHigh: 92, bpmLast: 92, lastAt: T0 + 8_000, updatedAt: T0 + 8_000 }));
    expect(readPracticeDays(a, "c1")[0]).toMatchObject({ passes: 2, bpmLow: 84, bpmHigh: 92, bpmLast: 92, logged: true, lastAt: T0 + 8_000 });
  });

  it("holds a row to the table's bounds rather than writing what the account would refuse", () => {
    const s = mine();
    expect(addPracticeSeconds(s, "c1", 200_000, T0, at(T0))).toBe(true);
    expect(readPracticeDay(s, "c1", day, ME)!.seconds).toBe(86400);
    expect(addPracticeSeconds(s, "c1", 60, T0 + 1, at(T0 + 1))).toBe(false); // full: nothing to add
    expect(validateRemotePracticeDay(row({ seconds: 100_000, passes: 20_000 }))).toMatchObject({ seconds: 86400, passes: 10000 });
  });

  it("adds the timer's seconds to the day with no pass and no tempo, and leaves the tempo to the passes", () => {
    const s = mine();
    expect(addPracticeSeconds(s, "c1", 60, T0 + 60_000, at(T0 + 60_001))).toBe(true);
    expect(readPracticeDay(s, "c1", day, ME)).toEqual({ chartId: "c1", day, deviceId: ME, passes: 0, seconds: 60, bpmLow: null, bpmHigh: null, bpmLast: null, logged: false, lastAt: T0 + 60_000, updatedAt: T0 + 60_001 });
    expect(addPracticeSeconds(s, "c1", 59.6, T0 + 120_000, at(T0 + 120_001))).toBe(true);
    expect(readPracticeDay(s, "c1", day, ME)).toMatchObject({ seconds: 120, lastAt: T0 + 120_000 });
    // Nothing to add is not a write.
    expect(addPracticeSeconds(s, "c1", 0, T0 + 130_000)).toBe(false);
    expect(addPracticeSeconds(s, "c1", 0.4, T0 + 130_000)).toBe(false);
    expect(addPracticeSeconds(s, "c1", Number.NaN, T0 + 130_000)).toBe(false);
    // A pass after the timer brings the tempo; the timer's seconds stay.
    recordPass(s, "c1", { seconds: 0, bpm: 84, at: T0 + 200_000 }, at(T0 + 200_001));
    expect(readPracticeDays(s, "c1")).toEqual([{ chartId: "c1", day, passes: 1, seconds: 120, bpmLow: 84, bpmHigh: 84, bpmLast: 84, logged: false, lastAt: T0 + 200_000 }]);
  });

  it("accepts a row without tempos only when it has no passes, and reads a missing logged field as false", () => {
    const blank = { ...row({ passes: 0, seconds: 0 }), bpmLow: null, bpmHigh: null, bpmLast: null, logged: true };
    expect(validateRemotePracticeDay(blank)).toEqual(blank);
    const { bpmLow: _l, bpmHigh: _h, bpmLast: _t, logged: _g, ...absent } = blank;
    expect(validateRemotePracticeDay(absent)).toEqual({ ...blank, logged: false });
    expect(validateRemotePracticeDay({ ...blank, passes: 1 })).toBeNull();
    expect(validateRemotePracticeDay({ ...blank, bpmLow: 80 })).toBeNull(); // all three or none
    expect(validateRemotePracticeDay({ ...row(), logged: "yes" })).toBeNull();
    const { logged: _old, ...before } = row();
    expect(validateRemotePracticeDay(before)).toEqual(row()); // a row written before 1.1
  });

  it("merges the mark by the later write, so an undo survives a round trip, and sums it as any device's yes", () => {
    const yes = row({ logged: true, updatedAt: T0 + 1_000 });
    const undone = row({ logged: false, updatedAt: T0 + 2_000 });
    expect(mergePracticeDays(yes, undone).logged).toBe(false);
    expect(mergePracticeDays(undone, yes).logged).toBe(false);
    expect(mergePracticeDays(yes, row({ logged: false, updatedAt: T0 + 500 })).logged).toBe(true);
    // A tapped row and a played row of the same device: the tempo comes from the copy that has one.
    const tapped = row({ passes: 0, seconds: 0, bpmLow: null, bpmHigh: null, bpmLast: null, logged: true, lastAt: T0 + 9_000, updatedAt: T0 + 9_000 });
    const played = row({ lastAt: T0 + 1_000, updatedAt: T0 + 1_000 });
    const merged = mergePracticeDays(tapped, played);
    expect(merged).toMatchObject({ passes: 3, seconds: 90, bpmLow: 80, bpmHigh: 88, bpmLast: 88, logged: true, lastAt: T0 + 9_000 });
    expect(mergePracticeDays(played, tapped)).toEqual(merged);
    // Summing across devices: a tap on one and passes on another read as one played, logged day.
    const other = { ...tapped, deviceId: ME };
    expect(sumPracticeDays([other, played])).toEqual([{ chartId: "c1", day, passes: 3, seconds: 90, bpmLow: 80, bpmHigh: 88, bpmLast: 88, logged: true, lastAt: T0 + 9_000 }]);
    expect(sumPracticeDays([played, other])).toEqual(sumPracticeDays([other, played]));
    // Two timed rows and no passes: minutes add, no tempo.
    const timed = row({ passes: 0, seconds: 300, bpmLow: null, bpmHigh: null, bpmLast: null });
    expect(sumPracticeDays([timed, { ...timed, deviceId: ME, seconds: 120 }])).toEqual([{ chartId: "c1", day, passes: 0, seconds: 420, bpmLow: null, bpmHigh: null, bpmLast: null, logged: false, lastAt: T0 }]);
  });

  it("finds the latest day a chart was practiced on any device, for the library's Recently practiced order", () => {
    const s = mine();
    const tomorrow = T0 + 24 * 3_600_000;
    recordPass(s, "c1", { seconds: 6, bpm: 80, at: T0 }, at(T0));
    applyRemotePracticeDay(s, row({ day: localDay(tomorrow), lastAt: tomorrow }));         // the other device practiced c1 a day later
    applyRemotePracticeDay(s, row({ chartId: "c2", lastAt: T0 + 5 }));
    recordPass(s, "c2", { seconds: 6, bpm: 80, at: T0 + 9 }, at(T0 + 9));                  // same day, this device's pass completed later
    expect(latestPracticeByChart(s)).toEqual(new Map([["c1", { day: localDay(tomorrow), lastAt: tomorrow }], ["c2", { day, lastAt: T0 + 9 }]]));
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

describe("finder answers", () => {
  const at = (t: number) => () => t;

  it("keeps the answers on the device, with the time of the last change, and nothing else", () => {
    const s = fakeStorage();
    expect(readFinderAnswers(s)).toEqual({});
    saveFinderAnswers(s, { level: ["A basic beat"] }, at(1000));
    expect(readFinderAnswers(s)).toEqual({ level: ["A basic beat"] });
    saveFinderAnswers(s, { level: ["A basic beat"], genre: ["Rock and pop", "Funk and soul"] }, at(2000));
    expect(readFinderAnswers(s)).toEqual({ level: ["A basic beat"], genre: ["Rock and pop", "Funk and soul"] });
    // One device record, no record of its own, and no timestamp of the kind sync uses.
    expect(Object.keys(s.data)).toEqual([DEVICE_KEY]);
    expect(JSON.parse(s.data[DEVICE_KEY]!)).toEqual({ keepAwake: true, playSide: "right", labels: {}, finder: { answers: { level: ["A basic beat"], genre: ["Rock and pop", "Funk and soul"] }, at: 2000 } });
  });

  it("leaves the other device fields alone, and Start over forgets only the answers", () => {
    const s = fakeStorage();
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, playSide: "left" });
    const id = deviceId(s);
    saveFinderAnswers(s, { focus: ["My feet"] }, at(1));
    clearFinderAnswers(s);
    expect(readFinderAnswers(s)).toEqual({});
    expect(deviceId(s)).toBe(id);
    expect(loadGlobalSettings(s).playSide).toBe("left");
    expect(JSON.parse(s.data[DEVICE_KEY]!).finder).toBeUndefined();
  });

  it("remembers the pad toggle beside the answers, and forgets both on Start over", () => {
    const s = fakeStorage();
    const id = deviceId(s);
    // What is under the sticks is not changed by opening a chart and coming back, so it is stored.
    expect(readFinderPad(s)).toBe(false);
    saveFinderPad(s, true, at(1000));
    expect(readFinderPad(s)).toBe(true);
    // Answering a question never turns it off, and turning it off never forgets the answers.
    saveFinderAnswers(s, { level: ["A basic beat"] }, at(2000));
    expect(readFinderPad(s)).toBe(true);
    expect(JSON.parse(s.data[DEVICE_KEY]!).finder).toEqual({ answers: { level: ["A basic beat"] }, pad: true, at: 2000 });
    saveFinderPad(s, false, at(3000));
    expect(readFinderPad(s)).toBe(false);
    expect(readFinderAnswers(s)).toEqual({ level: ["A basic beat"] });
    // Off is the absence of the field, so a device that never touched the toggle stores what it always did.
    expect(JSON.parse(s.data[DEVICE_KEY]!).finder).toEqual({ answers: { level: ["A basic beat"] }, at: 3000 });
    saveFinderPad(s, true, at(4000));
    clearFinderAnswers(s);
    expect(readFinderPad(s)).toBe(false);
    expect(deviceId(s)).toBe(id);
  });

  it("drops an answer that is not a list of labels and never throws on unusable storage", () => {
    expect(readFinderAnswers(fakeStorage({ [DEVICE_KEY]: JSON.stringify({ finder: "nope" }) }))).toEqual({});
    expect(readFinderAnswers(fakeStorage({ [DEVICE_KEY]: JSON.stringify({ finder: { answers: { level: "A basic beat", focus: [7, "My feet", ""], genre: [] } } }) }))).toEqual({ focus: ["My feet"] });
    const broken: StorageLike = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("quota"); }, removeItem: () => { throw new Error("denied"); } };
    expect(() => saveFinderAnswers(broken, { level: ["A basic beat"] })).not.toThrow();
    expect(() => clearFinderAnswers(broken)).not.toThrow();
    expect(readFinderAnswers(null)).toEqual({});
    expect(() => saveFinderAnswers(null, { level: ["A basic beat"] })).not.toThrow();
    expect(readFinderPad(fakeStorage({ [DEVICE_KEY]: JSON.stringify({ finder: { answers: {}, pad: "yes" } }) }))).toBe(false);
    expect(readFinderPad(null)).toBe(false);
    expect(() => saveFinderPad(broken, true)).not.toThrow();
    expect(() => saveFinderPad(null, true)).not.toThrow();
  });
});

describe("the last eight weeks as squares, on this device", () => {
  it("is off until turned on, stays off on a malformed value, and never touches the account record", () => {
    const s = fakeStorage();
    expect(isEightWeeksShown(s)).toBe(false);
    expect(isEightWeeksShown(null)).toBe(false);
    s.data[DEVICE_KEY] = JSON.stringify({ eightWeeks: "yes" });
    expect(isEightWeeksShown(s)).toBe(false);
    setEightWeeksShown(s, true);
    expect(isEightWeeksShown(s)).toBe(true);
    expect(JSON.parse(s.data[DEVICE_KEY]!)).toMatchObject({ eightWeeks: true });
    expect(s.data[PREFS_KEY]).toBeUndefined();
    // Off is the absence of the field, so the record a device never touched is byte for byte what it was.
    setEightWeeksShown(s, false);
    expect(isEightWeeksShown(s)).toBe(false);
    expect(JSON.parse(s.data[DEVICE_KEY]!)).not.toHaveProperty("eightWeeks");
    setEightWeeksShown(null, true);
  });
});

describe("the offer to download everything, once, on this device", () => {
  it("is open until taken or dismissed, closes for good on either, ignores a malformed value, and never touches the account record", () => {
    const s = fakeStorage();
    expect(isDownloadOfferDone(s)).toBe(false);
    expect(isDownloadOfferDone(null)).toBe(false);
    s.data[DEVICE_KEY] = JSON.stringify({ downloadOfferDone: "yes", keepAwake: true });
    expect(isDownloadOfferDone(s)).toBe(false);
    closeDownloadOffer(s);
    expect(isDownloadOfferDone(s)).toBe(true);
    // The rest of the device record is kept, and the account record is not written.
    expect(JSON.parse(s.data[DEVICE_KEY]!)).toMatchObject({ downloadOfferDone: true, keepAwake: true });
    expect(s.data[PREFS_KEY]).toBeUndefined();
    closeDownloadOffer(s);
    closeDownloadOffer(null);
    expect(isDownloadOfferDone(s)).toBe(true);
  });
});
