import { describe, expect, it } from "vitest";
import type { Chart } from "@barline/chart-schema";
import {
  MY_CHARTS_CAP, MY_CHARTS_KEY, NEW_CHART_TITLE, applyRemoteChart, clearMyCharts, copyChartDocument, copyMyChart, countMyCharts, duplicateMyChart, countUnreadableCharts, createMyChart, deleteMyChart, isAutoTitle, takeCopied, untitledName,
  listMyChartRecords, listMyCharts, newChartDocument, newChartId, readMyChart, readMyChartRecord, saveMyChart, tagMyChart,
} from "./myCharts";
import { subscribeSettings, type SettingsChange, type StorageLike } from "./settings";
import { validateChart } from "barline-engrave";

function fakeStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => (k in data ? data[k]! : null), setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}

/** Collects the change notices a block of writes fires. */
function watch(run: () => void): SettingsChange[] {
  const seen: SettingsChange[] = [];
  const off = subscribeSettings((c) => { seen.push(c); });
  try {
    run();
  } finally {
    off();
  }
  return seen;
}

const ID = "11111111-0000-0000-0000-000000000001";
const OTHER = "22222222-0000-0000-0000-000000000002";
const chartFor = (id: string, title = NEW_CHART_TITLE) => newChartDocument(id, title);
const at = (n: number) => () => n;

