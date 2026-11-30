import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { BarMeter } from "../chart/loop";
import { DEFAULT_GLOBAL, DEVICE_KEY, applyRemoteChartSettings, defaultSettings, isFavourite, loadGlobalSettings, loadSettings, readChartRecord, readPracticeDay, readPracticeDays, readPreferencesRecord, recordPass, saveGlobalSettings, saveSettings, setFavourite, subscribeSettings, type SettingsChange, type StorageLike } from "../settings";
import { listMyCharts, newChartDocument, saveMyChart } from "../myCharts";
import { NOT_A_DATA_FILE, exportLocalData, importDataFile, importSummary, parseDataFile } from "./dataFile";

/**
 * The data file against a fake storage. The fixture is what Download my data
 * writes: twelve records, three of them broken on purpose (a chart record
 * with a tempo that is a word, a favourite whose flag is a word, a practice
 * row whose low tempo is above its high).
 */

const FIXTURE = readFileSync(new URL("./__fixtures__/barline-data.json", import.meta.url), "utf8");
const TEACHER = "01J9YB2G7QZ4N8S5T1KX3M9VWE";
const TWO_BAR = "01J9YC0ECRASH0N1TW0BARPHR0";
const UNKNOWN = "chart-this-build-does-not-have";

function fakeStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => (k in data ? data[k]! : null), setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}

const bars = (n: number): BarMeter => Array.from({ length: n }, () => ({ ts: { num: 4, den: 4 } }));
/** The library this build knows: the teacher's six bars and a two-bar phrase. */
const meterOf = (chartId: string) => (chartId === TEACHER ? bars(6) : chartId === TWO_BAR ? bars(2) : null);
const thisDevice = (id: string) => ({ [DEVICE_KEY]: JSON.stringify({ id, keepAwake: true, playSide: "right", labels: {} }) });
const defaults = defaultSettings(80, false);
/** Noon on the fixture's day by the device's own calendar, so a pass recorded then lands on "2026-09-01" in any time zone. */
const NOON = new Date(2026, 8, 1, 12, 0).getTime();

describe("parseDataFile", () => {
  it("rejects text that is not JSON, JSON that is not an object, and an object without the three record lists", () => {
    expect(parseDataFile("{not json")).toBeNull();
    expect(parseDataFile("[1, 2]")).toBeNull();
    expect(parseDataFile("\"a string\"")).toBeNull();
    expect(parseDataFile("{}")).toBeNull();
    expect(parseDataFile(JSON.stringify({ id: "x", title: "A chart file", bars: [] }))).toBeNull();
    expect(parseDataFile(JSON.stringify({ chartSettings: [], favourites: {}, practiceDays: [] }))).toBeNull();
  });

  it("accepts the export shape, reading absent single records as null", () => {
    expect(parseDataFile(FIXTURE)).toMatchObject({ chartSettings: expect.any(Array), favourites: expect.any(Array), practiceDays: expect.any(Array) });
    expect(parseDataFile(JSON.stringify({ chartSettings: [], favourites: [], practiceDays: [] }))).toEqual({ preferences: null, lastChart: null, chartSettings: [], favourites: [], practiceDays: [], charts: [] });
  });
});

