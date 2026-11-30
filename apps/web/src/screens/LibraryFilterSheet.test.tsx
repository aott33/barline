// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AccountState } from "../sync/useAccount";
import { CHARTS } from "../charts";
import { LEVELS, NO_FILTER, matchesFilter } from "../libraryFilter";
import { newChartDocument, saveMyChart, tagMyChart } from "../myCharts";

const fake = vi.hoisted(() => ({ state: null as unknown as AccountState }));
vi.mock("../sync/useAccount", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sync/useAccount")>()),
  useAccount: () => [fake.state, {}] as const,
}));

import { Library } from "./Library";
import { DOOR_LABEL, DOOR_LINE } from "./LibraryFilterSheet";

const base: AccountState = { status: "signed_out", user: null, email: "", codeSentAt: null, error: null, sync: "off", lastSyncedAt: null, handover: null };

beforeEach(() => { fake.state = base; localStorage.clear(); sessionStorage.clear(); });
afterEach(cleanup);

const button = () => screen.getByRole("button", { name: /^Filter charts/ });
const sheet = () => within(screen.getByRole("dialog"));
const open = () => { fireEvent.click(button()); return sheet(); };
/** A row is named by its label and the value on it, so it is matched from the front. */
const row = (label: string) => sheet().getByRole("button", { name: new RegExp(`^${label}`) });
const show = () => sheet().getByRole("button", { name: /^(Show |No charts match)/ });
/** How long the list behind the sheet is. The sheet holds a list of its own, so this one is found by class. */
const shown = () => document.querySelectorAll("ul.list:not(.lists__rows) > li").length;
const howMany = (levels: number[]) => CHARTS.filter((c) => matchesFilter(c, { ...NO_FILTER, levels })).length;

/**
 * The library's filter sheet (M3-140). The tests that matter here are the ones
 * about the draft: a sheet that moved the list as boxes were ticked would be a
 * different feature, and a cancel that left a half-set filter behind is the
 * bug this shape exists to avoid.
 */
