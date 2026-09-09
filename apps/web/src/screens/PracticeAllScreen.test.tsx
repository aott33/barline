// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AccountState } from "../sync/useAccount";
import { CHARTS } from "../charts";
import { createMyChart } from "../myCharts";
import { applyRemotePracticeDay, logPracticeDay, type PracticeDayRecord } from "../settings";

const fake = vi.hoisted(() => ({ state: null as unknown as AccountState }));
vi.mock("../sync/useAccount", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sync/useAccount")>()),
  useAccount: () => [fake.state, {}] as const,
}));

import { PRACTICE_ALL_EMPTY, PracticeAllScreen, groupByDay } from "./PracticeAllScreen";
import { WEEKS_CAPTION } from "./eightWeeks";

const base: AccountState = { status: "signed_out", user: null, email: "", codeSentAt: null, error: null, sync: "off", lastSyncedAt: null, handover: null };
beforeEach(() => { fake.state = base; localStorage.clear(); });
afterEach(cleanup);

const TODAY = "2026-09-09"; // a Wednesday
const row = (chartId: string, day: string, over: Partial<PracticeDayRecord> = {}): PracticeDayRecord =>
  ({ chartId, day, deviceId: "other-device", passes: 14, seconds: 360, bpmLow: 88, bpmHigh: 96, bpmLast: 96, logged: false, lastAt: 1, updatedAt: 1, ...over });