describe("importDataFile", () => {
  it("returns null for a corrupt file or the wrong shape, and writes nothing", () => {
    const storage = fakeStorage();
    expect(importDataFile(storage, "{not json", { meterOf })).toBeNull();
    expect(importDataFile(storage, JSON.stringify({ hello: "world" }), { meterOf })).toBeNull();
    expect(storage.data).toEqual({});
    expect(NOT_A_DATA_FILE).toBe("That file is not a Bar Line export.");
  });

  it("imports every valid record into an empty device and skips the broken ones", () => {
    const storage = fakeStorage(thisDevice("device-here"));
    const result = importDataFile(storage, FIXTURE, { meterOf });
    expect(result).toEqual({ imported: 9, skipped: 3 });
    expect(importSummary(result!)).toBe("Imported 9 records, 3 skipped.");
    expect(readPreferencesRecord(storage)).toEqual({ guideLevel: 60, updatedAt: 5000 });
    expect(loadGlobalSettings(storage)).toMatchObject({ guideLevel: 60, lastChartId: TEACHER });
    // The teacher chart is known: its loop is bounded by the six bars and kept.
    expect(loadSettings(storage, TEACHER, defaults, bars(6))).toMatchObject({ loop: { a: 1, b: 2 }, bpm: 96, countMode: "click" });
    // The two-bar chart is known and the loop reaches bar 5: the loop is dropped, the record kept, as loading does.
    expect(readChartRecord(storage, TWO_BAR)).toMatchObject({ loop: null, bpm: 72, counts: true, updatedAt: 5000 });
    // A chart this build does not know keeps its record and its loop, checked for shape only, like a record pulled from the account.
    expect(readChartRecord(storage, UNKNOWN)).toMatchObject({ loop: { a: 2, b: 3 }, bpm: 110 });
    expect(readChartRecord(storage, "broken")).toBeNull();
    expect(isFavourite(storage, TEACHER)).toBe(true);
    expect(isFavourite(storage, TWO_BAR)).toBe(false);
    expect(isFavourite(storage, "broken")).toBe(false);
    // The other device's row is stored as that device's row, beside this device's own; the screens add them up.
    expect(readPracticeDay(storage, TEACHER, "2026-09-01", "device-file")).toMatchObject({ passes: 5, seconds: 150 });
    expect(readPracticeDay(storage, TEACHER, "2026-09-01", "device-here")).toMatchObject({ passes: 3, seconds: 90 });
    expect(readPracticeDays(storage, TEACHER)).toEqual([{ chartId: TEACHER, day: "2026-09-01", passes: 8, seconds: 240, bpmLow: 80, bpmHigh: 96, bpmLast: 88, logged: false, lastAt: 1788257400000 }]);
  });

  it("skips records older than what is here and applies newer ones, by the same rule a pull uses", () => {
    const storage = fakeStorage(thisDevice("device-here"));
    saveSettings(storage, TEACHER, { ...defaults, bpm: 120 }, () => 9_000); // newer than the file
    saveGlobalSettings(storage, { ...DEFAULT_GLOBAL, guideLevel: 30, lastChartId: TWO_BAR }, () => 1_000); // older than the file
    setFavourite(storage, TEACHER, true, () => 5_000); // the same, same stamp
    const result = importDataFile(storage, FIXTURE, { meterOf });
    expect(result).toEqual({ imported: 7, skipped: 5 });
    expect(readChartRecord(storage, TEACHER)).toMatchObject({ bpm: 120, updatedAt: 9_000 });
    expect(readPreferencesRecord(storage)).toEqual({ guideLevel: 60, updatedAt: 5000 });
    expect(loadGlobalSettings(storage).lastChartId).toBe(TEACHER);
    expect(isFavourite(storage, TEACHER)).toBe(true);
    // The same file again changes nothing.
    expect(importDataFile(storage, FIXTURE, { meterOf })).toEqual({ imported: 0, skipped: 12 });
  });

  it("announces what it changed as an import, except other devices' practice rows, which are remote", () => {
    const storage = fakeStorage(thisDevice("device-here"));
    const changes: SettingsChange[] = [];
    const unsub = subscribeSettings((c) => { changes.push(c); });
    try {
      importDataFile(storage, FIXTURE, { meterOf });
    } finally {
      unsub();
    }
    expect(changes).toEqual([
      { kind: "global", source: "import" },
      { kind: "lastChart", source: "import" },
      { kind: "chart", chartId: TEACHER, source: "import" },
      { kind: "chart", chartId: TWO_BAR, source: "import" },
      { kind: "chart", chartId: UNKNOWN, source: "import" },
      { kind: "favourite", chartId: TEACHER, source: "import" },
      { kind: "favourite", chartId: TWO_BAR, source: "import" },
      { kind: "practice", chartId: TEACHER, day: "2026-09-01", deviceId: "device-file", source: "remote" },
      { kind: "practice", chartId: TEACHER, day: "2026-09-01", deviceId: "device-here", source: "import" },
    ]);
  });

  it("merges a copy of this device's own row instead of replacing it, so a re-import never shrinks it", () => {
    const storage = fakeStorage(thisDevice("device-here"));
    recordPass(storage, TEACHER, { seconds: 30, bpm: 100, at: NOON }, () => NOON);
    const mine = readPracticeDay(storage, TEACHER, "2026-09-01", "device-here");
    expect(mine).toMatchObject({ passes: 1, bpmHigh: 100 });
    importDataFile(storage, FIXTURE, { meterOf });
    expect(readPracticeDay(storage, TEACHER, "2026-09-01", "device-here")).toMatchObject({ passes: 3, seconds: 90, bpmLow: 84, bpmHigh: 100, bpmLast: 100 });
  });

  it("without a meter for any chart, keeps every loop by shape, as the account pull does", () => {
    const storage = fakeStorage();
    importDataFile(storage, FIXTURE);
    expect(readChartRecord(storage, TWO_BAR)).toMatchObject({ loop: { a: 0, b: 5 } });
    expect(loadSettings(storage, TWO_BAR, defaults, bars(2)).loop).toBeNull(); // and loading bounds it against the chart
  });

  it("with no storage, every record is skipped and nothing throws", () => {
    expect(importDataFile(null, FIXTURE, { meterOf })).toEqual({ imported: 0, skipped: 12 });
  });
});

