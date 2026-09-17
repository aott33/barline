import { describe, expect, it } from "vitest";
import type { PracticeDaySummary } from "../settings";
import { BAND_STARTS, RETURNING_AFTER_DAYS, WEEKS_CAPTION, WEEKS_HEADING, WEEKS_LOGGED_LINE, WINDOW_DAYS, bandOf, dayCells, daysWithAnything, lastPractice, returningLine, tempoMoves, weekdayLabels, weekdayRows, weeksAriaLabel, weeksSummary, windowDays } from "./eightWeeks";

const TODAY = "2026-09-09"; // a Wednesday
const row = (chartId: string, day: string, over: Partial<PracticeDaySummary> = {}): PracticeDaySummary =>
  ({ chartId, day, passes: 14, seconds: 360, bpmLow: 88, bpmHigh: 96, bpmLast: 96, logged: false, lastAt: 1, ...over });
const timed = (chartId: string, day: string, seconds: number): PracticeDaySummary =>
  row(chartId, day, { passes: 0, seconds, bpmLow: null, bpmHigh: null, bpmLast: null });
const tapped = (chartId: string, day: string): PracticeDaySummary =>
  row(chartId, day, { passes: 0, seconds: 0, bpmLow: null, bpmHigh: null, bpmLast: null, logged: true });

describe("the eight week window", () => {
  it("is 56 days ending today, oldest first, across a month end", () => {
    const days = windowDays(TODAY);
    expect(days).toHaveLength(WINDOW_DAYS);
    expect(days[0]).toBe("2026-07-16");
    expect(days[days.length - 1]).toBe(TODAY);
    expect(days.indexOf("2026-07-31")).toBe(15);
    expect(days.indexOf("2026-08-01")).toBe(16);
  });

  it("lays out seven rows of eight weeks with today bottom right and true weekday names down the side", () => {
    const rows = weekdayRows(dayCells([], TODAY));
    expect(rows).toHaveLength(7);
    for (const r of rows) expect(r).toHaveLength(8);
    expect(rows[6]![7]!.day).toBe(TODAY);
    expect(rows[0]![0]!.day).toBe("2026-07-16");
    // Down the first column the days run in order; along the bottom row they step by a week.
    expect(rows.map((r) => r[0]!.day)).toEqual(["2026-07-16", "2026-07-17", "2026-07-18", "2026-07-19", "2026-07-20", "2026-07-21", "2026-07-22"]);
    expect(rows[6]!.map((c) => c.day)).toEqual(["2026-07-22", "2026-07-29", "2026-08-05", "2026-08-12", "2026-08-19", "2026-08-26", "2026-09-02", TODAY]);
    expect(weekdayLabels(TODAY)).toEqual(["Thursday", "Friday", "Saturday", "Sunday", "Monday", "Tuesday", "Wednesday"]);
    expect(weekdayLabels("2026-09-13")).toEqual(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);
  });
});

describe("what a day's square is", () => {
  it("bands minutes on an absolute scale, full heat at thirty, and never below one minute", () => {
    expect(BAND_STARTS).toEqual([1, 10, 20, 30]);
    expect([0.5, 1, 9, 10, 19, 20, 29, 30, 90].map(bandOf)).toEqual([1, 1, 1, 2, 2, 3, 3, 4, 4]);
    const cells = dayCells([
      row("a", "2026-09-09", { seconds: 30 }),         // half a minute of passes still reads as 1 min
      timed("a", "2026-09-08", 9 * 60 + 20),           // 9 min
      timed("a", "2026-09-07", 10 * 60),               // 10 min
      timed("a", "2026-09-06", 29 * 60 + 20),          // 29 min
      timed("a", "2026-09-05", 30 * 60),               // 30 min
      timed("a", "2026-09-04", 90 * 60),               // a long Sunday does not move the scale
    ], TODAY);
    const at = (day: string) => cells.find((c) => c.day === day)!;
    expect(at("2026-09-09")).toEqual({ day: "2026-09-09", kind: "practised", minutes: 1, band: 1 });
    expect(at("2026-09-08").band).toBe(1);
    expect(at("2026-09-07").band).toBe(2);
    expect(at("2026-09-06").band).toBe(3);
    expect(at("2026-09-05").band).toBe(4);
    expect(at("2026-09-04")).toMatchObject({ minutes: 90, band: 4 });
  });

  it("adds the charts of one day together, since the square is the day", () => {
    const cells = dayCells([timed("a", "2026-09-09", 6 * 60), timed("b", "2026-09-09", 4 * 60)], TODAY);
    expect(cells[cells.length - 1]).toMatchObject({ minutes: 10, band: 2 });
  });

  it("keeps a day logged by hand off the scale, and lets a measurement on the same day win", () => {
    const cells = dayCells([tapped("a", "2026-09-08"), tapped("a", "2026-09-07"), timed("b", "2026-09-07", 60)], TODAY);
    const at = (day: string) => cells.find((c) => c.day === day)!;
    expect(at("2026-09-08")).toEqual({ day: "2026-09-08", kind: "logged", minutes: 0, band: 0 });
    expect(at("2026-09-07")).toMatchObject({ kind: "practised", band: 1 });
    expect(at("2026-09-09")).toEqual({ day: "2026-09-09", kind: "empty", minutes: 0, band: 0 });
  });

  it("ignores days outside the window and counts days with anything on them, taps included", () => {
    const cells = dayCells([row("a", "2026-07-15"), row("a", "2026-07-16"), tapped("b", "2026-08-01"), row("a", "2026-09-10")], TODAY);
    expect(cells.filter((c) => c.kind !== "empty").map((c) => c.day)).toEqual(["2026-07-16", "2026-08-01"]);
    expect(daysWithAnything(cells)).toBe(2);
  });
});