describe("opening and closing the sheet", () => {
  it("opens from the filter button and says what it is", () => {
    render(<Library charts={CHARTS} />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button().getAttribute("aria-expanded")).toBe("false");
    expect(button().getAttribute("aria-haspopup")).toBe("dialog");
    const panel = open();
    expect(panel.getByRole("heading", { name: "Filter" })).toBeTruthy();
    expect(screen.getByRole("dialog").getAttribute("aria-modal")).toBe("true");
    expect(button().getAttribute("aria-expanded")).toBe("true");
  });

  it("closes on the X, on Escape and on a tap outside, and gives the thumb back the button it came from", () => {
    render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(sheet().getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button());

    open();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button());

    open();
    fireEvent.click(document.querySelector<HTMLElement>(".filters__scrim")!);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(button());
  });

  it("puts focus in the sheet on opening and keeps Tab inside it", () => {
    render(<Library charts={CHARTS} />);
    open();
    const panel = screen.getByRole("dialog");
    expect(document.activeElement).toBe(panel);
    // aria-modal tells a screen reader the page behind is not there; it does nothing at all to Tab.
    const items = Array.from(panel.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'));
    const last = items[items.length - 1]!;
    last.focus();
    fireEvent.keyDown(last, { key: "Tab" });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0]!, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("opens one row at a time, and shuts the open one when it is tapped again", () => {
    render(<Library charts={CHARTS} />);
    open();
    expect(row("Level").getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(row("Level"));
    expect(row("Level").getAttribute("aria-expanded")).toBe("true");
    // Opening Music shuts Level: a second panel over the first is a place to get lost in at a kit.
    fireEvent.click(row("Music"));
    expect(row("Level").getAttribute("aria-expanded")).toBe("false");
    expect(row("Music").getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(row("Music"));
    expect(row("Music").getAttribute("aria-expanded")).toBe("false");
    expect(sheet().queryByRole("checkbox")).toBeNull();
  });

  it("leads with the door to the three questions, which opens them here rather than navigating", () => {
    render(<Library charts={CHARTS} />);
    const door = open().getByRole("button", { name: new RegExp(`^${DOOR_LABEL}`) });
    expect(door.textContent).toContain(DOOR_LINE);
    fireEvent.click(door);
    // The same sheet, the other view: the rows are gone and the questions are in their place.
    expect(screen.getByRole("heading", { name: "Help me choose" })).toBeTruthy();
    expect(sheet().queryByRole("button", { name: /^Which charts/ })).toBeNull();
    expect(sheet().getByRole("button", { name: /^Level/ })).toBeTruthy();
    expect(screen.getByRole("dialog").textContent).toContain("What can you already play?");
    // And back, where a drummer finds the rows their answers wrote.
    fireEvent.click(sheet().getByRole("button", { name: "Back to the filters" }));
    expect(screen.getByRole("heading", { name: "Filter" })).toBeTruthy();
    expect(sheet().getByRole("button", { name: /^Which charts/ })).toBeTruthy();
  });

  it("writes the filter rows from an answer, which is the whole of what the questions do now", () => {
    render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(sheet().getByRole("button", { name: new RegExp(`^${DOOR_LABEL}`) }));
    // "A basic beat" is levels 2 and 3, and the row behind it says so in the library's own words.
    fireEvent.click(sheet().getByRole("radio", { name: /^A basic beat/ }));
    fireEvent.click(sheet().getByRole("button", { name: "Back to the filters" }));
    expect(sheet().getByRole("button", { name: /^Level/ }).textContent).toContain("Levels 2 and 3");
    fireEvent.click(show());
    expect(document.querySelector(".library__count")!.textContent).toContain("Catalogue, filtered");
    expect(shown()).toBe(howMany([2, 3]));
  });

  it("counts every answer against the rest, so an empty one is read rather than walked into", () => {
    render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(sheet().getByRole("button", { name: new RegExp(`^${DOOR_LABEL}`) }));
    fireEvent.click(sheet().getByRole("radio", { name: /^Just starting/ }));
    fireEvent.click(sheet().getByRole("button", { name: /^Work on/ }));
    fireEvent.click(sheet().getByRole("radio", { name: /^Making it sound less stiff/ }));
    fireEvent.click(sheet().getByRole("button", { name: /^Music/ }));
    // Ghost notes at the first level, asked for in jazz, is one of the combinations the ladder used
    // to rescue by dropping an answer behind a drummer's back. The answer names what is in the way
    // instead, in the words of the answers that put it there, so the drummer picks which to loosen.
    const jazz = sheet().getByRole("radio", { name: /^Jazz and blues, nothing / }).getAttribute("aria-label")!;
    expect(jazz).toContain("at your level");
    expect(jazz).toContain("with making it sound less stiff");
    expect(sheet().getByRole("radio", { name: /^Rock and pop, \d+ charts?$/ })).toBeTruthy();
  });
});

describe("the draft", () => {
  it("moves nothing behind it until the button is pressed, and the button says what pressing it would show", () => {
    render(<Library charts={CHARTS} />);
    const all = CHARTS.length;
    expect(shown()).toBe(all);
    open();
    fireEvent.click(row("Level"));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Level 1,/ }));
    // The list behind is untouched; the button is the preview.
    expect(shown()).toBe(all);
    expect(show().textContent).toBe(`Show ${howMany([1])} charts`);
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Level 2,/ }));
    expect(show().textContent).toBe(`Show ${howMany([1, 2])} charts`);
    fireEvent.click(show());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(shown()).toBe(howMany([1, 2]));
  });

  it("puts back what was there when the sheet is cancelled rather than applied", () => {
    render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(row("Level"));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Level 1,/ }));
    fireEvent.click(show());
    expect(shown()).toBe(howMany([1]));
    // Open again, tick a second level, then close without applying.
    open();
    fireEvent.click(row("Level"));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Level 3,/ }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(shown()).toBe(howMany([1]));
    // And the next opening starts from what the list is showing, not from the abandoned draft.
    open();
    fireEvent.click(row("Level"));
    expect(sheet().getByRole("checkbox", { name: /^Level 3,/ }).getAttribute("aria-checked")).toBe("false");
    expect(sheet().getByRole("checkbox", { name: /^Level 1,/ }).getAttribute("aria-checked")).toBe("true");
  });

  it("says nothing matches rather than counting zero, and still lets the change through", () => {
    render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(row("Level"));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Level 5,/ }));
    fireEvent.click(row("What to work on"));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Faster hands/ }));
    // A level 5 rudiment is not in the catalogue, and the button says so instead of counting zero.
    expect(show().textContent).toBe("No charts match");
    // It goes through all the same: the list's own empty state names what emptied it and offers the
    // way out, where a dead button leaves a drummer in the sheet working out which row to undo.
    expect(show().hasAttribute("disabled")).toBe(false);
    fireEvent.click(show());
    const empty = document.querySelector<HTMLElement>(".empty")!;
    expect(empty.textContent).toContain("No charts match these filters.");
    expect(within(empty).getByRole("button", { name: "Clear filters" })).toBeTruthy();
  });

  it("is dead only when pressing it would do nothing at all", () => {
    render(<Library charts={CHARTS} />);
    // Nothing typed and nothing chosen: the button would close the sheet on the list already showing.
    open();
    expect(show().hasAttribute("disabled")).toBe(false);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    // A search that matches nothing, with nothing in the sheet to change: there is no press that helps.
    fireEvent.change(screen.getByRole("searchbox", { name: "Search charts" }), { target: { value: "nothing like this" } });
    open();
    expect(show().textContent).toBe("No charts match");
    expect(show().hasAttribute("disabled")).toBe(true);
  });

  it("clears the draft and nothing else", () => {
    render(<Library charts={CHARTS} />);
    open();
    const clear = () => sheet().getByRole("button", { name: "Clear all" });
    expect(clear().hasAttribute("disabled")).toBe(true);
    fireEvent.click(row("Level"));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Level 1,/ }));
    expect(clear().hasAttribute("disabled")).toBe(false);
    fireEvent.click(clear());
    expect(show().textContent).toBe(`Show ${CHARTS.length} charts`);
    // Nothing was applied, so the list behind never moved either way.
    expect(shown()).toBe(CHARTS.length);
  });
});