describe("exportLocalData", () => {
  it("round-trips through import: a second device restored from the file holds the same records, the first device's practice under its own id", () => {
    const first = fakeStorage(thisDevice("device-first"));
    saveSettings(first, TEACHER, { ...defaults, bpm: 92, loop: { a: 0, b: 1 } }, () => 4_000);
    saveGlobalSettings(first, { ...DEFAULT_GLOBAL, guideLevel: 55, lastChartId: TEACHER }, () => 4_500);
    setFavourite(first, TWO_BAR, true, () => 4_600);
    setFavourite(first, TWO_BAR, false, () => 4_700);
    recordPass(first, TEACHER, { seconds: 20, bpm: 92, at: NOON }, () => NOON);
    const file = exportLocalData(first);
    expect(file).toMatchObject({ practiceCursor: null, chartSettings: [expect.objectContaining({ chartId: TEACHER })], favourites: [{ chartId: TWO_BAR, favourite: false, updatedAt: 4_700 }] });
    expect(file.practiceDays).toEqual([expect.objectContaining({ deviceId: "device-first", passes: 1 })]);

    const second = fakeStorage(thisDevice("device-second"));
    const result = importDataFile(second, JSON.stringify(file), { meterOf });
    expect(result).toEqual({ imported: 5, skipped: 0 });
    const again = exportLocalData(second);
    expect(again).toEqual(file);
    expect(readPracticeDay(second, TEACHER, "2026-09-01", "device-first")).toMatchObject({ passes: 1 });
    expect(readPracticeDay(second, TEACHER, "2026-09-01", "device-second")).toBeNull();
    // Importing the file back where it came from changes nothing.
    expect(importDataFile(first, JSON.stringify(file), { meterOf })).toEqual({ imported: 0, skipped: 5 });
  });

  it("is empty on a fresh device and ignores records the stores cannot sync", () => {
    expect(exportLocalData(fakeStorage())).toEqual({ preferences: null, lastChart: null, chartSettings: [], favourites: [], practiceDays: [], practiceCursor: null, charts: [] });
    const storage = fakeStorage();
    applyRemoteChartSettings(storage, { chartId: TEACHER, loop: null, bpm: 100, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 1 });
    expect(exportLocalData(storage).chartSettings).toEqual([{ chartId: TEACHER, loop: null, bpm: 100, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 1 }]);
  });
});

describe("the drummer's own charts in the file", () => {
  const ID = "11111111-0000-0000-0000-000000000001";
  const chartRecord = (title: string, updatedAt: number, deletedAt: number | null = null) =>
    ({ id: ID, title, chart: newChartDocument(ID, title), rightsSource: "original" as const, updatedAt, deletedAt });

  it("downloads them whole and reads them back, keeping whichever copy is newer", () => {
    const source = fakeStorage();
    saveMyChart(source, { id: ID, title: "Lesson beat", chart: newChartDocument(ID, "Lesson beat") }, () => 5_000);
    const file = exportLocalData(source);
    expect(file.charts.map((r) => [r.title, r.updatedAt])).toEqual([["Lesson beat", 5_000]]);

    // Onto a device that has nothing: the chart arrives and is announced as an import, so the queue sends it.
    const target = fakeStorage();
    const changes: SettingsChange[] = [];
    const unsub = subscribeSettings((c) => { changes.push(c); });
    try {
      expect(importDataFile(target, JSON.stringify(file), { meterOf })).toEqual({ imported: 1, skipped: 0 });
    } finally {
      unsub();
    }
    expect(changes).toEqual([{ kind: "chart_doc", id: ID, source: "import" }]);
    expect(listMyCharts(target).map((r) => r.title)).toEqual(["Lesson beat"]);

    // The same file again says nothing new, and an older copy in a file cannot undo a newer chart here.
    expect(importDataFile(target, JSON.stringify(file), { meterOf })).toEqual({ imported: 0, skipped: 1 });
    saveMyChart(target, { id: ID, title: "Edited here", chart: newChartDocument(ID, "Edited here") }, () => 9_000);
    expect(importDataFile(target, JSON.stringify({ ...file, charts: [chartRecord("Older", 6_000)] }), { meterOf })).toEqual({ imported: 0, skipped: 1 });
    expect(listMyCharts(target).map((r) => r.title)).toEqual(["Edited here"]);
    // A deletion in the file wins when it is the later write.
    expect(importDataFile(target, JSON.stringify({ ...file, charts: [chartRecord("Edited here", 10_000, 10_000)] }), { meterOf })).toEqual({ imported: 1, skipped: 0 });
    expect(listMyCharts(target)).toEqual([]);
  });

  it("drops a chart in the file that fails the eight rules, and reads a file written before My charts", () => {
    const target = fakeStorage();
    const broken = chartRecord("Broken", 5_000);
    broken.chart.bars[0]!.voices[0]!.events = [];
    expect(importDataFile(target, JSON.stringify({ chartSettings: [], favourites: [], practiceDays: [], charts: [broken] }), { meterOf })).toEqual({ imported: 0, skipped: 1 });
    expect(listMyCharts(target)).toEqual([]);
    expect(parseDataFile(FIXTURE)!.charts).toEqual([]);
  });
});
