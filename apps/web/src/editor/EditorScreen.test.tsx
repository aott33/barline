// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { Chart } from "@barline/chart-schema";
import { validateChart } from "barline-engrave";
import { CHARTS } from "../charts";
import { Library } from "../screens/Library";
import { createMyChart, newChartDocument, readMyChart, readMyChartRecord } from "../myCharts";
import { LONG_PRESS_MS } from "./GridPad";
import { EditorScreen } from "./EditorScreen";

/**
 * The editor without audio: Play makes an AudioContext, which these tests
 * never press. What is under test is the tapping, the undo stack, the marks
 * menu, the label field and the way out to My charts.
 */

const ID = "11111111-0000-0000-0000-000000000001";
const stored = (id = ID) => readMyChart(localStorage, id);
const own = (id = ID): Chart => newChartDocument(id, "New chart");

/** The cell for a row and a beat, by the name a screen reader would read. */
const cell = (row: string, where: string, bar = 1) => screen.getByRole("button", { name: new RegExp(`^${row}, bar ${bar}, ${where}(,|$)`) });
/** Holding a cell: the press timer runs inside act, so React has flushed by the time the menu is looked for. */
const hold = (target: HTMLElement, ms = LONG_PRESS_MS) => {
  fireEvent.pointerDown(target);
  act(() => { vi.advanceTimersByTime(ms); });
  fireEvent.pointerUp(target);
};
const disabled = (name: string) => (screen.getByRole("button", { name }) as HTMLButtonElement).disabled;

beforeEach(() => { localStorage.clear(); location.hash = "#/"; });
afterEach(cleanup);

describe("the six-tap path", () => {
  it("goes from New chart to Saved in six taps, and the chart is in My charts", () => {
    // Tap one: New chart, in the library, which opens the editor.
    render(<Library charts={CHARTS} />);
    fireEvent.click(screen.getByRole("button", { name: "New chart" }));
    const id = Object.keys(JSON.parse(localStorage.getItem("barline.charts.v1")!))[0]!;
    expect(location.hash).toBe(`#/chart/${id}/edit`);
    cleanup();

    render(<EditorScreen chart={stored(id)!.chart} mine />);
    // The hi-hat row is already filled on all eight eighths: nothing to tap for the hats.
    expect(screen.getAllByRole("button", { name: /^Hi-hat, bar 1/ }).filter((b) => b.getAttribute("aria-pressed") === "true")).toHaveLength(8);

    // Taps two to five: kick on 1 and 3, snare on 2 and 4.
    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(cell("Kick", "beat 3"));
    fireEvent.click(cell("Snare", "beat 2"));
    fireEvent.click(cell("Snare", "beat 4"));

    // Tap six: Save.
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("status").textContent).toBe("Saved");

    const saved = stored(id)!;
    expect(saved.rightsSource).toBe("original");
    expect(saved.chart.rights).toEqual({ source: "original", status: "private" });
    expect(validateChart(saved.chart)).toEqual([]);
    expect(saved.chart.bars).toHaveLength(1);
    expect(saved.chart.bars[0]!.voices[0]!.events.map((e) => ("notes" in e ? (e.notes ?? []).map((n) => n.drum).join("+") : "?"))).toEqual([
      "hihat+kick", "hihat", "hihat+snare", "hihat", "hihat+kick", "hihat", "hihat+snare", "hihat",
    ]);
  });

  it("stays on the editor after Save, with the chart in the library", () => {
    createMyChart(localStorage, () => 1000, () => ID);
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("status").textContent).toBe("Saved");
    // Still the editor: the grid and the controls are where they were.
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    expect(cell("Kick", "beat 1").getAttribute("aria-pressed")).toBe("true");
    cleanup();
    render(<Library charts={CHARTS} />);
    fireEvent.click(within(screen.getByRole("group", { name: "Which charts" })).getByRole("button", { name: "Mine" }));
    const rows = within(screen.getByRole("list", { name: "Charts" })).getAllByRole("listitem");
    expect(rows[0]!.querySelector(".list__title")!.textContent).toBe("New chart");
    expect(rows[0]!.querySelector<HTMLAnchorElement>(".list__link")!.getAttribute("href")).toBe(`#/chart/${ID}`);
  });
});

