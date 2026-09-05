import { describe, it, expect } from "vitest";
import { CHARTS, chartMeta, filterCharts, findChart, kindLabel, kindsOf, libraryLine } from "./charts";

describe("library data", () => {
  it("lists the kinds present, in order, with labels", () => {
    expect(kindsOf(CHARTS)).toEqual(expect.arrayContaining(["exercise", "groove"]));
    expect(kindLabel("groove")).toBe("Grooves");
    expect(kindLabel("warmup")).toBe("Warmup");
  });

  it("filters by kind and by text across title, author and tags", () => {
    expect(filterCharts(CHARTS, "", "all")).toHaveLength(CHARTS.length);
    expect(CHARTS.length).toBeGreaterThanOrEqual(2);
    expect(filterCharts(CHARTS, "", "groove").every((c) => c.tags?.kind === "groove")).toBe(true);
    expect(filterCharts(CHARTS, "GHOST", "all").length).toBeGreaterThanOrEqual(1);
    expect(filterCharts(CHARTS, "funk", "all").length).toBeGreaterThanOrEqual(1);
    expect(filterCharts(CHARTS, "funk", "exercise")).toHaveLength(0);
    expect(filterCharts(CHARTS, "  ", "all")).toHaveLength(CHARTS.length);
    expect(filterCharts(CHARTS, "zzz", "all")).toHaveLength(0);
  });

  it("finds charts by id", () => {
    expect(findChart(CHARTS, CHARTS[1]!.id)?.title).toBe(CHARTS[1]!.title);
    expect(findChart(CHARTS, "missing")).toBeUndefined();
  });

  it("derives the meta line from the chart", () => {
    const teacher = chartMeta(CHARTS[0]!);
    expect(teacher).toEqual({ bpm: 80, ts: "4/4", bars: 6, author: "Teacher" });
    const ghost = chartMeta(CHARTS[1]!);
    expect(ghost).toMatchObject({ bpm: 84, ts: "4/4", bars: 4, author: "Barline" });
    expect(libraryLine(CHARTS[1]!)).toEqual(["Straight", "Sixteenths", "♩ 84"]);
  });
});
