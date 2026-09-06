// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { CHARTS } from "../charts";
import { applyRemotePracticeDay, recordPass, type PracticeDayRecord } from "../settings";
import { dayLabel, minutesLabel, practiceLine, practiceTotal, tempoRange } from "./practiceFormat";
import { PracticeScreen } from "./PracticeScreen";

beforeEach(() => { localStorage.clear(); });
afterEach(cleanup);

const TODAY = "2026-09-04"; // a Friday
const row = (day: string, over: Partial<PracticeDayRecord> = {}): PracticeDayRecord =>
  ({ chartId: "c1", day, deviceId: "other-device", passes: 14, seconds: 360, bpmLow: 88, bpmHigh: 96, bpmLast: 96, lastAt: 1, updatedAt: 1, ...over });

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
    expect(practiceLine(row("2026-09-01", { bpmLast: 92 }), TODAY)).toBe("Tuesday 1 Sep, 14 passes, 88 to 96 bpm, 6 min, finished at 92");
    expect(practiceLine(row("2026-09-04", { passes: 1, seconds: 30, bpmLow: 92, bpmHigh: 92, bpmLast: 92 }), TODAY)).toBe("Today, 1 pass, 92 bpm, 1 min");
  });

  it("sums the total line over every day", () => {
    const rows = [row("2026-09-04", { passes: 10, bpmLow: 90, bpmHigh: 100 }), row("2026-09-03", { passes: 20, bpmLow: 80, bpmHigh: 92 }), row("2026-09-01", { passes: 12 })];
    expect(practiceTotal(rows)).toBe("42 passes over 3 days, 80 to 100 bpm.");
    expect(practiceTotal([row("2026-09-04", { passes: 1, bpmLow: 92, bpmHigh: 92 })])).toBe("1 pass over 1 day, 92 bpm.");
  });
});

describe("PracticeScreen", () => {
  const chart = CHARTS[0]!;

  it("shows the empty state with the way back to the chart", () => {
    render(<PracticeScreen chart={chart} today={TODAY} />);
    expect(screen.getByRole("heading", { name: chart.title })).toBeTruthy();
    expect(screen.getByText("Nothing recorded yet. Set a loop and press Play.")).toBeTruthy();
    expect(screen.getByText("Press Play. A pass counts each time the chart or the loop plays through to the end.")).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    const bar = document.querySelector<HTMLElement>(".appbar")!;
    expect(within(bar).getByRole("link", { name: "Chart" }).getAttribute("href")).toBe(`#/chart/${chart.id}`);
    expect(within(bar).getByRole("button", { name: "Menu" })).toBeTruthy();
    expect(document.title).toBe(`Practice · ${chart.title} · Barline`);
  });

  it("lists the days newest first under one total line, and follows passes and account days while open", () => {
    applyRemotePracticeDay(localStorage, row("2026-09-01", { chartId: chart.id, passes: 12, bpmLow: 88, bpmHigh: 96, bpmLast: 92, seconds: 360 }));
    applyRemotePracticeDay(localStorage, row("2026-09-03", { chartId: chart.id, passes: 20, bpmLow: 80, bpmHigh: 92, bpmLast: 92, seconds: 600 }));
    applyRemotePracticeDay(localStorage, row("2026-09-03", { chartId: "another", passes: 99 })); // another chart's day is not shown
    render(<PracticeScreen chart={chart} today={TODAY} />);
    expect(screen.getByText("32 passes over 2 days, 80 to 96 bpm.")).toBeTruthy();
    const lines = () => within(screen.getByRole("list", { name: "Practice days" })).getAllByRole("listitem").map((li) => li.textContent);
    expect(lines()).toEqual([
      "Yesterday, 20 passes, 80 to 92 bpm, 10 min",
      "Tuesday 1 Sep, 12 passes, 88 to 96 bpm, 6 min, finished at 92",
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
      expect(screen.getByText("8 passes over 1 day, 80 to 96 bpm.")).toBeTruthy();
      expect(within(screen.getByRole("list", { name: "Practice days" })).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Yesterday, 8 passes, 80 to 96 bpm, 4 min, finished at 92"]);
      // The same device's row arriving again (a re-pushed copy) changes nothing.
      act(() => { applyRemotePracticeDay(localStorage, rows.a!); });
      expect(screen.getByText("8 passes over 1 day, 80 to 96 bpm.")).toBeTruthy();
      unmount();
    }
  });
});