describe("the Music row", () => {
  it("cuts the list by the group's genres, which is one chip standing for a pair of them", () => {
    render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(row("Music"));
    fireEvent.click(sheet().getByRole("button", { name: "Jazz and blues" }));
    expect(row("Music").textContent).toContain("Jazz and blues");
    const jazz = CHARTS.filter((c) => matchesFilter(c, { ...NO_FILTER, music: ["Jazz and blues"] })).length;
    expect(jazz).toBeGreaterThan(0);
    expect(show().textContent).toBe(`Show ${jazz} charts`);
    fireEvent.click(show());
    expect(shown()).toBe(jazz);
    expect(document.querySelector(".library__count")!.textContent).toContain("Catalogue, filtered");
  });

  it("offers the finder's own groups and never its Anything answer, which is what Any already means", () => {
    render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(row("Music"));
    const labels = sheet().getAllByRole("button", { pressed: false }).map((b) => b.textContent);
    expect(labels).toContain("Rock and pop");
    expect(labels).not.toContain("Anything");
  });
});

describe("what the What to work on row offers", () => {
  it("is the six in a student's words, plus whatever the shelf holds that none of them names", () => {
    render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(row("What to work on"));
    const names = sheet().getAllByRole("checkbox").map((b) => b.querySelector(".picker__option-name")!.textContent);
    // The catalogue holds an etude and no exercise, so it earns the one extra answer and not the other.
    expect(names.slice(0, 6)).toEqual([
      "Keeping a steady beat", "My feet", "Fills and breaks",
      "Making it sound less stiff", "Faster hands", "Reading music",
    ]);
    expect(names).toContain("Longer written studies");
    expect(names).not.toContain("Drills and exercises");
  });

  it("reaches every chart on the shelf, so none goes missing behind the row", () => {
    render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(row("What to work on"));
    const boxes = sheet().getAllByRole("checkbox");
    let most = 0;
    for (const box of boxes) {
      fireEvent.click(box);
      most = Math.max(most, Number(show().textContent!.match(/\d+/)?.[0] ?? 0));
      fireEvent.click(box);
    }
    // Every answer at once would be the whole catalogue; each alone is a cut of it, and together
    // they cover it, which `workOnOptions` is unit tested for. Here: none of them is empty.
    expect(most).toBeGreaterThan(0);
    for (const box of boxes) {
      fireEvent.click(box);
      expect(show().textContent, box.textContent ?? "").not.toBe("No charts match");
      fireEvent.click(box);
    }
  });

  it("reach a kind only your own charts carry, which the catalogue's kinds could not", () => {
    const id = "33333333-0000-0000-0000-000000000003";
    saveMyChart(localStorage, { id, title: "Doubles warm-up", chart: newChartDocument(id, "Doubles warm-up") }, () => 1_000);
    tagMyChart(localStorage, id, { kind: "exercise" }, () => 2_000);
    render(<Library charts={CHARTS} />);
    // Mine and the kind in one pass: the row follows the draft, not the shelf being left.
    open();
    fireEvent.click(row("Which charts"));
    fireEvent.click(sheet().getByRole("radio", { name: /^Mine,/ }));
    fireEvent.click(row("What to work on"));
    // No catalogue chart is an exercise, so from the catalogue's kinds this chip would not exist and
    // the chart would drop out of every other kind with nothing on the row to bring it back.
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Drills and exercises/ }));
    expect(show().textContent).toBe("Show 1 chart");
    fireEvent.click(show());
    expect(shown()).toBe(1);
  });
});

