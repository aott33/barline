import { readFileSync } from "node:fs";
import type { Chart } from "@barline/chart-schema";
import { engrave } from "../src/engrave";
import { toSvg } from "../src/svg";
import { buildTimeline, expandRepeats } from "../src/playback";
import { F } from "../src/rational";

const fixture = (name: string): Chart => JSON.parse(readFileSync(new URL(`../../chart-schema/fixtures/${name}`, import.meta.url), "utf8"));

describe("engrave teacher-beats", () => {
  const e = engrave(fixture("teacher-beats.chart.json"), { width: 420, counts: true });
  it("lays out six bars, one per system at phone width", () => {
    expect(e.boxes.length).toBe(6);
    expect(new Set(e.boxes.map((b) => b.y)).size).toBe(6);
  });
  it("draws two half-bar beams per bar", () => {
    const beams = e.shapes.filter((s) => s.t === "rect" && s.h === 4);
    expect(beams.length).toBe(12);
  });
  it("draws one stem per eighth and no rests", () => {
    const stems = e.shapes.filter((s) => s.t === "line" && s.w === 1.3);
    expect(stems.length).toBe(48);
    const restPaths = e.shapes.filter((s) => s.t === "path" && !s.fill && s.w === 3.6);
    expect(restPaths.length).toBe(0);
  });
  it("maps positions to x within the bar", () => {
    const b = e.boxes[0]!;
    expect(b.xAt(F(0))).toBeGreaterThan(b.x);
    expect(b.xAt(F(1, 2))).toBeLessThan(b.xAt(F(3, 4)));
    expect(b.xAt(F(1))).toBeLessThan(b.x + b.w);
  });
  it("maps fractional progress to the same x as exact positions, clamped to the bar", () => {
    const b = e.boxes[0]!;
    expect(b.xAtNumber(0.5)).toBeCloseTo(b.xAt(F(1, 2)), 6);
    expect(b.xAtNumber(1)).toBeCloseTo(b.xAt(F(1)), 6);
    expect(b.xAtNumber(-1)).toBe(b.xAt(F(0)));
    expect(b.xAtNumber(2)).toBe(b.xAt(F(1)));
  });
  it("lists the drums used in first-seen order", () => {
    expect(e.drums).toEqual(["hihat", "kick", "snare"]);
  });
  it("matches the golden SVG", () => {
    expect(toSvg(e.shapes, e.width, e.height)).toMatchSnapshot();
  });
});

describe("engrave ghost groove", () => {
  const c = fixture("example-ghost-groove.chart.json");
  const e = engrave(c, { width: 760 });
  it("renders tuplet numbers, a simile bar and a repeat count", () => {
    const texts = e.shapes.filter((s) => s.t === "text").map((s) => (s as { s: string }).s);
    expect(texts.filter((t) => t === "3").length).toBe(2);
    expect(texts).toContain("x3");
    expect(texts).toContain("z");
  });
  it("two-voice bars leave room below the staff", () => {
    expect(e.systemH).toBeGreaterThan(160);
  });
  it("matches the golden SVG", () => {
    expect(toSvg(e.shapes, e.width, e.height)).toMatchSnapshot();
  });
});

const restBar = (o: Partial<Chart["bars"][number]> = {}): Chart["bars"][number] => ({ ...o, voices: [{ stem: "up", events: [{ dur: "1/1", rest: true }] }] });
const bars = (...b: Chart["bars"]): Chart => ({ schemaVersion: "1.0", id: "t", title: "t", bars: b });

describe("playback", () => {
  it("expands a x3 repeat", () => {
    expect(expandRepeats(fixture("example-ghost-groove.chart.json"))).toEqual([0, 1, 0, 1, 0, 1, 2, 3]);
  });
  it("plays two repeated passages back to back", () => {
    expect(expandRepeats(bars(restBar({ repeatStart: true }), restBar({ repeatEnd: 2 }), restBar({ repeatStart: true }), restBar({ repeatEnd: 2 })))).toEqual([0, 1, 0, 1, 2, 3, 2, 3]);
  });
  it("starts a new passage right after endings", () => {
    const c = bars(restBar({ repeatStart: true }), restBar({ ending: 1, repeatEnd: 2 }), restBar({ ending: 2 }), restBar({ repeatStart: true }), restBar({ repeatEnd: 2 }));
    expect(expandRepeats(c)).toEqual([0, 1, 0, 2, 3, 4, 3, 4]);
  });
  it("repeats a single bar that follows a passage", () => {
    expect(expandRepeats(bars(restBar({ repeatStart: true }), restBar({ repeatEnd: 2 }), restBar({ repeatStart: true, repeatEnd: 3 })))).toEqual([0, 1, 0, 1, 2, 2, 2]);
  });
  it("repeats from the first bar when repeatStart is implicit", () => {
    expect(expandRepeats(bars(restBar({ repeatEnd: 2 }), restBar()))).toEqual([0, 0, 1]);
    expect(expandRepeats(bars(restBar(), restBar({ repeatEnd: 2 }), restBar()))).toEqual([0, 1, 0, 1, 2]);
  });
  it("handles first and second endings", () => {
    const c = bars(restBar({ repeatStart: true }), restBar({ ending: 1, repeatEnd: 2 }), restBar({ ending: 2 }), restBar());
    expect(expandRepeats(c)).toEqual([0, 1, 0, 2, 3]);
  });
  it("times the teacher's beats at 80 bpm", () => {
    const t = buildTimeline(fixture("teacher-beats.chart.json"));
    expect(t.bars.length).toBe(6);
    expect(t.bars[0]!.length).toBeCloseTo(3, 5);
    expect(t.total).toBeCloseTo(18, 5);
    expect(t.events[0]!.notes.map((n) => n.drum)).toEqual(["hihat", "kick"]);
    expect(t.events[1]!.time).toBeCloseTo(0.375, 5);
  });
});
