import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import type { Chart } from "@barline/chart-schema";
import { markRows, signRows } from "./legend";

const fixture = (name: string): Chart => JSON.parse(readFileSync(new URL(`../../../../packages/chart-schema/fixtures/${name}`, import.meta.url), "utf8")) as Chart;

describe("the Key's rows", () => {
  it("draws each mark on one short line, narrow enough to leave the words their width", () => {
    const rows = markRows(fixture("example-ghost-groove.chart.json"));
    expect(rows.length).toBeGreaterThan(1);
    for (const r of rows) {
      // One short system, and no label band: the words are HTML beside it, and the drawing is scaled to fit the row.
      expect(r.legend.width, r.label).toBeLessThan(220);
      expect(r.legend.height, r.label).toBeLessThan(140);
      expect(r.legend.labels).toEqual([]);
    }
    const signs = signRows(fixture("example-ghost-groove.chart.json"));
    for (const r of signs) expect(r.legend.width, r.label).toBeLessThan(220);
  });
});
