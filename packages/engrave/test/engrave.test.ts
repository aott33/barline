import { readFileSync, readdirSync } from "node:fs";
import type { Chart } from "@barline/chart-schema";
import { chordOffsets, engrave, bounds, gapMin, type BarBox } from "../src/engrave";
import { SP, type Shape, type Shapes } from "../src/glyphs";
import { toSvg } from "../src/svg";
import { buildTimeline, expandRepeats } from "../src/playback";
import { barContexts, barLength, placeVoice } from "../src/rhythm";
import { F, Frac } from "../src/rational";

const fixture = (name: string): Chart => JSON.parse(readFileSync(new URL(`../../chart-schema/fixtures/${name}`, import.meta.url), "utf8"));

/** Onsets of a bar (notes and rests, every voice) in time order, followed by the bar end. */
const onsetsOf = (c: Chart, i: number): Frac[] => {
  const len = barLength(barContexts(c)[i]!.ts);
  const seen = new Map<string, Frac>();
  c.bars[i]!.voices.forEach((v) => placeVoice(v).forEach((p) => seen.set(p.pos.toString(), p.pos)));
  return [...seen.values()].sort((a, b) => a.cmp(b)).concat([len]);
};
/** Every real bar's consecutive onset gap keeps the table minimum, so x is strictly increasing across onsets. */
const expectHonestGaps = (c: Chart, e: ReturnType<typeof engrave>) => {
  e.boxes.forEach((b) => {
    if (c.bars[b.index]!.simile) return;
    const on = onsetsOf(c, b.index);
    for (let k = 1; k < on.length; k++) expect(b.xAt(on[k]!) - b.xAt(on[k - 1]!)).toBeGreaterThanOrEqual(gapMin(on[k]!.sub(on[k - 1]!)) - 1e-6);
  });
};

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
  it("times the 12/8 shuffle at dotted quarter 64: a bar of twelve eighths takes 3.75 s", () => {
    const t = buildTimeline(fixture("catalogue/3-twelve-eight-blues-shuffle.chart.json"));
    expect(t.bars[0]!.length).toBeCloseTo(3.75, 5);
    // The beats are the four dotted quarters, not the twelve eighths (M3-65): 3.75 / 4.
    expect(t.bars[0]!.beats).toHaveLength(4);
    expect(t.bars[0]!.beats[1]! - t.bars[0]!.beats[0]!).toBeCloseTo(0.9375, 5);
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
  const e = engrave(c, { width: 480, counts: true, labels: true });
  it("spreads drum labels so no two sit within 9px vertically", () => {
    const ys = texts(e.shapes).filter((t) => t.k === "label").map((t) => t.y).sort((a, b) => a - b);
    expect(ys.length).toBe(e.drums.length);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeGreaterThanOrEqual(9);
  });
  it("keeps the counts row above every other shape in its system", () => {
    for (const sys of systemsOf(e.boxes)) {
      const shapes = inSystem(e.shapes, sys);
      const counts = texts(shapes).filter((t) => t.k === "count");
      if (sys.every((b) => c.bars[b.index]!.simile)) { expect(counts.length).toBe(0); continue; }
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
    const counts = texts(e.shapes).filter((t) => ["e", "a", "trip", "let"].includes(t.s));
    expect(counts.length).toBeGreaterThan(0);
    counts.forEach((t) => expect(t.k).toBe("count"));
    // at 480 the fill bar shares its system with the out bar, so its triplet beats are tight and drop to 9px
    texts(e.shapes).filter((t) => t.k === "count").forEach((t) => expect([9, 10]).toContain(t.size));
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

describe("every fixture engraves at three widths", () => {
  /**
   * M3-34. Two fixtures had golden renders and both were 4/4, so most of the
   * engraver's output was unguarded against a change. Every fixture, the
   * catalogue included, now engraves at a phone, a tablet and a desktop width
   * without throwing, with honest gaps, and with every system inside the page.
   * Not snapshots: forty-eight of those would be a review burden, not a guard.
   */
  const dir = new URL("../../chart-schema/fixtures/", import.meta.url);
  const names = [
    ...readdirSync(dir).filter((f) => f.endsWith(".chart.json")),
    ...readdirSync(new URL("catalogue/", dir)).filter((f) => f.endsWith(".chart.json")).map((f) => `catalogue/${f}`),
  ];
  it("walks every fixture", () => { expect(names.length).toBeGreaterThanOrEqual(48); });
  for (const name of names) {
    it(`${name} at 390, 760 and 1200`, () => {
      const c = fixture(name);
      for (const width of [390, 760, 1200]) {
        const e = engrave(c, { width, counts: true, labels: true, barNumbers: true });
        expectHonestGaps(c, e);
        expect(e.height).toBeGreaterThan(0);
        for (const b of e.boxes) {
          expect(b.x, `${name} at ${width}: a bar starts off the page`).toBeGreaterThanOrEqual(0);
          expect(b.y + b.h, `${name} at ${width}: a system runs past the page`).toBeLessThanOrEqual(e.height + 0.5);
        }
      }
    });
  }
});

describe("layout: bars per system", () => {
  it("balances the ghost groove as 2+2 at 640px, never 3+1, and fits all four on one system at 788px", () => {
    const c = fixture("example-ghost-groove.chart.json");
    expect(systemsOf(engrave(c, { width: 640 }).boxes).map((s) => s.length)).toEqual([2, 2]);
    // with the simile bar taking only the room its sign needs, the four bars fit a wide system at their table minimums
    expect(systemsOf(engrave(c, { width: 788 }).boxes).map((s) => s.length)).toEqual([4]);
    for (let width = 400; width <= 1400; width += 20) {
      const shape = systemsOf(engrave(c, { width }).boxes).map((s) => s.length);
      expect(shape).not.toEqual([3, 1]);
      expect(shape).not.toEqual([1, 3]);
    }
  });
  it("balances the six teaching beats as 3+3 at 860px", () => {
    const e = engrave(fixture("teacher-beats.chart.json"), { width: 860, counts: true, labels: true });
    expect(systemsOf(e.boxes).map((s) => s.length)).toEqual([3, 3]);
  });
  it("keeps every gap between onsets at or above the table minimum at every width", () => {
    const c = fixture("example-ghost-groove.chart.json");
    for (const width of [390, 500, 640, 788, 860, 1200]) expectHonestGaps(c, engrave(c, { width }));
  });
  it("uses one bar per system below 360px", () => {
    const e = engrave(fixture("teacher-beats.chart.json"), { width: 320 });
    expect(systemsOf(e.boxes).map((s) => s.length)).toEqual([1, 1, 1, 1, 1, 1]);
  });
  it("honours minBarWidth as a floor for real bars when choosing bars per system", () => {
    const e = engrave(fixture("teacher-beats.chart.json"), { width: 860, minBarWidth: 300 });
    expect(systemsOf(e.boxes).map((s) => s.length)).toEqual([2, 2, 2]);
    e.boxes.forEach((b) => expect(b.w).toBeGreaterThanOrEqual(300));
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
  it("rests in two voices: up voice in the top space, down voice around the bottom line", () => {
    const e = engrave(fixture("example-ghost-groove.chart.json"), { width: 860 });
    const out = e.boxes[3]!;
    const top = out.staffTop;
    const inBar = (s: Shape) => bounds([s]).minX > out.x && bounds([s]).maxX < out.x + out.w;
    const quarterRests = e.shapes.filter((s) => s.t === "path" && !s.fill && s.w === 3.6 && inBar(s)).map((s) => bounds([s]));
    expect(quarterRests.length).toBe(2);
    const upQ = quarterRests.find((b) => b.maxY < top + 3 * SP)!, downQ = quarterRests.find((b) => b.maxY > top + 4 * SP)!;
    expect(upQ.minY).toBeLessThan(top + 1.5 * SP); expect(upQ.maxY).toBeGreaterThan(top + 1.5 * SP);
    expect(downQ.minY).toBeLessThan(top + 4 * SP); expect(downQ.maxY).toBeGreaterThan(top + 4 * SP);
    const halfRests = e.shapes.filter((s): s is Extract<Shape, { t: "rect" }> => s.t === "rect" && s.h === 4.5 && inBar(s)).map((r) => r.y).sort((a, b) => a - b);
    expect(halfRests).toEqual([top + SP - 4.5, top + 4 * SP - 4.5]);
    expect(e.shapes.some((s) => s.t === "line" && s.w === 1 && s.y1 === s.y2 && s.y1 > top + 4 * SP && inBar(s))).toBe(false);
  });
  it("rests in one voice: whole rest hangs from the 4th line, half rest sits on the middle line", () => {
    const bar: Chart["bars"][number] = { voices: [{ stem: "up", events: [{ dur: "1/4", notes: [{ drum: "snare" }] }, { dur: "1/4", rest: true }, { dur: "1/2", rest: true }] }] };
    const e = engrave(bars(bar, restBar()), { width: 700 });
    const top = e.boxes[0]!.staffTop;
    const rests = e.shapes.filter((s): s is Extract<Shape, { t: "rect" }> => s.t === "rect" && s.h === 4.5).sort((a, b) => a.x - b.x);
    expect(rests.length).toBe(2);
    expect(rests[0]!.y).toBe(top + 2 * SP - 4.5);
    expect(rests[1]!.y).toBe(top + SP);
    const q = bounds(e.shapes.filter((s) => s.t === "path" && !s.fill && s.w === 3.6));
    expect(q.minY).toBeLessThan(top + 2 * SP); expect(q.maxY).toBeGreaterThan(top + 2 * SP);
  });
  it("rests in the down voice: whole rest hangs from the 4th line, half rest sits on the bottom line", () => {
    const bar: Chart["bars"][number] = { voices: [
      { stem: "up", events: [{ dur: "1/1", notes: [{ drum: "snare" }] }] },
      { stem: "down", events: [{ dur: "1/2", rest: true }, { dur: "1/2", notes: [{ drum: "kick" }] }] },
    ] };
    const whole: Chart["bars"][number] = { voices: [{ stem: "up", events: [{ dur: "1/1", notes: [{ drum: "snare" }] }] }, { stem: "down", events: [{ dur: "1/1", rest: true }] }] };
    const e = engrave(bars(bar, whole), { width: 700 });
    const rects = e.shapes.filter((s): s is Extract<Shape, { t: "rect" }> => s.t === "rect" && s.h === 4.5).sort((a, b) => a.x - b.x);
    expect(rects.map((r) => r.y)).toEqual([e.boxes[0]!.staffTop + 4 * SP - 4.5, e.boxes[1]!.staffTop + 3 * SP]);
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
  it("draws a dotted quarter tempo mark for the 12/8 shuffle: one dot beside the head, then = 64", () => {
    const e = engrave(fixture("catalogue/3-twelve-eight-blues-shuffle.chart.json"), { width: 860 });
    const label = texts(e.shapes).find((t) => t.s === "= 64")!;
    expect(label.k).toBe("header");
    expect(texts(e.shapes).some((t) => t.s === "= 96")).toBe(false);
    const head = e.shapes.find((sh): sh is Extract<Shape, { t: "ellipse" }> => sh.t === "ellipse" && sh.k === "header")!;
    const dots = e.shapes.filter((sh): sh is Extract<Shape, { t: "circle" }> => sh.t === "circle" && sh.k === "header");
    expect(dots.length).toBe(1);
    expect(dots[0]!.cx).toBeGreaterThan(head.cx + head.rx);
    expect(dots[0]!.cx).toBeLessThan(label.x);
    expect(Math.abs(dots[0]!.cy - head.cy)).toBeLessThan(2);
  });
  it("draws a plain quarter mark with no dot, a hollow head for a half, and a flag for an eighth", () => {
    const mark = (tempo: Chart["tempo"]) => {
      const c = bars(restBar()); c.tempo = tempo;
      const e = engrave(c, { width: 400 });
      const head = e.shapes.find((sh): sh is Extract<Shape, { t: "ellipse" }> => sh.t === "ellipse" && sh.k === "header")!;
      return { head, dots: e.shapes.filter((sh) => sh.t === "circle" && sh.k === "header").length, flags: e.shapes.filter((sh) => sh.t === "path" && sh.k === "header").length };
    };
    expect(mark({ bpm: 80 })).toMatchObject({ dots: 0, flags: 0 });
    expect(mark({ bpm: 80 }).head.hollow).toBeUndefined();
    expect(mark({ bpm: 60, unit: "1/2" })).toMatchObject({ dots: 0, flags: 0 });
    expect(mark({ bpm: 60, unit: "1/2" }).head.hollow).toBe(true);
    expect(mark({ bpm: 120, unit: "1/8" })).toMatchObject({ dots: 0, flags: 1 });
    expect(mark({ bpm: 64, unit: "1/4", dots: 1 })).toMatchObject({ dots: 1, flags: 0 });
  });
  it("weights barlines heavier than staff lines", () => {
    const e = engrave(fixture("teacher-beats.chart.json"), { width: 860 });
    const barlines = e.shapes.filter((s): s is Extract<Shape, { t: "line" }> => s.t === "line" && s.k === "barline");
    expect(barlines.length).toBeGreaterThan(0);
    barlines.forEach((l) => expect(l.w).toBeGreaterThan(1));
    expect(e.shapes.filter((s) => s.t === "rect" && s.k === "barline").length).toBe(1);
  });
});

// ---- notation review fixes -----------------------------------------------------

describe("notation: repeat count", () => {
  const rep = (n: number, ending?: number) => bars(restBar({ repeatStart: true }), restBar({ ...(ending ? { ending } : {}), repeatEnd: n }), ...(ending ? [restBar({ ending: 2 })] : []));
  const headerTexts = (n: number, ending?: number) => texts(engrave(rep(n, ending), { width: 700 }).shapes).filter((t) => t.k === "header").map((t) => t.s);
  it("prints no count on a two-time repeat", () => {
    expect(headerTexts(2)).not.toContain("x2");
  });
  it("prints x3 on a three-time repeat", () => {
    expect(headerTexts(3)).toContain("x3");
  });
  it("prints no count beside a first ending", () => {
    const h = headerTexts(3, 1);
    expect(h).toContain("1.");
    expect(h.some((s) => /^x\d/.test(s))).toBe(false);
  });
});

describe("notation: counts row", () => {
  it("prints trip and let in full, and drops to 9px only when the beats are tight", () => {
    const trip = { tuplet: { actual: 3, normal: 2, base: "1/8" as const }, events: [{ dur: "1/8" as const, notes: [{ drum: "snare" }] }, { dur: "1/8" as const, notes: [{ drum: "snare" }] }, { dur: "1/8" as const, notes: [{ drum: "snare" }] }] };
    const tripBar: Chart["bars"][number] = { voices: [{ stem: "up", events: [trip, trip, trip, trip] }] };
    const wide = texts(engrave(bars(tripBar), { width: 600, counts: true }).shapes).filter((t) => t.k === "count");
    expect(wide.filter((t) => t.s === "trip").length).toBe(4);
    expect(wide.filter((t) => t.s === "let").length).toBe(4);
    expect(wide.every((t) => !["t", "l"].includes(t.s))).toBe(true);
    wide.forEach((t) => expect(t.size).toBe(10));
    // quarter-note triplets need less room per bar, so eight of them at 1500px leave the beats under 60px
    const qTrip = { tuplet: { actual: 3, normal: 2, base: "1/4" as const }, events: [{ dur: "1/4" as const, notes: [{ drum: "snare" }] }, { dur: "1/4" as const, notes: [{ drum: "snare" }] }, { dur: "1/4" as const, notes: [{ drum: "snare" }] }] };
    const qBar: Chart["bars"][number] = { voices: [{ stem: "up", events: [qTrip, { dur: "1/2", notes: [{ drum: "snare" }] }] }] };
    const eight = engrave(bars(qBar, qBar, qBar, qBar, qBar, qBar, qBar, qBar), { width: 1500, counts: true });
    const beat = eight.boxes[0]!.xAt(F(1, 4)) - eight.boxes[0]!.xAt(F(0));
    expect(beat).toBeLessThan(60);
    const tight = texts(eight.shapes).filter((t) => t.k === "count");
    expect(tight.some((t) => t.s === "trip")).toBe(true);
    tight.forEach((t) => expect(t.size).toBe(9));
  });
  it("counts a bar of quarter notes as 1 2 3 4 and a 7/8 bar as 1 to 7", () => {
    const quarters: Chart["bars"][number] = { voices: [{ stem: "up", events: Array.from({ length: 4 }, () => ({ dur: "1/4" as const, notes: [{ drum: "snare" }] })) }] };
    expect(texts(engrave(bars(quarters), { width: 600, counts: true }).shapes).filter((t) => t.k === "count").map((t) => t.s)).toEqual(["1", "2", "3", "4"]);
    const seven: Chart = { ...bars({ voices: [{ stem: "up", events: Array.from({ length: 7 }, () => ({ dur: "1/8" as const, notes: [{ drum: "hihat" }] })) }] }), timeSignature: { num: 7, den: 8, beaming: [2, 2, 3] } };
    expect(texts(engrave(seven, { width: 600, counts: true }).shapes).filter((t) => t.k === "count").map((t) => t.s)).toEqual(["1", "2", "3", "4", "5", "6", "7"]);
  });
});

describe("notation: clef, time signature, repeat", () => {
  it("draws the time signature before the start repeat at bar 1", () => {
    const e = engrave(fixture("example-ghost-groove.chart.json"), { width: 860 });
    const ts = texts(e.shapes).filter((t) => t.size === 21);
    expect(ts.length).toBe(2);
    const dots = e.shapes.filter((s): s is Extract<Shape, { t: "circle" }> => s.t === "circle" && s.k === "barline" && s.cx < e.boxes[0]!.x + e.boxes[0]!.w / 2);
    expect(dots.length).toBe(2);
    ts.forEach((t) => dots.forEach((d) => expect(t.x + 0.55 * t.size / 2).toBeLessThan(d.cx - d.r)));
    ts.forEach((t) => expect(t.x - 0.55 * t.size / 2).toBeGreaterThan(e.boxes[0]!.x));
  });
  it("keeps a mid-system start repeat on the barline when no time signature is shown", () => {
    const e = engrave(bars(restBar(), restBar({ repeatStart: true }), restBar({ repeatEnd: 2 })), { width: 700 });
    const b = e.boxes[1]!;
    const dots = e.shapes.filter((s): s is Extract<Shape, { t: "circle" }> => s.t === "circle" && s.k === "barline" && s.cx > b.x && s.cx < b.x + b.w / 2);
    expect(dots.map((d) => d.cx)).toEqual([b.x + 12, b.x + 12]);
    expect(e.shapes.some((s) => s.t === "rect" && s.k === "barline" && s.x === b.x + 1)).toBe(true);
  });
});

describe("notation: width floor", () => {
  const c = fixture("example-ghost-groove.chart.json");
  it("keeps the label column at every width and grows the page only when the widest bar cannot fit beside it", () => {
    const e = engrave(c, { width: 390, counts: true, labels: true });
    expect(texts(e.shapes).filter((t) => t.k === "label").length).toBe(e.drums.length);
    expect(e.width).toBe(390);
    // the floor is honest: every onset gap of the densest bar keeps the table minimum and nothing spills past the page
    expectHonestGaps(c, e);
    expect(bounds(e.shapes).maxX).toBeLessThanOrEqual(e.width);
    // labels asked for are always drawn; a bar too dense for the page beside them grows the page so the host scrolls
    const g = fixture("catalogue/5-gospel-fill-hihat-foot.chart.json");
    for (const width of [300, 390, 480]) {
      const t = engrave(g, { width, counts: true, labels: true });
      expect(texts(t.shapes).filter((x) => x.k === "label").length).toBe(t.drums.length);
      expect(t.width).toBeGreaterThanOrEqual(width);
      expectHonestGaps(g, t);
      expect(bounds(t.shapes).maxX).toBeLessThanOrEqual(t.width);
    }
    expect(engrave(g, { width: 390, counts: true, labels: true }).width).toBeGreaterThan(390);
    // and no growth when the chart fits, with or without the column
    expect(engrave(g, { width: 390, counts: true }).width).toBe(390);
    const wide = engrave(c, { width: 480, labels: true });
    expect(wide.width).toBe(480);
    expect(texts(wide.shapes).filter((t) => t.k === "label").length).toBe(wide.drums.length);
  });
  it("keeps ghost parentheses clear of the next notehead", () => {
    for (const width of [390, 480, 860]) {
      const e = engrave(c, { width, counts: true, labels: true });
      const parens = texts(e.shapes).filter((t) => t.s === ")");
      expect(parens.length).toBe(3);
      for (const p of parens) {
        const sys = systemsOf(e.boxes).find((s) => e.shapes.some(() => p.y >= s[0]!.y && p.y <= s[0]!.y + s[0]!.h))!;
        const heads = inSystem(e.shapes, sys).filter((s): s is Extract<Shape, { t: "ellipse" }> => s.t === "ellipse" && s.rx === 5.2 && s.cx > p.x);
        const next = Math.min(...heads.map((h) => h.cx));
        expect(p.x + 3).toBeLessThan(next - 5.2);
      }
    }
  });
});

describe("notation: tuplets, counts, dynamics, rolls", () => {
  const c = fixture("example-ghost-groove.chart.json");
  it("puts the number of an unbeamed tuplet in the gap of its bracket", () => {
    const triplet: Chart["bars"][number] = { voices: [{ stem: "up", events: [
      { tuplet: { actual: 3, normal: 2, base: "1/4" }, events: [{ dur: "1/4", notes: [{ drum: "snare" }] }, { dur: "1/4", notes: [{ drum: "snare" }] }, { dur: "1/4", notes: [{ drum: "snare" }] }] },
      { dur: "1/2", notes: [{ drum: "snare" }] },
    ] }] };
    const e = engrave(bars(triplet), { width: 600 });
    const n = texts(e.shapes).find((t) => t.s === "3")!;
    const bracketY = n.y - 3.5;
    const segs = e.shapes.filter((s): s is Extract<Shape, { t: "line" }> => s.t === "line" && s.w === 1 && s.y1 === bracketY && s.y2 === bracketY).sort((a, b) => a.x1 - b.x1);
    expect(segs.length).toBe(2);
    expect(segs[0]!.x2).toBe(n.x - 7);
    expect(segs[1]!.x1).toBe(n.x + 7);
    expect(segs[0]!.x1).toBeLessThan(n.x - 7); expect(segs[1]!.x2).toBeGreaterThan(n.x + 7);
    // a fully beamed tuplet keeps its number beyond the beam and draws no bracket
    const g = engrave(c, { width: 860 });
    const fill = g.boxes[2]!;
    const beamedNumbers = texts(g.shapes).filter((t) => t.s === "3" && t.k !== "number" && t.x > fill.x && t.x < fill.x + fill.w);
    expect(beamedNumbers.length).toBe(2);
    beamedNumbers.forEach((t) => expect(g.shapes.some((s) => s.t === "line" && s.w === 1 && s.y1 === s.y2 && s.y1 === t.y - 3.5)).toBe(false));
  });
  it("prints no counts over a simile bar", () => {
    for (const width of [390, 860]) {
      const e = engrave(c, { width, counts: true, labels: true });
      const sim = e.boxes[1]!;
      const over = texts(e.shapes).filter((t) => t.k === "count" && t.x >= sim.x && t.x <= sim.x + sim.w && t.y < sim.y + sim.h && t.y >= sim.y);
      expect(over.length).toBe(0);
      expect(texts(e.shapes).filter((t) => t.k === "count").length).toBeGreaterThan(0);
    }
  });
  it("anchors the dynamic under the first note of its bar", () => {
    const e = engrave(c, { width: 860 });
    const f = texts(e.shapes).find((t) => t.s === "f" && t.serif)!;
    expect(f.x).toBeCloseTo(e.boxes[2]!.xAt(F(0)) - 4, 6);
    expect(f.y).toBeGreaterThan(e.boxes[2]!.staffTop + 4 * SP);
  });
  it("marks a buzz roll with a bold upright z centred on the stem", () => {
    const e = engrave(c, { width: 860 });
    const z = texts(e.shapes).find((t) => t.s === "z")!;
    expect(z.size).toBe(14); expect(z.weight).toBe(700); expect(z.italic).toBeFalsy(); expect(z.anchor).toBe("middle");
    expect(e.shapes.some((s) => s.t === "line" && s.w === 1.3 && Math.abs(s.x1 - z.x) < 1e-6 && s.y1 > z.y - 20 && s.y2 < z.y + 20)).toBe(true);
  });
});

// ---- partial beam stubs --------------------------------------------------

/** Beams are 4px tall rects; a stub is an 8px one, plus the 0.65px overhang the beam adds at each end. */
const stubRects = (shapes: Shapes) => shapes.filter((s): s is Extract<Shape, { t: "rect" }> => s.t === "rect" && s.h === 4 && Math.abs(s.w - 9.3) < 1e-6);
const beamRects = (shapes: Shapes) => shapes.filter((s): s is Extract<Shape, { t: "rect" }> => s.t === "rect" && s.h === 4);
/** The stem of the note at pos: the one vertical 1.3px line beside its head. */
const stemXAt = (shapes: Shapes, b: BarBox, pos: Frac) => {
  const x = b.xAt(pos);
  const xs = shapes.filter((s): s is Extract<Shape, { t: "line" }> => s.t === "line" && s.w === 1.3 && s.x1 === s.x2 && Math.abs(s.x1 - x) < 8).map((s) => s.x1);
  expect(xs.length).toBe(1);
  return xs[0]!;
};
/** Which way the stub on the note at pos points from that note's stem. */
const stubDir = (shapes: Shapes, b: BarBox, pos: Frac): "left" | "right" => {
  const stemX = stemXAt(shapes, b, pos);
  const near = stubRects(shapes).filter((s) => Math.abs(s.x + s.w / 2 - stemX) < 6);
  expect(near.length).toBe(1);
  return near[0]!.x + near[0]!.w / 2 < stemX ? "left" : "right";
};
/** One bar of 4/4 in a single stems-up voice. */
const oneBar = (...events: Chart["bars"][number]["voices"][number]["events"]): Chart => bars({ voices: [{ stem: "up", events }] });
const hit = (dur: "1/4" | "1/8" | "1/16", o: { dots?: 1 } = {}) => ({ dur, ...o, notes: [{ drum: "snare" }] });
const silence = (dur: "1/4" | "1/8" | "1/16") => ({ dur, rest: true as const });
const quarters = [hit("1/4"), hit("1/4"), hit("1/4")];

describe("notation: partial beam stubs", () => {
  it("points the stub of a sixteenth on the e toward the beat it completes", () => {
    // sixteenth rest, sixteenth on the "e", eighth on the "+": the stub belongs with beat 1, so it points left
    const e = engrave(oneBar(silence("1/16"), hit("1/16"), hit("1/8"), ...quarters), { width: 700 });
    expect(stubDir(e.shapes, e.boxes[0]!, F(1, 16))).toBe("left");
  });
  it("points the stub of a dotted eighth plus a sixteenth left", () => {
    const e = engrave(oneBar(hit("1/8", { dots: 1 }), hit("1/16"), ...quarters), { width: 700 });
    expect(stubDir(e.shapes, e.boxes[0]!, F(3, 16))).toBe("left");
  });
  it("points the stub of a sixteenth on the a left, over the rest before it", () => {
    // eighth on the beat, sixteenth rest on the "+", sixteenth on the "a"
    const e = engrave(oneBar(hit("1/8"), silence("1/16"), hit("1/16"), ...quarters), { width: 700 });
    const b = e.boxes[0]!;
    expect(stubDir(e.shapes, b, F(3, 16))).toBe("left");
    // the stub hangs off the sixteenth's stem, not off the eighth's
    expect(stubRects(e.shapes).length).toBe(1);
  });
  it("points the stub of a sixteenth on the beat right", () => {
    // sixteenth on the beat, sixteenth rest on the "e", eighth on the "+"
    const e = engrave(oneBar(hit("1/16"), silence("1/16"), hit("1/8"), ...quarters), { width: 700 });
    expect(stubDir(e.shapes, e.boxes[0]!, F(0))).toBe("right");
  });
  it("keeps a secondary beam across an internal rest and stops it at the last sounding note", () => {
    // sixteenths on 1, +, a with a rest on the "e", then a rest closing the beat
    const e = engrave(oneBar(hit("1/16"), silence("1/16"), hit("1/16"), hit("1/16"), silence("1/4"), hit("1/4"), hit("1/4")), { width: 700 });
    const b = e.boxes[0]!;
    expect(stubRects(e.shapes).length).toBe(0);
    const first = stemXAt(e.shapes, b, F(0)), last = stemXAt(e.shapes, b, F(3, 16));
    const beams = beamRects(e.shapes);
    // one beam per level over the pairs that carry it, and nothing reaching past the last sounding note
    expect(Math.min(...beams.map((r) => r.x))).toBeCloseTo(first - 0.65, 6);
    expect(Math.max(...beams.map((r) => r.x + r.w))).toBeCloseTo(last + 0.65, 6);
    // the second beam carries on over the rest on the "e"
    const primaryY = Math.min(...beams.map((r) => r.y));
    const restX = b.xAt(F(1, 16));
    expect(beams.some((r) => r.y > primaryY && r.x < restX && r.x + r.w > restX)).toBe(true);
  });
  it("leaves eighth beams alone: one full beam per half bar and no stubs", () => {
    const e = engrave(oneBar(...Array.from({ length: 8 }, () => hit("1/8"))), { width: 700 });
    const b = e.boxes[0]!;
    expect(stubRects(e.shapes).length).toBe(0);
    const beams = beamRects(e.shapes).sort((p, q) => p.x - q.x);
    expect(beams.length).toBe(2);
    expect(beams[0]!.x).toBeCloseTo(stemXAt(e.shapes, b, F(0)) - 0.65, 6);
    expect(beams[0]!.x + beams[0]!.w).toBeCloseTo(stemXAt(e.shapes, b, F(3, 8)) - 0.65 + 1.3, 6);
    expect(beams[1]!.x).toBeCloseTo(stemXAt(e.shapes, b, F(1, 2)) - 0.65, 6);
  });
});

// ---- proportional spacing -----------------------------------------------------

describe("layout: proportional spacing", () => {
  const ghost = fixture("example-ghost-groove.chart.json");
  const sext = fixture("catalogue/4-sextuplet-fill.chart.json");
  const gospel = fixture("catalogue/5-gospel-fill-hihat-foot.chart.json");
  const note = (drum: string, dur: "1/8" | "1/16" | "1/4") => ({ dur, notes: [{ drum }] });
  const sextuplet = () => ({ tuplet: { actual: 6, normal: 4, base: "1/16" as const }, events: Array.from({ length: 6 }, () => note("snare", "1/16")) });

  it("reads the gap table at the anchors and between them in log2 time", () => {
    expect(gapMin(F(1))).toBe(40); expect(gapMin(F(2))).toBe(40);
    expect(gapMin(F(1, 2))).toBe(34); expect(gapMin(F(1, 4))).toBe(28); expect(gapMin(F(1, 8))).toBe(22);
    expect(gapMin(F(1, 16))).toBe(16); expect(gapMin(F(1, 32))).toBe(13); expect(gapMin(F(1, 64))).toBe(13);
    expect(gapMin(F(1, 12))).toBeCloseTo(18.5, 1);
    expect(gapMin(F(1, 24))).toBeCloseTo(14.2, 1);
    expect(gapMin(F(1, 6))).toBeCloseTo(24.5, 1);
    expect(gapMin(F(3, 16))).toBeGreaterThan(22); expect(gapMin(F(3, 16))).toBeLessThan(28);
  });
  it("maps onsets to strictly increasing x with gaps no smaller than the table", () => {
    for (const [c, opts] of [[ghost, { width: 390, counts: true, labels: true }], [ghost, { width: 860, counts: true, labels: true }], [sext, { width: 390, counts: true, labels: true }], [gospel, { width: 860, counts: true, labels: true }]] as const) {
      const e = engrave(c, opts);
      expectHonestGaps(c, e);
      e.boxes.forEach((b) => {
        const on = onsetsOf(c, b.index);
        for (let k = 1; k < on.length; k++) expect(b.xAt(on[k]!)).toBeGreaterThan(b.xAt(on[k - 1]!));
      });
    }
  });
  it("gives the sextuplet half of a bar of eighths plus sextuplets at least 40 percent of the inner width", () => {
    const bar: Chart["bars"][number] = { voices: [{ stem: "up", events: [note("hihat", "1/8"), note("hihat", "1/8"), note("hihat", "1/8"), note("hihat", "1/8"), sextuplet(), sextuplet()] }] };
    for (const width of [390, 600, 860]) {
      const b = engrave(bars(bar), { width, counts: true }).boxes[0]!;
      const inner = b.xAt(F(1)) - b.xAt(F(0));
      expect((b.xAt(F(1)) - b.xAt(F(1, 2))) / inner).toBeGreaterThanOrEqual(0.4);
      // and the eighths are not starved: each keeps its own minimum and they stay even
      const eighth = [F(0), F(1, 8), F(1, 4), F(3, 8), F(1, 2)].map((p) => b.xAt(p));
      for (let k = 1; k < eighth.length; k++) { expect(eighth[k]! - eighth[k - 1]!).toBeGreaterThanOrEqual(22); expect(eighth[k]! - eighth[k - 1]!).toBeCloseTo(eighth[1]! - eighth[0]!, 6); }
      const members = Array.from({ length: 13 }, (_, k) => b.xAt(F(1, 2).add(F(k, 24))));
      for (let k = 1; k < members.length; k++) expect(members[k]! - members[k - 1]!).toBeCloseTo(members[1]! - members[0]!, 6);
    }
  });
  it("keeps the sextuplet catalogue charts on a 390 page, growing it only for labels beside a bar that needs the room", () => {
    expect(engrave(sext, { width: 390, counts: true, labels: true }).width).toBe(390);
    expect(engrave(gospel, { width: 390, counts: true }).width).toBe(390);
    expect(engrave(gospel, { width: 390, counts: true, labels: true }).width).toBeGreaterThan(390);
  });
  it("lets the ghost groove's simile bar share a system with the bar it repeats", () => {
    // at phone width the label column costs the pairing, so the phone case is without labels
    for (const opts of [{ width: 390, counts: true }, { width: 860, counts: true, labels: true }]) {
      const e = engrave(ghost, opts);
      expect(e.width).toBe(opts.width);
      expect(e.boxes[1]!.y).toBe(e.boxes[0]!.y);
      expect(e.boxes[1]!.x).toBeCloseTo(e.boxes[0]!.x + e.boxes[0]!.w, 6);
      expect(e.boxes[1]!.w).toBeLessThan(e.boxes[0]!.w / 3);
      // the sign sits in the middle of the simile bar's inner width and no system opens with a simile sign
      systemsOf(e.boxes).forEach((s) => expect(ghost.bars[s[0]!.index]!.simile).toBeFalsy());
    }
    // two similes in a row stay with their groove when the room is there (with labels at 390 it is not: 292px for a 328px trio)
    const four = fixture("catalogue/2-four-bar-groove-snare-floor-fill.chart.json");
    expect(systemsOf(engrave(four, { width: 390, counts: true }).boxes).map((s) => s.map((b) => b.index))).toEqual([[0, 1, 2], [3]]);
    expect(systemsOf(engrave(four, { width: 860, counts: true, labels: true }).boxes).map((s) => s.length)).toEqual([4]);
    expect(systemsOf(engrave(four, { width: 390, counts: true, labels: true }).boxes).map((s) => s.map((b) => b.index))).toEqual([[0, 1], [2, 3]]);
  });
  it("shares slack in proportion to need, so eighths stay even and a stretched bar keeps its shape", () => {
    const six = fixture("teacher-beats.chart.json");
    for (const width of [390, 860, 1400]) {
      const e = engrave(six, { width, counts: true, labels: true });
      e.boxes.forEach((b) => {
        const xs = Array.from({ length: 9 }, (_, k) => b.xAt(F(k, 8)));
        for (let k = 1; k < xs.length; k++) expect(xs[k]! - xs[k - 1]!).toBeCloseTo(xs[1]! - xs[0]!, 6);
      });
    }
    const e = engrave(ghost, { width: 1200 });
    const [groove, simile] = [e.boxes[0]!, e.boxes[1]!];
    expect(groove.w / simile.w).toBeGreaterThan(3);
  });
  it("runs xAtNumber through the same piecewise map as xAt", () => {
    for (const [c, opts] of [[ghost, { width: 860, counts: true, labels: true }], [sext, { width: 390 }], [fixture("teacher-beats.chart.json"), { width: 420 }]] as const) {
      const e = engrave(c, opts);
      for (const b of e.boxes) {
        expect(b.xAtNumber(0)).toBeCloseTo(b.xAt(F(0)), 9);
        expect(b.xAtNumber(1)).toBeCloseTo(b.xAt(b.length), 9);
        expect(b.xAtNumber(-0.5)).toBe(b.xAtNumber(0));
        expect(b.xAtNumber(1.5)).toBe(b.xAtNumber(1));
        // exact positions agree, and the motion between them is continuous and never runs backwards
        for (let k = 0; k <= 48; k++) expect(b.xAtNumber(k / 48)).toBeCloseTo(b.xAt(b.length.mul(F(k, 48))), 6);
        let prev = b.xAtNumber(0);
        for (let k = 1; k <= 400; k++) { const x = b.xAtNumber(k / 400); expect(x).toBeGreaterThanOrEqual(prev); expect(x - prev).toBeLessThan(b.w / 20); prev = x; }
      }
    }
  });
  it("keeps xAt monotonic so beat boundaries and onset midpoints stay in order for loop handles", () => {
    const e = engrave(ghost, { width: 860, counts: true, labels: true });
    for (const b of e.boxes) {
      const beats = [0, 1, 2, 3, 4].map((k) => b.xAt(F(k, 4)));
      for (let k = 1; k < beats.length; k++) expect(beats[k]!).toBeGreaterThan(beats[k - 1]!);
      expect(beats[0]!).toBeGreaterThan(b.x); expect(beats[4]!).toBeLessThan(b.x + b.w);
      const on = onsetsOf(ghost, b.index);
      for (let k = 1; k < on.length; k++) {
        const mid = (b.xAt(on[k - 1]!) + b.xAt(on[k]!)) / 2;
        expect(mid).toBeGreaterThan(b.xAt(on[k - 1]!)); expect(mid).toBeLessThan(b.xAt(on[k]!));
        // a position inside the gap lands inside it in x as well
        const inside = on[k - 1]!.add(on[k]!.sub(on[k - 1]!).div(3));
        expect(b.xAt(inside)).toBeGreaterThan(b.xAt(on[k - 1]!)); expect(b.xAt(inside)).toBeLessThan(b.xAt(on[k]!));
      }
    }
    // a simile bar has no onsets of its own and maps time linearly across its inner width
    const sim = e.boxes[1]!;
    expect(sim.xAt(F(1, 2))).toBeCloseTo((sim.xAt(F(0)) + sim.xAt(F(1))) / 2, 6);
  });
  it("counts stay over their onsets", () => {
    const e = engrave(gospel, { width: 860, counts: true, labels: true });
    const b = e.boxes[3]!;
    const over = texts(e.shapes).filter((t) => t.k === "count" && t.x >= b.x && t.x <= b.x + b.w && t.y >= b.y && t.y <= b.y + b.h);
    expect(over.map((t) => t.s)).toEqual(["1", "+", "2", "+", "3", "+", "4", "+"]);
    const on = new Set(onsetsOf(gospel, 3).map((p) => b.xAt(p).toFixed(6)));
    over.forEach((t) => expect(on.has(t.x.toFixed(6))).toBe(true));
  });
});

// ---- ties, text, dynamics ------------------------------------------------------

/** Tie arcs: open 1.3px single-quadratic paths (rest hooks are cubic). Returns start, control and end points. */
const TIE_RE = /^M([-\d.]+),([-\d.]+) Q([-\d.]+),([-\d.]+) ([-\d.]+),([-\d.]+)$/;
const tieArcs = (shapes: Shapes) => shapes.filter((s): s is Extract<Shape, { t: "path" }> => s.t === "path" && !s.fill && s.w === 1.3 && TIE_RE.test(s.d))
  .map((s) => { const m = TIE_RE.exec(s.d)!; return { x1: +m[1]!, y1: +m[2]!, cx: +m[3]!, cy: +m[4]!, x2: +m[5]!, y2: +m[6]! }; });
const within = (b: BarBox) => (a: { x1: number; y1: number }) => a.x1 >= b.x - 30 && a.x1 <= b.x + b.w && a.y1 >= b.y && a.y1 <= b.y + b.h;

describe("notation: ties across the barline", () => {
  const sheet = fixture("conventions-sheet.chart.json");
  it("connects bar 20's last crash to bar 21's first crash when both share a system", () => {
    const e = engrave(sheet, { width: 1100, counts: true, labels: true });
    const b20 = e.boxes[19]!, b21 = e.boxes[20]!;
    expect(b21.y).toBe(b20.y);
    const arcs = tieArcs(e.shapes).filter(within(b20)).sort((p, q) => p.x1 - q.x1);
    expect(arcs.length).toBe(2);
    // beat 1 to beat 2 inside the bar, below the heads (stems up), on the crash line
    const crashY = b20.staffTop - SP;
    expect(arcs[0]!.x1).toBeCloseTo(b20.xAt(F(0)) + 6, 6); expect(arcs[0]!.x2).toBeCloseTo(b20.xAt(F(1, 4)) - 6, 6);
    expect(arcs[0]!.y1).toBeCloseTo(crashY + 4.8, 6); expect(arcs[0]!.cy).toBeGreaterThan(arcs[0]!.y1);
    // beat 4 across the barline to bar 21's first note
    expect(arcs[1]!.x1).toBeCloseTo(b20.xAt(F(3, 4)) + 6, 6); expect(arcs[1]!.x2).toBeCloseTo(b21.xAt(F(0)) - 6, 6);
    expect(arcs[1]!.x2).toBeGreaterThan(b20.x + b20.w);
    expect(arcs[1]!.y2).toBeCloseTo(crashY + 4.8, 6);
  });
  it("ends a tie at the barline when the next bar does not strike the drum, or when the bar closes the chart", () => {
    const crash = (tie?: true) => ({ dur: "1/4" as const, notes: [{ drum: "crash" }], ...(tie ? { tie: true as const } : {}) });
    const snare = { dur: "1/4" as const, notes: [{ drum: "snare" }] };
    const c = bars({ voices: [{ stem: "up", events: [snare, snare, snare, crash(true)] }] }, { voices: [{ stem: "up", events: [snare, snare, snare, crash(true)] }] });
    const e = engrave(c, { width: 700 });
    const [b1, b2] = [e.boxes[0]!, e.boxes[1]!];
    expect(b2.y).toBe(b1.y);
    const a1 = tieArcs(e.shapes).filter(within(b1)), a2 = tieArcs(e.shapes).filter(within(b2));
    expect(a1.length).toBe(1); expect(a2.length).toBe(1);
    // a short arc from the crash toward the barline, stopping before it
    expect(a1[0]!.x1).toBeCloseTo(b1.xAt(F(3, 4)) + 6, 6);
    expect(a1[0]!.x2).toBeGreaterThan(a1[0]!.x1 + 10); expect(a1[0]!.x2).toBeLessThan(b1.x + b1.w);
    expect(a1[0]!.y2).toBe(a1[0]!.y1);
    // the final barline is double, so the arc stops short of it too
    expect(a2[0]!.x2).toBeLessThan(b2.x + b2.w - 6); expect(a2[0]!.x2).toBeGreaterThan(a2[0]!.x1 + 10);
  });
  it("splits a tie over a system break into an outgoing and an incoming half arc", () => {
    const crash = (tie?: true) => ({ dur: "1/4" as const, notes: [{ drum: "crash" }], ...(tie ? { tie: true as const } : {}) });
    const snare = { dur: "1/4" as const, notes: [{ drum: "snare" }] };
    const c = bars({ voices: [{ stem: "up", events: [snare, snare, snare, crash(true)] }] }, { voices: [{ stem: "up", events: [crash(), snare, snare, snare] }] });
    const e = engrave(c, { width: 320 });
    const [b1, b2] = [e.boxes[0]!, e.boxes[1]!];
    expect(b2.y).toBeGreaterThan(b1.y);
    const out = tieArcs(e.shapes).filter(within(b1)), inc = tieArcs(e.shapes).filter(within(b2));
    expect(out.length).toBe(1); expect(inc.length).toBe(1);
    expect(out[0]!.x1).toBeCloseTo(b1.xAt(F(3, 4)) + 6, 6); expect(out[0]!.x2).toBeLessThan(b1.x + b1.w); expect(out[0]!.x2).toBeGreaterThan(out[0]!.x1 + 10);
    // the incoming half arrives at the first note from the system's left edge, clear of the clef
    expect(inc[0]!.x2).toBeCloseTo(b2.xAt(F(0)) - 6, 6);
    expect(inc[0]!.x1).toBeLessThan(inc[0]!.x2 - 8); expect(inc[0]!.x1).toBeGreaterThanOrEqual(b2.x - 10);
    expect(inc[0]!.y1).toBeCloseTo(b2.staffTop - SP + 4.8, 6);
    // no arc arrives when the previous bar did not tie onward
    const plain = engrave(bars({ voices: [{ stem: "up", events: [snare, snare, snare, crash()] }] }, { voices: [{ stem: "up", events: [crash(), snare, snare, snare] }] }), { width: 320 });
    expect(tieArcs(plain.shapes).length).toBe(0);
  });
});

describe("notation: bar text", () => {
  it("starts over the bar's first beat, after the section label when there is one", () => {
    const sheet = fixture("conventions-sheet.chart.json");
    const e = engrave(sheet, { width: 1100, counts: true, labels: true });
    const b = e.boxes[34]!;
    const t = texts(e.shapes).find((x) => x.s === "let ring")!;
    expect(t.anchor).toBeUndefined();
    expect(t.x).toBeGreaterThanOrEqual(b.xAt(F(0)));
    expect(t.x).toBeLessThan(b.x + b.w / 2);
    const section = texts(e.shapes).find((x) => x.s === "Text")!;
    expect(t.x).toBeGreaterThanOrEqual(section.x + section.s.length * 6.5);
    expect(t.y).toBe(section.y);
    // without a section label the text sits exactly on the first onset
    // without a section label (and past bar 1's tempo mark) the text sits exactly on the first onset
    const bare = engrave(bars(restBar(), { text: "let ring", voices: [{ stem: "up", events: [{ dur: "1/4", notes: [{ drum: "crash" }] }, { dur: "1/2", dots: 1, rest: true }] }] }), { width: 700, counts: true });
    const lr = texts(bare.shapes).find((x) => x.s === "let ring")!;
    expect(bare.boxes[1]!.y).toBe(bare.boxes[0]!.y);
    expect(lr.x).toBeCloseTo(bare.boxes[1]!.xAt(F(0)), 6);
    expect(lr.k).toBe("header");
  });
  it("keeps the ghost groove's build direction over the fill it belongs to", () => {
    const e = engrave(fixture("example-ghost-groove.chart.json"), { width: 760 });
    const fill = e.boxes[2]!;
    const t = texts(e.shapes).find((x) => x.s === "build")!;
    expect(t.x).toBeGreaterThanOrEqual(fill.xAt(F(0)));
    expect(t.x).toBeLessThan(fill.x + fill.w / 2);
  });
});

describe("notation: dynamics hug their bar", () => {
  it("keeps pp under its own staff when another bar in the system has sticking", () => {
    const stuck = { voices: [{ stem: "up" as const, events: ["R", "L", "R", "R", "L", "R", "L", "L"].map((s) => ({ dur: "1/8" as const, notes: [{ drum: "snare", sticking: s as "R" | "L" }] })) }], dynamic: "ff" as const };
    const quiet = { voices: [{ stem: "up" as const, events: Array.from({ length: 4 }, () => ({ dur: "1/4" as const, notes: [{ drum: "snare" }] })) }], dynamic: "pp" as const };
    const e = engrave(bars(stuck, quiet), { width: 700 });
    const [b1, b2] = [e.boxes[0]!, e.boxes[1]!];
    expect(b2.y).toBe(b1.y);
    const ff = texts(e.shapes).find((t) => t.s === "ff")!, pp = texts(e.shapes).find((t) => t.s === "pp")!;
    const stickY = texts(e.shapes).find((t) => t.s === "R")!.y;
    expect(ff.y).toBe(stickY + 14);
    expect(pp.y).toBe(b2.staffTop + 4 * SP + 16);
    expect(pp.y).toBeLessThan(ff.y);
    expect(pp.x).toBeCloseTo(b2.xAt(F(0)) - 4, 6);
    // the same two bars in the sheet: pp and ff share a system with the sticking bar and sit 20px above its row
    const sheet = engrave(fixture("conventions-sheet.chart.json"), { width: 1100, counts: true, labels: true });
    const sPP = texts(sheet.shapes).find((t) => t.s === "pp")!, sR = texts(sheet.shapes).filter((t) => t.s === "R");
    const b32 = sheet.boxes[31]!;
    expect(sR.some((t) => t.y > b32.y && t.y < b32.y + b32.h)).toBe(true);
    expect(sPP.y).toBe(b32.staffTop + 4 * SP + 16);
  });
  it("sits below the kick stems of a two-voice bar", () => {
    const two = { dynamic: "mf" as const, voices: [
      { stem: "up" as const, events: Array.from({ length: 4 }, () => ({ dur: "1/4" as const, notes: [{ drum: "hihat" }] })) },
      { stem: "down" as const, events: Array.from({ length: 4 }, () => ({ dur: "1/4" as const, notes: [{ drum: "kick" }] })) },
    ] };
    const e = engrave(bars(two, restBar()), { width: 700 });
    const mf = texts(e.shapes).find((t) => t.s === "mf")!;
    const b = e.boxes[0]!;
    const stemEnd = Math.max(...e.shapes.filter((s): s is Extract<Shape, { t: "line" }> => s.t === "line" && s.w === 1.3 && s.x1 > b.x && s.x1 < b.x + b.w).map((s) => Math.max(s.y1, s.y2)));
    // 14px under the stem's ink (bounds pads a line by half its width)
    expect(mf.y).toBeCloseTo(stemEnd + 0.65 + 14, 6);
    expect(mf.y).toBeGreaterThan(b.staffTop + 4 * SP + 16);
  });
});

describe("seconds in a chord (M3-134)", () => {
  const hats = (n: number, dur: "1/8" | "1/16", first: string[] = ["hihat"]) => ({ stem: "up" as const, events: Array.from({ length: n }, (_, i) => ({ dur, notes: (i === 0 ? first : ["hihat"]).map((drum) => ({ drum })) })) });
  const xHeadsAt = (e: ReturnType<typeof engrave>, y: number) =>
    e.shapes.filter((s): s is Extract<Shape, { t: "line" }> => s.t === "line" && s.w === 1.7 && s.y1 === y - 3.8).map((s) => s.x1 + 3.8);

  it("sets the second of two heads under a space apart across the stem, by the publisher's zigzag", () => {
    expect(chordOffsets([-1, -0.5], "up")).toEqual([9.2, 0]);
    expect(chordOffsets([-0.5, -1], "up")).toEqual([0, 9.2]);
    expect(chordOffsets([-1, -0.5, 1.5], "up")).toEqual([9.2, 0, 0]);
    expect(chordOffsets([-1.5, -1, -0.5], "up")).toEqual([0, 9.2, 0]);
    expect(chordOffsets([-1, -1], "up")).toEqual([0, 9.2]);
    expect(chordOffsets([3.5, 3.5, 4.5], "down")).toEqual([0, -9.2, 0]);
    // A full space apart is not a second: nothing moves.
    expect(chordOffsets([-0.5, 0.5], "up")).toEqual([0, 0]);
    expect(chordOffsets([3.5, 4.5], "down")).toEqual([0, 0]);
    expect(chordOffsets([1.5], "up")).toEqual([0]);
  });

  it("draws a crash over a hi-hat as two heads, one stem, one shared ledger line, with the count under the chord", () => {
    const e = engrave(bars({ voices: [hats(8, "1/8", ["hihat", "crash"])] }), { width: 700, counts: true });
    const b = e.boxes[0]!, top = b.staffTop, x = b.xAt(F(0));
    expect(xHeadsAt(e, top - 0.5 * SP)[0]).toBeCloseTo(x, 6);
    expect(xHeadsAt(e, top - SP)).toEqual([x + 9.2]);
    const stems = e.shapes.filter((s): s is Extract<Shape, { t: "line" }> => s.t === "line" && s.w === 1.3 && Math.abs(s.x1 - (x + 4.6)) < 1e-6);
    expect(stems.length).toBe(1);
    const ledgers = e.shapes.filter((s): s is Extract<Shape, { t: "line" }> => s.t === "line" && s.w === 1 && s.y1 === top - SP && s.y2 === top - SP);
    expect(ledgers.map((l) => [l.x1, l.x2])).toEqual([[x - 8, x + 17.2]]);
    const one = e.shapes.find((s): s is Extract<Shape, { t: "text" }> => s.t === "text" && s.k === "count" && s.s === "1")!;
    expect(one.x).toBeCloseTo(x, 6);
    expect(e.drums).toEqual(["hihat", "crash"]);
  });

  it("keeps the displaced head clear of the next onset at the sixteenth floor, and moves nothing in a chart without a second", () => {
    const tight = engrave(bars({ voices: [hats(16, "1/16", ["hihat", "crash"])] }), { width: 390 });
    const b = tight.boxes[0]!, x0 = b.xAt(F(0)), x1 = b.xAt(F(1, 16));
    expect(x1 - 3.8).toBeGreaterThanOrEqual(x0 + 9.2 + 3.8 + 2);
    expectHonestGaps(bars({ voices: [hats(16, "1/16", ["hihat", "crash"])] }), tight);
    // Without the crash the same bar needs less room by exactly the shift: at a width the bar cannot fill, the page
    // grows to the need, so the two widths differ by the shift and nothing else.
    const grown = engrave(bars({ voices: [hats(16, "1/16", ["hihat", "crash"])] }), { width: 200 });
    const plain = engrave(bars({ voices: [hats(16, "1/16")] }), { width: 200 });
    expect(grown.width - plain.width).toBeCloseTo(9.2, 6);
  });

  it("sets a down-stem second to the left, keeps a kit override's spacing, and carries a tie out of the bar from the displaced head", () => {
    // Kick with the second kick on the same line, feet on their own stems: the second kick crosses to the left.
    const feet: Chart["bars"][number] = { voices: [
      { stem: "up", events: [{ dur: "1/1", notes: [{ drum: "snare" }] }] },
      { stem: "down", events: [{ dur: "1/4", notes: [{ drum: "kick" }, { drum: "kick2" }] }, { dur: "1/4", rest: true }, { dur: "1/2", rest: true }] },
    ] };
    const down = engrave(bars(feet), { width: 700 });
    const b = down.boxes[0]!, top = b.staffTop, x = b.xAt(F(0));
    const heads = down.shapes.filter((s): s is Extract<Shape, { t: "ellipse" }> => s.t === "ellipse" && Math.abs(s.cy - (top + 3.5 * SP)) < 1e-6).map((s) => s.cx).sort((a, c) => a - c);
    expect(heads).toEqual([x - 9.2, x]);
    expect(down.shapes.some((s) => s.t === "line" && s.w === 1.3 && Math.abs(s.x1 - (x - 4.6)) < 1e-6)).toBe(true);
    // A kit that moves the second crash a full space up: no shift, and two ledger rows of the plain width.
    const kit: Chart = { ...bars({ voices: [hats(8, "1/8", ["crash2", "crash"])] }), kit: { crash2: { staffPosition: -2 } } };
    const moved = engrave(kit, { width: 700 });
    const mb = moved.boxes[0]!, mx = mb.xAt(F(0)), mtop = mb.staffTop;
    const rows = moved.shapes.filter((s): s is Extract<Shape, { t: "line" }> => s.t === "line" && s.w === 1 && s.y1 === s.y2 && s.y1 < mtop && s.x1 < mx).map((l) => [l.y1, l.x1, l.x2]);
    expect(rows).toEqual([[mtop - SP, mx - 8, mx + 8], [mtop - 2 * SP, mx - 8, mx + 8]]);
    // A crash tied over the barline: the arc leaves the displaced head and lands on the next bar's displaced head.
    const chord = (tie: boolean) => ({ dur: "1/2" as const, notes: [{ drum: "hihat" }, { drum: "crash" }], ...(tie ? { tie: true } : {}) });
    const plainHalf = { dur: "1/2" as const, notes: [{ drum: "hihat" }] };
    const tied = engrave(bars({ voices: [{ stem: "up", events: [plainHalf, chord(true)] }] }, { voices: [{ stem: "up", events: [chord(false), plainHalf] }] }), { width: 700 });
    const [b0, b1] = tied.boxes as [BarBox, BarBox];
    const arcs = tied.shapes.filter((s): s is Extract<Shape, { t: "path" }> => s.t === "path" && !s.fill && s.d.startsWith("M")).map((s) => s.d);
    const crashArc = arcs.find((d) => d.startsWith(`M${b0.xAt(F(1, 2)) + 9.2 + 6},`));
    expect(crashArc).toBeDefined();
    expect(crashArc!.includes(`${b1.xAt(F(0)) + 9.2 - 6},`)).toBe(true);
  });
});
