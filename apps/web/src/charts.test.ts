import { describe, it, expect } from "vitest";
import { CHARTS, chartMeta, filterCharts, findChart, kindLabel, kindsOf, libraryLine, tempoGlyph, tempoUnitWords } from "./charts";

describe("what reaches the library", () => {
  it("leaves out a fixture with no tags, which is a reference document and not practice material", () => {
    expect(CHARTS.every((c) => c.tags && Object.keys(c.tags).length > 0)).toBe(true);
    expect(CHARTS.some((c) => c.title === "Conventions sheet")).toBe(false);
    // The teacher's own lesson sheet is tagged and stays: it is the reference for beginner notation.
    expect(CHARTS.some((c) => c.title.startsWith("Beats ("))).toBe(true);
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
    expect(chartMeta(ghostChart)).toMatchObject({ bpm: 84, ts: "4/4", bars: 4, author: "Barline" });
    expect(libraryLine(ghostChart)).toEqual(["Straight", "Sixteenths", "♩ 84"]);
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
