// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { CHARTS } from "../charts";
import { MY_CHARTS_CAP, createMyChart, listMyCharts, newChartDocument, readMyChartRecord, saveMyChart, takeCopied } from "../myCharts";
import { MY_CHARTS_FULL } from "./MyCharts";
import { readSent } from "../sent";
import { DEVICE_KEY, addPracticeSeconds, applyRemoteFavourite, applyRemotePracticeDay, isFavourite, localDay, readPracticeDay, readPracticeDays } from "../settings";
import { TIMER_KEY, readTimer } from "../timer";
import { ChartScreen } from "./ChartScreen";
import { PASSES_LINE, TIMER_AWAY_LINE, TIMER_HERE_LINE } from "./PracticeControls";
import { AFTER_FIRST_MONTH_ID, FIRST_MONTH } from "../firstMonth";
import { listPlaces } from "../settings";

/**
 * The chart screen renders without audio: the AudioContext is created on
 * Play, which these tests never press. The favourite toggle is what is under
 * test; the header toolbar and the dock tools each carry one heart.
 */
beforeEach(() => { localStorage.clear(); });
afterEach(cleanup);

describe("ChartScreen app bar", () => {
  it("puts the bar above the title block, scrolling with it, with the way back to the library and the menu", () => {
    render(<ChartScreen chart={CHARTS[0]!} />);
    const bar = document.querySelector<HTMLElement>(".appbar")!;
    expect(bar.className).toBe("appbar appbar--scrolls"); // not sticky: the notation keeps the height
    expect(bar.nextElementSibling!.className).toBe("chart-head");
    expect(within(bar).getByRole("link", { name: "Library" }).getAttribute("href")).toBe("/");
    expect(within(bar).getByRole("button", { name: "Menu" })).toBeTruthy();
    // One dock: Back is behind the handle in the sheet, and the dock is there.
    fireEvent.click(screen.getByRole("button", { name: "Show practice settings" }));
    expect(within(document.querySelector<HTMLElement>(".dock__sheet-tools")!).getByRole("link", { name: "Back to library" })).toBeTruthy();
    expect(document.querySelector(".dock")).toBeTruthy();
  });

  it("offers Print in the sheet's tools, on every chart, and nowhere else", () => {
    render(<ChartScreen chart={CHARTS[0]!} />);
    fireEvent.click(screen.getByRole("button", { name: "Show practice settings" }));
    const tools = document.querySelector<HTMLElement>(".dock__sheet-tools")!;
    expect(within(tools).getByRole("link", { name: "Print this chart" }).getAttribute("href")).toBe(`/chart/${CHARTS[0]!.id}/print`);
    expect(screen.getAllByRole("link", { name: "Print this chart" }).length).toBe(1);
  });
});

describe("the tempo buttons", () => {
  /** The dock's tempo, as its glyph and its typed number read together: "♩ 80". */
  const bpm = () => `${document.querySelector(".tempo__bpm .numfield__prefix")!.textContent} ${document.querySelector<HTMLInputElement>(".tempo__bpm input")!.value}`;
  /** A chart written at 80, the number the steps below are counted from. */
  const eighty = CHARTS.find((c) => c.tempo?.bpm === 80 && c.tags?.difficulty === 1)!;

  it("move by one on a tap and by five at a time while held, and the release adds nothing", () => {
    vi.useFakeTimers();
    try {
      render(<ChartScreen chart={eighty} />);
      expect(bpm()).toBe("\u2669 80");
      const slower = screen.getByRole("button", { name: "Slower by 1 bpm, hold for 5 at a time" });
      fireEvent.click(slower);
      expect(bpm()).toBe("\u2669 79");
      // A hold: nothing for the first 400ms, then five, then five more every 200ms.
      fireEvent.pointerDown(slower);
      act(() => { vi.advanceTimersByTime(399); });
      expect(bpm()).toBe("\u2669 79");
      act(() => { vi.advanceTimersByTime(1); });
      expect(bpm()).toBe("\u2669 74");
      act(() => { vi.advanceTimersByTime(400); });
      expect(bpm()).toBe("\u2669 64");
      fireEvent.pointerUp(slower);
      fireEvent.click(slower); // the browser's click after the release
      expect(bpm()).toBe("\u2669 64");
      act(() => { vi.advanceTimersByTime(1000); });
      expect(bpm()).toBe("\u2669 64");
      // A tap that lifts before the hold begins is one.
      const faster = screen.getByRole("button", { name: "Faster by 1 bpm, hold for 5 at a time" });
      fireEvent.pointerDown(faster);
      act(() => { vi.advanceTimersByTime(100); });
      fireEvent.pointerUp(faster);
      fireEvent.click(faster);
      expect(bpm()).toBe("\u2669 65");
    } finally {
      vi.useRealTimers();
    }
  });

  it("nudge by one from the arrow keys, and by five with Shift", () => {
    render(<ChartScreen chart={eighty} />);
    fireEvent.keyDown(window, { key: "ArrowUp" });
    expect(bpm()).toBe("\u2669 81");
    fireEvent.keyDown(window, { key: "ArrowDown", shiftKey: true });
    expect(bpm()).toBe("\u2669 76");
  });
});

describe("the teacher's paragraph folds", () => {
  const body = () => document.querySelector<HTMLElement>("#chart-notes-body")!;
  const toggle = () => screen.getByRole("button", { name: "How to practice this" });

  it("is open on a beginner chart, the same rule as the counts and the drum names", () => {
    const beginner = CHARTS.find((c) => (c.tags?.difficulty ?? 9) <= 2 && c.notes)!;
    render(<ChartScreen chart={beginner} />);
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(body().hidden).toBe(false);
    expect(body().textContent).toBe(beginner.notes!.trim());
  });

  it("is folded to its heading on a level 3 or harder chart, and opens on a tap", () => {
    const harder = CHARTS.find((c) => (c.tags?.difficulty ?? 0) >= 3 && c.notes)!;
    render(<ChartScreen chart={harder} />);
    expect(toggle().getAttribute("aria-expanded")).toBe("false");
    expect(body().hidden).toBe(true);
    // The heading is still a heading, so the section keeps its name for a screen reader.
    expect(screen.getByRole("heading", { level: 2, name: "How to practice this" })).toBeTruthy();
    fireEvent.click(toggle());
    expect(toggle().getAttribute("aria-expanded")).toBe("true");
    expect(body().hidden).toBe(false);
    fireEvent.click(toggle());
    expect(body().hidden).toBe(true);
  });
});

