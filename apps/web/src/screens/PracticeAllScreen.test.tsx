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

import { PRACTICE_ALL_EMPTY, PRACTICE_WINDOW_EMPTY, PracticeAllScreen, dayRows } from "./PracticeAllScreen";
import { WEEKS_CAPTION, WEEKS_LOGGED_LINE } from "./eightWeeks";

const base: AccountState = { status: "signed_out", user: null, email: "", codeSentAt: null, error: null, sync: "off", lastSyncedAt: null, handover: null };
beforeEach(() => { fake.state = base; localStorage.clear(); });
afterEach(cleanup);

const TODAY = "2026-09-09"; // a Wednesday
const row = (chartId: string, day: string, over: Partial<PracticeDayRecord> = {}): PracticeDayRecord =>
  ({ chartId, day, deviceId: "other-device", passes: 14, seconds: 360, bpmLow: 88, bpmHigh: 96, bpmLast: 96, logged: false, lastAt: 1, updatedAt: 1, ...over });

describe("practice across every chart", () => {
  const a = CHARTS[0]!, b = CHARTS[1]!;

  it("shows the empty state, and no squares to read a blank window off", () => {
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    expect(screen.getByRole("heading", { level: 1, name: "Last eight weeks" })).toBeTruthy();
    expect(screen.getByText(PRACTICE_ALL_EMPTY)).toBeTruthy();
    // Fifty-six blank tiles on day one would be the denominator drawn by area, which the coach's M3-50 ruling banned.
    expect(screen.queryByRole("group")).toBeNull();
    expect(screen.getByRole("link", { name: "Go to the library" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: "Library" })).toBeTruthy(); // the way back, in the app bar
    expect(document.title).toBe("Practice · Bar Line");
  });

  it("is the squares and the two lines around them, with no day by day list and no control to hide them", () => {
    applyRemotePracticeDay(localStorage, row(a.id, "2026-09-09", { lastAt: 5 }));
    applyRemotePracticeDay(localStorage, row(b.id, "2026-09-09", { passes: 6, seconds: 240, bpmLow: 80, bpmHigh: 84, bpmLast: 84, lastAt: 9 }));
    applyRemotePracticeDay(localStorage, row(a.id, "2026-09-01", { passes: 0, seconds: 600, bpmLow: null, bpmHigh: null, bpmLast: null }));
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    // The week: today only counts, once, across both charts. The 1 September row is eight days back.
    expect(screen.getByText("Past week: 1 day practiced, 10 min, 20 passes.")).toBeTruthy();
    // The squares are the screen: no Show button, and the grid is there on arrival.
    expect(screen.queryByRole("button", { name: /squares/i })).toBeNull();
    expect(screen.getByRole("group", { name: /^Squares for the last eight weeks/ })).toBeTruthy();
    // The list of every day with a line per chart is gone: a chart is named on this screen only inside a day you open.
    expect(screen.queryByText(a.title)).toBeNull();
    expect(screen.queryByText(b.title)).toBeNull();
    expect(screen.queryByRole("heading", { level: 2, name: "Today" })).toBeNull();
    expect(document.querySelector(".practice__group")).toBeNull();
    // The caption orients before the first tap, so it is above the grid; the logged key sits under the legend.
    const caption = screen.getByText(WEEKS_CAPTION);
    expect(caption.compareDocumentPosition(document.querySelector(".practice__grid")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const key = screen.getByText(WEEKS_LOGGED_LINE);
    expect(key.compareDocumentPosition(document.querySelector(".practice__legend")!) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
    // The summary is last, and it is the one place at rest that names a chart and a tempo.
    const lines = Array.from(document.querySelectorAll(".practice__weeks-line")).map((p) => p.textContent);
    expect(lines[lines.length - 1]).toBe(`2 days practiced. ${b.title} is at 84 bpm.`);
  });

  it("follows practice that lands while the screen is open", () => {
    applyRemotePracticeDay(localStorage, row(a.id, "2026-09-08"));
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    const at = (day: string) => document.querySelector(`[data-day="${day}"]`)!;
    expect(at(TODAY).className).toBe("practice__cell practice__cell--empty");
    act(() => { logPracticeDay(localStorage, b.id, new Date(2026, 8, 9, 12).getTime()); });
    expect(at(TODAY).className).toBe("practice__cell practice__cell--logged");
    expect(screen.getByText("Past week: 2 days practiced, 6 min, 14 passes.")).toBeTruthy();
  });

  it("takes one day's charts, most recent activity first", () => {
    const s = (chartId: string, day: string, lastAt: number) => ({ chartId, day, passes: 1, seconds: 30, bpmLow: 80, bpmHigh: 80, bpmLast: 80, logged: false, lastAt });
    const all = [s("a", "2026-09-01", 1), s("b", "2026-09-03", 2), s("c", "2026-09-01", 9)];
    expect(dayRows(all, "2026-09-01").map((r) => r.chartId)).toEqual(["c", "a"]);
    expect(dayRows(all, "2026-09-03").map((r) => r.chartId)).toEqual(["b"]);
    expect(dayRows(all, "2026-09-02")).toEqual([]);
  });

  it("draws no squares when the record is all older than the window, and says so with the tempo to come back at", () => {
    // Fifty-seven days back: a drummer who stopped. The tiles would all be blank and the label would count the days at zero.
    applyRemotePracticeDay(localStorage, row(a.id, "2026-07-14", { bpmLast: 96 }));
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    expect(screen.queryByRole("group")).toBeNull();
    expect(document.querySelector(".practice__grid")).toBeNull();
    expect(document.querySelector(".practice__legend")).toBeNull();
    expect(screen.queryByText(WEEKS_CAPTION)).toBeNull();
    expect(screen.getByText(PRACTICE_WINDOW_EMPTY)).toBeTruthy();
    expect(screen.getByText(`Last time you finished ${a.title} at 96 bpm. Start a little under that.`)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Go to the library" }).getAttribute("href")).toBe("/");
    // Never the never-practiced words, which would deny a record this drummer has.
    expect(screen.queryByText(PRACTICE_ALL_EMPTY)).toBeNull();
    expect(document.body.textContent).not.toMatch(/\b0 days\b|\bstreak\b|\bmissed\b|%/i);
    // A day inside the window brings the squares straight back.
    act(() => { logPracticeDay(localStorage, a.id, new Date(2026, 8, 9, 12).getTime()); });
    expect(screen.getByRole("group")).toBeTruthy();
    expect(screen.queryByText(PRACTICE_WINDOW_EMPTY)).toBeNull();
  });

  it("leaves the week line out when the week has nothing, rather than saying zero", () => {
    applyRemotePracticeDay(localStorage, row(a.id, "2026-08-27"));
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    expect(screen.queryByText(/^Past week/)).toBeNull();
    expect(document.querySelector(".practice__total")).toBeNull();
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

  it("draws today bottom right on the coach's scale, with the weekday down the left", () => {
    seed();
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    const grid = screen.getByRole("group", { name: "Squares for the last eight weeks, one per day, 3 days practiced. Each day with practice on it is a button that opens that day." });
    const cells = Array.from(grid.querySelectorAll(".practice__cell"));
    expect(cells).toHaveLength(56);
    expect(cells[55]!.getAttribute("data-day")).toBe(TODAY);
    expect(cells[55]!.className).toBe("practice__cell practice__cell--2"); // 6 + 4 min across two charts
    expect(cells.find((el) => el.getAttribute("data-day") === "2026-08-20")!.className).toBe("practice__cell practice__cell--4");
    expect(cells.find((el) => el.getAttribute("data-day") === "2026-09-01")!.className).toBe("practice__cell practice__cell--logged");
    expect(cells.find((el) => el.getAttribute("data-day") === "2026-09-08")!.className).toBe("practice__cell practice__cell--empty");
    // The weekday down the left, three letters, and nothing to a screen reader: each square says its own day.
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
    // One heading on the page: the window is the title, and it is not written twice.
    expect(screen.getAllByRole("heading").map((h) => [h.tagName, h.textContent])).toEqual([["H1", "Last eight weeks"]]);
    expect(screen.getByText(`3 days practiced. ${b.title} is at 84 bpm.`)).toBeTruthy();
  });

  it("opens a card for the day you tap, with the chart lines the list used to carry, and closes on a second tap, another square or Escape", () => {
    seed();
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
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
    expect(within(card()!).getByRole("heading", { level: 2 }).textContent).toBe("Today");
    const links = within(card()!).getAllByRole("link");
    expect(links.map((l) => l.querySelector(".practice__chart-title")!.textContent)).toEqual([b.title, a.title]);
    expect(links.map((l) => l.querySelector(".practice__chart-record")!.textContent)).toEqual(["6 passes, 80 to 84 bpm, 4 min", "14 passes, 88 to 96 bpm, 6 min"]);
    // Each line goes to that chart's own history, which is where every day it was ever played still lives.
    expect(links[0]!.getAttribute("href")).toBe(`/chart/${b.id}/practice`);
    expect(links[0]!.querySelector(".list__chevron")).toBeTruthy();
    // Another square switches the card; the first is no longer pressed.
    act(() => { within(grid).getByRole("button", { name: "Tuesday 1 Sep, logged by hand" }).click(); });
    expect(within(card()!).getByRole("heading", { level: 2 }).textContent).toBe("Tuesday 1 Sep");
    expect(within(card()!).getByText("logged by hand")).toBeTruthy();
    expect(today.getAttribute("aria-pressed")).toBe("false");
    // No Close of its own: the card is inline and in nobody's way, and a second tap puts it away.
    expect(within(card()!).queryByRole("button")).toBeNull();
    act(() => { today.click(); });
    expect(within(card()!).getByRole("heading", { level: 2 }).textContent).toBe("Today");
    act(() => { today.click(); });
    expect(card()).toBeNull();
    act(() => { today.click(); });
    fireEvent.keyDown(grid, { key: "Escape" });
    expect(card()).toBeNull();
  });

  it("names one of the drummer's own charts by its title in the day card, and a chart that is gone as that", () => {
    const mine = createMyChart(localStorage, () => 1)!;
    applyRemotePracticeDay(localStorage, row(mine.chart.id, "2026-09-09"));
    applyRemotePracticeDay(localStorage, row("gone-chart", "2026-09-09", { lastAt: 0 }));
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    act(() => { screen.getByRole("button", { name: /^Today/ }).click(); });
    const card = document.querySelector<HTMLElement>(".practice__day-card")!;
    expect(within(card).getByText(mine.chart.title)).toBeTruthy();
    expect(within(card).getByText("A chart no longer here")).toBeTruthy();
    expect(within(card).getAllByText("14 passes, 88 to 96 bpm, 6 min")).toHaveLength(2);
  });

  it("carries no streak, no denominator and no graph words, with a day open or closed", () => {
    seed();
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    expect(document.body.textContent).not.toMatch(/\bstreak\b|\bmissed\b|\bgoal\b|\bof 56\b|%|\b0 days\b|\bheat ?map\b/i);
    act(() => { screen.getByRole("button", { name: /^Today/ }).click(); });
    expect(document.body.textContent).not.toMatch(/\bstreak\b|\bmissed\b|\bgoal\b|\bof 56\b|%|\b0 days\b|\bheat ?map\b/i);
    expect(document.querySelector("progress, meter, [role='progressbar']")).toBeNull();
  });

  it("draws every empty day as a faint tile that is not a control, today included", () => {
    applyRemotePracticeDay(localStorage, row(a.id, "2026-08-20"));
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    const grid = screen.getByRole("group");
    const at = (day: string) => grid.querySelector(`[data-day="${day}"]`)!;
    expect(at(TODAY).className).toBe("practice__cell practice__cell--empty");
    expect(at(TODAY).tagName).toBe("SPAN");
    expect(at("2026-09-08").className).toBe("practice__cell practice__cell--empty");
    expect(at("2026-08-20").className).toBe("practice__cell practice__cell--1"); // six minutes of passes
  });
});

describe("coming back after two weeks away", () => {
  const a = CHARTS[0]!, b = CHARTS[1]!;

  it("reads the tempo you left at in the week line's place, above the squares, and never beside the week line", () => {
    applyRemotePracticeDay(localStorage, row(a.id, "2026-08-20", { bpmLast: 96 }));
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    const head = document.querySelector(".practice__total")!;
    // The one line on the page that talks about playing rather than about the days that are blank.
    expect(head.textContent).toBe(`Last time you finished ${a.title} at 96 bpm. Start a little under that.`);
    expect(screen.queryByText(/^Past week/)).toBeNull();
    expect(document.querySelectorAll(".practice__total")).toHaveLength(1);
    expect(head.compareDocumentPosition(document.querySelector(".practice__grid")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
