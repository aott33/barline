// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { CHARTS, chartMeta, findChart } from "../charts";
import { AFTER_FIRST_MONTH_ID, FIRST_MONTH } from "../firstMonth";
import { FIRST_MONTH_LIST, FIRST_MONTH_LIST_ID } from "../lists";
import { applyRemoteChartSettings, noteListOpened, recordPass } from "../settings";
import { LIST_GONE, ListScreen } from "./ListScreen";

beforeEach(() => { localStorage.clear(); });
afterEach(cleanup);

const T0 = Date.UTC(2026, 8, 1, 12);
const rows = () => within(screen.getByRole("list", { name: "Your first month, in order" })).getAllByRole("listitem");

describe("ListScreen on Your first month", () => {
  it("names the list, says the coach's sentence, and lists the twelve in order with a number, the title and the line on what is new", () => {
    render(<ListScreen id={FIRST_MONTH_LIST_ID} charts={CHARTS} />);
    expect(document.title).toBe("Your first month · Bar Line");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your first month");
    expect(document.querySelector(".chart-list__intro")!.textContent).toBe(FIRST_MONTH_LIST.intro);
    // Back is the library, the page's parent, whichever chart it was opened from.
    expect(within(document.querySelector<HTMLElement>(".appbar")!).getByRole("link", { name: "Library" }).getAttribute("href")).toBe("/");
    const items = rows();
    expect(items).toHaveLength(12);
    items.forEach((li, i) => {
      const id = FIRST_MONTH[i]!;
      const link = within(li).getByRole("link");
      expect(link.getAttribute("href")).toBe(`/chart/${id}`);
      expect(li.querySelector(".chart-list__num")!.textContent).toBe(String(i + 1));
      expect(li.querySelector(".chart-list__name")!.textContent).toBe(findChart(CHARTS, id)!.title);
      expect(li.querySelector(".chart-list__line")!.textContent).toBe(FIRST_MONTH_LIST.lines![id]);
      // No ticks, no done, no dates: a place, not a report.
      expect(li.textContent).not.toMatch(/done|✓|%/i);
    });
    // After the month: the ride beat, unnumbered, under its own small heading.
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("After the month");
    const after = within(screen.getByRole("list", { name: "After the month" })).getAllByRole("listitem");
    expect(after).toHaveLength(1);
    expect(within(after[0]!).getByRole("link").getAttribute("href")).toBe(`/chart/${AFTER_FIRST_MONTH_ID}`);
    expect(after[0]!.querySelector(".chart-list__num")).toBeNull();
    expect(after[0]!.querySelector(".chart-list__line")!.textContent).toBe(FIRST_MONTH_LIST.after!.line);
  });

  it("marks chart 1 here before any chart has opened, then the chart opened last, following the chart screen", () => {
    render(<ListScreen id={FIRST_MONTH_LIST_ID} charts={CHARTS} />);
    const here = () => rows().filter((li) => li.classList.contains("is-here"));
    expect(here()).toHaveLength(1);
    expect(here()[0]).toBe(rows()[0]);
    expect(here()[0]!.querySelector(".chart-list__here")!.textContent).toBe("here");
    expect(within(here()[0]!).getByRole("link").getAttribute("aria-current")).toBe("step");
    act(() => { noteListOpened(localStorage, FIRST_MONTH_LIST_ID, FIRST_MONTH[7]!); });
    expect(here()[0]).toBe(rows()[7]);
    // Going back to chart 7 is a place too; the page never says you are past something.
    act(() => { noteListOpened(localStorage, FIRST_MONTH_LIST_ID, FIRST_MONTH[6]!); });
    expect(here()[0]).toBe(rows()[6]);
    expect(document.querySelectorAll(".chart-list__here")).toHaveLength(1);
  });

  it("traces the tempo a practiced chart was left at, in muted type, and nothing on the rest", () => {
    const fourth = findChart(CHARTS, FIRST_MONTH[3]!)!;
    recordPass(localStorage, fourth.id, { seconds: 30, bpm: 84, at: T0 }, () => T0);
    render(<ListScreen id={FIRST_MONTH_LIST_ID} charts={CHARTS} />);
    expect(document.querySelectorAll(".chart-list__trace")).toHaveLength(1);
    expect(rows()[3]!.querySelector(".chart-list__trace")!.textContent).toBe(`last at ${chartMeta(fourth).bpm} bpm`);
    // The saved tempo is where the slider was left, the number the Continue card shows too.
    act(() => { applyRemoteChartSettings(localStorage, { chartId: fourth.id, bpm: 72, loop: null, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 2 }); });
    expect(rows()[3]!.querySelector(".chart-list__trace")!.textContent).toBe("last at 72 bpm");
    // A pass on another chart in the month adds its trace while the page is open.
    act(() => { recordPass(localStorage, FIRST_MONTH[0]!, { seconds: 30, bpm: 80, at: T0 }, () => T0); });
    expect(document.querySelectorAll(".chart-list__trace")).toHaveLength(2);
  });

  it("keeps a chart's number when it is missing from the charts on hand, so the lines that name a number still read", () => {
    render(<ListScreen id={FIRST_MONTH_LIST_ID} charts={CHARTS.filter((c) => c.id !== FIRST_MONTH[7])} />);
    const items = rows();
    expect(items).toHaveLength(12);
    expect(items[7]!.querySelector(".chart-list__name")!.textContent).toBe("A chart no longer here");
    expect(items[8]!.querySelector(".chart-list__num")!.textContent).toBe("9");
  });

  it("says a list is no longer here for an id it does not know, with the way back", () => {
    render(<ListScreen id="month-two" charts={CHARTS} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(LIST_GONE);
    expect(document.title).toBe(`${LIST_GONE} · Bar Line`);
    expect(screen.getByRole("link", { name: "Go to the library" }).getAttribute("href")).toBe("/");
    expect(screen.queryByRole("list")).toBeNull();
  });
});
