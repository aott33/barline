import { readFileSync } from "node:fs";
import type { Chart } from "@barline/chart-schema";
import { engrave, bounds, type BarBox } from "../src/engrave";
import { SP, type Shape, type Shapes } from "../src/glyphs";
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
    const texts = e.shapes.filter((s) => s.t === "text" && s.k !== "number").map((s) => (s as { s: string }).s);
    expect(texts.filter((t) => t === "3").length).toBe(2);
    expect(texts).toContain("x3");
    expect(texts).toContain("z");
  });
  it("two-voice bars leave room below the staff", () => {
    // every system extends at least a down stem below the bottom line, and two voices need more than one
    e.boxes.forEach((b) => expect(b.y + b.h).toBeGreaterThanOrEqual(b.staffTop + 7 * SP));
    expect(e.systemH).toBeGreaterThan(engrave(fixture("teacher-beats.chart.json"), { width: 760 }).systemH);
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

// ---- layout quality ---------------------------------------------------------

/** Boxes grouped by system (same y), in reading order. */
const systemsOf = (boxes: BarBox[]): BarBox[][] => {
  const out: BarBox[][] = [];
  boxes.forEach((b) => { const last = out[out.length - 1]; if (last && last[0]!.y === b.y) last.push(b); else out.push([b]); });
  return out;
};
const inSystem = (shapes: Shapes, sys: BarBox[]) => shapes.filter((s) => { const b = bounds([s]); return b.minY >= sys[0]!.y - 0.01 && b.maxY <= sys[0]!.y + sys[0]!.h + 0.01; });
const texts = (shapes: Shapes) => shapes.filter((s): s is Extract<Shape, { t: "text" }> => s.t === "text");

describe("layout: labels and rows", () => {
  const c = fixture("example-ghost-groove.chart.json");
  const e = engrave(c, { width: 390, counts: true, labels: true });
  it("spreads drum labels so no two sit within 9px vertically", () => {
    const ys = texts(e.shapes).filter((t) => t.k === "label").map((t) => t.y).sort((a, b) => a - b);
    expect(ys.length).toBe(e.drums.length);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(9);
  });
  it("keeps the counts row above every other shape in its system", () => {
    for (const sys of systemsOf(e.boxes)) {
      const shapes = inSystem(e.shapes, sys);
      const counts = texts(shapes).filter((t) => t.k === "count");
      expect(counts.length).toBeGreaterThan(0);
      const body = shapes.filter((s) => !("k" in s && (s.k === "count" || s.k === "header" || s.k === "number")));
      const countsBottom = Math.max(...counts.map((t) => t.y + 0.25 * t.size));
      expect(countsBottom).toBeLessThanOrEqual(bounds(body).minY);
    }
  });
  it("puts the repeat count on the header row, above the counts", () => {
    const x3 = texts(e.shapes).find((t) => t.s === "x3")!;
    const sys = systemsOf(e.boxes).find((s) => s.some((b) => b.index === 1))!;
    const counts = texts(inSystem(e.shapes, sys)).filter((t) => t.k === "count");
    expect(x3.k).toBe("header");
    counts.forEach((t) => expect(x3.y).toBeLessThan(t.y));
  });
  it("tags staff lines and counts for theming", () => {
    const staff = e.shapes.filter((s) => s.t === "line" && s.k === "staff");
    expect(staff.length).toBe(5 * systemsOf(e.boxes).length);
    const longLines = e.shapes.filter((s) => s.t === "line" && s.y1 === s.y2 && Math.abs(s.x2 - s.x1) > 100);
    longLines.forEach((l) => expect(l.k).toBe("staff"));
    const counts = texts(e.shapes).filter((t) => ["e", "a", "t", "l"].includes(t.s));
    expect(counts.length).toBeGreaterThan(0);
    counts.forEach((t) => expect(t.k).toBe("count"));
    texts(e.shapes).filter((t) => t.k === "count").forEach((t) => expect(t.size).toBe(10));
  });
  it("numbers every bar on the header row when asked, clear of the counts", () => {
    const n = engrave(c, { width: 860, counts: true, barNumbers: true });
    const nums = texts(n.shapes).filter((t) => t.k === "number");
    expect(nums.map((t) => t.s)).toEqual(["1", "2", "3", "4"]);
    for (const sys of systemsOf(n.boxes)) {
      const shapes = inSystem(n.shapes, sys);
      const countsTop = Math.min(...texts(shapes).filter((t) => t.k === "count").map((t) => t.y - 0.75 * t.size));
      texts(shapes).filter((t) => t.k === "number").forEach((t) => expect(t.y + 0.25 * t.size).toBeLessThanOrEqual(countsTop));
    }
    const section = texts(n.shapes).find((t) => t.s === "Groove")!;
    expect(section.x).toBeGreaterThan(nums[0]!.x + 5);
    expect(texts(engrave(c, { width: 860, counts: true }).shapes).filter((t) => t.k === "number").length).toBe(0);
  });
});

describe("layout: bars per system", () => {
  it("balances the ghost groove as 2+2 at 788px, never 3+1", () => {
    const e = engrave(fixture("example-ghost-groove.chart.json"), { width: 788 });
    expect(systemsOf(e.boxes).map((s) => s.length)).toEqual([2, 2]);
  });
  it("balances the six teaching beats as 3+3 at 860px", () => {
    const e = engrave(fixture("teacher-beats.chart.json"), { width: 860, counts: true, labels: true });
    expect(systemsOf(e.boxes).map((s) => s.length)).toEqual([3, 3]);
  });
  it("keeps sixteenths at least 18px apart whenever fewer bars per system are possible", () => {
    const c = fixture("example-ghost-groove.chart.json");
    for (const width of [500, 640, 788, 860, 1200]) {
      const e = engrave(c, { width });
      for (const sys of systemsOf(e.boxes)) {
        if (sys.length < 2) continue;
        sys.forEach((b) => { if (!c.bars[b.index]!.simile) expect(b.xAt(F(1, 16)) - b.xAt(F(0))).toBeGreaterThanOrEqual(18); });
      }
    }
  });
  it("uses one bar per system below 360px", () => {
    const e = engrave(fixture("teacher-beats.chart.json"), { width: 320 });
    expect(systemsOf(e.boxes).map((s) => s.length)).toEqual([1, 1, 1, 1, 1, 1]);
  });
});

describe("layout: vertical packing", () => {
  const six = fixture("teacher-beats.chart.json");
  it("shrinks the single-voice sheet against the fixed-height layout", () => {
    const e = engrave(six, { width: 390, counts: true, labels: true });
    expect(e.height).toBeLessThan(1000);
    expect(e.systemH).toBeLessThan(174);
    const g = engrave(fixture("example-ghost-groove.chart.json"), { width: 760 });
    expect(g.height).toBeLessThan(424);
    expect(g.systemH).toBeLessThan(204);
  });
  it("never overlaps systems and keeps every shape inside the page", () => {
    for (const [name, opts] of [["teacher-beats.chart.json", { width: 390, counts: true, labels: true }], ["example-ghost-groove.chart.json", { width: 860, counts: true, labels: true, barNumbers: true }]] as const) {
      const e = engrave(fixture(name), opts);
      const sys = systemsOf(e.boxes);
      for (let i = 1; i < sys.length; i++) expect(sys[i]![0]!.y).toBeGreaterThanOrEqual(sys[i - 1]![0]!.y + sys[i - 1]![0]!.h);
      e.boxes.forEach((b) => { expect(b.staffTop).toBeGreaterThan(b.y); expect(b.staffTop + 4 * SP).toBeLessThan(b.y + b.h); });
      const all = bounds(e.shapes);
      expect(all.minY).toBeGreaterThanOrEqual(0);
      expect(all.maxY).toBeLessThanOrEqual(e.height);
      expect(all.minX).toBeGreaterThanOrEqual(0);
      expect(all.maxX).toBeLessThanOrEqual(e.width);
    }
  });
  it("describes each system's packed extent in its boxes", () => {
    const e = engrave(six, { width: 390, counts: true, labels: true });
    for (const sys of systemsOf(e.boxes)) {
      const b = bounds(inSystem(e.shapes, sys));
      expect(b.minY).toBeCloseTo(sys[0]!.y, 5);
      expect(b.maxY).toBeCloseTo(sys[0]!.y + sys[0]!.h, 5);
    }
  });
});

describe("layout: notes", () => {
  it("keeps a flam's grace note clear of the start-repeat dots", () => {
    const flamBar: Chart["bars"][number] = { repeatStart: true, voices: [{ stem: "up", events: [{ dur: "1/4", notes: [{ drum: "snare", art: ["flam"] }] }, { dur: "1/2", dots: 1, rest: true }] }] };
    const e = engrave(bars(flamBar, restBar({ repeatEnd: 2 })), { width: 600 });
    const grace = e.shapes.find((s): s is Extract<Shape, { t: "ellipse" }> => s.t === "ellipse" && s.rx === 3.2)!;
    const dots = e.shapes.filter((s): s is Extract<Shape, { t: "circle" }> => s.t === "circle" && s.k === "barline" && s.cx < e.boxes[0]!.x + e.boxes[0]!.w / 2);
    expect(dots.length).toBe(2);
    dots.forEach((d) => expect(grace.cx - grace.rx).toBeGreaterThan(d.cx + d.r));
    const g = engrave(fixture("example-ghost-groove.chart.json"), { width: 860 });
    const fillGrace = g.shapes.find((s): s is Extract<Shape, { t: "ellipse" }> => s.t === "ellipse" && s.rx === 3.2)!;
    expect(fillGrace.cx - fillGrace.rx).toBeGreaterThan(g.boxes[2]!.x);
  });
  it("places down-voice rests below the staff and gives half rests a ledger there", () => {
    const e = engrave(fixture("example-ghost-groove.chart.json"), { width: 860 });
    const out = e.boxes[3]!;
    const bottom = out.staffTop + 4 * SP;
    const restsBelow = e.shapes.filter((s) => s.t === "path" && !s.fill && s.w === 3.6 && bounds([s]).minY > bottom && bounds([s]).minX > out.x);
    expect(restsBelow.length).toBe(1);
    const halfRests = e.shapes.filter((s): s is Extract<Shape, { t: "rect" }> => s.t === "rect" && s.h === 4.5 && s.x > out.x);
    expect(halfRests.length).toBe(2);
    const low = halfRests.find((r) => r.y + r.h > bottom + 1)!;
    const ledger = e.shapes.find((s) => s.t === "line" && s.w === 1 && Math.abs(s.y1 - (low.y + low.h)) < 0.01 && s.x1 < low.x && s.x2 > low.x + low.w);
    expect(ledger).toBeDefined();
  });
  it("draws the choke above-right of the crash head and the tempo with primitives", () => {
    const e = engrave(fixture("example-ghost-groove.chart.json"), { width: 860 });
    const choke = texts(e.shapes).find((t) => t.s === "\u2019")!;
    const crashY = e.boxes[3]!.staffTop - SP;
    expect(choke.x).toBeGreaterThan(e.boxes[3]!.xAt(F(0)) + 4.6);
    expect(choke.y).toBeLessThan(crashY);
    expect(texts(e.shapes).some((t) => t.s.includes("\u2669"))).toBe(false);
    expect(texts(e.shapes).find((t) => t.s === "= 84")!.k).toBe("header");
    expect(e.shapes.filter((s) => s.t === "ellipse" && s.k === "header").length).toBe(1);
  });
  it("weights barlines heavier than staff lines", () => {
    const e = engrave(fixture("teacher-beats.chart.json"), { width: 860 });
    const barlines = e.shapes.filter((s): s is Extract<Shape, { t: "line" }> => s.t === "line" && s.k === "barline");
    expect(barlines.length).toBeGreaterThan(0);
    barlines.forEach((l) => expect(l.w).toBeGreaterThan(1));
    expect(e.shapes.filter((s) => s.t === "rect" && s.k === "barline").length).toBe(1);
  });
});