describe("practice across every chart", () => {
  const a = CHARTS[0]!, b = CHARTS[1]!;

  it("shows the empty state, and the menu row that leads here", () => {
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    expect(screen.getByRole("heading", { level: 1, name: "Every chart" })).toBeTruthy();
    expect(screen.getByText(PRACTICE_ALL_EMPTY)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to the library" }).getAttribute("href")).toBe("#/");
    expect(screen.getByRole("link", { name: "Library" })).toBeTruthy(); // the way back, in the app bar
    expect(document.title).toBe("Practice · Bar Line");
  });

  it("groups the days newest first with one line per chart, the past week summed above, and follows new practice while open", () => {
    applyRemotePracticeDay(localStorage, row(a.id, "2026-09-09", { lastAt: 5 }));
    applyRemotePracticeDay(localStorage, row(b.id, "2026-09-09", { passes: 6, seconds: 240, bpmLow: 80, bpmHigh: 84, bpmLast: 84, lastAt: 9 }));
    applyRemotePracticeDay(localStorage, row(a.id, "2026-09-01", { passes: 0, seconds: 600, bpmLow: null, bpmHigh: null, bpmLast: null }));
    applyRemotePracticeDay(localStorage, row(b.id, "2026-08-20", { passes: 0, seconds: 0, bpmLow: null, bpmHigh: null, bpmLast: null, logged: true }));
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    // The week: today only counts, once, across both charts. The 1 September row is eight days back.
    expect(screen.getByText("Past week: 1 day practiced, 10 min, 20 passes.")).toBeTruthy();
    const heads = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(heads).toEqual(["Today", "Tuesday 1 Sep", "Thursday 20 Aug"]);
    const today = within(screen.getByRole("heading", { level: 2, name: "Today" }).parentElement!);
    // Within a day the most recent activity first, each row the chart's title over what the day knows, and a chevron: it goes somewhere.
    const rows = today.getAllByRole("link");
    expect(rows.map((l) => l.querySelector(".practice__chart-title")!.textContent)).toEqual([b.title, a.title]);
    expect(rows.map((l) => l.querySelector(".practice__chart-record")!.textContent)).toEqual(["6 passes, 80 to 84 bpm, 4 min", "14 passes, 88 to 96 bpm, 6 min"]);
    expect(rows[0]!.getAttribute("href")).toBe(`#/chart/${b.id}/practice`);
    expect(rows[0]!.querySelector(".list__chevron")).toBeTruthy();
    expect(screen.getByText("10 min on the timer")).toBeTruthy();
    expect(screen.getByText("logged by hand")).toBeTruthy();
    // A tap on a third chart today appears at once.
    const c = CHARTS[2]!;
    act(() => { logPracticeDay(localStorage, c.id, new Date(2026, 8, 9, 12).getTime()); });
    expect(screen.getAllByText("logged by hand")).toHaveLength(2);
    expect(screen.getByText(c.title)).toBeTruthy();
  });

  it("names one of the drummer's own charts by its title, and a chart that is gone as that", () => {
    const mine = createMyChart(localStorage, () => 1)!;
    applyRemotePracticeDay(localStorage, row(mine.chart.id, "2026-09-09"));
    applyRemotePracticeDay(localStorage, row("gone-chart", "2026-09-08"));
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    expect(screen.getByText(mine.chart.title)).toBeTruthy();
    expect(screen.getByText("A chart no longer here")).toBeTruthy();
    expect(screen.getAllByText("14 passes, 88 to 96 bpm, 6 min")).toHaveLength(2);
  });

  it("leaves the week line out when the week has nothing, rather than saying zero", () => {
    applyRemotePracticeDay(localStorage, row(a.id, "2026-08-01"));
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    expect(screen.queryByText(/^Past week/)).toBeNull();
    expect(screen.getByRole("heading", { level: 2, name: "Saturday 1 Aug" })).toBeTruthy();
  });

  it("groups by day newest first and by latest activity within a day", () => {
    const s = (chartId: string, day: string, lastAt: number) => ({ chartId, day, passes: 1, seconds: 30, bpmLow: 80, bpmHigh: 80, bpmLast: 80, logged: false, lastAt });
    const groups = groupByDay([s("a", "2026-09-01", 1), s("b", "2026-09-03", 2), s("c", "2026-09-01", 9)]);
    expect(groups.map((g) => [g.day, g.rows.map((r) => r.chartId)])).toEqual([["2026-09-03", ["b"]], ["2026-09-01", ["c", "a"]]]);
  });
});

describe("the last eight weeks as squares", () => {
  const a = CHARTS[0]!, b = CHARTS[1]!, c = CHARTS[2]!;
  const seed = () => {
    applyRemotePracticeDay(localStorage, row(a.id, "2026-09-09", { lastAt: 5 }));
    applyRemotePracticeDay(localStorage, row(b.id, "2026-09-09", { passes: 6, seconds: 240, bpmLow: 80, bpmHigh: 84, bpmLast: 84, lastAt: 9 }));
    applyRemotePracticeDay(localStorage, row(c.id, "2026-09-01", { passes: 0, seconds: 0, bpmLow: null, bpmHigh: null, bpmLast: null, logged: true }));
    applyRemotePracticeDay(localStorage, row(a.id, "2026-08-20", { passes: 0, seconds: 30 * 60, bpmLow: null, bpmHigh: null, bpmLast: null }));
  };

  it("stays off until asked, then draws today bottom right on the coach's scale, and remembers the choice on this device", () => {
    seed();
    const first = render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.queryByRole("heading", { level: 2, name: "Last eight weeks" })).toBeNull();
    const show = screen.getByRole("button", { name: "Show the last eight weeks as squares" });
    // The label is the state: no aria-pressed, which would read "Hide the squares, pressed".
    expect(show.getAttribute("aria-pressed")).toBeNull();
    // The list is above the control, untouched: the squares never replace it.
    expect(show.compareDocumentPosition(screen.getByRole("heading", { level: 2, name: "Today" })) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    act(() => { show.click(); });
    const grid = screen.getByRole("group", { name: "Squares for the last eight weeks, one per day, 3 days practiced, and every day is written out in the list above." });
    const cells = Array.from(grid.querySelectorAll(".practice__cell"));
    expect(cells).toHaveLength(56);
    expect(cells[55]!.getAttribute("data-day")).toBe(TODAY);
    expect(cells[55]!.className).toBe("practice__cell practice__cell--2"); // 6 + 4 min across two charts
    expect(cells.find((el) => el.getAttribute("data-day") === "2026-08-20")!.className).toBe("practice__cell practice__cell--4");
    expect(cells.find((el) => el.getAttribute("data-day") === "2026-09-01")!.className).toBe("practice__cell practice__cell--logged");
    expect(cells.find((el) => el.getAttribute("data-day") === "2026-09-08")!.className).toBe("practice__cell practice__cell--empty");
    // The weekday down the left, three letters, ending on today's, and nothing to a screen reader: the list is the record.
    const labels = Array.from(grid.querySelectorAll(".practice__grid-label"));
    expect(labels.map((l) => l.textContent)).toEqual(["Thu", "Fri", "Sat", "Sun", "Mon", "Tue", "Wed"]);
    expect(labels.every((l) => l.getAttribute("aria-hidden") === "true")).toBe(true);
    expect(cells[0]!.getAttribute("data-day")).toBe("2026-07-16");
    // A legend under the grid, less to more, decoration to a screen reader.
    const legend = document.querySelector(".practice__legend")!;
    expect(legend.getAttribute("aria-hidden")).toBe("true");
    expect(legend.textContent).toBe("LessMore");
    expect(Array.from(legend.querySelectorAll(".practice__cell")).map((el) => el.className)).toEqual(
      ["practice__cell practice__cell--empty", "practice__cell practice__cell--1", "practice__cell practice__cell--2", "practice__cell practice__cell--3", "practice__cell practice__cell--4"],
    );
    expect(screen.getByRole("heading", { level: 2, name: "Last eight weeks" })).toBeTruthy();
    expect(screen.getByText(WEEKS_CAPTION)).toBeTruthy();
    expect(screen.getByText(`3 days practiced. ${b.title} is at 84 bpm.`)).toBeTruthy();
    const hide = screen.getByRole("button", { name: "Hide the squares" });
    expect(hide.getAttribute("aria-pressed")).toBeNull();
    // A fresh mount reads the choice back from this device.
    first.unmount();
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    expect(screen.getByRole("group")).toBeTruthy();
    act(() => { screen.getByRole("button", { name: "Hide the squares" }).click(); });
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getByRole("button", { name: "Show the last eight weeks as squares" })).toBeTruthy();
  });

  it("opens a card for the day you tap, with the same lines the list carries, and closes on a second tap, another square or Escape", () => {
    seed();
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    act(() => { screen.getByRole("button", { name: "Show the last eight weeks as squares" }).click(); });
    const grid = screen.getByRole("group", { name: /Squares for the last eight weeks/ });
    const card = () => document.querySelector<HTMLElement>(".practice__day-card");
    // Only a day with anything on it is a control; an empty day is plain and says nothing.
    expect(within(grid).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Thursday 20 Aug, 30 min", "Tuesday 1 Sep, logged by hand", "Today, 10 min"]);
    expect(grid.querySelector('[data-day="2026-09-08"]')!.tagName).toBe("SPAN");
    expect(card()).toBeNull();
    const today = within(grid).getByRole("button", { name: "Today, 10 min" });
    act(() => { today.click(); });
    expect(today.getAttribute("aria-pressed")).toBe("true");
    expect(today.className).toContain("practice__cell--picked");
    expect(within(card()!).getByRole("heading", { level: 3 }).textContent).toBe("Today");
    const links = within(card()!).getAllByRole("link");
    expect(links.map((l) => l.querySelector(".practice__chart-title")!.textContent)).toEqual([b.title, a.title]);
    expect(links.map((l) => l.querySelector(".practice__chart-record")!.textContent)).toEqual(["6 passes, 80 to 84 bpm, 4 min", "14 passes, 88 to 96 bpm, 6 min"]);
    expect(links[0]!.getAttribute("href")).toBe(`#/chart/${b.id}/practice`);
    // Another square switches the card; the first is no longer pressed.
    act(() => { within(grid).getByRole("button", { name: "Tuesday 1 Sep, logged by hand" }).click(); });
    expect(within(card()!).getByRole("heading", { level: 3 }).textContent).toBe("Tuesday 1 Sep");
    expect(within(card()!).getByText("logged by hand")).toBeTruthy();
    expect(today.getAttribute("aria-pressed")).toBe("false");
    // No Close of its own: the card is inline and in nobody's way, and a second tap puts it away.
    expect(within(card()!).queryByRole("button")).toBeNull();
    act(() => { today.click(); });
    expect(within(card()!).getByRole("heading", { level: 3 }).textContent).toBe("Today");
    act(() => { today.click(); });
    expect(card()).toBeNull();
    act(() => { today.click(); });
    fireEvent.keyDown(grid, { key: "Escape" });
    expect(card()).toBeNull();
    // Hiding the squares drops the card with them.
    act(() => { today.click(); });
    act(() => { screen.getByRole("button", { name: "Hide the squares" }).click(); });
    expect(card()).toBeNull();
  });

  it("carries no streak, no denominator and no graph words, on or off", () => {
    seed();
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    act(() => { screen.getByRole("button", { name: "Show the last eight weeks as squares" }).click(); });
    expect(document.body.textContent).not.toMatch(/\bstreak\b|\bmissed\b|\bgoal\b|\bof 56\b|%|\b0 days\b|\bheat ?map\b/i);
    expect(document.querySelector("progress, meter, [role='progressbar']")).toBeNull();
  });

  it("draws every empty day as a faint tile that is not a control, today included", () => {
    applyRemotePracticeDay(localStorage, row(a.id, "2026-08-20"));
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    act(() => { screen.getByRole("button", { name: "Show the last eight weeks as squares" }).click(); });
    const grid = screen.getByRole("group");
    const at = (day: string) => grid.querySelector(`[data-day="${day}"]`)!;
    expect(at(TODAY).className).toBe("practice__cell practice__cell--empty");
    expect(at(TODAY).tagName).toBe("SPAN");
    expect(at("2026-09-08").className).toBe("practice__cell practice__cell--empty");
    expect(at("2026-08-20").className).toBe("practice__cell practice__cell--1"); // six minutes of passes
  });

  it("offers the squares only once there is something to draw", () => {
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    expect(screen.queryByRole("button", { name: "Show the last eight weeks as squares" })).toBeNull();
  });
});

describe("coming back after two weeks away", () => {
  const a = CHARTS[0]!, b = CHARTS[1]!;

  it("reads the tempo you left at in the week line's place, whether the squares are on or off, and never beside the week line", () => {
    applyRemotePracticeDay(localStorage, row(a.id, "2026-08-20", { bpmLast: 96 }));
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    const head = document.querySelector(".practice__total")!;
    expect(head.textContent).toBe(`Last time you finished ${a.title} at 96 bpm. Start a little under that.`);
    expect(screen.queryByText(/^Past week/)).toBeNull();
    // It sits above the list, where the week line goes.
    expect(head.compareDocumentPosition(screen.getByRole("heading", { level: 2, name: "Thursday 20 Aug" })) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    act(() => { screen.getByRole("button", { name: "Show the last eight weeks as squares" }).click(); });
    expect(document.querySelectorAll(".practice__total")).toHaveLength(1);
    // Practice inside the week brings the week line back and the note goes.
    act(() => { logPracticeDay(localStorage, b.id, new Date(2026, 8, 9, 12).getTime()); });
    expect(screen.getByText("Past week: 1 day practiced, logged by hand.")).toBeTruthy();
    expect(screen.queryByText(/^Last time/)).toBeNull();
  });

  it("has no tempo to name after a timer or a tap, and stays quiet under two weeks", () => {
    applyRemotePracticeDay(localStorage, row(b.id, "2026-08-01", { passes: 0, seconds: 600, bpmLow: null, bpmHigh: null, bpmLast: null }));
    const first = render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    expect(screen.getByText(`Last time was ${b.title}. Start at a tempo you can play clean.`)).toBeTruthy();
    first.unmount();
    applyRemotePracticeDay(localStorage, row(a.id, "2026-08-27", { bpmLast: 90 }));
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    expect(screen.queryByText(/^Last time/)).toBeNull();
    expect(screen.queryByText(/^Past week/)).toBeNull();
  });
});
