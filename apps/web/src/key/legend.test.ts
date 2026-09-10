import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Chart } from "@barline/chart-schema";
import { drumKeyRow, marksExcerpt, signsExcerpt, usedSigns } from "./legend";

const fixture = (name: string): Chart => JSON.parse(readFileSync(new URL(`../../../../packages/chart-schema/fixtures/${name}`, import.meta.url), "utf8"));

describe("notation help legends", () => {
  it("lists the drums a chart uses, low to high", () => {
    const row = drumKeyRow(fixture("teacher-beats.chart.json"));
    expect(row.labels.map((l) => l.lines.join(" "))).toEqual(["Kick", "Snare", "Hi-hat"]);
  });
  it("explains the repeat-bar sign and the repeat count when the chart uses them", () => {
    const signs = usedSigns(fixture("example-ghost-groove.chart.json"));
    expect(signs.map((s) => s.label)).toEqual(["Repeat bar", "Repeat sign"]);
    expect(signs[1]!.muted).toBe("go back to the opening sign, 3 times in total");
    const legend = signsExcerpt(fixture("example-ghost-groove.chart.json"))!;
    expect(legend.labels.length).toBe(2);
    // the x3 count survives the crop so the reader sees the sign they see in the chart
    expect(legend.shapes.some((s) => s.t === "text" && s.s === "x3")).toBe(true);
  });
  it("omits the signs row for a chart without repeats", () => {
    expect(signsExcerpt(fixture("teacher-beats.chart.json"))).toBeNull();
    expect(marksExcerpt(fixture("teacher-beats.chart.json"))).toBeNull();
  });
});
