// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { CHARTS } from "../charts";
import { applyRemotePracticeDay, recordPass, type PracticeDayRecord } from "../settings";
import { chartLine, dayLabel, inPastWeek, minutesLabel, practiceLine, practiceTotal, tempoRange, weekLine } from "./practiceFormat";
import { PracticeScreen } from "./PracticeScreen";

beforeEach(() => { localStorage.clear(); });
afterEach(cleanup);

const TODAY = "2026-09-04"; // a Friday
const row = (day: string, over: Partial<PracticeDayRecord> = {}): PracticeDayRecord =>
  ({ chartId: "c1", day, deviceId: "other-device", passes: 14, seconds: 360, bpmLow: 88, bpmHigh: 96, bpmLast: 96, logged: false, lastAt: 1, updatedAt: 1, ...over });

describe("practice wording", () => {
  it("names the day as Today, Yesterday, then weekday and date, with the year only when it is another year", () => {
    expect(dayLabel("2026-09-04", TODAY)).toBe("Today");
    expect(dayLabel("2026-09-03", TODAY)).toBe("Yesterday");
    expect(dayLabel("2026-09-01", TODAY)).toBe("Tuesday 1 Sep");
    expect(dayLabel("2026-08-31", TODAY)).toBe("Monday 31 Aug");
    expect(dayLabel("2025-12-30", TODAY)).toBe("Tuesday 30 Dec 2025");
    expect(dayLabel("2026-01-01", "2026-01-02")).toBe("Yesterday");
    expect(dayLabel("2025-12-31", "2026-01-01")).toBe("Yesterday"); // across the year end
  });

  it("gives the range, or one figure when the day stayed on a tempo, and whole minutes never below one", () => {
    expect(tempoRange(88, 96)).toBe("88 to 96 bpm");
    expect(tempoRange(92, 92)).toBe("92 bpm");
    expect(minutesLabel(360)).toBe("6 min");
    expect(minutesLabel(20)).toBe("1 min");
    expect(minutesLabel(0)).toBe("1 min");
    expect(minutesLabel(89)).toBe("1 min");
    expect(minutesLabel(90)).toBe("2 min");
  });

  it("writes one line per day, adding finished at only when the last tempo is not the high", () => {
    expect(practiceLine(row("2026-09-01"), TODAY)).toBe("Tuesday 1 Sep, 14 passes, 88 to 96 bpm, 6 min");
    expect(practiceLine(row("2026-09-01", { bpmLast: 92 }), TODAY)).toBe("Tuesday 1 Sep, 14 passes, 88 to 96 bpm, 6 min, finished at 92 bpm");
    expect(practiceLine(row("2026-09-04", { passes: 1, seconds: 30, bpmLow: 92, bpmHigh: 92, bpmLast: 92 }), TODAY)).toBe("Today, 1 pass, 92 bpm, 1 min");
  });

  it("sums the total line over every day", () => {
    const rows = [row("2026-09-04", { passes: 10, bpmLow: 90, bpmHigh: 100 }), row("2026-09-03", { passes: 20, bpmLow: 80, bpmHigh: 92 }), row("2026-09-01", { passes: 12 })];
    expect(practiceTotal(rows)).toBe("42 passes over 3 days, 80 to 100 bpm, 18 min.");
    expect(practiceTotal([row("2026-09-04", { passes: 1, bpmLow: 92, bpmHigh: 92 })])).toBe("1 pass over 1 day, 92 bpm, 6 min.");
  });

  it("says what a day with Play never pressed knows, and no more: minutes on the timer, or logged by hand", () => {
    const timed = row("2026-09-01", { passes: 0, seconds: 720, bpmLow: null, bpmHigh: null, bpmLast: null });
    expect(practiceLine(timed, TODAY)).toBe("Tuesday 1 Sep, 12 min on the timer");
    const tapped = row("2026-09-01", { passes: 0, seconds: 0, bpmLow: null, bpmHigh: null, bpmLast: null, logged: true });
    expect(practiceLine(tapped, TODAY)).toBe("Tuesday 1 Sep, logged by hand");
    // A tap on a day with passes is absorbed: the passes prove it.
    expect(practiceLine(row("2026-09-01", { logged: true }), TODAY)).toBe("Tuesday 1 Sep, 14 passes, 88 to 96 bpm, 6 min");
    expect(chartLine("Money beat", row("2026-09-01", { bpmLast: 92 }))).toBe("Money beat, 14 passes, 88 to 96 bpm, 6 min, finished at 92 bpm");
    // Totals: days count every day, passes count passes, and minutes are added now that a timer makes them real.
    expect(practiceTotal([timed, tapped, row("2026-09-04", { passes: 1, bpmLow: 92, bpmHigh: 92, bpmLast: 92 })])).toBe("1 pass over 3 days, 92 bpm, 18 min.");
    expect(practiceTotal([timed, tapped])).toBe("12 min over 2 days.");
    expect(practiceTotal([tapped])).toBe("Logged by hand on 1 day.");
    expect(practiceTotal([tapped, { ...tapped, day: "2026-09-02" }, { ...tapped, day: "2026-09-03" }])).toBe("Logged by hand on 3 days.");
  });

  it("sums the past week across charts in one line, a day once however many charts it touched, and says nothing for an empty week", () => {
    const a = row("2026-09-04", { passes: 12, seconds: 900 });
    const b = row("2026-09-04", { chartId: "c2", passes: 8, seconds: 600, bpmLast: 92 });
    const c = row("2026-09-02", { passes: 0, seconds: 900, bpmLow: null, bpmHigh: null, bpmLast: null });
    const old = row("2026-08-28", { passes: 100 }); // eight days back, outside the week
    expect(weekLine([a, b, c, old], TODAY)).toBe("Past week: 2 days practiced, 40 min, 20 passes.");
    expect(weekLine([c, { ...c, day: "2026-08-29" }], TODAY)).toBe("Past week: 2 days practiced, 30 min.");
    const tapped = row("2026-09-03", { passes: 0, seconds: 0, bpmLow: null, bpmHigh: null, bpmLast: null, logged: true });
    expect(weekLine([tapped, { ...tapped, day: "2026-08-29" }], TODAY)).toBe("Past week: 2 days practiced, logged by hand.");
    expect(weekLine([row("2026-09-04", { passes: 3, seconds: 120 })], TODAY)).toBe("Past week: 1 day practiced, 2 min, 3 passes.");
    expect(weekLine([old], TODAY)).toBeNull();
    expect(weekLine([], TODAY)).toBeNull();
    expect(inPastWeek("2026-08-29", TODAY)).toBe(true);
    expect(inPastWeek("2026-08-28", TODAY)).toBe(false);
    expect(inPastWeek("2026-09-05", TODAY)).toBe(false);
  });
});