describe("how the tempo moved", () => {
  it("compares the finishing tempo of the first played day to the last, per chart, most recent chart first", () => {
    const moves = tempoMoves([
      row("a", "2026-08-01", { bpmLast: 80, lastAt: 10 }),
      row("a", "2026-09-01", { bpmLast: 96, lastAt: 20 }),
      row("a", "2026-09-09", { bpmLast: 92, bpmHigh: 100, lastAt: 30, passes: 4 }),
      row("b", "2026-09-08", { bpmLast: 70, lastAt: 40, passes: 2 }),
      timed("c", "2026-09-09", 600),             // the timer knows no tempo
      row("d", "2026-07-01", { bpmLast: 60 }),   // before the window
    ], TODAY);
    expect(moves.map((m) => m.chartId)).toEqual(["b", "a"]);
    expect(moves[1]).toEqual({ chartId: "a", from: 80, to: 92, playedDays: 3, passes: 32, lastAt: 30, firstDay: "2026-08-01", lastDay: "2026-09-09" });
    expect(moves[0]).toMatchObject({ from: 70, to: 70, playedDays: 1, passes: 2 });
  });
});

describe("when the drummer last practised", () => {
  it("names the latest day, the chart last touched on it and the tempo it ended at, from any window", () => {
    expect(lastPractice([], TODAY)).toBeNull();
    expect(lastPractice([row("a", "2026-09-09", { lastAt: 5 }), row("b", "2026-09-09", { lastAt: 9, bpmLast: 84 })], TODAY))
      .toEqual({ day: "2026-09-09", daysAgo: 0, chartId: "b", bpmLast: 84 });
    expect(lastPractice([row("a", "2026-06-01", { bpmLast: 88 }), tapped("b", "2026-05-01")], TODAY))
      .toEqual({ day: "2026-06-01", daysAgo: 100, chartId: "a", bpmLast: 88 });
    expect(lastPractice([tapped("b", "2026-09-01")], TODAY)).toEqual({ day: "2026-09-01", daysAgo: 8, chartId: "b", bpmLast: null });
  });
});

const title = (id: string) => ({ a: "Money beat", b: "Four on the floor", c: "Eight on a hand" })[id] ?? id;
const summary = (rows: PracticeDaySummary[]) => weeksSummary(dayCells(rows, TODAY), rows, TODAY, title);