describe("the new chart a drummer starts from", () => {
  it("is one bar of 4/4 with hi-hat eighths and passes the nine rules", () => {
    const chart = newChartDocument(ID);
    expect(chart.title).toBe("New chart");
    expect(chart.bars).toHaveLength(1);
    expect(chart.timeSignature).toEqual({ num: 4, den: 4 });
    expect(chart.bars[0]!.voices[0]!.events).toHaveLength(8);
    expect(chart.bars[0]!.voices[0]!.events.every((e) => JSON.stringify(e) === JSON.stringify({ dur: "1/8", notes: [{ drum: "hihat" }] }))).toBe(true);
    expect(chart.rights).toEqual({ source: "original", status: "private" });
    expect(validateChart(chart)).toEqual([]);
  });

  it("gets an id of its own each time, in the shape the charts table stores", () => {
    const a = newChartId(), b = newChartId();
    expect(a).not.toBe(b);
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe("saveMyChart", () => {
  it("writes the record under its id, validated on the way back out", () => {
    const storage = fakeStorage();
    expect(saveMyChart(storage, { id: ID, title: "Lesson beat", chart: chartFor(ID, "Lesson beat") }, at(1_000))).toBe("saved");
    expect(JSON.parse(storage.data[MY_CHARTS_KEY]!)[ID]).toMatchObject({ title: "Lesson beat", rightsSource: "original", updatedAt: 1_000, deletedAt: null });
    const record = readMyChart(storage, ID)!;
    expect(record.id).toBe(ID);
    expect(record.chart.bars).toHaveLength(1);
    expect(listMyCharts(storage).map((r) => r.id)).toEqual([ID]);
  });

  it("stamps updatedAt only when the content changed, and notifies only then", () => {
    const storage = fakeStorage();
    saveMyChart(storage, { id: ID, title: "Lesson beat", chart: chartFor(ID, "Lesson beat") }, at(1_000));
    const again = watch(() => {
      expect(saveMyChart(storage, { id: ID, title: "Lesson beat", chart: chartFor(ID, "Lesson beat") }, at(9_000))).toBe("unchanged");
    });
    expect(again).toEqual([]);
    expect(readMyChart(storage, ID)!.updatedAt).toBe(1_000);
    const changed = watch(() => {
      expect(saveMyChart(storage, { id: ID, title: "Lesson beat two", chart: chartFor(ID, "Lesson beat") }, at(9_000))).toBe("saved");
    });
    expect(changed).toEqual([{ kind: "chart_doc", id: ID, source: "local" }]);
    expect(readMyChart(storage, ID)!.updatedAt).toBe(9_000);
  });

  it("refuses a document that does not pass the nine rules, and a device that is full", () => {
    const storage = fakeStorage();
    const short = chartFor(ID);
    short.bars[0]!.voices[0]!.events = short.bars[0]!.voices[0]!.events.slice(0, 3); // three eighths do not fill a 4/4 bar
    expect(saveMyChart(storage, { id: ID, title: "Too short", chart: short }, at(1))).toBe("invalid");
    expect(readMyChartRecord(storage, ID)).toBeNull();

    for (let i = 0; i < MY_CHARTS_CAP; i++) {
      const id = `1111111-0000-0000-0000-${String(i).padStart(12, "0")}`;
      expect(saveMyChart(storage, { id, title: `Chart ${i}`, chart: chartFor(id) }, at(1))).toBe("saved");
    }
    expect(countMyCharts(storage)).toBe(MY_CHARTS_CAP);
    expect(saveMyChart(storage, { id: OTHER, title: "One too many", chart: chartFor(OTHER) }, at(2))).toBe("full");
    // A chart the device already holds still saves at the cap, as an upsert does at the account's.
    expect(saveMyChart(storage, { id: "1111111-0000-0000-0000-000000000000", title: "Renamed", chart: chartFor("1111111-0000-0000-0000-000000000000") }, at(3))).toBe("saved");
  });

  it("keeps working with no storage at all", () => {
    expect(saveMyChart(null, { id: ID, title: "x", chart: chartFor(ID) })).toBe("no_storage");
    expect(listMyCharts(null)).toEqual([]);
    expect(readMyChart(null, ID)).toBeNull();
    expect(createMyChart(null)).toBeNull();
  });
});

describe("deleteMyChart", () => {
  it("is soft: the row stays with deletedAt set, the lists hide it, and the change is announced", () => {
    const storage = fakeStorage();
    saveMyChart(storage, { id: ID, title: "Lesson beat", chart: chartFor(ID) }, at(1_000));
    const seen = watch(() => { expect(deleteMyChart(storage, ID, at(2_000))).toBe(true); });
    expect(seen).toEqual([{ kind: "chart_doc", id: ID, source: "local" }]);
    expect(listMyCharts(storage)).toEqual([]);
    expect(readMyChart(storage, ID)).toBeNull();
    const record = readMyChartRecord(storage, ID)!;
    expect(record).toMatchObject({ deletedAt: 2_000, updatedAt: 2_000 });
    expect(listMyChartRecords(storage).map((r) => r.id)).toEqual([ID]);
    // A second delete changes nothing.
    expect(deleteMyChart(storage, ID, at(3_000))).toBe(false);
    expect(readMyChartRecord(storage, ID)!.updatedAt).toBe(2_000);
    // Saving it again brings it back, which is what latest write wins means for a deletion.
    expect(saveMyChart(storage, { id: ID, title: "Lesson beat", chart: chartFor(ID) }, at(4_000))).toBe("saved");
    expect(listMyCharts(storage).map((r) => r.id)).toEqual([ID]);
  });
});

describe("applyRemoteChart", () => {
  const remote = (over: Record<string, unknown> = {}) => ({ id: ID, title: "From the account", chart: chartFor(ID), rightsSource: "original" as const, updatedAt: 5_000, deletedAt: null, ...over });

  it("writes a newer copy, skips an older one and takes the tie", () => {
    const storage = fakeStorage();
    saveMyChart(storage, { id: ID, title: "Here", chart: chartFor(ID) }, at(4_000));
    expect(applyRemoteChart(storage, remote({ updatedAt: 3_000 }))).toBe(false);
    expect(readMyChart(storage, ID)!.title).toBe("Here");
    expect(applyRemoteChart(storage, remote({ updatedAt: 5_000 }))).toBe(true);
    expect(readMyChart(storage, ID)!.title).toBe("From the account");
    // An equal stamp saying the same thing writes nothing and notifies nobody.
    const quiet = watch(() => { expect(applyRemoteChart(storage, remote({ updatedAt: 5_000 }))).toBe(false); });
    expect(quiet).toEqual([]);
  });

  it("notifies as remote, or as import when the data file says so, and rejects a record that fails the rules", () => {
    const storage = fakeStorage();
    expect(watch(() => { applyRemoteChart(storage, remote()); })).toEqual([{ kind: "chart_doc", id: ID, source: "remote" }]);
    expect(watch(() => { applyRemoteChart(storage, remote({ title: "Imported", updatedAt: 6_000 }), { source: "import" }); })).toEqual([{ kind: "chart_doc", id: ID, source: "import" }]);
    expect(applyRemoteChart(storage, remote({ id: OTHER, updatedAt: 7_000 }))).toBe(false); // chart.id does not match the record id
    expect(applyRemoteChart(null, remote())).toBe(false);
  });

  it("lets a deletion beat an older edit here, and an edit beat an older deletion", () => {
    const storage = fakeStorage();
    saveMyChart(storage, { id: ID, title: "Edited here", chart: chartFor(ID) }, at(4_000));
    expect(applyRemoteChart(storage, remote({ title: "Edited here", updatedAt: 6_000, deletedAt: 6_000 }))).toBe(true);
    expect(listMyCharts(storage)).toEqual([]);
    expect(readMyChartRecord(storage, ID)!.deletedAt).toBe(6_000);
    // The other way round: this device deleted it, the account has a later edit.
    expect(applyRemoteChart(storage, remote({ title: "Back", updatedAt: 7_000 }))).toBe(true);
    expect(listMyCharts(storage).map((r) => r.title)).toEqual(["Back"]);
    // And an older deletion from the account cannot undo a later edit here.
    expect(applyRemoteChart(storage, remote({ updatedAt: 6_500, deletedAt: 6_500 }))).toBe(false);
    expect(listMyCharts(storage)).toHaveLength(1);
  });
});

describe("the store on read", () => {
  it("drops entries that are not records, or whose chart fails the rules, and keeps the rest", () => {
    const storage = fakeStorage();
    saveMyChart(storage, { id: ID, title: "Good", chart: chartFor(ID) }, at(1_000));
    const store = JSON.parse(storage.data[MY_CHARTS_KEY]!);
    store[OTHER] = { title: "Bad", chart: { schemaVersion: "1.0", id: OTHER, title: "Bad", bars: [{ voices: [{ stem: "up", events: [{ dur: "1/4" }] }] }] }, rightsSource: "original", updatedAt: 2, deletedAt: null };
    store["33333333-0000-0000-0000-000000000003"] = "not a record";
    storage.data[MY_CHARTS_KEY] = JSON.stringify(store);
    expect(listMyChartRecords(storage).map((r) => r.id)).toEqual([ID]);
    expect(listMyCharts(storage).map((r) => r.id)).toEqual([ID]);
  });

  it("shows the most recently written chart first", () => {
    const storage = fakeStorage();
    saveMyChart(storage, { id: ID, title: "First", chart: chartFor(ID) }, at(1_000));
    saveMyChart(storage, { id: OTHER, title: "Second", chart: chartFor(OTHER) }, at(2_000));
    expect(listMyCharts(storage).map((r) => r.title)).toEqual(["Second", "First"]);
  });
});

describe("createMyChart and clearMyCharts", () => {
  it("makes a chart that is ready to open and to push", () => {
    const storage = fakeStorage();
    const record = createMyChart(storage, at(1_000), () => ID)!;
    // The name is given at creation now, so a chart is distinct in the library from the first tap.
    expect(record).toMatchObject({ id: ID, rightsSource: "original", updatedAt: 1_000, deletedAt: null });
    expect(record!.title).toMatch(/^New chart, \d{1,2} [A-Z][a-z]{2}$/);
    expect(readMyChart(storage, ID)!.chart.id).toBe(ID);
    expect(validateChart(record.chart)).toEqual([]);
  });

  it("takes every chart off the device and says so, for a shared kit", () => {
    const storage = fakeStorage();
    createMyChart(storage, at(1_000), () => ID);
    createMyChart(storage, at(2_000), () => OTHER);
    const seen = watch(() => { clearMyCharts(storage); });
    expect(seen.map((c) => c.kind === "chart_doc" && `${c.id}:${c.source}`).sort()).toEqual([`${ID}:remote`, `${OTHER}:remote`]);
    expect(MY_CHARTS_KEY in storage.data).toBe(false);
    expect(listMyCharts(storage)).toEqual([]);
  });
});

describe("a catalogue chart as the start of a copy", () => {
  const source = (): Chart => ({
    schemaVersion: "1.0", id: "01J9YCATALOGUE0000000000X", title: "Money beat", subtitle: "The beat", author: "Bar Line",
    tempo: { bpm: 80 }, timeSignature: { num: 4, den: 4 },
    tags: { difficulty: 1, kind: "groove" }, rights: { source: "original", status: "private", author: "Bar Line", notes: "Reviewed." },
    playback: { countInBars: 1 }, notes: "Rated 1 because bar 1 is the whole chart.",
    bars: [
      { section: "Groove", repeatStart: true, voices: [{ stem: "up", events: [{ dur: "1/2", notes: [{ drum: "hihat" }] }, { dur: "1/2", notes: [{ drum: "snare" }] }] }] },
      { simile: true, text: "again", repeatEnd: 4, voices: [{ stem: "up", events: [{ dur: "1/1", notes: [{ drum: "kick" }] }] }] },
    ],
  } as Chart);

  it("keeps the title, the tempo, the meter and every bar as written, and drops what was true of the original", () => {
    const copy = copyChartDocument(source(), ID);
    expect(copy.id).toBe(ID);
    expect(copy.title).toBe("Money beat");
    expect(copy.tempo).toEqual({ bpm: 80 });
    expect(copy.bars).toEqual(source().bars);
    expect(copy.playback).toEqual({ countInBars: 1 });
    expect(copy.rights).toEqual({ source: "original", status: "private" });
    for (const key of ["notes", "tags", "subtitle", "author"]) expect(key in copy, key).toBe(false);
    expect(Object.keys(copy).indexOf("rights")).toBeLessThan(Object.keys(copy).indexOf("bars"));
    expect(validateChart(copy)).toEqual([]);
  });

  it("is a separate document: editing the copy leaves the catalogue chart alone", () => {
    const original = source();
    const copy = copyChartDocument(original, ID);
    copy.bars[0]!.section = "Changed";
    expect(original.bars[0]!.section).toBe("Groove");
  });

  it("saves the copy as the drummer's own and flags it once for the editor", () => {
    const storage = fakeStorage();
    const { result, record } = copyMyChart(storage, source(), at(5_000), () => ID);
    expect(result).toBe("saved");
    expect(record).toMatchObject({ id: ID, title: "Money beat", rightsSource: "original", updatedAt: 5_000, deletedAt: null });
    expect(takeCopied(ID)).toBe(true);
    expect(takeCopied(ID)).toBe(false);
  });

  it("returns null and flags nothing when the device is full", () => {
    const storage = fakeStorage();
    for (let i = 0; i < MY_CHARTS_CAP; i++) createMyChart(storage, at(1_000), () => `id-${i}`);
    expect(copyMyChart(storage, source(), at(5_000), () => ID)).toEqual({ result: "full", record: null });
    expect(takeCopied(ID)).toBe(false);
  });

  it("a duplicate of the drummer's own chart keeps the paragraph and the tags, and only the stamps go", () => {
    const own = { ...source(), createdAt: "2026-09-01T00:00:00Z", updatedAt: "2026-09-02T00:00:00Z", subtitle: "Week 3", x: { note: "kept" } } as Chart;
    const copy = copyChartDocument(own, ID, "own");
    expect(copy.id).toBe(ID);
    expect(copy.notes).toBe("Rated 1 because bar 1 is the whole chart.");
    expect(copy.tags).toEqual({ difficulty: 1, kind: "groove" });
    expect(copy.subtitle).toBe("Week 3");
    expect(copy.x).toEqual({ note: "kept" });
    expect(copy.bars).toEqual(own.bars);
    for (const key of ["createdAt", "updatedAt"]) expect(key in copy, key).toBe(false);
    expect(validateChart(copy)).toEqual([]);
    const storage = fakeStorage();
    const { result, record } = duplicateMyChart(storage, own, at(5_000), () => ID);
    expect(result).toBe("saved");
    expect(record!.chart.notes).toBe(own.notes);
    expect(takeCopied(ID)).toBe(true);
  });

  it("a copy of an imported chart stays imported, so it can never be published as the drummer's own", () => {
    const imported = { ...source(), rights: { source: "imported" as const, status: "private" as const } };
    expect(copyChartDocument(imported, ID).rights).toEqual({ source: "imported", status: "private" });
    const storage = fakeStorage();
    expect(copyMyChart(storage, imported, at(5_000), () => ID).record!.rightsSource).toBe("imported");
    // A duplicate of a kept chart is still a kept chart.
    expect(copyChartDocument(imported, ID, "own").rights).toEqual({ source: "imported", status: "private" });
    expect(duplicateMyChart(fakeStorage(), imported, at(5_000), () => ID).record!.rightsSource).toBe("imported");
  });
});

describe("charts on this device that cannot be read", () => {
  it("counts the entries that fail validation and leaves them where they are", () => {
    const storage = fakeStorage();
    createMyChart(storage, at(1_000), () => ID);
    const store = JSON.parse(storage.data[MY_CHARTS_KEY]!);
    store["bad-1"] = { ...store[ID], chart: { ...store[ID].chart, bars: [] } };
    store["bad-2"] = "not a record";
    storage.setItem(MY_CHARTS_KEY, JSON.stringify(store));
    expect(countUnreadableCharts(storage)).toBe(2);
    expect(listMyCharts(storage).map((c) => c.id)).toEqual([ID]);
    // Nothing is deleted by reading.
    expect(Object.keys(JSON.parse(storage.data[MY_CHARTS_KEY]!))).toHaveLength(3);
    expect(countUnreadableCharts(fakeStorage())).toBe(0);
  });
});

describe("the name a chart is given when nobody names it", () => {
  // A fixed local date, read by a local getter, so "7 Sep" is exact in every time zone.
  const SEP7 = () => new Date(2026, 8, 7).getTime();

  it("dates the name, so three charts from one lesson are three different rows", () => {
    expect(untitledName(fakeStorage(), SEP7)).toBe("New chart, 7 Sep");
  });

  it("numbers the name once that day is taken, counting deleted rows too", () => {
    const storage = fakeStorage();
    createMyChart(storage, SEP7, () => "11111111-0000-0000-0000-00000000000a");
    expect(untitledName(storage, SEP7)).toBe("New chart, 7 Sep (2)");
    createMyChart(storage, SEP7, () => "11111111-0000-0000-0000-00000000000b");
    expect(untitledName(storage, SEP7)).toBe("New chart, 7 Sep (3)");
    // A deletion still travelling to the account must not free its name for a new chart.
    deleteMyChart(storage, "11111111-0000-0000-0000-00000000000a");
    expect(untitledName(storage, SEP7)).toBe("New chart, 7 Sep (3)");
  });

  it("leaves a chart its own name, so re-saving it a week later does not rename it", () => {
    const storage = fakeStorage();
    const id = "11111111-0000-0000-0000-00000000000c";
    createMyChart(storage, SEP7, () => id);
    expect(untitledName(storage, SEP7, id)).toBe("New chart, 7 Sep");
  });

  it("knows a name the app chose from a name a person typed", () => {
    expect(isAutoTitle(NEW_CHART_TITLE)).toBe(true);
    expect(isAutoTitle("New chart, 7 Sep")).toBe(true);
    expect(isAutoTitle("New chart, 7 Sep (2)")).toBe(true);
    expect(isAutoTitle("Lesson beat")).toBe(false);
    expect(isAutoTitle("New chart idea")).toBe(false);
  });

  it("tells being out of room apart from having no storage at all", () => {
    const id = "11111111-0000-0000-0000-00000000000d";
    const chart = chartFor(id);
    const full = fakeStorage();
    full.setItem = () => { throw new DOMException("quota", "QuotaExceededError"); };
    expect(saveMyChart(full, { id, title: "Full", chart })).toBe("no_room");
    expect(saveMyChart(null, { id, title: "Full", chart })).toBe("no_storage");
  });
});

describe("tagMyChart", () => {
  it("sets what the chart is and what music, keeps the limbs, takes a tag off on null or empty, and is an ordinary save", () => {
    const s = fakeStorage();
    const chart: Chart = { ...chartFor(ID, "Lesson beat"), tags: { limbs: ["RH", "LH"] } };
    expect(saveMyChart(s, { id: ID, title: "Lesson beat", chart }, () => 1_000)).toBe("saved");
    const seen = watch(() => { expect(tagMyChart(s, ID, { kind: "fill" }, () => 2_000)).toBe("saved"); });
    expect(seen).toEqual([{ kind: "chart_doc", id: ID, source: "local" }]);
    let rec = readMyChartRecord(s, ID)!;
    expect(rec.chart.tags).toEqual({ limbs: ["RH", "LH"], kind: "fill" });
    expect(rec.updatedAt).toBe(2_000);
    expect(tagMyChart(s, ID, { genre: ["funk", "soul"] }, () => 3_000)).toBe("saved");
    rec = readMyChartRecord(s, ID)!;
    expect(rec.chart.tags).toEqual({ limbs: ["RH", "LH"], kind: "fill", genre: ["funk", "soul"] });
    expect(tagMyChart(s, ID, { kind: null, genre: [] }, () => 4_000)).toBe("saved");
    expect(readMyChartRecord(s, ID)!.chart.tags).toEqual({ limbs: ["RH", "LH"] });
    // The same answer again changes nothing; a chart that is not there, or deleted, is refused.
    expect(tagMyChart(s, ID, { kind: null }, () => 5_000)).toBe("unchanged");
    expect(tagMyChart(s, OTHER, { kind: "groove" })).toBe("invalid");
    deleteMyChart(s, ID, () => 6_000);
    expect(tagMyChart(s, ID, { kind: "groove" })).toBe("invalid");
    expect(tagMyChart(null, ID, { kind: "groove" })).toBe("invalid");
  });

  it("tags a chart kept from a link the same way, and it stays imported under its own title", () => {
    const s = fakeStorage();
    const kept: Chart = { ...chartFor(ID, "From the teacher"), rights: { source: "imported", status: "private" } };
    expect(saveMyChart(s, { id: ID, title: "From the teacher", chart: kept, rightsSource: "imported" }, () => 1_000)).toBe("saved");
    expect(tagMyChart(s, ID, { kind: "groove", genre: ["rock", "pop"] }, () => 2_000)).toBe("saved");
    const rec = readMyChartRecord(s, ID)!;
    expect(rec.rightsSource).toBe("imported");
    expect(rec.title).toBe("From the teacher");
    expect(rec.chart.tags).toEqual({ kind: "groove", genre: ["rock", "pop"] });
  });

  it("leaves a chart with no tags bare rather than carrying an empty tags object", () => {
    const s = fakeStorage();
    saveMyChart(s, { id: ID, title: "Bare", chart: chartFor(ID, "Bare") }, () => 1_000);
    expect(tagMyChart(s, ID, { kind: "groove" }, () => 2_000)).toBe("saved");
    expect(tagMyChart(s, ID, { kind: null }, () => 3_000)).toBe("saved");
    expect(readMyChartRecord(s, ID)!.chart).not.toHaveProperty("tags");
  });
});
