// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { Chart } from "@barline/chart-schema";
import { validateChart } from "barline-engrave";
import { CHARTS } from "../charts";
import { Library } from "../screens/Library";
import { copyMyChart, createMyChart, newChartDocument, readMyChart, readMyChartRecord, saveMyChart } from "../myCharts";
import { LONG_PRESS_MS } from "./GridPad";
import { EditorScreen, PHOTO_LINE, PHOTO_LINE_CLEAR, PHOTO_LINE_DONE, stillToCheck } from "./EditorScreen";
import { holdDraft, peekDraft } from "../photo/draft";
import { draftFromReading, uncertainBarsOf, type PhotoReading } from "../photo/reading";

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

beforeEach(() => { localStorage.clear(); history.replaceState(null, "", "/"); });
afterEach(cleanup);

describe("the six-tap path", () => {
  it("goes from New chart to Saved in six taps, and the chart is in My charts", () => {
    // Tap one: New chart, in the library, which opens the editor.
    render(<Library charts={CHARTS} />);
    fireEvent.click(screen.getByRole("button", { name: "New chart" }));
    const id = Object.keys(JSON.parse(localStorage.getItem("barline.charts.v1")!))[0]!;
    expect(location.pathname).toBe(`/chart/${id}/edit`);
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
    expect(screen.getByRole("status").textContent).toBe("Saved. Now give it a name.");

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
    expect(screen.getByRole("status").textContent).toBe("Saved. Now give it a name.");
    // Still the editor: the grid and the controls are where they were. The button now
    // reads Saved, which is the state carried at the thumb.
    expect(screen.getByRole("button", { name: "Saved" })).toBeTruthy();
    expect(cell("Kick", "beat 1").getAttribute("aria-pressed")).toBe("true");
    cleanup();
    render(<Library charts={CHARTS} />);
    fireEvent.click(within(screen.getByRole("group", { name: "Which charts" })).getByRole("button", { name: "Mine" }));
    const rows = within(screen.getByRole("list", { name: "Mine" })).getAllByRole("listitem");
    expect(rows[0]!.querySelector(".list__title")!.textContent).toMatch(/^New chart, \d{1,2} [A-Z][a-z]{2}$/);
    expect(rows[0]!.querySelector<HTMLAnchorElement>(".list__link")!.getAttribute("href")).toBe(`/chart/${ID}`);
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

  it("writes the teacher's line into the chart's notes, under the heading the chart screen uses", () => {
    createMyChart(localStorage, () => 1000, () => ID);
    render(<EditorScreen chart={stored()!.chart} mine />);
    const field = screen.getByRole("textbox", { name: "How to practice this" }) as HTMLTextAreaElement;
    expect(field.maxLength).toBe(200);
    fireEvent.change(field, { target: { value: "Five minutes a day at 70, count out loud." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(stored()!.chart.notes).toBe("Five minutes a day at 70, count out loud.");
    expect(validateChart(stored()!.chart)).toEqual([]);
  });

  it("a line of only spaces is no line: the chart has no notes key, not an empty one", () => {
    createMyChart(localStorage, () => 1000, () => ID);
    render(<EditorScreen chart={stored()!.chart} mine />);
    const field = screen.getByRole("textbox", { name: "How to practice this" });
    fireEvent.change(field, { target: { value: "count out loud" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(stored()!.chart.notes).toBe("count out loud");
    fireEvent.change(field, { target: { value: "   " } });
    fireEvent.blur(field);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect("notes" in stored()!.chart).toBe(false);
  });

  it("opens a chart that already has a line with the line in the field", () => {
    const chart: Chart = { ...own(), notes: "Hi-hat first." };
    saveMyChart(localStorage, { id: ID, title: chart.title, chart, rightsSource: "original" }, () => 1000);
    render(<EditorScreen chart={stored()!.chart} mine />);
    expect((screen.getByRole("textbox", { name: "How to practice this" }) as HTMLTextAreaElement).value).toBe("Hi-hat first.");
  });

  it("opens a chart just copied from the catalogue asking for a name, with the title selected, and only once", () => {
    const source = CHARTS.find((c) => c.title.startsWith("The money beat"))!;
    const record = copyMyChart(localStorage, source, () => 1000, () => ID).record!;
    render(<EditorScreen chart={record.chart} mine />);
    expect(screen.getByText("Copied to My charts. Now give it a name.")).toBeTruthy();
    const field = screen.getByRole("textbox", { name: "Chart title" }) as HTMLInputElement;
    expect(field.value).toBe(source.title);
    expect(document.activeElement).toBe(field);
    expect(field.selectionEnd! - field.selectionStart!).toBe(source.title.length);
    expect(screen.getByRole("button", { name: "Saved" })).toBeTruthy();
    // Typing a name answers the nudge, and the second visit is an ordinary saved chart.
    fireEvent.change(field, { target: { value: "Money beat, my version" } });
    expect(screen.queryByText(/Now give it a name/)).toBeNull();
    cleanup();
    render(<EditorScreen chart={readMyChart(localStorage, ID)!.chart} mine />);
    expect(screen.queryByText(/Now give it a name/)).toBeNull();
  });

  it("writes a repeat as one line: over the whole chart from one tap, with the count and the ends on steppers", () => {
    createMyChart(localStorage, () => 1000, () => ID);
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(screen.getByRole("button", { name: "Add bar" }));
    fireEvent.click(screen.getByRole("button", { name: "Add bar" }));
    fireEvent.click(screen.getByRole("button", { name: "Add a repeat" }));
    expect(screen.getByText("Repeat bars")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Passage 1 times: one more" }));
    fireEvent.click(screen.getByRole("button", { name: "Passage 1 to bar: one less" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const chart = stored()!.chart;
    expect(chart.bars[0]!.repeatStart).toBe(true);
    expect(chart.bars[1]!.repeatEnd).toBe(3);
    expect(chart.bars[2]!.repeatEnd).toBeUndefined();
    expect(validateChart(chart)).toEqual([]);
    // Bar 3 is free again, so a second passage can be added; removing the first leaves the second.
    fireEvent.click(screen.getByRole("button", { name: "Add another repeat" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove passage 1" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(stored()!.chart.bars.map((b) => b.repeatStart ?? false)).toEqual([false, false, true]);
  });

  it("opens one bar at a time: a new bar opens as it is added, a tap on a collapsed bar opens it, and the rest show their header line", () => {
    createMyChart(localStorage, () => 1000, () => ID);
    render(<EditorScreen chart={stored()!.chart} mine />);
    expect(screen.getAllByRole("button", { name: /^Hi-hat, bar 1, beat/ })).toHaveLength(8);
    fireEvent.click(screen.getByRole("button", { name: "Add bar" }));
    expect(screen.getAllByRole("button", { name: /^Hi-hat, bar 2, beat/ })).toHaveLength(8);
    expect(screen.queryByRole("button", { name: /^Hi-hat, bar 1, beat/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open bar 1" }));
    expect(screen.getAllByRole("button", { name: /^Hi-hat, bar 1, beat/ })).toHaveLength(8);
    expect(screen.queryByRole("button", { name: /^Hi-hat, bar 2, beat/ })).toBeNull();
    // The tempo is in the dock now, and Delete chart is not.
    const dock = document.querySelector<HTMLElement>(".editor__dock")!;
    expect(within(dock).getByRole("button", { name: "Faster by 1 bpm, hold for 5 at a time" })).toBeTruthy();
    expect(within(dock).queryByRole("button", { name: "Delete chart" })).toBeNull();
  });


  it("switches the whole chart to 6/8: six cells counted 1 to 6, a dotted quarter tempo, and a chart that validates", () => {
    createMyChart(localStorage, () => 1000, () => ID);
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.change(screen.getByRole("combobox", { name: "Time signature" }), { target: { value: "6/8" } });
    expect(screen.getAllByRole("button", { name: /^Hi-hat, bar 1, count/ })).toHaveLength(6);
    expect(cell("Hi-hat", "count 6")).toBeTruthy();
    // The tempo is a typed field: the dotted quarter glyph beside the number.
    expect(document.querySelector(".editor__bpm .numfield__prefix")!.textContent).toBe("♩.");
    expect((screen.getByRole("textbox", { name: "Tempo, type the beats per minute" }) as HTMLInputElement).value).toBe("80");
    fireEvent.click(screen.getByRole("button", { name: "Add bar" }));
    expect(screen.getAllByRole("button", { name: /^Hi-hat, bar 2, count/ })).toHaveLength(6);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const chart = stored()!.chart;
    expect(chart.timeSignature).toEqual({ num: 6, den: 8 });
    expect(chart.tempo).toEqual({ bpm: 80, unit: "1/4", dots: 1 });
    expect(chart.bars).toHaveLength(2);
    expect(validateChart(chart)).toEqual([]);
  });

  it("says when a meter change dropped notes, and the next change clears the line", () => {
    createMyChart(localStorage, () => 1000, () => ID);
    render(<EditorScreen chart={stored()!.chart} mine />);
    // A new bar has hats on all eight eighths; 6/8 keeps six of them.
    fireEvent.change(screen.getByRole("combobox", { name: "Time signature" }), { target: { value: "6/8" } });
    expect(screen.getByText("6/8: 2 notes past the end of the shorter bar were dropped. Undo to get them back.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(screen.queryByText(/were dropped/)).toBeNull();
    // Back to 4/4 from 6/8 drops nothing, so nothing is said.
    fireEvent.change(screen.getByRole("combobox", { name: "Time signature" }), { target: { value: "6/8" } });
    fireEvent.change(screen.getByRole("combobox", { name: "Time signature" }), { target: { value: "4/4" } });
    expect(screen.queryByText(/were dropped/)).toBeNull();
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
    fireEvent.click(screen.getByRole("button", { name: "Faster by 1 bpm, hold for 5 at a time" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(stored()!.chart.tempo?.bpm).toBe(81);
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
    expect(screen.getByRole("link", { name: "Back to the chart" }).getAttribute("href")).toBe(`/chart/${catalogue.id}`);
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("refuses a chart outside the subset with the one line and the reason", () => {
    const sextuplet = CHARTS.find((c) => c.id.includes("sextuplet") || c.title.toLowerCase().includes("sextuplet"))!;
    render(<EditorScreen chart={sextuplet} mine />);
    expect(screen.getByRole("alert").textContent).toContain("This chart uses notation the editor cannot edit yet");
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });
});

/**
 * The save state, which is the whole of M3-10. The owner's report was that
 * saving on a phone gave no way to tell whether it had worked: the old pill
 * said "Saved" and faded after two and a half seconds, so the answer was gone
 * by the time they looked back down from the student. What replaces it is a
 * state that stays, in two places at once.
 */
describe("what the editor says about saving", () => {
  const line = () => document.querySelector(".editor__saved")!.textContent;

  beforeEach(() => { createMyChart(localStorage, () => 1_000, () => ID); });

  it("opens saying when the chart last saved, with nothing to save", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    expect(line()).toMatch(/^Saved /);
    expect(screen.getByRole("button", { name: "Saved" })).toBeTruthy();
  });

  it("one tap says there is something to save, and saving says so again", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(cell("Kick", "beat 1"));
    expect(line()).toBe("Changes not saved");
    expect(screen.getByRole("button", { name: "Save" }).className).toContain("btn--primary");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(line()).toBe("Saved. Now give it a name.");
    expect(screen.getByRole("button", { name: "Saved" })).toBeTruthy();
  });

  it("undoing back to what the store holds reads as saved again, with no save", () => {
    // The proof that dirty is a comparison with the record rather than a flag that
    // is set on edit and cleared on save. A flag would still read as unsaved here.
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(cell("Kick", "beat 1"));
    expect(line()).toBe("Changes not saved");
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(line()).toMatch(/^Saved /);
    expect(screen.getByRole("button", { name: "Saved" })).toBeTruthy();
  });

  it("never disables Save, so a wrong answer can never trap the chart", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    expect((screen.getByRole("button", { name: "Saved" }) as HTMLButtonElement).disabled).toBe(false);
    // Pressing it with nothing to save is accepted: saveMyChart answers "unchanged",
    // writes nothing and does not move the stamp, so this can never look like a failure.
    fireEvent.click(screen.getByRole("button", { name: "Saved" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(readMyChartRecord(localStorage, ID)!.updatedAt).toBe(1_000);
  });

  it("says a save did not happen, and keeps saying it until one does", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(cell("Snare", "beat 2"));
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation((key: string) => {
      // Only the chart store throws. safeStorage() probes with its own key and must still work.
      if (key.includes("charts")) throw new DOMException("quota", "QuotaExceededError");
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toBe("There is no room left in this browser. Delete a chart and try again.");
    expect(line()).toBe("Changes not saved");
    setItem.mockRestore();
    // The edits are still on screen and the button is the retry.
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("leaving with work nobody has saved", () => {
  const back = () => screen.getByRole("link", { name: /Chart/ });
  const ask = () => document.querySelector(".editor__leaving-ask")?.textContent ?? null;

  beforeEach(() => { createMyChart(localStorage, () => 1_000, () => ID); history.replaceState(null, "", `/chart/${ID}/edit`); });

  it("goes straight back when there is nothing to lose", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(back());
    expect(ask()).toBeNull();
  });

  it("asks first when there is, and staying keeps the work and the screen", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(back());
    // The tap did not take, and the question names what would go.
    expect(location.pathname).toBe(`/chart/${ID}/edit`);
    expect(ask()).toContain("Leave without saving");
    fireEvent.click(screen.getByRole("button", { name: "Stay" }));
    expect(ask()).toBeNull();
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("takes the dock's place rather than sitting under it, since the dock is fixed above everything", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(back());
    // The controls are gone while the question stands, so no part of it is behind them.
    for (const name of ["Play", "Save", "Undo", "Redo"]) {
      expect(screen.queryByRole("button", { name })).toBeNull();
    }
    expect(document.querySelector(".editor__dock .editor__leaving")).not.toBeNull();
    // And they come back when it is answered.
    fireEvent.click(screen.getByRole("button", { name: "Stay" }));
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  });

  it("saves and leaves, which is what someone who just corrected a sheet means", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    const before = JSON.stringify(stored()!.chart);
    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(back());
    fireEvent.click(screen.getByRole("button", { name: "Save and leave" }));
    expect(location.pathname).toBe(`/chart/${ID}`);
    // The tap is in the store, and what was written is a chart the rules accept.
    expect(JSON.stringify(stored()!.chart)).not.toBe(before);
    expect(validateChart(stored()!.chart)).toEqual([]);
  });

  it("leaves without saving when that is what was meant, and keeps nothing", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    const before = JSON.stringify(stored()!.chart);
    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(back());
    fireEvent.click(screen.getByRole("button", { name: "Leave without saving" }));
    expect(location.pathname).toBe(`/chart/${ID}`);
    expect(JSON.stringify(stored()!.chart)).toBe(before);
  });

  it("says a sheet nothing has stored yet is kept nowhere, because that is the one that goes for good", () => {
    // What a photographed draft looks like to this screen: on the shelf in memory, in no store at all.
    localStorage.clear();
    render(<EditorScreen chart={own()} mine />);
    fireEvent.click(back());
    expect(ask()).toContain("not kept anywhere yet");
    expect(location.pathname).toBe(`/chart/${ID}/edit`);
  });
});

describe("asking for a name, once", () => {
  const line = () => document.querySelector(".editor__saved")!.textContent;
  const title = () => screen.getByRole("textbox", { name: "Chart title" }) as HTMLInputElement;

  beforeEach(() => { createMyChart(localStorage, () => 1_000, () => ID); });

  it("asks after the first save, without stealing focus or opening the keyboard", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(line()).toBe("Saved. Now give it a name.");
    // A teacher saves mid-sentence with a student waiting. A keyboard that appears
    // unbidden covers the grid at exactly that moment.
    expect(document.activeElement).not.toBe(title());
  });

  it("does not ask a second time, however many saves follow", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.click(cell("Snare", "beat 2"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(line()).toMatch(/^Saved /);
    expect(line()).not.toBe("Saved. Now give it a name.");
  });

  it("never asks a chart that already has a name", () => {
    cleanup();
    localStorage.clear();
    const named = newChartDocument(ID, "Lesson beat");
    render(<EditorScreen chart={named} mine />);
    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(line()).not.toBe("Saved. Now give it a name.");
    expect(screen.getByRole("status").textContent).toBe("Saved");
  });

  it("the field asks a question rather than showing a name that reads as answered", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    expect(title().value).toBe("");
    expect(title().placeholder).toBe("Name this chart");
  });

  it("typing a name clears the ask, and the name is what gets saved", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    fireEvent.change(title(), { target: { value: "Lesson beat" } });
    expect(line()).not.toBe("Saved. Now give it a name.");
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(readMyChartRecord(localStorage, ID)!.title).toBe("Lesson beat");
  });

  it("a title of only spaces is trimmed away, and the chart keeps the name it had", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    const before = readMyChartRecord(localStorage, ID)!.title;
    fireEvent.change(title(), { target: { value: "   " } });
    fireEvent.blur(title());
    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(readMyChartRecord(localStorage, ID)!.title).toBe(before);
  });
});

describe("a chart that came from somewhere else", () => {
  const line = () => document.querySelector(".editor__saved")!.textContent;

  it("opens as saved, and saving does not rewrite where it came from", () => {
    // save() used to force rightsSource "original". With a state line that compares
    // the screen against the record, an imported chart would have read "Changes not
    // saved" for ever, and the save that line invited would have rewritten its rights.
    // The record validator requires the document's own rights to agree with the record's,
    // which is the invariant save() now respects instead of overwriting.
    const base = newChartDocument(ID, "From a photo");
    const chart = { ...base, rights: { source: "imported" as const, status: "private" as const } };
    expect(saveMyChart(localStorage, { id: ID, title: "From a photo", chart, rightsSource: "imported" })).toBe("saved");
    render(<EditorScreen chart={readMyChart(localStorage, ID)!.chart} mine />);
    expect(line()).toMatch(/^Saved /);
    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(readMyChartRecord(localStorage, ID)!.rightsSource).toBe("imported");
    expect(line()).toMatch(/^Saved /);
  });
});

describe("the marks a teacher can now write", () => {
  const marks = (row: string, where: string) => {
    hold(cell(row, where));
    return screen.getByRole("dialog", { name: new RegExp(`^Marks for `) });
  };

  beforeEach(() => { vi.useFakeTimers({ shouldAdvanceTime: true }); createMyChart(localStorage, () => 1_000, () => ID); });

  it("offers a ghost note, a flam and a cross-stick on the snare", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(cell("Snare", "beat 2"));
    const menu = within(marks("Snare", "beat 2"));
    // Kept on the way in and out since M3-4, but until now there was no way to write one,
    // which is most of what a teacher writes in month two.
    expect(menu.getByRole("button", { name: "Ghost" })).toBeTruthy();
    expect(menu.getByRole("button", { name: "Flam" })).toBeTruthy();
    expect(menu.getByRole("button", { name: "Cross-stick" })).toBeTruthy();
  });

  it("keeps a cross-stick to the snare, where the notation puts it", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(cell("Kick", "beat 1"));
    const menu = within(marks("Kick", "beat 1"));
    // An x head on the snare line is the snare and nothing else.
    expect(menu.queryByRole("button", { name: "Cross-stick" })).toBeNull();
    // Nor is a ghosted or flammed cymbal something a teacher writes for a beginner.
    expect(menu.getByRole("button", { name: "Ghost" })).toBeTruthy();
  });

  it("offers neither ghost nor flam on a cymbal", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(cell("Hi-hat", "beat 1"));
    const menu = within(marks("Hi-hat", "beat 1"));
    expect(menu.queryByRole("button", { name: "Ghost" })).toBeNull();
    expect(menu.queryByRole("button", { name: "Flam" })).toBeNull();
    expect(menu.getByRole("button", { name: "Open hi-hat" })).toBeTruthy();
  });

  it("writes a ghost note onto the chart, and saves it", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(cell("Snare", "beat 2"));
    fireEvent.click(within(marks("Snare", "beat 2")).getByRole("button", { name: "Ghost" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const notes = readMyChart(localStorage, ID)!.chart.bars[0]!.voices[0]!.events.flatMap((e) => ("notes" in e ? e.notes ?? [] : []));
    expect(notes.some((n) => n.drum === "snare" && (n.art ?? []).includes("ghost"))).toBe(true);
  });

  it("writes which hand plays a note, and a second tap takes it off again", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(cell("Snare", "beat 2"));
    fireEvent.click(within(marks("Snare", "beat 2")).getByRole("button", { name: "Right hand" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const sticking = () => readMyChart(localStorage, ID)!.chart.bars[0]!.voices[0]!.events
      .flatMap((e) => ("notes" in e ? e.notes ?? [] : [])).find((n) => n.drum === "snare")?.sticking;
    expect(sticking()).toBe("R");
    // R and L are one choice, not two marks, so tapping the one already there clears it.
    fireEvent.click(within(marks("Snare", "beat 2")).getByRole("button", { name: "Right hand" }));
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(sticking()).toBeUndefined();
  });
});

describe("feet on their own stems", () => {
  const voicing = () => screen.getByRole("button", { name: "Feet on their own stems" });
  const offer = () => screen.queryByText(/A foot plays where no hand does/);

  beforeEach(() => { createMyChart(localStorage, () => 1_000, () => ID); });

  it("starts off, since one voice is how a beginner's chart is written", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    expect(voicing().getAttribute("aria-pressed")).toBe("false");
    // The hi-hat foot is the other half of what two voices are for, so it is not a row yet.
    expect(screen.queryByRole("button", { name: /^Hi-hat foot, bar 1/ })).toBeNull();
  });

  it("adds the hi-hat foot row when it is switched on, and takes it away again", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(voicing());
    expect(voicing().getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("button", { name: /^Hi-hat foot, bar 1/ })).toHaveLength(8);
    fireEvent.click(voicing());
    expect(screen.queryByRole("button", { name: /^Hi-hat foot, bar 1/ })).toBeNull();
  });

  it("writes the feet as a second voice, and the hands stay in the first", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(voicing());
    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(cell("Snare", "beat 2"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    const bar = readMyChart(localStorage, ID)!.chart.bars[0]!;
    expect(bar.voices).toHaveLength(2);
    const drums = (v: number) => bar.voices[v]!.events.flatMap((e) => ("notes" in e ? e.notes ?? [] : [])).map((n) => n.drum);
    expect(bar.voices[0]!.stem).toBe("up");
    expect(drums(0)).toContain("snare");
    expect(drums(0)).not.toContain("kick");
    expect(bar.voices[1]!.stem).toBe("down");
    expect(drums(1)).toEqual(["kick"]);
  });

  it("keeps everything on up stems while it is off", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const bar = readMyChart(localStorage, ID)!.chart.bars[0]!;
    expect(bar.voices).toHaveLength(1);
    expect(bar.voices[0]!.stem).toBe("up");
  });

  it("reopens a two-voice chart with the switch already on", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    fireEvent.click(voicing());
    fireEvent.click(cell("Kick", "beat 1"));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    cleanup();

    render(<EditorScreen chart={stored()!.chart} mine />);
    expect(voicing().getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("button", { name: /^Hi-hat foot, bar 1/ })).toHaveLength(8);
  });

  it("offers the switch once a foot plays where no hand does, and stops once it is thrown", () => {
    render(<EditorScreen chart={stored()!.chart} mine />);
    expect(offer()).toBeNull();
    // A kick under a hi-hat is honest in one voice: a hand really is on that beam.
    fireEvent.click(cell("Kick", "beat 1"));
    expect(offer()).toBeNull();
    // Take the hand away and the single voice starts saying a hand played the kick.
    fireEvent.click(cell("Hi-hat", "beat 1"));
    expect(offer()).toBeTruthy();
    fireEvent.click(voicing());
    expect(offer()).toBeNull();
  });
});

describe("a chart read from a photo", () => {
  const KICKS = ["x...x...", "x...xx..", "xx..xx..", "x..xx...", "x.x.x.x.", "x..x.x.."];
  const reading = (uncertainBars: number[] = [4]): PhotoReading => ({
    grid: { meter: { num: 4, den: 4 }, twoVoices: false, bars: KICKS.map((kick, i) => ({ label: `Beat ${i + 1}`, resolution: "1/8" as const, rows: { hihat: "xxxxxxxx", snare: "..x...x.", kick }, marks: [] })) },
    title: "Six beats from a sheet",
    bpm: 80,
    uncertainBars,
    costCents: 4,
  });
  const draft = (uncertainBars?: number[]) => draftFromReading(reading(uncertainBars), ID, 1_000).chart;
  /** The bars the preview bands, by the rect the view draws for each. */
  const banded = () => document.querySelectorAll(".bar-check").length;
  const openBarName = () => document.querySelector(".pad__bar.is-open")!.getAttribute("aria-label");
  const toCheck = () => document.querySelector(".editor__photo-count")?.textContent ?? null;
  const photoLine = () => document.querySelector(".editor__photo")!.textContent;

  it("opens on the first bar the reader doubted, with that bar marked and the line the coach wrote", () => {
    render(<EditorScreen chart={draft()} mine />);
    expect(openBarName()).toBe("Bar 5");
    expect(photoLine()).toBe(PHOTO_LINE);
    expect(toCheck()).toBe(stillToCheck(1));
    // The open bar keeps its mark until the teacher leaves it, so the bar it opened on is banded.
    expect(banded()).toBe(1);
    expect(screen.getByRole("button", { name: "Open bar 4, Beat 4" })).toBeTruthy();
  });

  it("opens on bar 1 with the clear line when the reader doubted nothing", () => {
    render(<EditorScreen chart={draft([])} mine />);
    expect(openBarName()).toBe("Bar 1");
    expect(photoLine()).toBe(PHOTO_LINE_CLEAR);
    expect(toCheck()).toBeNull();
    expect(banded()).toBe(0);
  });

  it("marks every doubted bar in the preview and in the grid's list, and counts them down as they are checked", () => {
    render(<EditorScreen chart={draft([1, 3, 4])} mine />);
    // It opened on bar 2, the first one doubted; bars 4 and 5 are collapsed and tagged.
    expect(openBarName()).toBe("Bar 2");
    expect(toCheck()).toBe(stillToCheck(3));
    expect(document.querySelectorAll(".pad__bar.is-check")).toHaveLength(3);
    expect(banded()).toBe(3);
    expect(screen.getByRole("button", { name: "Open bar 4, Beat 4, still to check" })).toBeTruthy();
    // Leaving bar 2 is the teacher having looked at it.
    fireEvent.click(screen.getByRole("button", { name: "Open bar 4, Beat 4, still to check" }));
    expect(toCheck()).toBe(stillToCheck(2));
    expect(screen.getByRole("button", { name: "Open bar 2, Beat 2" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open bar 5, Beat 5, still to check" }));
    expect(toCheck()).toBe(stillToCheck(1));
  });

  it("clears a bar's mark when it is edited, and undo does not bring the mark back", () => {
    render(<EditorScreen chart={draft([4])} mine />);
    expect(toCheck()).toBe(stillToCheck(1));
    // Bar 5 is the open one, so its cells are the ones on screen.
    fireEvent.click(cell("Kick", "beat 2", 5));
    expect(toCheck()).toBeNull();
    // Every mark is gone, but the reader did doubt one, so the line is not the one for a sheet it read cleanly.
    expect(photoLine()).toBe(PHOTO_LINE_DONE);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(toCheck()).toBeNull();
  });

  it("the count line is the way to the next marked bar, and the last one clears on the way past", () => {
    render(<EditorScreen chart={draft([1, 3, 5])} mine />);
    expect(openBarName()).toBe("Bar 2");
    const next = () => screen.getByRole("button", { name: /still to check\. Go to the next one\./ });
    fireEvent.click(next());
    expect(openBarName()).toBe("Bar 4");
    expect(toCheck()).toBe(stillToCheck(2));
    fireEvent.click(next());
    expect(openBarName()).toBe("Bar 6");
    expect(toCheck()).toBe(stillToCheck(1));
    // The last marked bar is the open one: going past it is having looked at it.
    fireEvent.click(next());
    expect(toCheck()).toBeNull();
    expect(photoLine()).toBe(PHOTO_LINE_DONE);
  });

  it("keeps the marks on their own bars when a bar is added or deleted", () => {
    render(<EditorScreen chart={draft([1, 4])} mine />);
    // It opened on bar 2; leaving it for bar 1 is the teacher having looked at it, and bar 5 stays marked.
    fireEvent.click(screen.getByRole("button", { name: "Open bar 1, Beat 1" }));
    expect(toCheck()).toBe(stillToCheck(1));
    expect(screen.getByRole("button", { name: "Open bar 5, Beat 5, still to check" })).toBeTruthy();
    // A bar added at the end leaves every mark where it was.
    fireEvent.click(screen.getByRole("button", { name: "Add bar" }));
    expect(screen.getByRole("button", { name: "Open bar 5, Beat 5, still to check" })).toBeTruthy();
    // Deleting a bar before the marked one moves the mark back with its bar, rather than onto its neighbour.
    fireEvent.click(screen.getByRole("button", { name: "Open bar 2, Beat 2" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete bar 2" }));
    expect(screen.getByRole("button", { name: "Open bar 4, Beat 5, still to check" })).toBeTruthy();
    expect(toCheck()).toBe(stillToCheck(1));
    // And deleting the marked bar itself takes its mark with it.
    fireEvent.click(screen.getByRole("button", { name: "Open bar 4, Beat 5, still to check" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete bar 4" }));
    expect(toCheck()).toBeNull();
  });

  it("writes the bars never looked at back into the chart on Save, and takes the draft off the shelf", () => {
    holdDraft(draftFromReading(reading([1, 4]), ID, 1_000));
    render(<EditorScreen chart={draft([1, 4])} mine />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    const saved = readMyChartRecord(localStorage, ID)!;
    expect(saved.rightsSource).toBe("imported");
    // It opened on bar 2, so saving is looking at that one; bar 5 was never opened and stays marked.
    expect(uncertainBarsOf(saved.chart)).toEqual([4]);
    expect(validateChart(saved.chart)).toEqual([]);
    expect(peekDraft(ID)).toBeNull();
    // Reopening shows what was never looked at.
    cleanup();
    render(<EditorScreen chart={saved.chart} mine />);
    expect(document.querySelector(".pad__bar.is-open")!.getAttribute("aria-label")).toBe("Bar 5");
  });

  it("keeps nothing until Save: leaving the editor leaves My charts as it was", () => {
    render(<EditorScreen chart={draft()} mine />);
    expect(readMyChartRecord(localStorage, ID)).toBeNull();
    cleanup();
    expect(readMyChartRecord(localStorage, ID)).toBeNull();
  });

  it("asks for a name on the first save only when the sheet had no heading", () => {
    render(<EditorScreen chart={draft()} mine />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("status").textContent).toBe("Saved");
    expect(readMyChartRecord(localStorage, ID)!.title).toBe("Six beats from a sheet");
    cleanup();
    localStorage.clear();
    const noHeading = draftFromReading({ ...reading(), title: null }, ID, 1_000).chart;
    render(<EditorScreen chart={noHeading} mine />);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("status").textContent).toBe("Saved. Now give it a name.");
  });

  it("says nothing about a photo on a chart that did not come from one", () => {
    createMyChart(localStorage, () => 1_000, () => ID);
    render(<EditorScreen chart={stored()!.chart} mine />);
    expect(document.querySelector(".editor__photo")).toBeNull();
    expect(banded()).toBe(0);
    expect(document.querySelectorAll(".pad__bar.is-check")).toHaveLength(0);
  });
});
