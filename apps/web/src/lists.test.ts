import { beforeEach, describe, expect, it } from "vitest";
import { CHARTS, findChart } from "./charts";
import { AFTER_FIRST_MONTH_ID, FIRST_MONTH, FIRST_MONTH_NAME } from "./firstMonth";
import { FIRST_MONTH_LIST, FIRST_MONTH_LIST_ID, LISTS, findList, listHere, listLength, listOf, shownLists } from "./lists";
import { DEFAULT_GLOBAL, DEVICE_KEY, listPlaces, noteListOpened, recordPass, saveGlobalSettings, type StorageLike } from "./settings";

class MemoryStorage implements StorageLike {
  data: Record<string, string> = {};
  getItem(k: string) { return k in this.data ? this.data[k]! : null; }
  setItem(k: string, v: string) { this.data[k] = v; }
  removeItem(k: string) { delete this.data[k]; }
}

let s: MemoryStorage;
beforeEach(() => { s = new MemoryStorage(); });

describe("the bundled lists", () => {
  it("hold Your first month as a sequence of the twelve, with a line for each and the ride beat after", () => {
    expect(LISTS).toEqual([FIRST_MONTH_LIST]);
    expect(findList(FIRST_MONTH_LIST_ID)).toBe(FIRST_MONTH_LIST);
    expect(findList("month-two")).toBeUndefined();
    expect(FIRST_MONTH_LIST.name).toBe(FIRST_MONTH_NAME);
    expect(FIRST_MONTH_LIST.kind).toBe("sequence");
    expect(FIRST_MONTH_LIST.ids).toBe(FIRST_MONTH);
    expect(FIRST_MONTH_LIST.after!.id).toBe(AFTER_FIRST_MONTH_ID);
    expect(listLength(FIRST_MONTH_LIST)).toBe("12 charts");
    expect(listOf(FIRST_MONTH[7]!)).toBe(FIRST_MONTH_LIST);
    expect(listOf(AFTER_FIRST_MONTH_ID)).toBeUndefined();
  });

  it("carries the coach's line for every chart in it, short enough for a phone row, in plain words", () => {
    for (const id of FIRST_MONTH) {
      const line = FIRST_MONTH_LIST.lines![id];
      expect(line, findChart(CHARTS, id)!.title).toBeTruthy();
      expect(line!.length, line).toBeLessThanOrEqual(60);
      expect(line, line).not.toMatch(/—/);
    }
    expect(Object.keys(FIRST_MONTH_LIST.lines!)).toHaveLength(12);
    expect(FIRST_MONTH_LIST.after!.line.length).toBeLessThanOrEqual(60);
    expect(FIRST_MONTH_LIST.intro).not.toMatch(/—/);
  });
});

describe("where you are in a sequence", () => {
  it("is chart 1 before any chart in it has opened, then the chart opened last on this device", () => {
    expect(listHere(s, FIRST_MONTH_LIST)).toBe(FIRST_MONTH[0]);
    noteListOpened(s, FIRST_MONTH_LIST_ID, FIRST_MONTH[6]!, () => 5);
    expect(listHere(s, FIRST_MONTH_LIST)).toBe(FIRST_MONTH[6]);
    expect(listPlaces(s)).toEqual({ [FIRST_MONTH_LIST_ID]: { chartId: FIRST_MONTH[6], at: 5 } });
    // The same chart opened again moves nothing: the stamp is when the place changed.
    noteListOpened(s, FIRST_MONTH_LIST_ID, FIRST_MONTH[6]!, () => 9);
    expect(listPlaces(s)[FIRST_MONTH_LIST_ID]!.at).toBe(5);
    // Going back is a place too: the list never says you are past something.
    noteListOpened(s, FIRST_MONTH_LIST_ID, FIRST_MONTH[5]!, () => 6);
    expect(listHere(s, FIRST_MONTH_LIST)).toBe(FIRST_MONTH[5]);
  });

  it("falls back to the last chart opened when it is in the list, for a device from before places were kept", () => {
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, lastChartId: FIRST_MONTH[3]! });
    expect(listHere(s, FIRST_MONTH_LIST)).toBe(FIRST_MONTH[3]);
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, lastChartId: AFTER_FIRST_MONTH_ID });
    expect(listHere(s, FIRST_MONTH_LIST)).toBe(FIRST_MONTH[0]);
  });

  it("ignores a place that names a chart outside the list, and a malformed record", () => {
    s.data[DEVICE_KEY] = JSON.stringify({ lists: { [FIRST_MONTH_LIST_ID]: { chartId: AFTER_FIRST_MONTH_ID, at: 1 }, other: { chartId: 3 }, bad: "x" } });
    expect(listPlaces(s)).toEqual({ [FIRST_MONTH_LIST_ID]: { chartId: AFTER_FIRST_MONTH_ID, at: 1 } });
    expect(listHere(s, FIRST_MONTH_LIST)).toBe(FIRST_MONTH[0]);
    expect(listHere(null, FIRST_MONTH_LIST)).toBe(FIRST_MONTH[0]);
  });

  it("is nothing on a routine", () => {
    expect(listHere(s, { id: "warm-up", name: "Warm-up", kind: "routine", ids: [FIRST_MONTH[2]!] })).toBeNull();
  });
});

describe("the lists the library shows doors to", () => {
  it("is none until a chart in a list has been opened here, then the list", () => {
    expect(shownLists(s)).toEqual([]);
    noteListOpened(s, FIRST_MONTH_LIST_ID, FIRST_MONTH[0]!);
    expect(shownLists(s)).toEqual([FIRST_MONTH_LIST]);
  });

  it("counts a chart in the list opened last or practiced, for a device from before places were kept", () => {
    saveGlobalSettings(s, { ...DEFAULT_GLOBAL, lastChartId: FIRST_MONTH[1]! });
    expect(shownLists(s)).toEqual([FIRST_MONTH_LIST]);
    const t = new MemoryStorage();
    recordPass(t, FIRST_MONTH[4]!, { seconds: 10, bpm: 80, at: Date.UTC(2026, 8, 1, 12) }, () => Date.UTC(2026, 8, 1, 12));
    expect(shownLists(t)).toEqual([FIRST_MONTH_LIST]);
    const u = new MemoryStorage();
    recordPass(u, AFTER_FIRST_MONTH_ID, { seconds: 10, bpm: 80, at: Date.UTC(2026, 8, 1, 12) }, () => Date.UTC(2026, 8, 1, 12));
    saveGlobalSettings(u, { ...DEFAULT_GLOBAL, lastChartId: AFTER_FIRST_MONTH_ID });
    expect(shownLists(u)).toEqual([]);
  });

  it("survives storage that will not write", () => {
    const broken: StorageLike = { getItem: () => null, setItem: () => { throw new Error("full"); }, removeItem: () => {} };
    expect(() => noteListOpened(broken, FIRST_MONTH_LIST_ID, FIRST_MONTH[0]!)).not.toThrow();
    expect(shownLists(broken)).toEqual([]);
    noteListOpened(null, FIRST_MONTH_LIST_ID, FIRST_MONTH[0]!);
  });
});