describe("PracticeScreen", () => {
  const chart = CHARTS[0]!;

  it("shows the empty state with the way back to the chart", () => {
    render(<PracticeScreen chart={chart} today={TODAY} />);
    expect(screen.getByRole("heading", { name: chart.title })).toBeTruthy();
    expect(screen.getByText("Nothing recorded yet. A pass counts each time the chart or a loop plays through to the end, the timer counts minutes, and I practiced today counts the day.")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    const bar = document.querySelector<HTMLElement>(".appbar")!;
    expect(within(bar).getByRole("link", { name: "Chart" }).getAttribute("href")).toBe(`#/chart/${chart.id}`);
    expect(within(bar).getByRole("button", { name: "Menu" })).toBeTruthy();
    expect(document.title).toBe(`Practice · ${chart.title} · Bar Line`);
  });

  it("lists the days newest first under one total line, and follows passes and account days while open", () => {
    applyRemotePracticeDay(localStorage, row("2026-09-01", { chartId: chart.id, passes: 12, bpmLow: 88, bpmHigh: 96, bpmLast: 92, seconds: 360 }));
    applyRemotePracticeDay(localStorage, row("2026-09-03", { chartId: chart.id, passes: 20, bpmLow: 80, bpmHigh: 92, bpmLast: 92, seconds: 600 }));
    applyRemotePracticeDay(localStorage, row("2026-09-03", { chartId: "another", passes: 99 })); // another chart's day is not shown
    render(<PracticeScreen chart={chart} today={TODAY} />);
    expect(screen.getByText("32 passes over 2 days, 80 to 96 bpm, 16 min.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Every chart" }).getAttribute("href")).toBe("#/practice");
    const lines = () => within(screen.getByRole("list", { name: "Practice days" })).getAllByRole("listitem").map((li) => li.textContent);
    expect(lines()).toEqual([
      "Yesterday, 20 passes, 80 to 92 bpm, 10 min",
      "Tuesday 1 Sep, 12 passes, 88 to 96 bpm, 6 min, finished at 92 bpm",
    ]);
    // A pass today (the screen's idea of today is the real one for the store, so use a real timestamp) and a day from the account.
    const now = Date.now();
    act(() => { recordPass(localStorage, chart.id, { seconds: 30, bpm: 100, at: now }, () => now); });
    expect(lines()).toHaveLength(3);
    expect(lines()[0]).toMatch(/, 1 pass, 100 bpm, 1 min$/);
    act(() => { applyRemotePracticeDay(localStorage, row("2026-09-02", { chartId: chart.id, passes: 3, bpmLow: 90, bpmHigh: 90, bpmLast: 90, seconds: 120 })); });
    expect(lines()).toHaveLength(4);
    expect(lines()[2]).toBe("Wednesday 2 Sep, 3 passes, 90 bpm, 2 min");
    // Nothing decorative: no ticks, marks or colours in the words.
    expect(document.body.textContent).not.toMatch(/best|streak|missed|✓/i);
  });

  it("adds two devices up for one day: 5 and 3 passes read as one line of 8, whichever arrives first", () => {
    for (const order of [["a", "b"], ["b", "a"]]) {
      localStorage.clear();
      const rows: Record<string, PracticeDayRecord> = {
        a: row("2026-09-03", { chartId: chart.id, deviceId: "device-a", passes: 5, seconds: 150, bpmLow: 84, bpmHigh: 96, bpmLast: 92, lastAt: 2 }),
        b: row("2026-09-03", { chartId: chart.id, deviceId: "device-b", passes: 3, seconds: 90, bpmLow: 80, bpmHigh: 88, bpmLast: 88, lastAt: 1 }),
      };
      for (const k of order) applyRemotePracticeDay(localStorage, rows[k]!);
      const { unmount } = render(<PracticeScreen chart={chart} today={TODAY} />);
      expect(screen.getByText("8 passes over 1 day, 80 to 96 bpm, 4 min.")).toBeTruthy();
      expect(within(screen.getByRole("list", { name: "Practice days" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Yesterday, 8 passes, 80 to 96 bpm, 4 min, finished at 92 bpm"]);
      // The same device's row arriving again (a re-pushed copy) changes nothing.
      act(() => { applyRemotePracticeDay(localStorage, rows.a!); });
      expect(screen.getByText("8 passes over 1 day, 80 to 96 bpm, 4 min.")).toBeTruthy();
      unmount();
    }
  });
});