describe("standing somewhere the Level row cannot apply", () => {
  it("keeps the choice for the catalogue instead of clearing it behind your back", () => {
    const id = "44444444-0000-0000-0000-000000000004";
    saveMyChart(localStorage, { id, title: "Lesson beat", chart: newChartDocument(id, "Lesson beat") }, () => 1_000);
    render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(row("Level"));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Level 1,/ }));
    fireEvent.click(show());
    expect(button().getAttribute("aria-label")).toBe("Filter charts, 1 set");

    // Over in Mine the level stops counting, the head stops saying filtered, and the list is yours.
    open();
    fireEvent.click(row("Which charts"));
    fireEvent.click(sheet().getByRole("radio", { name: /^Mine,/ }));
    fireEvent.click(show());
    // One row set, and it is the place: the level is held but contributes nothing here.
    expect(button().getAttribute("aria-label")).toBe("Filter charts, 1 set");
    expect(document.querySelector(".library__count")!.textContent).toBe("Mine \u00b7 1 chart");
    expect(shown()).toBe(1);
    open();
    expect(sheet().queryByRole("button", { name: /^Level/ })).toBeNull();
    expect(screen.getByRole("dialog").textContent).toContain("Not on your charts");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    // And back: the catalogue finds the level where it was left.
    open();
    fireEvent.click(row("Which charts"));
    fireEvent.click(sheet().getByRole("radio", { name: /^Catalogue,/ }));
    fireEvent.click(show());
    expect(button().getAttribute("aria-label")).toBe("Filter charts, 1 set");
    expect(shown()).toBe(howMany([1]));
  });
});

describe("a shut row and the button that opened the sheet", () => {
  it("says what is chosen on the row the way a person says a list", () => {
    render(<Library charts={CHARTS} />);
    open();
    expect(row("Level").textContent).toContain("Any");
    fireEvent.click(row("Level"));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Level 2,/ }));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Level 1,/ }));
    expect(row("Level").textContent).toContain("Levels 1 and 2");
  });

  it("gives every level its number and its line, so a screen reader hears more than a digit", () => {
    render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(row("Level"));
    for (const l of LEVELS) {
      const box = sheet().getByRole("checkbox", { name: `Level ${l.level}, ${l.line.toLowerCase()}` });
      expect(box.textContent).toContain(l.line);
    }
  });

  it("badges the filter button with how many rows are set, since an icon alone reads as lost charts", () => {
    render(<Library charts={CHARTS} />);
    expect(document.querySelector(".library__badge")).toBeNull();
    open();
    fireEvent.click(row("Level"));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Level 1,/ }));
    fireEvent.click(row("What to work on"));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Keeping a steady beat/ }));
    fireEvent.click(show());
    expect(document.querySelector(".library__badge")!.textContent).toBe("2");
    expect(button().getAttribute("aria-label")).toBe("Filter charts, 2 set");
    expect(document.querySelector(".library__count")!.textContent).toContain("Catalogue, filtered");
  });
});