describe("ChartScreen tempo unit", () => {
  it("has a drums slider beside the click and voice one, kept on this device and full by default", () => {
    render(<ChartScreen chart={CHARTS[0]!} />);
    fireEvent.click(document.querySelector<HTMLElement>(".dock__grab")!);
    const drums = screen.getByRole("slider", { name: "Kit" });
    const guide = screen.getByRole("slider", { name: "Click and voice" });
    expect(drums.getAttribute("aria-valuetext")).toBe("100 percent");
    expect(guide.getAttribute("aria-valuetext")).toBe("100 percent");
    fireEvent.change(drums, { target: { value: "0" } });
    expect(drums.getAttribute("aria-valuetext")).toBe("0 percent");
    expect(guide.getAttribute("aria-valuetext")).toBe("100 percent");
    expect(JSON.parse(localStorage.getItem("barline.device.v1")!).drumLevel).toBe(0);
    expect(JSON.parse(localStorage.getItem("barline.prefs.v2")!)).not.toHaveProperty("drumLevel");
  });

  it("shows a 12/8 chart's tempo as a dotted quarter and the sheet's tempo row in that unit", () => {
    const shuffle = CHARTS.find((c) => c.timeSignature?.num === 12 && c.timeSignature.den === 8)!;
    render(<ChartScreen chart={shuffle} />);
    const bpm = () => `${document.querySelector(".tempo__bpm .numfield__prefix")!.textContent} ${document.querySelector<HTMLInputElement>(".tempo__bpm input")!.value}`;
    expect(bpm()).toBe("\u2669. 64");
    fireEvent.click(screen.getByRole("button", { name: "Show practice settings" }));
    expect((screen.getByRole("textbox", { name: "Tempo in dotted quarter beats per minute" }) as HTMLInputElement).value).toBe("64");
    fireEvent.click(screen.getByRole("button", { name: "Faster by 1 bpm, hold for 5 at a time" }));
    expect(bpm()).toBe("\u2669. 65");
    expect(screen.getByRole("button", { name: "Written \u2669. 64" })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("barline.settings.v2")!)[shuffle.id].bpm).toBe(65);
  });
  it("keeps the plain quarter for a 4/4 chart", () => {
    render(<ChartScreen chart={CHARTS[0]!} />);
    expect(document.querySelector(".tempo__bpm .numfield__prefix")!.textContent).toBe("\u2669");
    expect(document.querySelector<HTMLInputElement>(".tempo__bpm input")!.value).toMatch(/^\d+$/);
    fireEvent.click(screen.getByRole("button", { name: "Show practice settings" }));
    expect(screen.getByRole("textbox", { name: "Tempo in beats per minute" })).toBeTruthy();
  });
  it("sets the tempo in the sheet from a typed number or the steps, in the timer's shape, with no slider to brush", () => {
    render(<ChartScreen chart={CHARTS[0]!} />);
    fireEvent.click(screen.getByRole("button", { name: "Show practice settings" }));
    const sheet = document.querySelector<HTMLElement>("#dock-sheet")!;
    expect(sheet.querySelector("input[type=range][aria-label^='Tempo']")).toBeNull();
    const row = within(sheet).getByRole("group", { name: "Tempo" });
    expect(row.className).toContain("practice-row--target");
    const field = within(row).getByRole("textbox", { name: "Tempo in beats per minute" }) as HTMLInputElement;
    const was = Number(field.value);
    fireEvent.click(within(row).getByRole("button", { name: "Tempo faster by 1 bpm, hold for 5 at a time" }));
    expect(Number(field.value)).toBe(was + 1);
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: "96" } });
    fireEvent.blur(field);
    expect(field.value).toBe("96");
    expect(document.querySelector<HTMLInputElement>(".tempo__bpm input")!.value).toBe("96"); // the dock's own readout follows
    expect(JSON.parse(localStorage.getItem("barline.settings.v2")!)[CHARTS[0]!.id].bpm).toBe(96);
  });
});

describe("ChartScreen favourite", () => {
  const chart = CHARTS[0]!;

  it("toggles the favourite from the header, keeps both hearts in step, and follows a remote change", () => {
    render(<ChartScreen chart={chart} />);
    fireEvent.click(screen.getByRole("button", { name: "Show practice settings" }));
    const toolbar = document.querySelector<HTMLElement>(".dock__sheet-tools")!;
    const hearts = () => screen.getAllByRole("button", { name: /^(Favourite|Remove favourite)$/ });
    expect(hearts()).toHaveLength(2);
    expect(hearts().every((b) => b.getAttribute("aria-pressed") === "false")).toBe(true);
    fireEvent.click(within(toolbar).getByRole("button", { name: "Favourite" }));
    expect(isFavourite(localStorage, chart.id)).toBe(true);
    expect(hearts().every((b) => b.getAttribute("aria-pressed") === "true" && b.getAttribute("aria-label") === "Remove favourite")).toBe(true);
    fireEvent.click(hearts()[1]!);
    expect(isFavourite(localStorage, chart.id)).toBe(false);
    expect(hearts().every((b) => b.getAttribute("aria-pressed") === "false")).toBe(true);
    act(() => { applyRemoteFavourite(localStorage, { chartId: chart.id, favourite: true, updatedAt: Date.now() + 1 }); });
    expect(hearts().every((b) => b.getAttribute("aria-pressed") === "true")).toBe(true);
  });

  it("offers the practice view from the sheet's tools, beside the heart, and from the landscape row", () => {
    render(<ChartScreen chart={chart} />);
    fireEvent.click(screen.getByRole("button", { name: "Show practice settings" }));
    const links = screen.getAllByRole("link", { name: "Practice history" });
    expect(links).toHaveLength(2);
    expect(links.every((a) => a.getAttribute("href") === `/chart/${chart.id}/practice`)).toBe(true);
    const toolbar = document.querySelector<HTMLElement>(".dock__sheet-tools")!;
    const order = Array.from(toolbar.children).map((el) => el.textContent);
    expect(order.indexOf("History")).toBe(order.indexOf("Favourite") + 1);
  });
});

/**
 * Every catalogue chart carries a paragraph of practice advice in `notes` and a
 * one-line description in `subtitle`, and the screen used to read neither. The
 * paragraph goes under the notation, where it costs the first system nothing;
 * the one-liner goes under the title, where a subtitle belongs. A chart written
 * in the editor has neither field, and gets neither block.
 */
/**
 * The way from a catalogue beat to a teacher's own variation (M3-5). A chart
 * the editor can hold offers a copy and opens it; one it cannot shows the
 * editor's refusal line where the button would be, so no useless copy is made.
 */