describe("the sentence under the squares", () => {
  it("names the days and how one chart moved, first finish to last, either way round", () => {
    expect(summary([row("a", "2026-08-01", { bpmLast: 72 }), row("a", "2026-09-09", { bpmLast: 88 })])).toBe("2 days practiced. Money beat went from 72 to 88 bpm.");
    expect(summary([row("a", "2026-08-01", { bpmLast: 88 }), row("a", "2026-09-09", { bpmLast: 80 })])).toBe("2 days practiced. Money beat went from 88 to 80 bpm.");
  });

  it("picks the chart with the most played days, then the most recent, and counts the others that changed", () => {
    const rows = [
      row("a", "2026-08-01", { bpmLast: 72, lastAt: 1 }), row("a", "2026-08-10", { bpmLast: 80, lastAt: 2 }), row("a", "2026-09-01", { bpmLast: 88, lastAt: 3 }),
      row("b", "2026-09-08", { bpmLast: 100, lastAt: 8 }), row("b", "2026-09-09", { bpmLast: 104, lastAt: 9, passes: 200 }),
      tapped("c", "2026-09-05"),
    ];
    expect(summary(rows)).toBe("6 days practiced. Money beat went from 72 to 88 bpm, and 1 other chart changed tempo.");
    // A tie on days goes to the chart played most recently, whatever the pass counts.
    rows.push(row("b", "2026-08-20", { bpmLast: 96, lastAt: 0 }));
    expect(summary(rows)).toBe("7 days practiced. Four on the floor went from 96 to 104 bpm, and 1 other chart changed tempo.");
    rows.push(row("c", "2026-09-06", { bpmLast: 60, lastAt: 5 }), row("c", "2026-09-07", { bpmLast: 64, lastAt: 6 }));
    expect(summary(rows)).toBe("9 days practiced. Four on the floor went from 96 to 104 bpm, and 2 other charts changed tempo.");
  });

  it("says held when nothing moved over two or more days, is at after a single day, and prefers a held chart", () => {
    expect(summary([row("a", "2026-09-01", { bpmLast: 84 }), row("a", "2026-09-09", { bpmLast: 84 })])).toBe("2 days practiced. Money beat held at 84 bpm.");
    expect(summary([row("a", "2026-09-09", { bpmLast: 84 })])).toBe("1 day practiced. Money beat is at 84 bpm.");
    expect(summary([row("b", "2026-09-09", { bpmLast: 100, lastAt: 9 }), row("a", "2026-09-01", { bpmLast: 84, lastAt: 1 }), row("a", "2026-09-08", { bpmLast: 84, lastAt: 2 })]))
      .toBe("3 days practiced. Money beat held at 84 bpm.");
  });

  it("falls back to the timer's minutes, then to logged by hand, and says nothing for an empty window", () => {
    expect(summary([timed("a", "2026-09-09", 12 * 60), timed("b", "2026-09-02", 8 * 60), tapped("c", "2026-09-01")])).toBe("3 days practiced, 20 min on the timer.");
    expect(summary([timed("a", "2026-09-09", 12 * 60)])).toBe("1 day practiced, 12 min on the timer.");
    expect(summary([tapped("a", "2026-09-09"), tapped("a", "2026-09-08")])).toBe("2 days practiced, logged by hand.");
    expect(summary([tapped("a", "2026-09-09")])).toBe("1 day practiced, logged by hand.");
    expect(summary([])).toBeNull();
    expect(summary([row("a", "2026-07-15")])).toBeNull();
  });

  it("never uses a denominator, a zero, or the coach's banned words, anywhere in the copy", () => {
    const all = [
      WEEKS_HEADING, WEEKS_CAPTION, WEEKS_LOGGED_LINE, weeksAriaLabel(22),
      summary([row("a", "2026-08-01", { bpmLast: 72 }), row("a", "2026-09-09", { bpmLast: 88 })])!,
      summary([tapped("a", "2026-09-09")])!,
      returningLine([row("a", "2026-08-01", { bpmLast: 96 })], TODAY, title)!,
      returningLine([tapped("a", "2026-08-01")], TODAY, title)!,
    ].join(" ");
    expect(all).not.toMatch(/\bof 56\b|%|\b0 days\b|\bmissed\b|\bstreak\b|\bbroken\b|\bgoal\b|\u2014/i);
    // The grid is the screen now, so its label says how the record is reached rather than pointing at a list that is gone.
    expect(weeksAriaLabel(22)).toBe("Squares for the last eight weeks, one per day, 22 days practiced. Each day with practice on it is a button that opens that day.");
    expect(WEEKS_CAPTION).toBe("One square a day, today at the bottom right. Tap a square to see what you played.");
    expect(WEEKS_LOGGED_LINE).toBe("A day you logged by hand is outlined, not filled.");
    // The label counts days, so a window with nothing in it would count zero. It never reaches anybody: the screen
    // draws no grid in that state, and says where the record is instead (PracticeAllScreen.test.tsx).
    expect(weeksAriaLabel(0)).toContain("0 days");
  });
});

describe("coming back after a gap", () => {
  it("names the tempo you left at from fourteen days, the chart last touched, and nothing sooner or with today on the record", () => {
    expect(RETURNING_AFTER_DAYS).toBe(14);
    expect(returningLine([row("a", "2026-08-26", { bpmLast: 96 })], TODAY, title)).toBe("Last time you finished Money beat at 96 bpm. Start a little under that.");
    expect(returningLine([row("a", "2026-08-27", { bpmLast: 96 })], TODAY, title)).toBeNull();
    expect(returningLine([row("a", "2026-06-01", { bpmLast: 96, lastAt: 1 }), row("b", "2026-06-01", { bpmLast: 70, lastAt: 2 })], TODAY, title))
      .toBe("Last time you finished Four on the floor at 70 bpm. Start a little under that.");
    expect(returningLine([row("a", "2026-06-01", { bpmLast: 96 }), tapped("b", "2026-09-09")], TODAY, title)).toBeNull();
    expect(returningLine([], TODAY, title)).toBeNull();
  });

  it("has no tempo to name after a timer or a tap, and says so", () => {
    expect(returningLine([timed("c", "2026-08-01", 600)], TODAY, title)).toBe("Last time was Eight on a hand. Start at a tempo you can play clean.");
    expect(returningLine([tapped("c", "2026-08-01")], TODAY, title)).toBe("Last time was Eight on a hand. Start at a tempo you can play clean.");
  });
});