describe("a filtered list that empties", () => {
  it("lets Clear all through when a search is what emptied the list, rather than shutting both buttons", () => {
    render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(row("What to work on"));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Keeping a steady beat/ }));
    fireEvent.click(show());
    fireEvent.change(screen.getByRole("searchbox", { name: "Search charts" }), { target: { value: "nothing like this" } });
    open();
    const clear = sheet().getByRole("button", { name: "Clear all" });
    fireEvent.click(clear);
    // The query still empties it, so the count is honest and the button says so. It is not dead:
    // dropping the filters is a real change and the one press that helps here.
    expect(show().textContent).toBe("No charts match");
    expect(show().hasAttribute("disabled")).toBe(false);
    fireEvent.click(show());
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(button().getAttribute("aria-label")).toBe("Filter charts");
    // With nothing left to change, the button goes quiet again rather than promising an empty list.
    open();
    expect(show().hasAttribute("disabled")).toBe(true);
  });


  it("says the filters are part of the reason and offers to drop them without leaving the place you stand in", () => {
    render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(row("What to work on"));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Keeping a steady beat/ }));
    fireEvent.click(show());
    fireEvent.change(screen.getByRole("searchbox", { name: "Search charts" }), { target: { value: "nothing like this" } });
    const empty = document.querySelector<HTMLElement>(".empty")!;
    expect(empty.textContent).toContain('No charts match "nothing like this" with these filters.');
    fireEvent.click(within(empty).getByRole("button", { name: "Clear filters" }));
    expect(button().getAttribute("aria-label")).toBe("Filter charts");
    // The query is the drummer's own and survives: only the filters were offered.
    expect(screen.getByRole("searchbox", { name: "Search charts" })).toHaveProperty("value", "nothing like this");
  });
});

describe("playing on a pad, and the month a beginner starts in (M3-146)", () => {
  it("is the last row, one choice, and it says so in the head above the list", () => {
    render(<Library charts={CHARTS} />);
    open();
    const rows = sheet().getAllByRole("button", { expanded: false }).map((b) => b.querySelector(".picker__row-label")?.textContent);
    expect(rows.filter(Boolean)).toEqual(["Which charts", "Level", "What to work on", "Music", "Playing on"]);
    fireEvent.click(row("Playing on"));
    fireEvent.click(sheet().getByRole("radio", { name: /^A pad,/ }));
    const onPad = Number(show().textContent!.match(/\d+/)![0]);
    expect(onPad).toBeLessThan(CHARTS.length);
    fireEvent.click(show());
    // Said in words, not only by the badge: the cost of the wrong one is a chart you cannot play.
    expect(document.querySelector(".library__count")!.textContent).toBe(`Catalogue, pad only · ${onPad} charts`);
    expect(button().getAttribute("aria-label")).toBe("Filter charts, 1 set");
  });

  it("stays set on the device, the one filter that does, since a drummer at a pad is there all session", () => {
    const { unmount } = render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(row("Playing on"));
    fireEvent.click(sheet().getByRole("radio", { name: /^A pad,/ }));
    fireEvent.click(show());
    unmount();
    render(<Library charts={CHARTS} />);
    expect(document.querySelector(".library__count")!.textContent).toContain("pad only");
  });

  it("puts the month above a beginner's list, and only while that is what was asked for", () => {
    render(<Library charts={CHARTS} />);
    const month = () => document.querySelector<HTMLElement>(".library__start");
    expect(month()).toBeNull();
    open();
    fireEvent.click(row("Level"));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Level 1,/ }));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Level 2,/ }));
    fireEvent.click(show());
    // Levels 1 and 2 alone is the first answer of the first question, however it was arrived at.
    expect(within(month()!).getByRole("link", { name: "Start here" })).toBeTruthy();
    expect(within(month()!).getByRole("link", { name: "See all twelve" })).toBeTruthy();
    // One more answer and it is a different question, so the card goes.
    open();
    fireEvent.click(row("Music"));
    fireEvent.click(sheet().getByRole("button", { name: "Rock and pop" }));
    fireEvent.click(show());
    expect(month()).toBeNull();
  });
});

