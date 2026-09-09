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