describe("ChartScreen copying", () => {
  const editable = CHARTS.find((c) => c.title.startsWith("The money beat"))!;
  const outside = CHARTS.find((c) => c.title.startsWith("Sextuplet fill"))!;

  it("offers Edit a copy on a catalogue chart the editor can hold, and never on your own chart", () => {
    render(<ChartScreen chart={editable} />);
    expect(screen.getByRole("button", { name: "Edit a copy" })).toBeTruthy();
    expect(screen.queryByText(/cannot edit yet/)).toBeNull();
    cleanup();
    render(<ChartScreen chart={newChartDocument("n2", "Mine")} mine />);
    expect(screen.queryByRole("button", { name: "Edit a copy" })).toBeNull();
    expect(screen.getByRole("link", { name: "Edit" })).toBeTruthy();
  });

  it("puts Delete in the row with Edit and Send on your own chart, asks first, and Keep leaves the chart alone", () => {
    const ID = "11111111-0000-0000-0000-000000000002";
    createMyChart(localStorage, () => 1000, () => ID);
    render(<ChartScreen chart={readMyChartRecord(localStorage, ID)!.chart} mine />);
    const row = document.querySelector<HTMLElement>(".title-block__own")!;
    expect(within(row).getAllByRole("button").map((b) => b.textContent).concat(within(row).getAllByRole("link").map((a) => a.textContent))).toEqual(["Duplicate", "Send", "Delete", "Edit"]);
    // Edit across the top and the three under it, on a grid rather than a wrapping row: a wrapping row of four put
    // Delete alone on a second line stretched across the page on the owner's phone. Delete keeps its red at the
    // row's size, on the owner's call; red text alone read too quiet.
    expect(row.classList.contains("title-block__own--mine")).toBe(true);
    expect(within(row).getByRole("link", { name: "Edit" }).classList.contains("title-block__edit")).toBe(true);
    const del = within(row).getByRole("button", { name: "Delete" });
    expect(del.classList.contains("btn--danger")).toBe(true);
    fireEvent.click(del);
    const confirm = document.querySelector<HTMLElement>(".chart-actions__confirm")!;
    expect(within(confirm).getByRole("button", { name: "Delete" }).classList.contains("btn--danger")).toBe(true);
    expect(confirm.querySelector(".title-block__own--mine")).toBeNull();
    // The question takes the row's place: nothing covers the screen, and a mis-tap costs one tap.
    expect(screen.getByText(/^Delete New chart, \d{1,2} [A-Z][a-z]{2}\?/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Edit" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(screen.getByRole("link", { name: "Edit" })).toBeTruthy();
    expect(readMyChartRecord(localStorage, ID)!.deletedAt).toBeNull();
    // A catalogue chart has no Delete.
    cleanup();
    render(<ChartScreen chart={editable} />);
    expect(screen.queryByRole("button", { name: "Delete" })).toBeNull();
  });

  it("deletes the soft way and goes to My charts", () => {
    const ID = "11111111-0000-0000-0000-000000000003";
    createMyChart(localStorage, () => 1000, () => ID);
    render(<ChartScreen chart={readMyChartRecord(localStorage, ID)!.chart} mine />);
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(within(document.querySelector<HTMLElement>(".chart-actions__confirm")!).getByRole("button", { name: "Delete" }));
    // The row is kept with deletedAt set, so the deletion reaches the account like any other write.
    expect(readMyChartRecord(localStorage, ID)!.deletedAt).not.toBeNull();
    expect(listMyCharts(localStorage)).toEqual([]);
    expect(location.pathname).toBe("/my-charts");
  });

  it("duplicates your own chart with everything on it, opens the editor asking for a name, and never offers it on a catalogue chart", () => {
    const ID = "11111111-0000-0000-0000-000000000004";
    createMyChart(localStorage, () => 1000, () => ID);
    const own = { ...readMyChartRecord(localStorage, ID)!.chart, notes: "Hi-hat first.", tags: { kind: "groove" as const } };
    saveMyChart(localStorage, { id: ID, title: own.title, chart: own, rightsSource: "original" }, () => 2000);
    render(<ChartScreen chart={own} mine />);
    // Second in the row, after Edit, on the coach's ruling.
    const row = document.querySelector<HTMLElement>(".title-block__own")!;
    expect(Array.from(row.children).map((b) => b.textContent)).toEqual(["Edit", "Duplicate", "Send", "Delete"]);
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    const mine = listMyCharts(localStorage);
    expect(mine).toHaveLength(2);
    // Newest first, so the copy is at the top, and it is a chart like any other with a new id.
    const copy = mine[0]!;
    expect(copy.id).not.toBe(ID);
    expect(copy.title).toBe(own.title);
    expect(copy.chart.bars).toEqual(own.bars);
    expect(copy.chart.notes).toBe("Hi-hat first.");
    expect(copy.chart.tags?.kind).toBe("groove");
    expect(location.pathname).toBe(`/chart/${copy.id}/edit`);
    expect(takeCopied(copy.id)).toBe(true);
    cleanup();
    render(<ChartScreen chart={editable} />);
    expect(screen.queryByRole("button", { name: "Duplicate" })).toBeNull();
  });

  it("makes no duplicate when the account is full, and says so in the row", () => {
    const ID = "11111111-0000-0000-0000-000000000005";
    for (let i = 0; i < MY_CHARTS_CAP; i++) createMyChart(localStorage, () => 1000 + i, () => (i === 0 ? ID : `22222222-0000-0000-0000-00000000${String(i).padStart(4, "0")}`));
    render(<ChartScreen chart={readMyChartRecord(localStorage, ID)!.chart} mine />);
    fireEvent.click(screen.getByRole("button", { name: "Duplicate" }));
    expect(listMyCharts(localStorage)).toHaveLength(MY_CHARTS_CAP);
    expect(screen.getByRole("status").textContent).toBe(MY_CHARTS_FULL);
  });

  it("asks what a chart of your own is and what music, under the row and above the Sent line, and not while Delete is being confirmed", () => {
    const ID = "11111111-0000-0000-0000-000000000007";
    createMyChart(localStorage, () => 1000, () => ID);
    render(<ChartScreen chart={readMyChartRecord(localStorage, ID)!.chart} mine />);
    const actions = document.querySelector<HTMLElement>(".chart-actions")!;
    const kinds = within(actions).getByRole("group", { name: "What is this?" });
    // Under the row of buttons, so a teacher reads the chart, then the buttons, then the questions.
    expect(within(actions).getByRole("button", { name: "Duplicate" }).compareDocumentPosition(kinds) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(kinds).getByRole("button", { name: "Groove" }));
    expect(readMyChartRecord(localStorage, ID)!.chart.tags?.kind).toBe("groove");
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(within(actions).queryByRole("group", { name: "What is this?" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(within(actions).getByRole("group", { name: "What is this?" })).toBeTruthy();
  });

  it("remembers when you sent a chart of your own, on this device, only once the link really left", async () => {
    const ID = "11111111-0000-0000-0000-000000000006";
    createMyChart(localStorage, () => 1000, () => ID);
    const nav = navigator as Navigator & { share?: unknown; clipboard: unknown };
    const had = { share: Object.getOwnPropertyDescriptor(nav, "share"), clipboard: Object.getOwnPropertyDescriptor(nav, "clipboard") };
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(nav, "clipboard", { value: { writeText }, configurable: true });
    const abort = () => new DOMException("closed", "AbortError");
    try {
      // The share sheet closed without an app picked: nothing left the phone, so nothing happens, not the clipboard,
      // not the link on screen, and no date. (The owner closed the sheet and found the whole link printed and "Sent today".)
      // The sheet stays open a while; a second tap meanwhile is one send, not two.
      let close: (e: unknown) => void = () => undefined;
      const closed = vi.fn(() => new Promise<void>((_, reject) => { close = reject; }));
      Object.defineProperty(nav, "share", { value: closed, configurable: true });
      render(<ChartScreen chart={readMyChartRecord(localStorage, ID)!.chart} mine />);
      expect(document.querySelector(".title-block__sent-at")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      await vi.waitFor(() => expect(closed).toHaveBeenCalledTimes(1));
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      await new Promise((r) => setTimeout(r, 20));
      expect(closed).toHaveBeenCalledTimes(1);
      close(abort());
      await new Promise((r) => setTimeout(r, 20));
      expect(writeText).not.toHaveBeenCalled();
      expect(document.querySelector(".title-block__sent")).toBeNull();
      expect(readSent(localStorage)).toEqual({});
      // The phone refused the sheet for another reason: the clipboard copies the link, and that is real.
      Object.defineProperty(nav, "share", { value: vi.fn().mockRejectedValue(new TypeError("no share")), configurable: true });
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      await screen.findByText("Link copied. Paste it to your student.");
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(readSent(localStorage)[ID]).toBeTypeOf("number");
      expect(document.querySelector(".title-block__sent-at")!.textContent).toMatch(/^Sent today, \d{1,2}:\d{2} [ap]m$/);
      // The sheet resolving is a real result too, with no clipboard involved.
      const before = readSent(localStorage)[ID]!;
      Object.defineProperty(nav, "share", { value: vi.fn().mockResolvedValue(undefined), configurable: true });
      await new Promise((r) => setTimeout(r, 2));
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      await vi.waitFor(() => expect(readSent(localStorage)[ID]).toBeGreaterThan(before));
      expect(writeText).toHaveBeenCalledTimes(1);
      // No sheet and no clipboard: the link goes on the screen as the last way to hand it over, and that is not a send.
      const after = readSent(localStorage)[ID]!;
      Object.defineProperty(nav, "share", { value: vi.fn().mockRejectedValue(new TypeError("no share")), configurable: true });
      writeText.mockRejectedValueOnce(new Error("no clipboard"));
      await new Promise((r) => setTimeout(r, 2));
      fireEvent.click(screen.getByRole("button", { name: "Send" }));
      await vi.waitFor(() => expect(document.querySelector(".title-block__sent")!.textContent).toMatch(/#\/s\//));
      expect(readSent(localStorage)[ID]).toBe(after);
    } finally {
      // Put the navigator back the way jsdom had it, so no later test meets a share sheet or a clipboard that was not there.
      for (const k of ["share", "clipboard"] as const) {
        if (had[k]) Object.defineProperty(nav, k, had[k]); else delete (nav as unknown as Record<string, unknown>)[k];
      }
    }
  });

  it("copies the chart into My charts under its own title and opens the editor on it", () => {
    render(<ChartScreen chart={editable} />);
    fireEvent.click(screen.getByRole("button", { name: "Edit a copy" }));
    const mine = listMyCharts(localStorage);
    expect(mine).toHaveLength(1);
    const copy = mine[0]!;
    expect(copy.title).toBe(editable.title);
    expect(copy.id).not.toBe(editable.id);
    expect(copy.chart.bars).toEqual(editable.bars);
    expect(copy.chart.notes).toBeUndefined();
    expect(copy.chart.tags).toBeUndefined();
    expect(copy.rightsSource).toBe("original");
    expect(location.pathname).toBe(`/chart/${copy.id}/edit`);
    expect(takeCopied(copy.id)).toBe(true);
  });

  it("shows the editor's refusal line instead of the button for a chart outside the editor", () => {
    render(<ChartScreen chart={outside} />);
    expect(screen.queryByRole("button", { name: "Edit a copy" })).toBeNull();
    expect(screen.getByText("Edit a copy is not available: it has a tuplet the grid cannot hold.")).toBeTruthy();
    expect(listMyCharts(localStorage)).toHaveLength(0);
  });
});

describe("ChartScreen teaching", () => {
  const withNotes = CHARTS.find((c) => c.notes && c.subtitle)!;

  it("shows the chart's practice notes under the notation, under a plain heading", () => {
    render(<ChartScreen chart={withNotes} />);
    const notes = document.querySelector<HTMLElement>(".chart-notes")!;
    expect(within(notes).getByRole("heading", { name: "How to practice this", level: 2 })).toBeTruthy();
    expect(notes.querySelector(".chart-notes__body")!.textContent).toBe(withNotes.notes!.trim());
    // The whole paragraph, not a first sentence: the advice is the part after the rating reason.
    expect(notes.textContent!.length).toBeGreaterThan(100);
  });

  it("says where one of the drummer's own charts lives in place of an author, signed out", () => {
    render(<ChartScreen chart={newChartDocument("n0", "Lesson beat")} mine />);
    expect(document.querySelector(".title-block__meta")!.textContent).toContain("On this device only");
    expect(document.querySelector(".title-block__meta")!.textContent).not.toContain("Your chart");
  });

  it("shows a teacher's line on one of the drummer's own charts under the same heading", () => {
    render(<ChartScreen chart={{ ...newChartDocument("n1", "Lesson beat"), notes: "Five minutes a day at 70." }} mine />);
    const notes = document.querySelector<HTMLElement>(".chart-notes")!;
    expect(within(notes).getByRole("heading", { name: "How to practice this", level: 2 })).toBeTruthy();
    expect(notes.querySelector(".chart-notes__body")!.textContent).toBe("Five minutes a day at 70.");
  });

  it("keeps the notes after the chart and before the dock, so nothing is pushed off the top of a phone", () => {
    render(<ChartScreen chart={withNotes} />);
    const screenEl = document.querySelector<HTMLElement>(".chart-screen")!;
    const order = Array.from(screenEl.children).map((el) => el.className.split(" ")[0]);
    expect(order.indexOf("chart-notes")).toBe(order.indexOf("chart-surface") + 2);
    expect(order.indexOf("chart-notes")).toBeLessThan(order.indexOf("dock"));
    // Nothing sits between the title and the staff except the subtitle line: the teacher's buttons
    // moved under the notation, beside the paragraph the teacher reads anyway.
    const head = Array.from(document.querySelector(".title-block")!.children).map((el) => el.className.split(" ")[0]);
    // At rest the head is the title, the subtitle and the meta line, with one short line above the title on the twelve
    // charts of Your first month. The loop status and a lost pass speak to screen readers from hidden lines here and
    // show on the dock's handle; the timer's line is in the head for landscape only.
    const shown = head.filter((c) => c !== "title-block__month" && c !== "visually-hidden" && c !== "title-block__hint" && c !== "title-block__timer");
    expect(shown).toEqual(["title-block__title", "title-block__subtitle", "title-block__meta"]);
    expect(order.indexOf("chart-actions")).toBe(order.indexOf("chart-surface") + 1);
  });

  it("shows the subtitle as the title's second line, not inside the notes", () => {
    render(<ChartScreen chart={withNotes} />);
    const subtitle = document.querySelector<HTMLElement>(".title-block__subtitle")!;
    expect(subtitle.textContent).toBe(withNotes.subtitle!.trim());
    expect(document.querySelector(".chart-notes")!.textContent).not.toContain(withNotes.subtitle);
  });

  it("says nothing at all for a chart with no notes and no subtitle, which is every chart a drummer writes", () => {
    render(<ChartScreen chart={newChartDocument("01J9YNEWCHART000000000TEST")} mine />);
    expect(document.querySelector(".chart-notes")).toBeNull();
    expect(document.querySelector(".title-block__subtitle")).toBeNull();
    expect(screen.queryByRole("heading", { name: "How to practice this" })).toBeNull();
    // The screen is otherwise whole: the notation and the dock are there.
    expect(document.querySelector(".chart-surface")).toBeTruthy();
    expect(document.querySelector(".dock")).toBeTruthy();
  });

  it("treats a blank field as no field, so a chart cannot show an empty heading", () => {
    render(<ChartScreen chart={{ ...withNotes, notes: "   ", subtitle: "  " }} />);
    expect(screen.queryByRole("heading", { name: "How to practice this" })).toBeNull();
    expect(document.querySelector(".chart-notes__body")).toBeNull();
    expect(document.querySelector(".title-block__subtitle")).toBeNull();
  });
});

describe("closing the practice sheet", () => {
  const grab = () => screen.getByRole("button", { name: /practice settings/ });
  const sheet = () => document.querySelector<HTMLElement>("#dock-sheet")!;
  const open = () => { fireEvent.click(screen.getByRole("button", { name: "Show practice settings" })); expect(grab().getAttribute("aria-expanded")).toBe("true"); };
  const touch = (y: number) => ({ touches: [{ clientX: 100, clientY: y }] });

  it("closes on a tap anywhere outside it, and does nothing else with that tap", () => {
    render(<ChartScreen chart={CHARTS[0]!} />);
    expect(screen.queryByTestId("dock-scrim")).toBeNull();
    open();
    // The scrim sits under the dock and over the chart, so the tap never reaches a bar.
    fireEvent.click(screen.getByTestId("dock-scrim"));
    expect(grab().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByTestId("dock-scrim")).toBeNull();
  });

  it("closes on a pull down from the top of the sheet, and claims that pull from the browser", () => {
    render(<ChartScreen chart={CHARTS[0]!} />);
    open();
    const el = sheet();
    fireEvent.touchStart(el, touch(300));
    const move = new TouchEvent("touchmove", { cancelable: true, bubbles: true });
    Object.defineProperty(move, "touches", { value: [{ clientX: 100, clientY: 360 }] });
    el.dispatchEvent(move);
    expect(move.defaultPrevented).toBe(true); // not pull-to-refresh
    fireEvent.touchEnd(el);
    expect(grab().getAttribute("aria-expanded")).toBe("false");
  });

  it("stays open under a short wobble, a scroll through the settings, or a pull that starts on the slider", () => {
    render(<ChartScreen chart={CHARTS[0]!} />);
    open();
    const el = sheet();
    fireEvent.touchStart(el, touch(300));
    fireEvent.touchMove(el, touch(320));
    fireEvent.touchEnd(el);
    expect(grab().getAttribute("aria-expanded")).toBe("true");

    // Scrolled into the settings: a pull scrolls back up, it does not close.
    el.scrollTop = 40;
    fireEvent.touchStart(el, touch(300));
    fireEvent.touchMove(el, touch(400));
    fireEvent.touchEnd(el);
    expect(grab().getAttribute("aria-expanded")).toBe("true");
    el.scrollTop = 0;

    const slider = within(el).getByRole("slider", { name: "Kit" });
    fireEvent.touchStart(slider, touch(300));
    fireEvent.touchMove(slider, touch(400));
    fireEvent.touchEnd(slider);
    expect(grab().getAttribute("aria-expanded")).toBe("true");
    // A pull that starts on the tempo field is the field's too.
    const field = within(el).getByRole("textbox", { name: /beats per minute/ });
    fireEvent.touchStart(field, touch(300));
    fireEvent.touchMove(field, touch(400));
    fireEvent.touchEnd(field);
    expect(grab().getAttribute("aria-expanded")).toBe("true");
  });

  it("tells a drummer to close it before tapping a bar for a loop", () => {
    render(<ChartScreen chart={CHARTS[0]!} />);
    open();
    expect(within(sheet()).getByText(/^Tap a bar to start a loop/)).toBeTruthy();
  });
});

describe("Your first month on the chart screen", () => {
  const byId = (id: string) => CHARTS.find((c) => c.id === id)!;

  it("says where the chart sits above the title, and what comes next under the notes, on a chart in the month", () => {
    render(<ChartScreen chart={byId(FIRST_MONTH[3]!)} />);
    const month = document.querySelector<HTMLAnchorElement>("a.title-block__month")!;
    expect(month.textContent).toBe("Your first month, 4 of 12");
    // The line is the door to the list page (M3-135), and opening the chart is where you are in the month.
    expect(month.getAttribute("href")).toBe("/list/first-month");
    expect(listPlaces(localStorage)["first-month"]!.chartId).toBe(FIRST_MONTH[3]);
    // The next step is the last part of the teacher's card: a label, the sentence, a plain button.
    const notes = document.querySelector<HTMLElement>(".chart-notes")!;
    const next = notes.querySelector<HTMLElement>(".chart-notes__next")!;
    expect(next.querySelector(".chart-notes__next-label")!.textContent).toBe("Next in your first month");
    expect(next.querySelector(".chart-notes__next-body")!.textContent).toBe("When you can play this four times through at 84 without stopping, go on to Eighth-note beat, kick on 1 and the and of 2.");
    const button = within(next).getByRole("link", { name: "Next chart" });
    expect(button.getAttribute("href")).toBe(`/chart/${FIRST_MONTH[4]}`);
    expect(button.className).toBe("btn");
    // It stays when the paragraph folds.
    fireEvent.click(screen.getByRole("button", { name: "How to practice this" }));
    expect(document.querySelector<HTMLElement>("#chart-notes-body")!.hidden).toBe(true);
    expect(document.querySelector(".chart-notes__next")).toBeTruthy();
  });

  it("opens the ride beat from the last chart of the month", () => {
    render(<ChartScreen chart={byId(FIRST_MONTH[11]!)} />);
    expect(document.querySelector(".chart-notes__next-label")!.textContent).toBe("After your first month");
    expect(screen.getByRole("link", { name: "Open the ride beat" }).getAttribute("href")).toBe(`/chart/${AFTER_FIRST_MONTH_ID}`);
  });

  it("shows neither on a chart outside the month", () => {
    render(<ChartScreen chart={byId(AFTER_FIRST_MONTH_ID)} />);
    expect(document.querySelector(".title-block__month")).toBeNull();
    expect(document.querySelector(".chart-notes__next")).toBeNull();
    // A chart outside the month moves no place in it.
    expect(listPlaces(localStorage)).toEqual({});
  });
});

describe("I practiced today", () => {
  const chart = CHARTS[0]!;
  const today = () => localDay(Date.now());
  const sheetButton = (name: string) => within(document.querySelector<HTMLElement>("#dock-sheet")!).getByRole("button", { name });
  const sheetQuery = (name: string) => within(document.querySelector<HTMLElement>("#dock-sheet")!).queryByRole("button", { name });

  const openSheet = () => fireEvent.click(document.querySelector<HTMLElement>(".dock__grab")!);

  it("marks today in one tap, writing no pass and no tempo, then offers Undo all day and takes the mark off again", () => {
    localStorage.setItem(DEVICE_KEY, JSON.stringify({ id: "device-me" }));
    render(<ChartScreen chart={chart} />);
    openSheet();
    fireEvent.click(sheetButton("I practiced today"));
    expect(readPracticeDay(localStorage, chart.id, today(), "device-me")).toMatchObject({ passes: 0, seconds: 0, bpmLow: null, bpmHigh: null, bpmLast: null, logged: true });
    expect(sheetQuery("I practiced today")).toBeNull();
    expect(within(document.querySelector<HTMLElement>("#dock-sheet")!).getByText("Logged for today")).toBeTruthy();
    // The landscape icon says the same and is pressed; a second tap opens the sheet rather than un-logging.
    const tools = () => within(document.querySelector<HTMLElement>(".dock__tools")!);
    expect(tools().getByRole("button", { name: "Logged for today" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(tools().getByRole("button", { name: "Logged for today" }));
    expect(readPracticeDay(localStorage, chart.id, today(), "device-me")!.logged).toBe(true);
    expect(document.querySelector(".dock__sheet")!.className).toContain("is-open");
    fireEvent.click(sheetButton("Undo"));
    expect(readPracticeDay(localStorage, chart.id, today(), "device-me")!.logged).toBe(false);
    expect(readPracticeDays(localStorage, chart.id)).toEqual([]);
    expect(sheetButton("I practiced today")).toBeTruthy();
    expect(tools().getByRole("button", { name: "I practiced today" }).getAttribute("aria-pressed")).toBe("false");
  });

  it("shows a day marked on another device as logged, with no Undo to offer, and follows it while open", () => {
    localStorage.setItem(DEVICE_KEY, JSON.stringify({ id: "device-me" }));
    render(<ChartScreen chart={chart} />);
    openSheet();
    act(() => { applyRemotePracticeDay(localStorage, { chartId: chart.id, day: today(), deviceId: "device-other", passes: 0, seconds: 0, bpmLow: null, bpmHigh: null, bpmLast: null, logged: true, lastAt: 1, updatedAt: 1 }); });
    expect(sheetQuery("I practiced today")).toBeNull();
    expect(sheetQuery("Undo")).toBeNull();
    expect(within(document.querySelector<HTMLElement>(".dock__tools")!).getByRole("button", { name: "Logged for today" })).toBeTruthy();
  });
});

describe("the practice timer on the chart screen", () => {
  const chart = CHARTS[0]!;
  const other = CHARTS[1]!;
  const sheet = () => within(document.querySelector<HTMLElement>("#dock-sheet")!);
  const openSheet = () => fireEvent.click(document.querySelector<HTMLElement>(".dock__grab")!);
  const strip = () => document.querySelector(".dock__status");

  it("takes a typed or stepped target, ten by default, then starts, counts on the handle, pauses, and resets on this chart", () => {
    // Midday, so the six and a half minutes this test runs stay on one calendar day: practice is
    // remembered by local day, and a run that starts just before midnight is rightly two rows.
    vi.useFakeTimers({ now: new Date(2026, 8, 10, 12, 0, 0) });
    try {
      localStorage.setItem(DEVICE_KEY, JSON.stringify({ id: "device-me" }));
      render(<ChartScreen chart={chart} />);
      openSheet();
      const minutes = sheet().getByRole("group", { name: "Timer minutes" });
      const field = within(minutes).getByRole("textbox", { name: "Timer, type the minutes" }) as HTMLInputElement;
      expect(field.value).toBe("10");
      expect(field.getAttribute("inputmode")).toBe("numeric");
      // Typed: the phone's number pad. Stepped: minus and plus, held for five at a time.
      fireEvent.focus(field);
      fireEvent.change(field, { target: { value: "7" } });
      fireEvent.blur(field);
      expect(readTimer(localStorage).target).toBe(7);
      fireEvent.click(within(minutes).getByRole("button", { name: "Shorter by 1 minute, hold for 5 at a time" }));
      fireEvent.click(within(minutes).getByRole("button", { name: "Shorter by 1 minute, hold for 5 at a time" }));
      expect(readTimer(localStorage).target).toBe(5);
      expect(strip()).toBeNull();
      // Start is plain, never amber: Play is the one filled button on the chart screen.
      const start = sheet().getByRole("button", { name: "Start timer" });
      expect(start.className).not.toContain("btn--primary");
      // Nothing to explain until a timer runs (M3-114).
      expect(sheet().queryByText(TIMER_HERE_LINE)).toBeNull();
      fireEvent.click(start);
      expect(readTimer(localStorage).running).toMatchObject({ chartId: chart.id, chartTitle: chart.title });
      // In the sheet and nowhere else: not the landscape head, not the dock's strip.
      expect(screen.getAllByText(TIMER_HERE_LINE)).toHaveLength(1);
      expect(sheet().getByText(TIMER_HERE_LINE)).toBeTruthy();
      // The target row becomes the clock, Start becomes Pause with a reset beside it, and the handle carries the line.
      act(() => { vi.advanceTimersByTime(1000); });
      expect(sheet().queryByRole("group", { name: "Timer minutes" })).toBeNull();
      expect(document.querySelector(".practice-row__clock")!.textContent).toBe("4:59");
      expect(document.querySelector(".practice-row__clock-label")!.textContent).toBe("5 min");
      expect(strip()!.textContent).toBe("Timer: 4:59 left");
      expect(document.querySelector(".title-block__timer")!.textContent).toBe("Timer: 4:59 left"); // the landscape copy
      // Two minutes on: the minutes are on today's row already, with no pass and no tempo.
      act(() => { vi.advanceTimersByTime(2 * 60_000); });
      expect(strip()!.textContent).toBe("Timer: 2:59 left");
      expect(readPracticeDays(localStorage, chart.id)).toMatchObject([{ passes: 0, seconds: 120, bpmLow: null }]);
      // Pause: the clock stops, the label says so, Start comes back.
      fireEvent.click(sheet().getByRole("button", { name: "Pause" }));
      act(() => { vi.advanceTimersByTime(60_000); });
      expect(strip()!.textContent).toBe("Timer: 2:59 left, paused");
      expect(document.querySelector(".practice-row__clock-label")!.textContent).toBe("5 min, paused");
      expect(sheet().getByText(TIMER_HERE_LINE)).toBeTruthy(); // paused is still this chart's timer
      fireEvent.click(sheet().getByRole("button", { name: "Start" }));
      // The target: the line says so and the timer keeps counting.
      act(() => { vi.advanceTimersByTime(3 * 60_000 + 30_000); });
      expect(strip()!.textContent).toBe("Timer: 5 min done, +0:31"); // the first second, two minutes, a minute paused, then three and a half
      expect(document.querySelector(".practice-row__clock")!.textContent).toBe("+0:31");
      expect(document.querySelector(".practice-row__clock-label")!.textContent).toBe("5 min done");
      // Stop, in a word, beside Pause: it ends the session and keeps the minutes, which is not a reset (M3-129).
      expect(sheet().getByRole("button", { name: "Stop the timer" }).textContent).toBe("Stop");
      fireEvent.click(sheet().getByRole("button", { name: "Stop the timer" }));
      expect(readTimer(localStorage).running).toBeNull();
      expect(readPracticeDays(localStorage, chart.id)[0]!.seconds).toBe(331); // the first second, two minutes, then three and a half
      expect(strip()).toBeNull();
      expect(sheet().getByRole("button", { name: "Start timer" })).toBeTruthy();
      expect(sheet().getByRole("group", { name: "Timer minutes" })).toBeTruthy();
      expect(sheet().queryByText(TIMER_HERE_LINE)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers one target with a unit: Passes swaps the pill for passes and takes the clock's buttons away, and each unit keeps its number", () => {
    localStorage.setItem(DEVICE_KEY, JSON.stringify({ id: "device-me" }));
    render(<ChartScreen chart={chart} />);
    openSheet();
    const unit = sheet().getByRole("group", { name: "What the target counts" });
    const minutesBtn = within(unit).getByRole("button", { name: "Minutes" });
    const passesBtn = within(unit).getByRole("button", { name: "Passes" });
    // Minutes is what someone who has never touched it gets, and the switch sits directly above the pill.
    expect(minutesBtn.getAttribute("aria-pressed")).toBe("true");
    expect(unit.nextElementSibling!.getAttribute("aria-label")).toBe("Timer minutes");
    fireEvent.click(passesBtn);
    expect(passesBtn.getAttribute("aria-pressed")).toBe("true");
    expect(readTimer(localStorage).unit).toBe("passes");
    const passes = sheet().getByRole("group", { name: "Target passes" });
    const field = within(passes).getByRole("textbox", { name: "Target, type the passes" }) as HTMLInputElement;
    expect(field.value).toBe("10");
    expect(within(passes).getByText("passes")).toBeTruthy();
    // Play owns the count, so Start, Pause and Stop are not there, and one line says so.
    expect(sheet().queryByRole("button", { name: "Start timer" })).toBeNull();
    expect(sheet().queryByRole("button", { name: "Stop the timer" })).toBeNull();
    expect(sheet().getByText(PASSES_LINE)).toBeTruthy();
    // Stepped by one, and typed; held to 1 to 100.
    fireEvent.click(within(passes).getByRole("button", { name: "More by 1 pass, hold for 5 at a time" }));
    expect(readTimer(localStorage).passTarget).toBe(11);
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: "250" } });
    fireEvent.blur(field);
    expect(readTimer(localStorage).passTarget).toBe(100);
    expect(within(passes).getByRole("button", { name: "More by 1 pass, hold for 5 at a time" }).hasAttribute("disabled")).toBe(true);
    // Back to Minutes: the minutes are as they were, Start is back, and the passes wait.
    fireEvent.click(minutesBtn);
    expect((within(sheet().getByRole("group", { name: "Timer minutes" })).getByRole("textbox", { name: "Timer, type the minutes" }) as HTMLInputElement).value).toBe("10");
    expect(sheet().getByRole("button", { name: "Start timer" })).toBeTruthy();
    expect(readTimer(localStorage)).toMatchObject({ target: 10, unit: "minutes", passTarget: 100 });
  });

  it("does not offer the unit switch while a timer runs, and brings it back with the pill on reset", () => {
    vi.useFakeTimers();
    try {
      localStorage.setItem(DEVICE_KEY, JSON.stringify({ id: "device-me" }));
      render(<ChartScreen chart={chart} />);
      openSheet();
      fireEvent.click(sheet().getByRole("button", { name: "Start timer" }));
      act(() => { vi.advanceTimersByTime(1000); });
      expect(sheet().queryByRole("group", { name: "What the target counts" })).toBeNull();
      expect(document.querySelector(".practice-row__clock")).toBeTruthy();
      fireEvent.click(sheet().getByRole("button", { name: "Stop the timer" }));
      expect(sheet().getByRole("group", { name: "What the target counts" })).toBeTruthy();
      expect(sheet().getByRole("group", { name: "Timer minutes" })).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("names the other chart's timer here, and Start here moves it, writing the first chart's minutes", () => {
    vi.useFakeTimers();
    try {
      localStorage.setItem(DEVICE_KEY, JSON.stringify({ id: "device-me" }));
      localStorage.setItem(TIMER_KEY, JSON.stringify({ target: 10, running: { chartId: other.id, chartTitle: other.title, banked: 0, segmentStart: Date.now() - 90_000, written: 60, writes: [], chimed: false } }));
      render(<ChartScreen chart={chart} />);
      openSheet();
      expect(strip()!.textContent).toBe(`Timer: ${other.title}, 8:30 left`);
      expect(document.querySelector(".practice-row__chart")!.textContent).toBe(other.title);
      expect(document.querySelector(".practice-row__clock")!.textContent).toBe("8:30");
      // The sheet says whose minutes these are and what the two buttons do, under the clock (M3-114).
      expect(sheet().getByText(TIMER_AWAY_LINE)).toBeTruthy();
      expect(sheet().queryByText(TIMER_HERE_LINE)).toBeNull();
      fireEvent.click(sheet().getByRole("button", { name: "Start here" }));
      expect(readPracticeDays(localStorage, other.id)[0]!.seconds).toBe(30); // the 60 already written, plus the 30 left over
      expect(readTimer(localStorage).running).toMatchObject({ chartId: chart.id, written: 0 });
      expect(sheet().getByText(TIMER_HERE_LINE)).toBeTruthy();
      expect(sheet().queryByText(TIMER_AWAY_LINE)).toBeNull();
      act(() => { vi.advanceTimersByTime(1000); });
      expect(strip()!.textContent).toBe("Timer: 9:59 left");
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives a forgotten timer's minutes back, or keeps them", () => {
    localStorage.setItem(DEVICE_KEY, JSON.stringify({ id: "device-me" }));
    const at = Date.now() - 60_000;
    addPracticeSeconds(localStorage, chart.id, 600, at);
    localStorage.setItem(TIMER_KEY, JSON.stringify({ target: 5, running: null, forgotten: { chartId: chart.id, chartTitle: chart.title, minutes: 10, writes: [{ at, seconds: 600 }] } }));
    render(<ChartScreen chart={chart} />);
    openSheet();
    expect(sheet().getByText("The timer was left running and stopped itself at 10 minutes, twice its target. Those minutes went on the day.")).toBeTruthy();
    fireEvent.click(sheet().getByRole("button", { name: "Take them off" }));
    expect(readPracticeDays(localStorage, chart.id)).toEqual([]);
    expect(sheet().queryByRole("button", { name: "Keep them" })).toBeNull();
  });
});

describe("each drum's level", () => {
  it("lists the chart's drums low to high in the timer's shape, steps Off, Quiet, Full and the boosts, and keeps it on this device for this chart", () => {
    const chart = CHARTS[0]!;
    render(<ChartScreen chart={chart} />);
    fireEvent.click(document.querySelector<HTMLElement>(".dock__grab")!);
    const sheet = document.querySelector<HTMLElement>("#dock-sheet")!;
    expect(within(sheet).getByText("Kit")).toBeTruthy(); // the whole-kit slider, renamed so the rows below read as its parts
    const rows = Array.from(sheet.querySelectorAll<HTMLElement>("[role=group][aria-label$=' level']"));
    expect(rows.map((r) => r.querySelector(".nudge-row__label")!.textContent)).toEqual(["Kick", "Snare", "Hi-hat"]);
    for (const r of rows) expect(r.querySelector(".nudge-row__value")!.textContent).toBe("Full");
    const kick = within(sheet).getByRole("group", { name: "Kick level" });
    const value = () => kick.querySelector(".nudge-row__value")!.textContent;
    const softer = () => fireEvent.click(within(kick).getByRole("button", { name: "Kick softer" }));
    const louder = () => fireEvent.click(within(kick).getByRole("button", { name: "Kick louder" }));
    softer();
    expect(value()).toBe("Quiet");
    expect(JSON.parse(localStorage.getItem("barline.device.v1")!).drumLevels).toEqual({ [chart.id]: { kick: 35 } });
    expect(within(sheet).getByText("Kick Quiet")).toBeTruthy(); // named in the section head so it is not forgotten
    softer();
    expect(value()).toBe("Off");
    expect((within(kick).getByRole("button", { name: "Kick softer" }) as HTMLButtonElement).disabled).toBe(true);
    expect(JSON.parse(localStorage.getItem("barline.settings.v2")!)[chart.id]).not.toHaveProperty("drumLevels");
    // Up through Full into the boosts, which stop at twice.
    louder(); louder();
    expect(value()).toBe("Full");
    expect(JSON.parse(localStorage.getItem("barline.device.v1")!)).not.toHaveProperty("drumLevels");
    louder();
    expect(value()).toBe("125%");
    for (let i = 0; i < 5; i++) louder();
    expect(value()).toBe("200%");
    expect((within(kick).getByRole("button", { name: "Kick louder" }) as HTMLButtonElement).disabled).toBe(true);
    expect(JSON.parse(localStorage.getItem("barline.device.v1")!).drumLevels).toEqual({ [chart.id]: { kick: 200 } });
  });
});

describe("how early the next line turns", () => {
  it("is a second by default, steps by a tenth in the nudges' shape next to the loop, and is kept on this device only", () => {
    render(<ChartScreen chart={CHARTS[0]!} />);
    fireEvent.click(document.querySelector<HTMLElement>(".dock__grab")!);
    const row = screen.getByRole("group", { name: "Next line, how early it turns" });
    expect(row.querySelector(".nudge-row__value")!.textContent).toBe("1.0 s early");
    expect(row.querySelector("input")).toBeNull();
    // The section sits right after Loop in the sheet.
    const titles = Array.from(document.querySelectorAll("#dock-sheet .sheet-section__title")).map((h) => h.textContent);
    expect(titles.indexOf("Next line")).toBe(titles.indexOf("Loop") + 1);
    fireEvent.click(within(row).getByRole("button", { name: "Turn earlier by a tenth of a second, hold for half a second at a time" }));
    fireEvent.click(within(row).getByRole("button", { name: "Turn earlier by a tenth of a second, hold for half a second at a time" }));
    expect(row.querySelector(".nudge-row__value")!.textContent).toBe("1.2 s early");
    expect(JSON.parse(localStorage.getItem("barline.device.v1")!)).toMatchObject({ turnEarlyMs: 1200 });
    expect(JSON.parse(localStorage.getItem("barline.prefs.v2")!)).not.toHaveProperty("turnEarlyMs");
    for (let i = 0; i < 12; i++) fireEvent.click(within(row).getByRole("button", { name: "Turn later by a tenth of a second, hold for half a second at a time" }));
    expect(row.querySelector(".nudge-row__value")!.textContent).toBe("0.0 s early");
    expect((within(row).getByRole("button", { name: "Turn later by a tenth of a second, hold for half a second at a time" }) as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("tuning the timing by ear", () => {
  it("steps the voice and the screen by ten milliseconds, on this device only, in the timer's shape with no number pad", () => {
    render(<ChartScreen chart={CHARTS[0]!} />);
    fireEvent.click(document.querySelector<HTMLElement>(".dock__grab")!);
    const voice = screen.getByRole("group", { name: "Voice timing" });
    const screenRow = screen.getByRole("group", { name: "Screen timing" });
    expect(voice.querySelector(".nudge-row__value")!.textContent).toBe("0 ms");
    expect(voice.querySelector("input")).toBeNull();
    fireEvent.click(within(voice).getByRole("button", { name: "Voice later by 10 milliseconds, hold for 50 at a time" }));
    fireEvent.click(within(voice).getByRole("button", { name: "Voice later by 10 milliseconds, hold for 50 at a time" }));
    fireEvent.click(within(screenRow).getByRole("button", { name: "Screen earlier by 10 milliseconds, hold for 50 at a time" }));
    expect(voice.querySelector(".nudge-row__value")!.textContent).toBe("+20 ms");
    expect(screenRow.querySelector(".nudge-row__value")!.textContent).toBe("\u221210 ms");
    expect(JSON.parse(localStorage.getItem("barline.device.v1")!)).toMatchObject({ voiceNudgeMs: 20, screenNudgeMs: -10 });
    expect(JSON.parse(localStorage.getItem("barline.prefs.v2")!)).not.toHaveProperty("voiceNudgeMs");
  });
});

describe("what a mark means", () => {
  const withWords = CHARTS.find((c) => (c.tags?.techniques ?? []).includes("ghost notes"))!;

  it("puts the meaning beside the drawing in the Key, as a list rather than a scrolling row", () => {
    render(<ChartScreen chart={withWords} />);
    fireEvent.click(document.querySelector<HTMLElement>(".dock__grab")!);
    fireEvent.click(within(document.querySelector<HTMLElement>("#dock-sheet")!).getByRole("button", { name: "Notation help" }));
    const help = screen.getByRole("dialog", { name: "Notation help" });
    const ghost = within(help).getByText("Ghost note").closest(".key-row")!;
    expect(ghost.querySelector(".key-row__meaning")!.textContent).toBe("A snare note played so soft you barely hear it, written in brackets.");
    expect(ghost.querySelector("svg")).toBeTruthy();
  });

  it("names the repeat signs in words under the picture, so two thick bars have a name to look up", () => {
    const repeated = CHARTS.find((c) => c.bars.some((b) => b.repeatStart) && c.bars.some((b) => b.repeatEnd))!;
    render(<ChartScreen chart={repeated} />);
    fireEvent.click(document.querySelector<HTMLElement>(".dock__grab")!);
    fireEvent.click(within(document.querySelector<HTMLElement>("#dock-sheet")!).getByRole("button", { name: "Notation help" }));
    const help = screen.getByRole("dialog", { name: "Notation help" });
    const row = within(help).getByText("Repeat sign").closest(".key-row")!;
    expect(row.querySelector(".key-row__muted")!.textContent).toMatch(/^go back to the opening sign, \d+ times in total$/);
    expect(row.querySelector(".key-row__meaning")!.textContent).toContain("At the closing sign go back to the opening one.");
  });

  it("lists the rests a chart of your own uses, with how long to wait and the two heights, and nothing when there are none", () => {
    const ID = "11111111-0000-0000-0000-000000000009";
    createMyChart(localStorage, () => 1000, () => ID);
    const own = readMyChartRecord(localStorage, ID)!.chart;
    const groove = { ...own, bars: [{ voices: [
      { stem: "up" as const, events: Array.from({ length: 8 }, () => ({ dur: "1/8" as const, notes: [{ drum: "hihat" }] })) },
      { stem: "down" as const, events: [
        { dur: "1/4" as const, notes: [{ drum: "kick" }] }, { dur: "1/4" as const, rest: true },
        { dur: "1/4" as const, notes: [{ drum: "kick" }] }, { dur: "1/4" as const, rest: true },
      ] },
    ] }] };
    render(<ChartScreen chart={groove} mine />);
    fireEvent.click(document.querySelector<HTMLElement>(".dock__grab")!);
    fireEvent.click(within(document.querySelector<HTMLElement>("#dock-sheet")!).getByRole("button", { name: "Notation help" }));
    const help = screen.getByRole("dialog", { name: "Notation help" });
    // Second group, straight after the drums: which drum, then played or not, then how it is hit, then where to go.
    expect(within(help).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Drums in this chart", "Rests in this chart"]);
    const row = within(help).getByText("Quarter rest").closest(".key-row")!;
    expect(row.querySelector(".key-row__muted")!.textContent).toBe("Wait one beat");
    expect(row.querySelector(".key-row__meaning")).toBeNull();
    expect(row.querySelector("svg")).toBeTruthy();
    expect(within(help).getByText(/Rests low on the staff belong to the feet/)).toBeTruthy();
    cleanup();
    // The money beat is written without a rest, so the group is not there to read.
    const plain = CHARTS.find((c) => c.title.startsWith("The money beat"))!;
    render(<ChartScreen chart={plain} />);
    fireEvent.click(document.querySelector<HTMLElement>(".dock__grab")!);
    fireEvent.click(within(document.querySelector<HTMLElement>("#dock-sheet")!).getByRole("button", { name: "Notation help" }));
    expect(within(screen.getByRole("dialog", { name: "Notation help" })).queryByText("Rests in this chart")).toBeNull();
  });

  it("says what the 3 over a shuffle means, beside the chart's own figure", () => {
    const shuffle = CHARTS.find((c) => c.bars.some((b) => b.voices.some((v) => v.events.some((e) => "tuplet" in e))))!;
    render(<ChartScreen chart={shuffle} />);
    fireEvent.click(document.querySelector<HTMLElement>(".dock__grab")!);
    fireEvent.click(within(document.querySelector<HTMLElement>("#dock-sheet")!).getByRole("button", { name: "Notation help" }));
    const help = screen.getByRole("dialog", { name: "Notation help" });
    const row = within(help).getByText("Triplet").closest(".key-row")!;
    expect(row.querySelector(".key-row__meaning")!.textContent).toBe("Three notes in the space of one beat, counted 1 trip let 2 trip let.");
    expect(row.querySelector("svg")).toBeTruthy();
  });

  it("puts no words of its own on the chart: what a word means is one page, in the menu", () => {
    render(<ChartScreen chart={withWords} />);
    expect(document.querySelector(".chart-words")).toBeNull();
  });
});