describe("what the library is still showing when you come back (M3-150)", () => {
  it("keeps the filter across a trip into a chart, which is what unmounts the screen", () => {
    const { unmount } = render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(row("Level"));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Level 2,/ }));
    fireEvent.click(show());
    const count = shown();
    expect(count).toBeLessThan(CHARTS.length);
    // Opening a chart takes the library off screen entirely; pressing back builds it again.
    unmount();
    render(<Library charts={CHARTS} />);
    expect(shown()).toBe(count);
    expect(button().getAttribute("aria-label")).toBe("Filter charts, 1 set");
    // And the sheet opens on what is applied, so the row shows the drummer where they left off.
    open();
    expect(row("Level").textContent).toContain("Level 2");
  });

  it("keeps the search and the order with it, since losing either is the same trip", () => {
    const { unmount } = render(<Library charts={CHARTS} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search charts" }), { target: { value: "shuffle" } });
    fireEvent.click(screen.getByRole("button", { name: /first\. Change to/ }));
    const titles = () => Array.from(document.querySelectorAll("ul.list > li .list__title")).map((e) => e.textContent);
    const was = titles();
    unmount();
    render(<Library charts={CHARTS} />);
    expect((screen.getByRole("searchbox", { name: "Search charts" }) as HTMLInputElement).value).toBe("shuffle");
    expect(screen.getByRole("button", { name: /first\. Change to/ }).textContent).toBe("Hardest first");
    expect(titles()).toEqual(was);
  });

  it("is this tab only, so the next visit opens on the catalogue rather than last week's filter", () => {
    const { unmount } = render(<Library charts={CHARTS} />);
    open();
    fireEvent.click(row("Level"));
    fireEvent.click(sheet().getByRole("checkbox", { name: /^Level 2,/ }));
    fireEvent.click(show());
    unmount();
    // A new tab: the drum-coach's ruling holds, a filter you cannot remember setting is missing charts.
    sessionStorage.clear();
    render(<Library charts={CHARTS} />);
    expect(shown()).toBe(CHARTS.length);
    expect(button().getAttribute("aria-label")).toBe("Filter charts");
  });

  it("opens on the catalogue when the stored view is nonsense, rather than filtering on a word nothing carries", () => {
    sessionStorage.setItem("barline.libraryview.v1", JSON.stringify({
      filter: { place: "nowhere", levels: [9, "two"], focus: ["Flying"], music: ["Sea shanties"] },
      query: 42, order: "sideways",
    }));
    render(<Library charts={CHARTS} />);
    expect(shown()).toBe(CHARTS.length);
    expect(document.querySelector(".library__count")!.textContent).toBe(`Catalogue · ${CHARTS.length} charts`);
    expect(screen.getByRole("button", { name: /first\. Change to/ }).textContent).toBe("Easiest first");
  });

  it("carries on with nothing remembered when the session store is not there", () => {
    const real = Object.getOwnPropertyDescriptor(window, "sessionStorage")!;
    Object.defineProperty(window, "sessionStorage", { configurable: true, get() { throw new Error("blocked"); } });
    try {
      const { unmount } = render(<Library charts={CHARTS} />);
      open();
      fireEvent.click(row("Level"));
      fireEvent.click(sheet().getByRole("checkbox", { name: /^Level 2,/ }));
      fireEvent.click(show());
      expect(shown()).toBeLessThan(CHARTS.length);
      unmount();
      // Nothing remembered, and nothing thrown: the filter lives until the screen goes, as it used to.
      render(<Library charts={CHARTS} />);
      expect(shown()).toBe(CHARTS.length);
    } finally {
      Object.defineProperty(window, "sessionStorage", real);
    }
  });
});
