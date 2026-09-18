// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { Chart } from "@barline/chart-schema";
import type { AccountState } from "../sync/useAccount";
import { CHARTS } from "../charts";
import { FINDER_QUESTIONS, PAD_ANSWER, matchesAnswer, rankCharts } from "../finder";
import { readFinderAnswers, readFinderPad, saveFinderAnswers, saveFinderPad } from "../settings";
import { OUTBOX_KEY, readOutbox } from "../sync/engine";

const fake = vi.hoisted(() => ({ state: null as unknown as AccountState }));
vi.mock("../sync/useAccount", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sync/useAccount")>()),
  useAccount: () => [fake.state, {}] as const,
}));

import { Finder, startingOnly } from "./Finder";
import { FIRST_MONTH_START } from "../firstMonth";
import { newChartDocument, saveMyChart } from "../myCharts";

const base: AccountState = { status: "signed_out", user: null, email: "", codeSentAt: null, error: null, sync: "off", lastSyncedAt: null, handover: null };

const [LEVEL, FOCUS, GENRE] = FINDER_QUESTIONS;

/** A one-bar chart of quarter notes on the drums named, tagged as given. */
const played = (id: string, title: string, drums: string[], tags: Chart["tags"]): Chart => ({
  schemaVersion: "1.0", id, title, tags,
  bars: [{ voices: [{ stem: "up", events: drums.map((drum) => ({ dur: "1/4", notes: [{ drum }] })) }] }],
});

const titles = () => screen.getAllByRole("listitem").map((li) => within(li).getByRole("link").textContent ?? "");
/** A folded question, by the name a screen reader hears: "Level, A basic beat, Change". */
const row = (name: string) => screen.getByRole("button", { name });
const heading = () => document.querySelector<HTMLElement>(".finder__count")!.textContent;
const bar = () => document.querySelector<HTMLElement>(".finder__bar")!;
/** The open question's footer row: Clear on the left, and the button that moves the flow on. */
const foot = () => document.querySelector<HTMLElement>(".finder__foot")!;
const onwards = () => within(foot()).getByRole("button", { name: /^(Skip this question|Next: |See the charts)/ });
/**
 * The shape of the open question, which must not change when an answer is chosen: its own row
 * (M3-144, the filter sheet's shape), the question, the answers, the footer.
 */
const shape = () => Array.from(document.querySelector(".finder__q")!.children).map((e) => e.tagName + "." + e.className);
const status = () => screen.getByRole("status");

/**
 * jsdom lays nothing out, so the screen is told the page scrolls, where the results heading sits
 * and where the block of questions sits. The defaults are the measurements from a browser at
 * 390x844 with three answers folded: the questions block 148px tall just under the app bar, and
 * the count heading below the fold until something folds.
 */
let resultsTop = 900;
let questionsTop = 127;
let headingTop = 127;
const scrolledTo = (top: number) => {
  resultsTop = top;
  fireEvent.scroll(window);
};
/** The one case where folding shortens the page enough that the browser leaves the rows clipped. */
const foldedUnderTheAppBar = () => { questionsTop = 12; };
/** A question that opens off the bottom of the screen, which is the only time opening one scrolls. */
const opensOffScreen = () => { headingTop = 900; };
/** Which elements the screen scrolled to, in order, so a test can say the page did not move. */
const scrolledInto = () => (Element.prototype.scrollIntoView as unknown as { mock: { instances: Element[] } }).mock.instances.map((e) => e.className);

