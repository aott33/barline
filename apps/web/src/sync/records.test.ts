import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Chart } from "@barline/chart-schema";
import { CHART_TITLE_MAX, looksLikeChart, validatePrivateChartRecord } from "./records";

const fixture = (name: string): Chart => JSON.parse(readFileSync(new URL(`../../../../packages/chart-schema/fixtures/${name}`, import.meta.url), "utf8"));

/** A private chart record built on the teacher's lesson sheet, with a client-generated id in place of the fixture's. */
function record(over: Record<string, unknown> = {}) {
  const chart = fixture("teacher-beats.chart.json");
  chart.id = "11111111-0000-0000-0000-000000000001";
  return { id: chart.id, title: "Lesson beat", chart, rightsSource: "original", updatedAt: 1_700_000_000_000, deletedAt: null, ...over };
}

describe("the schema's bounds on the client", () => {
  const withBars = (bars: unknown[]) => record({ chart: { ...record().chart, bars } as never });
  it("refuses the meter that ran the engraver for three minutes, and every other number the schema bounds", () => {
    const bar = record().chart.bars[0]!;
    // A bar of thirty million beats balanced by a tuplet passed every rule and then hung the tab.
    expect(validatePrivateChartRecord(record({ chart: { ...record().chart, timeSignature: { num: 3e7, den: 4 } } }))).toBeNull();
    expect(validatePrivateChartRecord(record({ chart: { ...record().chart, timeSignature: { num: 4, den: 3 as never } } }))).toBeNull();
    expect(validatePrivateChartRecord(record({ chart: { ...record().chart, tempo: { bpm: 0 } } }))).toBeNull();
    expect(validatePrivateChartRecord(record({ chart: { ...record().chart, tempo: { bpm: -80 } } }))).toBeNull();
    expect(validatePrivateChartRecord(record({ chart: { ...record().chart, tempo: { bpm: 401 } } }))).toBeNull();
    expect(validatePrivateChartRecord(withBars([{ ...bar, voices: [{ stem: "sideways", events: bar.voices[0]!.events }] }]))).toBeNull();
    expect(validatePrivateChartRecord(withBars([{ ...bar, voices: [{ stem: "up", events: [{ dur: "1/3", notes: [{ drum: "snare" }] }, { dur: "1/2", rest: true }, { dur: "1/4", rest: true }] }] }]))).toBeNull();
    expect(validatePrivateChartRecord(withBars([{ ...bar, voices: [{ stem: "up", events: [{ dur: "1/1", notes: [{ drum: "snare", art: ["nonsense"] }] }] }] }]))).toBeNull();
    expect(validatePrivateChartRecord(withBars([{ ...bar, voices: [{ stem: "up", events: [{ tuplet: { actual: 7_500_000, normal: 5_000_000, base: "1/4" }, events: [] }] }] }]))).toBeNull();
    expect(validatePrivateChartRecord(withBars([{ ...bar, dynamic: "loud" }]))).toBeNull();
    // And the same chart with the numbers the schema allows is fine.
    expect(validatePrivateChartRecord(record({ chart: { ...record().chart, timeSignature: { num: 32, den: 32 }, tempo: { bpm: 400, unit: "1/4", dots: 1 }, bars: [{ voices: [{ stem: "up", events: [{ dur: "1/1", notes: [{ drum: "snare" }] }] }] }] } }))).not.toBeNull();
  });
});

