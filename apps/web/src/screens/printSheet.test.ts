import { describe, expect, it } from "vitest";
import { bounds, engrave } from "barline-engrave";
import { CHARTS } from "../charts";
import { newChartDocument } from "../myCharts";
import { PAGE_WIDTH, SYSTEM_BLEED, printBarNumbers, shapesBySystem, systemLabel, systemWindows } from "./printSheet";

const teacherBeats = CHARTS.find((c) => c.id === "01J9YB2G7QZ4N8S5T1KX3M9VWE")!;

describe("the printed page's width", () => {
  it("is the A4 content width inside a 15mm margin, which Letter also holds", () => {
    // 210mm less 30mm of margin is 180mm; at 96 CSS px an inch, that is 680px. Letter's 8.5in gives 3mm more each side.
    expect(PAGE_WIDTH).toBe(680);
    expect(PAGE_WIDTH / 96 * 25.4).toBeCloseTo(180, 0);
    expect((8.5 * 25.4 - 30) / 25.4 * 96).toBeGreaterThan(PAGE_WIDTH);
  });

  it("holds every catalogue chart without the page growing wider", () => {
    for (const c of CHARTS) {
      const e = engrave(c, { width: PAGE_WIDTH, counts: true, labels: true, barNumbers: printBarNumbers(c) });
      expect(e.width, c.title).toBe(PAGE_WIDTH);
    }
  });
});

describe("systemWindows", () => {
  it("finds one window per system, holding the bars the engraver put on it", () => {
    const e = engrave(teacherBeats, { width: PAGE_WIDTH, counts: true, labels: true });
    const systems = systemWindows(e.boxes);
    // The reference beginner sheet lays two bars a line at this width.
    expect(systems.map((w) => [w.first, w.last])).toEqual([[0, 1], [2, 3], [4, 5]]);
    // Each window is exactly one system's packed extent, and they stack down the page in order.
    systems.forEach((w, i) => {
      expect(w.h).toBeGreaterThan(0);
      if (i > 0) expect(w.y).toBeGreaterThan(systems[i - 1]!.y + systems[i - 1]!.h);
    });
    expect(systemLabel(systems[0]!, 0)).toBe("Line 1, bars 1 to 2");
    expect(systemLabel({ y: 0, h: 1, first: 4, last: 4 }, 2)).toBe("Line 3, bar 5");
  });

  it("is empty for a chart with no bars", () => {
    expect(systemWindows([])).toEqual([]);
    expect(shapesBySystem([], [])).toEqual([]);
  });
});

describe("shapesBySystem", () => {
  it("gives every shape to exactly one system, and each system's shapes lie inside its window", () => {
    const e = engrave(teacherBeats, { width: PAGE_WIDTH, counts: true, labels: true });
    const systems = systemWindows(e.boxes);
    const per = shapesBySystem(e.shapes, systems);
    expect(per.length).toBe(systems.length);
    expect(per.reduce((n, s) => n + s.length, 0)).toBe(e.shapes.length);
    per.forEach((shapes, i) => {
      expect(shapes.length).toBeGreaterThan(0);
      const b = bounds(shapes);
      const w = systems[i]!;
      // Nothing a page break could cut: the window plus its bleed holds all of the system's ink.
      expect(b.minY).toBeGreaterThanOrEqual(w.y - SYSTEM_BLEED);
      expect(b.maxY).toBeLessThanOrEqual(w.y + w.h + SYSTEM_BLEED);
    });
  });

  it("holds the bar numbers and the section labels above each line inside that line's window, on a chart past eight bars", () => {
    const long = { ...teacherBeats, bars: [...teacherBeats.bars, ...teacherBeats.bars, ...teacherBeats.bars] };
    expect(printBarNumbers(long)).toBe(true);
    const e = engrave(long, { width: PAGE_WIDTH, counts: true, labels: true, barNumbers: true });
    const systems = systemWindows(e.boxes);
    expect(systems.length).toBeGreaterThan(3);
    const per = shapesBySystem(e.shapes, systems);
    expect(per.reduce((n, s) => n + s.length, 0)).toBe(e.shapes.length);
    per.forEach((shapes, i) => {
      const w = systems[i]!;
      // Every line carries a number and a section label of its own, and all of its ink lies in its window.
      expect(shapes.some((s) => s.k === "number")).toBe(true);
      expect(shapes.some((s) => s.t === "text" && s.s.startsWith("Beat"))).toBe(true);
      const b = bounds(shapes);
      expect(b.minY).toBeGreaterThanOrEqual(w.y - SYSTEM_BLEED);
      expect(b.maxY).toBeLessThanOrEqual(w.y + w.h + SYSTEM_BLEED);
    });
  });

  it("puts the drum names with the first system only, where the engraver draws them", () => {
    const e = engrave(teacherBeats, { width: PAGE_WIDTH, counts: true, labels: true });
    const per = shapesBySystem(e.shapes, systemWindows(e.boxes));
    const labels = per.map((shapes) => shapes.filter((s) => s.k === "label").length);
    expect(labels[0]).toBeGreaterThan(0);
    expect(labels.slice(1).every((n) => n === 0)).toBe(true);
  });
});

describe("printBarNumbers", () => {
  it("prints none on eight bars or fewer, and on every bar past that", () => {
    expect(printBarNumbers(teacherBeats)).toBe(false);
    const long = newChartDocument("11111111-0000-0000-0000-000000000009", "Long");
    const bar = long.bars[0]!;
    long.bars = Array.from({ length: 9 }, () => ({ ...bar }));
    expect(printBarNumbers(long)).toBe(true);
  });
});