beforeEach(() => {
  fake.state = base;
  localStorage.clear();
  history.replaceState(null, "", "/find");
  resultsTop = 900;
  questionsTop = 127;
  headingTop = 127;
  Object.defineProperty(document.documentElement, "scrollHeight", { configurable: true, value: 2000 });
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const top = this.classList.contains("finder__count") ? resultsTop
      : this.classList.contains("finder__questions") ? questionsTop
      : this.classList.contains("picker__ask") ? headingTop : 0;
    const bottom = this.classList.contains("finder__questions") ? questionsTop + 148 : 0;
    return { top, bottom, left: 0, right: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  });
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("Finder questions", () => {
  it("opens on one screen: the first question, the other two folded, and the list already under them", () => {
    render(<Finder charts={CHARTS} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Help me choose");
    expect(screen.getByText("Three questions, tap what fits. Skip any of them.")).toBeTruthy();
    // Question 1 is open, with its options; the rest are one row each, and an unanswered one reads Any.
    expect(screen.getByRole("heading", { level: 2, name: LEVEL!.text })).toBeTruthy();
    const group = screen.getByRole("group", { name: LEVEL!.text });
    for (const option of LEVEL!.options) expect(within(group).getByRole("button", { name: option.label })).toBeTruthy();
    expect(row("Focus, Any, Choose").getAttribute("aria-expanded")).toBe("false");
    expect(row("Music, Any, Choose")).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: FOCUS!.text })).toBeNull();
    // The results are there from the first paint, so someone who would rather just scroll can.
    expect(heading()).toBe(`${CHARTS.length} charts`);
    expect(screen.getByText("Every chart, easiest first.")).toBeTruthy();
    expect(titles().length).toBe(CHARTS.length);
  });

  it("renders every question and its answers from the taxonomy, one open at a time", () => {
    render(<Finder charts={CHARTS} />);
    fireEvent.click(row("Focus, Any, Choose"));
    // Opening one folds the other: exactly one question is expanded at any moment.
    expect(screen.getByRole("heading", { level: 2, name: FOCUS!.text })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: LEVEL!.text })).toBeNull();
    expect(row("Level, Any, Choose")).toBeTruthy();
    for (const option of FOCUS!.options) expect(screen.getByRole("button", { name: option.label })).toBeTruthy();
    fireEvent.click(row("Music, Any, Choose"));
    for (const option of GENRE!.options) expect(screen.getByRole("button", { name: option.label })).toBeTruthy();
    expect(row("Focus, Any, Choose")).toBeTruthy();
  });

  it("renders the hint under each level answer, as a description rather than part of the name", () => {
    render(<Finder charts={CHARTS} />);
    for (const option of LEVEL!.options) expect(screen.getByText(option.hint!)).toBeTruthy();
    const option = screen.getByRole("button", { name: "A basic beat" });
    expect(document.getElementById(option.getAttribute("aria-describedby")!)!.textContent)
      .toBe("hi-hat, kick and snare, kept going for a whole song");
  });

  it("takes one answer on level and focus, and more than one on genre, writing every tap to the device", () => {
    render(<Finder charts={CHARTS} />);
    // Every option is a pressable button: tapping the chosen one again takes it off, which is not what a radio does.
    fireEvent.click(screen.getByRole("button", { name: "A basic beat" }));
    expect(readFinderAnswers(localStorage)).toEqual({ level: ["A basic beat"] });
    // The question stays open and the card stays where it was, wearing the answer.
    expect(screen.getByRole("button", { name: "A basic beat" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Beats and fills" }));
    expect(readFinderAnswers(localStorage)).toEqual({ level: ["Beats and fills"] });
    expect(screen.getByRole("button", { name: "A basic beat" }).getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(row("Music, Any, Choose"));
    fireEvent.click(screen.getByRole("button", { name: "Rock and pop" }));
    fireEvent.click(screen.getByRole("button", { name: "Funk and soul" }));
    expect(screen.getByRole("button", { name: "Rock and pop" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Funk and soul" }).getAttribute("aria-pressed")).toBe("true");
    expect(readFinderAnswers(localStorage).genre).toEqual(["Rock and pop", "Funk and soul"]);
    expect(screen.queryByRole("radio")).toBeNull();
    expect(screen.queryByRole("radiogroup")).toBeNull();
    // A question that takes more than one answer stays open: there may be a second style.
    expect(screen.getByRole("heading", { level: 2, name: GENRE!.text })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Rock and pop" }));
    expect(readFinderAnswers(localStorage).genre).toEqual(["Funk and soul"]);
  });

  it("chooses an answer without folding the question or changing the shape of the block", () => {
    render(<Finder charts={CHARTS} />);
    const before = shape();
    fireEvent.click(screen.getByRole("button", { name: "A basic beat" }));
    // The question is still open, with the same three parts in it, and the option that was tapped is
    // still there wearing its answer. Nothing folded, nothing opened, and the intro line stayed put.
    expect(screen.getByRole("heading", { level: 2, name: LEVEL!.text })).toBeTruthy();
    expect(screen.queryByRole("heading", { level: 2, name: FOCUS!.text })).toBeNull();
    expect(row("Focus, Any, Choose")).toBeTruthy();
    expect(shape()).toEqual(before);
    expect(screen.getByText("Three questions, tap what fits. Skip any of them.")).toBeTruthy();
    // Nothing was destroyed, so the screen moves focus nowhere by hand: in a browser it stays on the
    // button that was pressed and a screen reader hears it flip to selected. A jsdom click does not
    // focus anything, so what is checked here is that nothing was moved.
    expect(document.activeElement).toBe(document.body);
    // The footer row was there before the answer and is there after it, so nothing below it moved.
    expect(within(foot()).getByRole("button", { name: "Clear" })).toBeTruthy();
  });

  it("moves on only when the footer button is tapped, which folds this question and opens the next", () => {
    render(<Finder charts={CHARTS} />);
    // With nothing chosen the same button is the way past the question.
    expect(onwards().textContent).toBe("Skip this question");
    fireEvent.click(screen.getByRole("button", { name: "A basic beat" }));
    // Chosen, it names the question it will open.
    expect(onwards().textContent).toBe("Next: what to work on");
    fireEvent.click(onwards());
    expect(row("Level, A basic beat, Change")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: FOCUS!.text })).toBeTruthy();
    // Focus lands on the heading of the question that opened, which is what the button promised.
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: FOCUS!.text }));
    // The block that opens leads with its own row, the way the filter sheet's open row does, then
    // the question, then the answers, and the footer row is the last thing in it, so the control
    // that was tapped is at the end of the block. jsdom lays nothing out, so what lands under the
    // finger is measured in a browser at 390x844 and recorded in the screen brief.
    const blocks = Array.from(document.querySelector(".finder__questions")!.children);
    expect(blocks.map((b) => b.tagName)).toEqual(["BUTTON", "SECTION", "BUTTON"]);
    expect(shape()).toEqual([
      "BUTTON.finder__answered picker__row is-open",
      "H2.picker__ask",
      "DIV.picker__options",
      "DIV.finder__foot",
    ]);
    expect(blocks[1]!.lastElementChild!.className).toBe("finder__foot");

    // Skipping a question folds it with no answer and opens the next one all the same.
    expect(onwards().textContent).toBe("Skip this question");
    fireEvent.click(onwards());
    expect(row("Focus, Any, Choose")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: GENRE!.text })).toBeTruthy();
  });

  it("ends the last question by folding every question, so the list gets the screen", () => {
    saveFinderAnswers(localStorage, { level: ["A basic beat"], focus: ["My feet"] });
    render(<Finder charts={CHARTS} />);
    fireEvent.click(row("Music, Any, Choose"));
    expect(onwards().textContent).toBe("See the charts");
    fireEvent.click(screen.getByRole("button", { name: "Latin and reggae" }));
    // Still See the charts, because there is no question after this one to name.
    expect(onwards().textContent).toBe("See the charts");
    fireEvent.click(onwards());
    // The pass is over, so the form above the list is three rows: the one that was open included,
    // wearing the answer that was just given.
    expect(document.querySelectorAll(".finder__q").length).toBe(0);
    expect(Array.from(document.querySelectorAll(".finder__answered")).map((e) => e.getAttribute("aria-label")))
      .toEqual(["Level, A basic beat, Change", "Focus, My feet, Change", "Music, Latin and reggae, Change"]);
    expect(document.activeElement).toBe(document.querySelector(".finder__count"));
    // The heading was below the fold, so the page is taken to it; in a browser at 390x844 the fold
    // alone is enough and the page does not move at all, which the screen brief measures.
    expect(scrolledInto()).toEqual(["finder__count"]);
    // The list is still the list for those answers: folding is a change to the form, not the filter.
    expect(readFinderAnswers(localStorage)).toEqual({ level: ["A basic beat"], focus: ["My feet"], genre: ["Latin and reggae"] });
    expect(titles().length).toBe(rankCharts(CHARTS, readFinderAnswers(localStorage)).charts.length);
  });

  it("asks for the list the same way from the bar, because See them and See the charts are one intention", () => {
    saveFinderAnswers(localStorage, { level: ["A basic beat"] });
    render(<Finder charts={CHARTS} />);
    fireEvent.click(row("Focus, Any, Choose"));
    expect(screen.getByRole("heading", { level: 2, name: FOCUS!.text })).toBeTruthy();
    expect(within(bar()).getByRole("button").textContent).toBe("See them");
    fireEvent.click(within(bar()).getByRole("button"));
    expect(document.querySelectorAll(".finder__q").length).toBe(0);
    expect(Array.from(document.querySelectorAll(".finder__answered")).map((e) => e.getAttribute("aria-label")))
      .toEqual(["Level, A basic beat, Change", "Focus, Any, Choose", "Music, Any, Choose"]);
    expect(document.activeElement).toBe(document.querySelector(".finder__count"));
    // Coming back the other way is only a scroll: the form is already three rows and nothing folds.
    scrolledTo(0);
    expect(within(bar()).getByRole("button").textContent).toBe("Change answers");
    fireEvent.click(within(bar()).getByRole("button"));
    expect(document.querySelectorAll(".finder__q").length).toBe(0);
    expect(scrolledInto()).toEqual(["finder__count", "finder__questions picker"]);
  });

  it("folds a question that was never answered to Any, which is what it filters", () => {
    render(<Finder charts={CHARTS} />);
    // Straight to the list from the first question, with nothing chosen anywhere.
    fireEvent.click(within(bar()).getByRole("button", { name: "See them" }));
    expect(Array.from(document.querySelectorAll(".finder__answered")).map((e) => e.getAttribute("aria-label")))
      .toEqual(["Level, Any, Choose", "Focus, Any, Choose", "Music, Any, Choose"]);
    // Any is honest: nothing was filtered, so the list is still the whole catalogue.
    expect(heading()).toBe(`${CHARTS.length} charts`);
    expect(titles().length).toBe(CHARTS.length);
    // The intro line goes, because the tap moved the page; the rows say what it said.
    expect(screen.queryByText("Three questions, tap what fits. Skip any of them.")).toBeNull();
  });

  it("reopens a folded question in place after the list has been asked for, page still", () => {
    saveFinderAnswers(localStorage, { level: ["A basic beat"], focus: ["My feet"] });
    render(<Finder charts={CHARTS} />);
    fireEvent.click(row("Music, Any, Choose"));
    fireEvent.click(onwards());
    (Element.prototype.scrollIntoView as ReturnType<typeof vi.fn>).mockClear();
    // The count heading is on screen now that the form is three rows, so nothing has to move.
    resultsTop = 343;
    fireEvent.click(row("Level, A basic beat, Change"));
    expect(screen.getByRole("heading", { level: 2, name: LEVEL!.text })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: LEVEL!.text }));
    // The answer is still on it, so changing it is one more tap.
    expect(screen.getByRole("button", { name: "A basic beat" }).getAttribute("aria-pressed")).toBe("true");
    expect(scrolledInto()).toEqual([]);
    // The other two are rows, so only one question is open again.
    expect(row("Focus, My feet, Change")).toBeTruthy();
    expect(row("Music, Any, Choose")).toBeTruthy();
  });

  it("puts the folded rows back below the app bar when the fold shortens the page under a scrolled screen", () => {
    saveFinderAnswers(localStorage, { level: ["A basic beat"], focus: ["My feet"] });
    render(<Finder charts={CHARTS} />);
    fireEvent.click(row("Music, Any, Choose"));
    // Scrolled far enough down that folding leaves the browser holding the page above the rows.
    foldedUnderTheAppBar();
    resultsTop = 228;
    fireEvent.click(onwards());
    // The rows are the way back into a question, so the app bar is not allowed to sit on them.
    expect(scrolledInto()).toEqual(["finder__questions picker"]);
  });

  it("leaves Start over as the way back to an open question once everything is folded", () => {
    saveFinderAnswers(localStorage, { level: ["A basic beat"], focus: ["My feet"], genre: ["Latin and reggae"] });
    render(<Finder charts={CHARTS} />);
    // Everything folded, so there is no Clear on the screen: it belongs to the question it clears,
    // which is one tap away on the row.
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
    fireEvent.click(row("Level, A basic beat, Change"));
    expect(within(foot()).getByRole("button", { name: "Clear" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(readFinderAnswers(localStorage)).toEqual({});
    expect(screen.getByRole("heading", { level: 2, name: LEVEL!.text })).toBeTruthy();
    expect(row("Focus, Any, Choose")).toBeTruthy();
  });

  it("never scrolls the page out from under the finger: every focus move is preventScroll", () => {
    const moved: { on: string; preventScroll: unknown }[] = [];
    const real = HTMLElement.prototype.focus;
    vi.spyOn(HTMLElement.prototype, "focus").mockImplementation(function (this: HTMLElement, options?: FocusOptions) {
      moved.push({ on: this.className, preventScroll: options?.preventScroll });
      real.call(this, options);
    });
    render(<Finder charts={CHARTS} />);
    fireEvent.click(screen.getByRole("button", { name: "A basic beat" }));
    fireEvent.click(onwards());
    fireEvent.click(screen.getByRole("button", { name: "My feet" }));
    fireEvent.click(screen.getByRole("button", { name: "Clear" }));
    fireEvent.click(onwards());
    fireEvent.click(row("Level, A basic beat, Change"));
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(moved.length).toBeGreaterThan(0);
    for (const move of moved) expect(move, move.on).toMatchObject({ preventScroll: true });
  });

  it("moves focus to the heading of the question that opens, and moves the page only if it is not in view", () => {
    saveFinderAnswers(localStorage, { level: ["A basic beat"] });
    const { unmount } = render(<Finder charts={CHARTS} />);
    fireEvent.click(row("Focus, Any, Choose"));
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: FOCUS!.text }));
    expect((document.activeElement as HTMLElement).tabIndex).toBe(-1);
    // The question that opens takes the space the one above it left, so the page stays where it is.
    expect(scrolledInto()).toEqual([]);
    unmount();

    opensOffScreen();
    render(<Finder charts={CHARTS} />);
    fireEvent.click(row("Focus, Any, Choose"));
    expect(scrolledInto()).toEqual(["picker__ask"]);
  });

  it("clears one answer without folding the question, and the row it folds to reads Any", () => {
    saveFinderAnswers(localStorage, { level: ["A basic beat"], focus: ["My feet"] });
    render(<Finder charts={CHARTS} />);
    fireEvent.click(row("Level, A basic beat, Change"));
    fireEvent.click(within(foot()).getByRole("button", { name: "Clear" }));
    expect(readFinderAnswers(localStorage)).toEqual({ focus: ["My feet"] });
    // Still open, so the options are still there to choose from.
    expect(screen.getByRole("heading", { level: 2, name: LEVEL!.text })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Clear" })).toBeNull();
    // Clear is destroyed by its own tap, so focus goes to the button beside it, where the finger is.
    expect(onwards().textContent).toBe("Skip this question");
    expect(document.activeElement).toBe(onwards());
    fireEvent.click(row("Focus, My feet, Change"));
    expect(row("Level, Any, Choose")).toBeTruthy();
  });

  it("names a question that takes more than one answer by the first two, and counts the rest", () => {
    saveFinderAnswers(localStorage, { genre: ["Rock and pop", "Funk and soul"] });
    const { unmount } = render(<Finder charts={CHARTS} />);
    expect(row("Music, Rock and pop, funk and soul, Change")).toBeTruthy();
    unmount();
    saveFinderAnswers(localStorage, { genre: ["Rock and pop", "Funk and soul", "Jazz and blues"] });
    render(<Finder charts={CHARTS} />);
    expect(row("Music, Rock and pop, funk and soul +1, Change")).toBeTruthy();
  });

  it("carries a named Back link to the library, and is no longer a row in the menu", () => {
    render(<Finder charts={CHARTS} />);
    const appbar = document.querySelector<HTMLElement>(".appbar")!;
    expect(within(appbar).getByRole("link", { name: "Library" }).getAttribute("href")).toBe("/");
    fireEvent.click(within(appbar).getByRole("button", { name: "Menu" }));
    const menu = within(screen.getByRole("dialog"));
    // The row left the menu with M3-139: this is a way into the library, not a place beside it, and
    // it is reached from the library's filter sheet, the first-run card and the empty states now.
    expect(menu.queryByRole("link", { name: "Help me choose" })).toBeNull();
    expect(menu.getByRole("link", { name: "Library" }).getAttribute("aria-current")).toBeNull();
  });

  it("lands on #/find from a bookmark of one of the wizard's routes", () => {
    location.hash = "/find/genre";
    render(<Finder charts={CHARTS} />);
    expect(location.pathname).toBe("/find");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Help me choose");
  });
});