describe("validatePrivateChartRecord", () => {
  it("accepts a valid record and fills a missing deletedAt with null", () => {
    const r = validatePrivateChartRecord(record());
    expect(r).not.toBeNull();
    expect(r!.title).toBe("Lesson beat");
    expect(r!.chart.bars).toHaveLength(6);
    const noDeleted = record();
    delete (noDeleted as { deletedAt?: unknown }).deletedAt;
    expect(validatePrivateChartRecord(noDeleted)!.deletedAt).toBeNull();
    expect(validatePrivateChartRecord(record({ deletedAt: 1_700_000_001_000 }))!.deletedAt).toBe(1_700_000_001_000);
    expect(validatePrivateChartRecord(record({ rightsSource: "imported", chart: { ...record().chart, rights: { source: "imported", status: "private" } } }))).not.toBeNull();
  });

  it("rejects the wrong shape field by field", () => {
    // The shape the security review measured: a link of a few thousand rest-only bars hung the receiving tab for a minute.
    const bar = record().chart.bars[0]!;
    expect(validatePrivateChartRecord(record({ chart: { ...record().chart, bars: Array.from({ length: 201 }, () => bar) } }))).toBeNull();
    expect(validatePrivateChartRecord(record({ chart: { ...record().chart, bars: Array.from({ length: 200 }, () => bar) } }))).not.toBeNull();
    expect(validatePrivateChartRecord(null)).toBeNull();
    expect(validatePrivateChartRecord("x")).toBeNull();
    expect(validatePrivateChartRecord(record({ id: "" }))).toBeNull();
    expect(validatePrivateChartRecord(record({ title: "" }))).toBeNull();
    expect(validatePrivateChartRecord(record({ title: "t".repeat(CHART_TITLE_MAX + 1) }))).toBeNull();
    expect(validatePrivateChartRecord(record({ title: "t".repeat(CHART_TITLE_MAX) }))).not.toBeNull();
    expect(validatePrivateChartRecord(record({ rightsSource: "licensed" }))).toBeNull();
    expect(validatePrivateChartRecord(record({ updatedAt: -1 }))).toBeNull();
    expect(validatePrivateChartRecord(record({ updatedAt: "yesterday" }))).toBeNull();
    expect(validatePrivateChartRecord(record({ deletedAt: "yesterday" }))).toBeNull();
  });

  it("rejects a chart whose id differs from the record's, or whose rights disagree with the record", () => {
    const c = record().chart;
    expect(validatePrivateChartRecord(record({ chart: { ...c, id: "other" } }))).toBeNull();
    expect(validatePrivateChartRecord(record({ chart: { ...c, rights: { source: "original", status: "published" } } }))).toBeNull();
    expect(validatePrivateChartRecord(record({ chart: { ...c, rights: { source: "imported", status: "private" } } }))).toBeNull();
  });

  it("runs the eight rules and rejects a chart the engraver cannot walk, without throwing", () => {
    const c = fixture("teacher-beats.chart.json");
    c.id = "11111111-0000-0000-0000-000000000001";
    c.bars[0]!.voices[0]!.events.pop(); // bar 0 no longer sums: rule 1
    expect(validatePrivateChartRecord(record({ chart: c }))).toBeNull();
    expect(validatePrivateChartRecord(record({ chart: { schemaVersion: "1.0", id: record().id, title: "t", bars: [] } }))).not.toBeNull();
    expect(validatePrivateChartRecord(record({ chart: { schemaVersion: "1.0", id: record().id, title: "t", bars: [{ voices: [{ events: [{ dur: "nonsense", notes: [] }] }] }] } }))).toBeNull();
    expect(validatePrivateChartRecord(record({ chart: { schemaVersion: "2.0", id: record().id, title: "t", bars: [] } }))).toBeNull();
    expect(validatePrivateChartRecord(record({ chart: { schemaVersion: "1.0", id: record().id, title: "t", bars: [{ voices: "no" }] } }))).toBeNull();
  });

  it("looksLikeChart is the shape check and the schema's bounds, never the rules", () => {
    expect(looksLikeChart(fixture("teacher-beats.chart.json"))).toBe(true);
    expect(looksLikeChart({ schemaVersion: "1.0", id: "x", title: "t", bars: [{ voices: [{ stem: "up", events: [] }] }] })).toBe(true);
    // A voice without a stem is outside the schema, whatever its events.
    expect(looksLikeChart({ schemaVersion: "1.0", id: "x", title: "t", bars: [{ voices: [{ events: [] }] }] })).toBe(false);
    expect(looksLikeChart({ schemaVersion: "1.0", id: "x", title: "t", bars: [{ voices: [{ events: [1] }] }] })).toBe(false);
    expect(looksLikeChart({ schemaVersion: "1.0", id: "x", title: "", bars: [] })).toBe(false);
    expect(looksLikeChart([])).toBe(false);
  });
});
