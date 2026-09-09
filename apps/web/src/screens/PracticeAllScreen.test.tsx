// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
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
    expect(screen.getByRole("heading", { level: 1, name: "Practice" })).toBeTruthy();
    expect(screen.getByText(PRACTICE_ALL_EMPTY)).toBeTruthy();
    expect(document.title).toBe("Practice · Barline");
  });

  it("groups the days newest first with one line per chart, the past week summed above, and follows new practice while open", () => {
    applyRemotePracticeDay(localStorage, row(a.id, "2026-09-09", { lastAt: 5 }));
    applyRemotePracticeDay(localStorage, row(b.id, "2026-09-09", { passes: 6, seconds: 240, bpmLow: 80, bpmHigh: 84, bpmLast: 84, lastAt: 9 }));
    applyRemotePracticeDay(localStorage, row(a.id, "2026-09-01", { passes: 0, seconds: 600, bpmLow: null, bpmHigh: null, bpmLast: null }));
    applyRemotePracticeDay(localStorage, row(b.id, "2026-08-20", { passes: 0, seconds: 0, bpmLow: null, bpmHigh: null, bpmLast: null, logged: true }));
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    // The week: today only counts, once, across both charts. The 1 September row is eight days back.
    expect(screen.getByText("Past week: 1 day practiced, 20 passes, 10 min.")).toBeTruthy();
    const heads = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(heads).toEqual(["Today", "Tuesday 1 Sep", "Thursday 20 Aug"]);
    const today = within(screen.getByRole("heading", { level: 2, name: "Today" }).parentElement!);
    // Within a day the most recent activity first, each line the chart then what the day knows.
    expect(today.getAllByRole("link").map((l) => l.textContent)).toEqual([`${b.title}, 6 passes, 80 to 84 bpm, 4 min`, `${a.title}, 14 passes, 88 to 96 bpm, 6 min`]);
    expect(today.getAllByRole("link")[0]!.getAttribute("href")).toBe(`#/chart/${b.id}/practice`);
    expect(screen.getByText(`${a.title}, 10 min on the timer`)).toBeTruthy();
    expect(screen.getByText(`${b.title}, logged by hand`)).toBeTruthy();
    // A tap on a third chart today appears at once.
    const c = CHARTS[2]!;
    act(() => { logPracticeDay(localStorage, c.id, new Date(2026, 8, 9, 12).getTime()); });
    expect(screen.getByText(`${c.title}, logged by hand`)).toBeTruthy();
  });

  it("names one of the drummer's own charts by its title, and a chart that is gone as that", () => {
    const mine = createMyChart(localStorage, () => 1)!;
    applyRemotePracticeDay(localStorage, row(mine.chart.id, "2026-09-09"));
    applyRemotePracticeDay(localStorage, row("gone-chart", "2026-09-08"));
    render(<PracticeAllScreen charts={CHARTS} today={TODAY} />);
    expect(screen.getByText(`${mine.chart.title}, 14 passes, 88 to 96 bpm, 6 min`)).toBeTruthy();
    expect(screen.getByText("A chart no longer here, 14 passes, 88 to 96 bpm, 6 min")).toBeTruthy();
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