describe("Finder results", () => {
  it("hands Just starting, on its own, to the first chart of Your first month above the list", () => {
    render(<Finder charts={CHARTS} />);
    expect(screen.queryByRole("link", { name: "Start here" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Just starting" }));
    const start = document.querySelector<HTMLElement>(".finder__start")!;
    expect(start.textContent).toContain("Your first month");
    expect(within(start).getByRole("link", { name: "Start here" }).getAttribute("href")).toBe(`/chart/${FIRST_MONTH_START}`);
    // Beside it, quietly, the whole month as a list (M3-135).
    const all = within(start).getByRole("link", { name: "See all twelve" });
    expect(all.getAttribute("href")).toBe("/list/first-month");
    expect(all.className).toBe("finder__all");
    // The list is still there under it.
    expect(titles().length).toBe(rankCharts(CHARTS, { level: ["Just starting"] }).charts.length);
    // A narrower question gets the list alone.
    fireEvent.click(onwards());
    fireEvent.click(screen.getByRole("button", { name: "My feet" }));
    expect(screen.queryByRole("link", { name: "Start here" })).toBeNull();
    expect(startingOnly({ level: ["Just starting"] })).toBe(true);
    expect(startingOnly({ level: ["Just starting"], focus: [] })).toBe(true);
    expect(startingOnly({ level: ["A basic beat"] })).toBe(false);
    expect(startingOnly({})).toBe(false);
  });

  it("keeps the list alone for Just starting on a pad", () => {
    saveFinderAnswers(localStorage, { level: ["Just starting"] });
    saveFinderPad(localStorage, true);
    render(<Finder charts={CHARTS} />);
    expect(screen.queryByRole("link", { name: "Start here" })).toBeNull();
  });

  it("counts the ranked list for the answers so far, in the heading and in the bar", () => {
    render(<Finder charts={CHARTS} />);
    expect(heading()).toBe(`${CHARTS.length} charts`);
    expect(within(bar()).getByText(`${CHARTS.length} charts`)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Just starting" }));
    const ranked = rankCharts(CHARTS, { level: ["Just starting"] }).charts.length;
    expect(ranked).toBeLessThan(CHARTS.length);
    expect(heading()).toBe(`${ranked} charts`);
    expect(within(bar()).getByText(`${ranked} charts`)).toBeTruthy();
    expect(titles().length).toBe(ranked);
  });

  it("offers one tap between the list and the form, wherever the screen is scrolled to", () => {
    render(<Finder charts={CHARTS} />);
    // The list is below the fold, so the bar is the way down to it.
    expect(within(bar()).getByRole("button").textContent).toBe("See them");
    fireEvent.click(within(bar()).getByRole("button"));
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    // Scrolled into the list, the same control is the way back to the questions.
    scrolledTo(0);
    expect(within(bar()).getByRole("button").textContent).toBe("Change answers");
  });

  it("stands the bar down while the heading is on screen, so the count is not shown twice", () => {
    render(<Finder charts={CHARTS} />);
    expect(bar()).toBeTruthy();
    // The heading scrolls up into view: the bar would now repeat a count already on screen.
    scrolledTo(400);
    expect(document.querySelector(".finder__bar")).toBe(null);
    // Past it, and the bar is the way back to the questions again.
    scrolledTo(0);
    expect(within(bar()).getByRole("button").textContent).toBe("Change answers");
  });

  it("says what the list is, and says the count and the line once, politely, when it changes", async () => {
    render(<Finder charts={CHARTS} />);
    expect(status().textContent).toBe(`${CHARTS.length} charts. Every chart, easiest first.`);
    fireEvent.click(screen.getByRole("button", { name: "Just starting" }));
    // Held back a moment, so two quick taps are one announcement.
    expect(status().textContent).toBe(`${CHARTS.length} charts. Every chart, easiest first.`);
    const ranking = rankCharts(CHARTS, { level: ["Just starting"] });
    await waitFor(() => expect(status().textContent).toBe(`${ranking.charts.length} charts. Everything at your level. Easiest first.`));
    // The list itself is never a live region: twenty three rows re-announced on every tap is unusable.
    expect(screen.getByRole("list", { name: "Charts" }).getAttribute("aria-live")).toBeNull();
  });

  it("puts the genre matches first and keeps the rest under them", () => {
    saveFinderAnswers(localStorage, { level: ["Ghost notes and shuffles"], genre: ["Funk and soul"] });
    render(<Finder charts={CHARTS} />);
    const ranking = rankCharts(CHARTS, { level: ["Ghost notes and shuffles"], genre: ["Funk and soul"] });
    const lists = screen.getAllByRole("list");
    expect(lists.length).toBe(2);
    expect(screen.getByRole("heading", { level: 2, name: "Other styles" })).toBeTruthy();
    expect(within(lists[0]!).getAllByRole("listitem").length).toBe(ranking.genreMatches);
    expect(within(lists[1]!).getAllByRole("listitem").length).toBe(ranking.charts.length - ranking.genreMatches);
    expect(titles().length).toBe(ranking.charts.length);
  });

  it("never shows an empty list: the line names what was set aside, genre before focus", () => {
    // A fixed set no answer combination matches: level 4 rock grooves for a beginner asking for jazz fills.
    const charts = [
      played("a", "Two bar rock groove", ["hihat", "kick"], { kind: "groove", difficulty: 4, genre: ["rock"] }),
      played("b", "Rock groove with a snare push", ["hihat", "snare"], { kind: "groove", difficulty: 4, genre: ["rock"] }),
    ];
    saveFinderAnswers(localStorage, { level: ["Just starting"], focus: ["Fills and breaks"], genre: ["Jazz and blues"] });
    render(<Finder charts={charts} />);
    expect(titles().length).toBe(2);
    const line = screen.getByText(/^Nothing yet in /).textContent!;
    expect(line).toBe("Nothing yet in jazz and blues, fills and breaks, just starting, so here is every chart. Easiest first.");
    expect(line.indexOf("jazz and blues")).toBeLessThan(line.indexOf("fills and breaks"));
  });

  it("is one tap from the results to changing any one answer", () => {
    saveFinderAnswers(localStorage, { level: ["Just starting"], focus: ["Fills and breaks"], genre: ["Jazz and blues"] });
    render(<Finder charts={CHARTS} />);
    // Coming back is a glance: three rows, nothing expanded, the list right under them.
    expect(document.querySelectorAll(".finder__q").length).toBe(0);
    expect(screen.queryByText("Three questions, tap what fits. Skip any of them.")).toBeNull();
    // One tap on the question, one tap on the answer, and the list under it has moved.
    fireEvent.click(row("Level, Just starting, Change"));
    expect(screen.getByRole("button", { name: "Just starting" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Beats and fills" }));
    expect(readFinderAnswers(localStorage).level).toEqual(["Beats and fills"]);
    expect(titles().length).toBe(rankCharts(CHARTS, { level: ["Beats and fills"], focus: ["Fills and breaks"], genre: ["Jazz and blues"] }).charts.length);
  });

  it("holds the pad toggle: hands only, the paradiddle under a kick is not offered, and it is remembered", () => {
    const { unmount } = render(<Finder charts={CHARTS} />);
    const pad = () => screen.getByRole("button", { name: "Pad only, no kit" });
    expect(pad().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(pad());
    expect(pad().getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Hands only, playable on a pad. Easiest first.")).toBeTruthy();
    const onPad = CHARTS.filter((c) => matchesAnswer(c, PAD_ANSWER));
    expect(onPad.length).toBeGreaterThan(0);
    for (const chart of CHARTS) {
      const shown = titles().some((t) => t.startsWith(chart.title));
      expect(shown, chart.title).toBe(matchesAnswer(chart, PAD_ANSWER));
    }
    // What is under the sticks did not change because a chart was opened and closed.
    expect(readFinderPad(localStorage)).toBe(true);
    unmount();
    render(<Finder charts={CHARTS} />);
    expect(pad().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(pad());
    expect(readFinderPad(localStorage)).toBe(false);
    expect(titles().length).toBe(CHARTS.length);
  });

  it("says what is empty: a pad with nothing for it, or a library with nothing in it", () => {
    // Nothing hands only in this set, so the pad toggle is the reason the list is empty.
    const charts = [played("a", "Rock groove", ["hihat", "kick"], { kind: "groove", difficulty: 2 })];
    saveFinderPad(localStorage, true);
    const { unmount } = render(<Finder charts={charts} />);
    expect(screen.getByText("Nothing in the library for a pad yet.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show every chart" }));
    expect(screen.getByText("Rock groove")).toBeTruthy();
    unmount();

    // No catalogue at all, and the pad toggle is off, so it is not the pad's fault.
    localStorage.clear();
    render(<Finder charts={[]} />);
    expect(screen.getByText("No charts to practice yet.")).toBeTruthy();
    expect(screen.queryByText("Nothing in the library for a pad yet.")).toBeNull();
    expect(screen.getByRole("link", { name: "Go to the library" }).getAttribute("href")).toBe("/");
  });

  it("opens a chart at #/chart/<id>, like a library row", () => {
    render(<Finder charts={CHARTS} />);
    const first = rankCharts(CHARTS, {}).charts[0]!;
    const first_row = screen.getAllByRole("listitem")[0]!;
    expect(within(first_row).getByRole("link").getAttribute("href")).toBe(`/chart/${first.id}`);
    expect(within(first_row).getByRole("button", { name: /favourite/i })).toBeTruthy();
  });

  it("keeps the answers across a remount, and Start over forgets them without queueing anything", () => {
    const { unmount } = render(<Finder charts={CHARTS} />);
    fireEvent.click(screen.getByRole("button", { name: "A basic beat" }));
    fireEvent.click(row("Music, Any, Choose"));
    fireEvent.click(screen.getByRole("button", { name: "Latin and reggae" }));
    fireEvent.click(screen.getByRole("button", { name: "Pad only, no kit" }));
    unmount();

    render(<Finder charts={CHARTS} />);
    expect(row("Level, A basic beat, Change")).toBeTruthy();
    expect(row("Music, Latin and reggae, Change")).toBeTruthy();
    expect(readFinderAnswers(localStorage)).toEqual({ level: ["A basic beat"], genre: ["Latin and reggae"] });

    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(readFinderAnswers(localStorage)).toEqual({});
    expect(readFinderPad(localStorage)).toBe(false);
    // Back to the first visit: question 1 open, the other two folded, the intro line back.
    expect(screen.getByRole("heading", { level: 2, name: LEVEL!.text })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: LEVEL!.text }));
    expect(screen.getByText("Three questions, tap what fits. Skip any of them.")).toBeTruthy();
    expect(titles().length).toBe(CHARTS.length);
    // A finder pass is a starting point, not a preference: nothing is queued for an account.
    expect(localStorage.getItem(OUTBOX_KEY)).toBeNull();
    expect(readOutbox(localStorage)).toEqual([]);
  });
});

describe("Your charts, under the results", () => {
  const FEET = "11111111-0000-0000-0000-000000000031";
  const HANDS = "11111111-0000-0000-0000-000000000032";
  /** A chart of your own as the editor saves it: the limbs worked out from the notes, and no other tag. */
  const mine = (id: string, title: string, drums: string[], limbs: ("RH" | "LH" | "RF" | "LF")[], at: number) => {
    const events = [...drums.map((drum) => ({ dur: "1/4" as const, notes: [{ drum }] })), ...Array.from({ length: 4 - drums.length }, () => ({ dur: "1/4" as const, rest: true }))];
    const chart: Chart = { ...newChartDocument(id, title), tags: { limbs }, bars: [{ voices: [{ stem: "up", events }] }] };
    expect(saveMyChart(localStorage, { id, title, chart }, () => at)).toBe("saved");
  };
  const section = () => screen.queryByRole("region", { name: "Your charts" });
  const ownTitles = () => within(section()!).getAllByRole("listitem").map((li) => li.querySelector(".list__title")!.textContent);

  it("is not there with no charts of your own, and lists them newest first under the catalogue with the count and the order", () => {
    const { unmount } = render(<Finder charts={CHARTS} />);
    expect(section()).toBeNull();
    unmount();
    mine(FEET, "Lesson beat", ["kick", "snare", "hihat"], ["RH", "LH", "RF"], 1_000);
    mine(HANDS, "Pad study", ["snare"], ["RH", "LH"], 2_000);
    render(<Finder charts={CHARTS} />);
    expect(section()).toBeTruthy();
    expect(ownTitles()).toEqual(["Pad study", "Lesson beat"]);
    expect(within(section()!).getByText("2 charts, newest first.")).toBeTruthy();
    // Under the catalogue, never in its count: the heading keeps the catalogue's number and the bar says the section is there.
    expect(heading()).toBe(`${CHARTS.length} charts`);
    expect(within(bar()).getByText(`${CHARTS.length} charts and 2 of yours`)).toBeTruthy();
    expect(status().textContent).toContain("and 2 of yours");
    // The rows are your own: they carry the saved time, as My charts does.
    expect(within(section()!).getAllByRole("listitem")[0]!.querySelector(".list__meta")!.textContent).toMatch(/saved /);
  });

  it("is exempt from the level, and says so in the coach's words", () => {
    mine(FEET, "Lesson beat", ["kick", "snare", "hihat"], ["RH", "LH", "RF"], 1_000);
    render(<Finder charts={CHARTS} />);
    fireEvent.click(screen.getByRole("button", { name: "Ghost notes and shuffles" }));
    expect(within(section()!).getByText("1 chart. No level on a chart you wrote, so it shows at every level.")).toBeTruthy();
    expect(ownTitles()).toEqual(["Lesson beat"]);
  });

  it("answers a focus from the notes, says nothing for one it cannot read, and holds the pad toggle", () => {
    mine(FEET, "Lesson beat", ["kick", "snare", "hihat"], ["RH", "LH", "RF"], 1_000);
    mine(HANDS, "Pad study", ["snare"], ["RH", "LH"], 2_000);
    saveFinderAnswers(localStorage, { focus: ["My feet"] });
    const { unmount } = render(<Finder charts={CHARTS} />);
    expect(ownTitles()).toEqual(["Lesson beat"]);
    unmount();
    saveFinderAnswers(localStorage, { focus: ["Fills and breaks"] });
    const again = render(<Finder charts={CHARTS} />);
    expect(section()).toBeNull();
    expect(within(bar()).queryByText(/of yours/)).toBeNull();
    again.unmount();
    saveFinderAnswers(localStorage, {});
    saveFinderPad(localStorage, true);
    render(<Finder charts={CHARTS} />);
    expect(ownTitles()).toEqual(["Pad study"]);
  });
});
