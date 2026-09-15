// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { engrave } from "barline-engrave";
import { CHARTS } from "../charts";
import { newChartDocument } from "../myCharts";
import { defaultSettings, safeStorage, saveSettings } from "../settings";
import { barContexts } from "barline-engrave";
import { chartHref } from "../route";
import { PAGE_WIDTH, systemWindows } from "./printSheet";
import { PRINT_FOOT, PRINT_LINE, PrintScreen, PrintSheet, printBack } from "./PrintScreen";

const teacherBeats = CHARTS.find((c) => c.id === "01J9YB2G7QZ4N8S5T1KX3M9VWE")!;
/** A catalogue chart that is not a beginner's, so counts and labels are off by default. */
const advanced = CHARTS.find((c) => (c.tags?.difficulty ?? 0) >= 4 && c.notes)!;

beforeEach(() => { localStorage.clear(); });
afterEach(cleanup);

describe("PrintSheet", () => {
  it("carries the title, the subtitle, the author of a catalogue chart, and the teacher's paragraph, and nothing that only means something on a screen", () => {
    render(<PrintSheet chart={teacherBeats} counts labels mine={false} />);
    expect(screen.getByRole("heading", { level: 1, name: teacherBeats.title })).toBeTruthy();
    if (teacherBeats.subtitle) expect(screen.getByText(teacherBeats.subtitle)).toBeTruthy();
    // The author as the chart names it, the way the chart screen shows it; a chart with none says Bar Line.
    expect(document.querySelector(".print-sheet__author")!.textContent).toBe(teacherBeats.author);
    expect(screen.getByRole("heading", { level: 2, name: "How to practice this" })).toBeTruthy();
    expect(document.querySelector(".print-sheet__notes-body")!.textContent).toBe(teacherBeats.notes!.trim());
    expect(document.querySelector(".print-sheet__foot")!.textContent).toBe(`Bar Line · ${PRINT_FOOT}`);
    // No dock, no playhead, no loop, no month line, no next-step card, no buttons.
    for (const sel of [".dock", ".playhead", ".loop-handle", ".loop-grab", ".title-block__month", ".chart-notes__next", "button", "a"]) {
      expect(document.querySelector(sel), sel).toBeNull();
    }
  });

  it("draws one SVG per system, each a window onto the same engraving, so a page can only break between lines", () => {
    render(<PrintSheet chart={teacherBeats} counts labels mine={false} />);
    const e = engrave(teacherBeats, { width: PAGE_WIDTH, counts: true, labels: true, barNumbers: false });
    const systems = systemWindows(e.boxes);
    const svgs = document.querySelectorAll<SVGSVGElement>(".print-sheet__system");
    expect(svgs.length).toBe(systems.length);
    svgs.forEach((svg, i) => {
      expect(svg.getAttribute("width")).toBe(String(PAGE_WIDTH));
      expect(svg.getAttribute("viewBox")!.startsWith(`0 ${systems[i]!.y - 6} ${PAGE_WIDTH} `)).toBe(true);
    });
    expect(svgs[0]!.classList.contains("print-sheet__system--first")).toBe(true);
    expect(svgs[svgs.length - 1]!.classList.contains("print-sheet__system--last")).toBe(true);
    expect(svgs[0]!.getAttribute("aria-label")).toBe("Line 1, bars 1 to 2");
    // The drum names print down the left of the first line and nowhere else.
    expect(within(svgs[0]!).getByText("SD")).toBeTruthy();
    expect(within(svgs[1]!).queryByText("SD")).toBeNull();
  });

  it("prints a drum key above the first line when the drum names are off, and not when they are on", () => {
    const { unmount } = render(<PrintSheet chart={teacherBeats} counts={false} labels={false} mine={false} />);
    const key = document.querySelector<SVGSVGElement>(".print-sheet__key-svg")!;
    expect(key.getAttribute("aria-label")).toMatch(/^Drum key: /);
    expect(key.compareDocumentPosition(document.querySelector(".print-sheet__system")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    render(<PrintSheet chart={teacherBeats} counts labels mine={false} />);
    expect(document.querySelector(".print-sheet__key")).toBeNull();
  });

  it("prints no author line and no paragraph on one of your own charts that has none", () => {
    render(<PrintSheet chart={newChartDocument("11111111-0000-0000-0000-000000000001", "Lesson beat")} counts labels mine />);
    expect(document.querySelector(".print-sheet__author")).toBeNull();
    expect(document.querySelector(".print-sheet__notes")).toBeNull();
    expect(screen.getByRole("heading", { level: 1, name: "Lesson beat" })).toBeTruthy();
  });
});

describe("PrintScreen", () => {
  it("shows the sheet under the way back, one line, and a Print button that opens the print window", () => {
    const print = vi.fn();
    window.print = print;
    render(<PrintScreen chart={teacherBeats} mine={false} back={printBack(teacherBeats)} />);
    expect(document.title).toBe(`Print ${teacherBeats.title} · Bar Line`);
    const bar = document.querySelector<HTMLElement>(".appbar")!;
    expect(within(bar).getByRole("link", { name: "Chart" }).getAttribute("href")).toBe(chartHref(teacherBeats.id));
    expect(screen.getByText(PRINT_LINE)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Print" }));
    expect(print).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".print-sheet")).toBeTruthy();
  });

  it("follows the chart's own counts and drum names setting, so a beginner chart prints with both as the reference render has them", () => {
    render(<PrintScreen chart={teacherBeats} mine={false} back={printBack(teacherBeats)} />);
    const first = document.querySelector<SVGSVGElement>(".print-sheet__system")!;
    expect(within(first).getByText("SD")).toBeTruthy();
    expect(document.querySelector(".print-sheet__key")).toBeNull();
    cleanup();
    // A level 4 chart has both off by default, so the key row stands in for the names.
    render(<PrintScreen chart={advanced} mine={false} back={printBack(advanced)} />);
    expect(document.querySelector(".print-sheet__key")).toBeTruthy();
    cleanup();
    // Turned on for that chart on the chart screen, they print too.
    saveSettings(safeStorage(), advanced.id, { ...defaultSettings(100, false, false), counts: true, labels: true });
    render(<PrintScreen chart={advanced} mine={false} back={printBack(advanced)} />);
    expect(document.querySelector(".print-sheet__key")).toBeNull();
    expect(barContexts(advanced).length).toBe(advanced.bars.length);
  });

  it("takes counts and labels as given when the caller has no saved setting to read", () => {
    render(<PrintScreen chart={advanced} mine back={{ href: "#/s/x", label: "Chart" }} counts labels />);
    expect(document.querySelector(".print-sheet__key")).toBeNull();
    expect(document.querySelector(".print-sheet__author")).toBeNull();
  });
});