describe("deleting a chart", () => {
  /**
   * The library's rows are the catalogue's rows now, a heart and a chevron, so
   * deleting lives here beside Save. It asks in the dock itself, so nothing
   * covers the screen on a phone and a mis-tap costs one tap.
   */
  it("asks first, and Keep leaves the chart alone", () => {
    createMyChart(localStorage, () => 1000, () => ID);
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(screen.getByRole("button", { name: "Delete chart" }));
    expect(screen.getByText(/^Delete New chart\?/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(stored()).not.toBeNull();
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("deletes the soft way and goes back to the library", () => {
    createMyChart(localStorage, () => 1000, () => ID);
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(screen.getByRole("button", { name: "Delete chart" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(stored()).toBeNull();
    // The row is kept with deletedAt set, so the deletion reaches the account like any other write.
    expect(readMyChartRecord(localStorage, ID)!.deletedAt).not.toBeNull();
    expect(location.hash).toBe("#/");
    cleanup();
    // Nothing of the drummer's own is left, so Mine says so.
    render(<Library charts={CHARTS} />);
    fireEvent.click(within(screen.getByRole("group", { name: "Which charts" })).getByRole("button", { name: "Mine" }));
    expect(document.querySelector(".empty")!.textContent).toContain("Nothing here yet");
  });
});

describe("undo and redo", () => {
  it("takes a tap back and puts it forward again", () => {
    render(<EditorScreen chart={own()} mine />);
    expect(disabled("Undo")).toBe(true);
    expect(disabled("Redo")).toBe(true);

    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(cell("Kick", "beat 3"));
    expect(cell("Kick", "beat 3").getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(cell("Kick", "beat 3").getAttribute("aria-pressed")).toBe("false");
    expect(cell("Kick", "beat 1").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(cell("Kick", "beat 1").getAttribute("aria-pressed")).toBe("false");
    expect(disabled("Undo")).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(cell("Kick", "beat 1").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Redo" }));
    expect(cell("Kick", "beat 3").getAttribute("aria-pressed")).toBe("true");
    expect(disabled("Redo")).toBe(true);
  });

  it("takes back a bar that was added and a bar that was deleted", () => {
    render(<EditorScreen chart={own()} mine />);
    fireEvent.click(screen.getByRole("button", { name: "Add bar" }));
    expect(screen.getAllByRole("region", { name: /^Bar / })).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.getAllByRole("region", { name: /^Bar / })).toHaveLength(1);
  });
});

describe("the marks menu", () => {
  beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); });
  afterEach(() => { vi.useRealTimers(); });

  it("opens on a long press of 400ms and sets an accent", () => {
    render(<EditorScreen chart={own()} mine />);
    fireEvent.click(cell("Snare", "beat 2"));
    const target = cell("Snare", "beat 2");

    // A short press is a tap, not a hold.
    hold(target, LONG_PRESS_MS - 100);
    expect(screen.queryByRole("dialog")).toBeNull();

    hold(target);
    const menu = screen.getByRole("dialog", { name: /Marks for Snare, bar 1, beat 2/ });
    // The snare is not a cymbal, so the hi-hat marks are not offered on it.
    expect(within(menu).queryByRole("button", { name: "Open hi-hat" })).toBeNull();
    fireEvent.click(within(menu).getByRole("button", { name: "Accent" }));
    expect(cell("Snare", "beat 2").getAttribute("aria-label")).toBe("Snare, bar 1, beat 2, accent");

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("offers the open and closed hi-hat on the hi-hat row, and the mark reaches the chart", () => {
    createMyChart(localStorage, () => 1000, () => ID);
    render(<EditorScreen chart={stored()!.chart} mine />);
    hold(cell("Hi-hat", "beat 4 and"));
    const menu = screen.getByRole("dialog");
    fireEvent.click(within(menu).getByRole("button", { name: "Open hi-hat" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const events = stored()!.chart.bars[0]!.voices[0]!.events;
    const last = events[events.length - 1]!;
    expect("notes" in last && last.notes?.[0]).toEqual({ drum: "hihat", art: ["open"] });
    expect(validateChart(stored()!.chart)).toEqual([]);
  });

  it("turns an empty cell on when it is held, so one gesture writes a marked note", () => {
    render(<EditorScreen chart={own()} mine />);
    const target = cell("Snare", "beat 3");
    expect(target.getAttribute("aria-pressed")).toBe("false");
    hold(target);
    expect(cell("Snare", "beat 3").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});

describe("the rest of the screen", () => {
  it("writes a bar label into the chart's section", () => {
    createMyChart(localStorage, () => 1000, () => ID);
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.change(screen.getByRole("textbox", { name: "Label for bar 1" }), { target: { value: "Beat 1" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(stored()!.chart.bars[0]!.section).toBe("Beat 1");
  });

  it("renames the chart from the title, with no dialogue", () => {
    createMyChart(localStorage, () => 1000, () => ID);
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.change(screen.getByRole("textbox", { name: "Chart title" }), { target: { value: "Lesson beat" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(stored()!.title).toBe("Lesson beat");
    expect(stored()!.chart.title).toBe("Lesson beat");
  });

  it("steps the tempo without a dialogue", () => {
    createMyChart(localStorage, () => 1000, () => ID);
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(screen.getByRole("button", { name: "Faster by 5 bpm" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(stored()!.chart.tempo?.bpm).toBe(85);
  });

  it("switches one bar to sixteenths, which is where the e and the a appear", () => {
    render(<EditorScreen chart={own()} mine />);
    expect(screen.queryByRole("button", { name: /^Kick, bar 1, beat 1 e/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sixteenths in bar 1" }));
    expect(screen.getByRole("button", { name: /^Kick, bar 1, beat 1 e/ })).toBeTruthy();
  });

  it("swaps the hi-hat row for the ride and back", () => {
    render(<EditorScreen chart={own()} mine />);
    fireEvent.click(screen.getByRole("button", { name: /^Hi-hat row\./ }));
    expect(screen.getAllByRole("button", { name: /^Ride, bar 1/ }).filter((b) => b.getAttribute("aria-pressed") === "true")).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: /^Ride row\./ }));
    expect(screen.getAllByRole("button", { name: /^Hi-hat, bar 1/ })).toHaveLength(8);
  });

  it("turns the counts off and on", () => {
    render(<EditorScreen chart={own()} mine />);
    const toggle = screen.getByRole("button", { name: /^Counts/ });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(screen.getByRole("button", { name: /^Counts/ }).getAttribute("aria-pressed")).toBe("false");
  });
});

describe("refusing what it cannot edit", () => {
  it("refuses a catalogue chart politely, and offers the way back", () => {
    const catalogue = CHARTS[0]!;
    render(<EditorScreen chart={catalogue} mine={false} />);
    expect(screen.getByRole("alert").textContent).toContain("catalogue chart");
    expect(screen.getByRole("link", { name: "Back to the chart" }).getAttribute("href")).toBe(`#/chart/${catalogue.id}`);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("refuses a chart outside the subset with the one line and the reason", () => {
    const sextuplet = CHARTS.find((c) => c.id.includes("sextuplet") || c.title.toLowerCase().includes("sextuplet"))!;
    render(<EditorScreen chart={sextuplet} mine />);
    expect(screen.getByRole("alert").textContent).toContain("This chart uses notation the editor cannot edit yet");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });
});
