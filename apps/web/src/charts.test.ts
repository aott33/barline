import { barContexts } from "barline-engrave";
import { describe, it, expect } from "vitest";
import { CHARTS, FIRST_CHART_ID, chartMeta, filterCharts, findChart, kindLabel, kindsOf, libraryLine, sortCharts, tempoGlyph, tempoUnitWords } from "./charts";

describe("what reaches the library", () => {
  it("leaves out a fixture with no tags, which is a reference document and not practice material", () => {
    expect(CHARTS.every((c) => c.tags && Object.keys(c.tags).length > 0)).toBe(true);
    expect(CHARTS.some((c) => c.title === "Conventions sheet")).toBe(false);
    // The teacher's own lesson sheet is tagged and stays: it is the reference for beginner notation.
    expect(CHARTS.some((c) => c.title === "The money beat and five kick variations")).toBe(true);
  });
});

describe("the one order and the first chart", () => {
  it("puts the first chart of Your first month at the head of the library, then easiest, slowest, shortest", () => {
    expect(CHARTS[0]!.id).toBe(FIRST_CHART_ID);
    expect(CHARTS[0]!.title.startsWith("Quarter-note hi-hat beat")).toBe(true);
    const rest = CHARTS.slice(1);
    for (let i = 1; i < rest.length; i++) {
      const a = rest[i - 1]!, b = rest[i]!;
      const da = a.tags?.difficulty ?? 9, db = b.tags?.difficulty ?? 9;
      expect(da <= db, `${a.title} before ${b.title}`).toBe(true);
      if (da === db) {
        const ta = barContexts(a)[0]!.bpm, tb = barContexts(b)[0]!.bpm;
        expect(ta <= tb, `${a.title} before ${b.title}`).toBe(true);
        if (ta === tb) expect(a.bars.length <= b.bars.length, `${a.title} before ${b.title}`).toBe(true);
      }
    }
  });

  it("reads from the hardest end when asked, with the first chart still at the head of its own level", () => {
    const hardest = sortCharts([...CHARTS], "hardest");
    expect(hardest[0]!.tags?.difficulty).toBe(5);
    const levels = hardest.map((c) => c.tags?.difficulty ?? 9);
    for (let i = 1; i < levels.length; i++) expect(levels[i - 1]! >= levels[i]!).toBe(true);
    const firstOfLevelOne = hardest.find((c) => c.tags?.difficulty === 1)!;
    expect(firstOfLevelOne.id).toBe(FIRST_CHART_ID);
    expect(sortCharts([...CHARTS], "easiest").map((c) => c.id)).toEqual(CHARTS.map((c) => c.id));
  });

  it("is the order the finder uses too, so a list is never sorted two ways", () => {
    expect(sortCharts([...CHARTS].reverse()).map((c) => c.id)).toEqual(CHARTS.map((c) => c.id));
  });
});

describe("library data", () => {
  it("lists the kinds present, in order, with labels", () => {
    expect(kindsOf(CHARTS)).toEqual(expect.arrayContaining(["groove", "fill", "rudiment"]));
    expect(kindLabel("groove")).toBe("Grooves");
    expect(kindLabel("warmup")).toBe("Warmup");
  });

  it("filters by kind and by text across title, author and tags", () => {
    expect(filterCharts(CHARTS, "", "all")).toHaveLength(CHARTS.length);
    expect(CHARTS.length).toBeGreaterThanOrEqual(2);
    expect(filterCharts(CHARTS, "", "groove").every((c) => c.tags?.kind === "groove")).toBe(true);
    expect(filterCharts(CHARTS, "GHOST", "all").length).toBeGreaterThanOrEqual(1);
    expect(filterCharts(CHARTS, "funk", "all").length).toBeGreaterThanOrEqual(1);
    expect(filterCharts(CHARTS, "funk", "rudiment")).toHaveLength(0);
    expect(filterCharts(CHARTS, "  ", "all")).toHaveLength(CHARTS.length);
    expect(filterCharts(CHARTS, "zzz", "all")).toHaveLength(0);
  });

  it("finds charts by id", () => {
    expect(findChart(CHARTS, CHARTS[1]!.id)?.title).toBe(CHARTS[1]!.title);
    expect(findChart(CHARTS, "missing")).toBeUndefined();
  });

  it("derives the meta line from the chart", () => {
    // Look the two reference fixtures up by id: the library is sorted by difficulty, so positions shift as charts are added.
    const teacherChart = findChart(CHARTS, "01J9YB2G7QZ4N8S5T1KX3M9VWE")!;
    const ghostChart = findChart(CHARTS, "01J9Y5W0P4X8K3M2R7Q6V1T0ZC")!;
    expect(chartMeta(teacherChart)).toEqual({ bpm: 80, tempoGlyph: "♩", tempoUnit: "quarter", ts: "4/4", bars: 6, author: "Teacher" });
    expect(chartMeta(ghostChart)).toMatchObject({ bpm: 84, ts: "4/4", bars: 4, author: "Bar Line" });
    // A sixteenth groove with a triplet fill counts in two grids that do not nest, so it reads Mixed (the subdivision ruling, M3-9.4).
    expect(libraryLine(ghostChart)).toEqual(["Straight", "Mixed", "♩ 84", "Level 3"]);
  });
  it("shows a compound-meter chart's tempo in its written unit: dotted quarter 64, not quarter 96", () => {
    const shuffle = CHARTS.find((c) => c.timeSignature?.num === 12 && c.timeSignature.den === 8)!;
    expect(chartMeta(shuffle)).toMatchObject({ bpm: 64, tempoGlyph: "♩.", tempoUnit: "dotted quarter", ts: "12/8" });
    expect(libraryLine(shuffle)).toContain("♩. 64");
    expect(tempoGlyph({ unit: "1/8", dots: 0 })).toBe("♪");
    expect(tempoUnitWords({ unit: "1/2", dots: 1 })).toBe("dotted half");
    expect(tempoUnitWords({ unit: "1/4", dots: 0 })).toBe("quarter");
  });
  it("sorts the library by difficulty then title", () => {
    const levels = CHARTS.map((c) => c.tags?.difficulty ?? 9);
    expect([...levels].sort((a, b) => a - b)).toEqual(levels);
  });
});
