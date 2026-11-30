// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AccountState } from "../sync/useAccount";
import { CHARTS, chartMeta } from "../charts";
import { applyRemoteChartSettings, applyRemoteFavourite, applyRemoteLastChart, applyRemotePracticeDay, isFavourite, localDay, recordPass, saveGlobalSettings, setFavourite, DEFAULT_GLOBAL } from "../settings";

const fake = vi.hoisted(() => ({ state: null as unknown as AccountState }));
vi.mock("../sync/useAccount", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sync/useAccount")>()),
  useAccount: () => [fake.state, {}] as const,
}));

import { Library } from "./Library";
import { AFTER_FIRST_MONTH_ID, FIRST_MONTH } from "../firstMonth";
import { FIRST_MONTH_LIST_ID } from "../lists";
import { noteListOpened } from "../settings";
import { AUTH_STORAGE_KEY } from "../sync/supabaseBackend";

const base: AccountState = { status: "signed_out", user: null, email: "", codeSentAt: null, error: null, sync: "off", lastSyncedAt: null, handover: null };

beforeEach(() => { fake.state = base; localStorage.clear(); sessionStorage.clear(); });
afterEach(cleanup);

/**
 * Where a chart lives is the sheet's first row now (M3-143), not a chip above the
 * list: open the sheet, open the row, choose, and press the button that counts.
 */
const openSheet = () => {
  fireEvent.click(screen.getByRole("button", { name: /^Filter charts/ }));
  return within(screen.getByRole("dialog"));
};
const sheetRow = (label: string) =>
  within(screen.getByRole("dialog")).getByRole("button", { name: new RegExp(`^${label}`) });
const applySheet = () =>
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^(Show |No charts match)/ }));
const pickPlace = (label: string) => {
  const sheet = openSheet();
  fireEvent.click(sheetRow("Which charts"));
  fireEvent.click(sheet.getByRole("radio", { name: new RegExp(`^${label},`) }));
  applySheet();
};
/** The head above the list, which is what says where a drummer is standing now. */
const standingIn = () => document.querySelector<HTMLElement>(".library__count")?.textContent ?? "";
/** What tapping a kind chip used to do, which now takes the sheet's one What to work on row. */
const filterByWorkOn = (label: string) => {
  const sheet = openSheet();
  // A row's name is its label and the value on it, so "What to work on Any" until something is on.
  fireEvent.click(sheetRow("What to work on"));
  fireEvent.click(sheet.getByRole("checkbox", { name: new RegExp(`^${label}`) }));
  applySheet();
};

describe("Library document", () => {
  it("titles the page Library · Bar Line, like the other screens", () => {
    render(<Library charts={CHARTS} />);
    expect(document.title).toBe("Library · Bar Line");
  });
});

describe("Library Continue card", () => {
  const chart = CHARTS[0]!;
  const other = CHARTS[1]!;

  it("appears when the account sets a last chart while the library is open, and follows that chart's settings", () => {
    render(<Library charts={CHARTS} />);
    expect(screen.queryByRole("link", { name: /^Continue / })).toBeNull();
    act(() => { applyRemoteLastChart(localStorage, { chartId: chart.id, updatedAt: 1 }); });
    const card = screen.getByRole("link", { name: /^Continue / });
    expect(card.getAttribute("href")).toBe(`/chart/${chart.id}`);
    // The first chart is chart 1 of Your first month, so the month leads the summary: it is the resume cue.
    expect(card.getAttribute("aria-label")!.startsWith(`Continue ${chart.title}, Your first month, 1 of 12 \u00b7 the whole chart`)).toBe(true);
    // At the written tempo the card would otherwise say the same number twice, so it says it once.
    expect(card.textContent!.match(/♩/g)).toHaveLength(1);
    act(() => { applyRemoteChartSettings(localStorage, { chartId: chart.id, bpm: 72, loop: { a: 0, b: 0 }, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 2 }); });
    // 72 is not the chart's written tempo, so the card says the tempo it was practiced at.
    const looped = screen.getByRole("link", { name: /^Continue / });
    // The first chart is chart 1 of Your first month, so the card is also the resume for the month.
    const practiced = `Your first month, 1 of 12 \u00b7 bar 1 \u00b7 ${chartMeta(chart).tempoGlyph} 72`;
    expect(looped.querySelector(".continue__summary")!.textContent).toBe(practiced);
    expect(looped.getAttribute("aria-label")).toBe(`Continue ${chart.title}, ${practiced}`);
    // Two tempos now, and they are two different facts: the written one and the practiced one.
    expect(looped.textContent!.match(/♩/g)).toHaveLength(2);
    expect(looped.textContent).toContain(`${chartMeta(chart).tempoGlyph} ${chartMeta(chart).bpm}`);
    act(() => { applyRemoteLastChart(localStorage, { chartId: other.id, updatedAt: 3 }); });
    expect(screen.getByRole("link", { name: /^Continue / }).getAttribute("href")).toBe(`/chart/${other.id}`);
  });

  it("reads the stored last chart on first paint", () => {
    saveGlobalSettings(localStorage, { ...DEFAULT_GLOBAL, lastChartId: chart.id });
    render(<Library charts={CHARTS} />);
    expect(screen.getByRole("link", { name: /^Continue / }).getAttribute("href")).toBe(`/chart/${chart.id}`);
  });
});

describe("Library app bar", () => {
  it("leads with the wordmark and carries the Menu button, with no About link or account icon of its own", () => {
    render(<Library charts={[]} />);
    const bar = document.querySelector<HTMLElement>(".appbar")!;
    expect(within(bar).getByRole("heading", { name: "Bar Line" })).toBeTruthy();
    expect(within(bar).getByRole("link", { name: "Bar Line" }).getAttribute("href")).toBe("/");
    expect(within(bar).getByRole("button", { name: "Menu" }).getAttribute("aria-expanded")).toBe("false");
    // Both old ways to the account and the landing page now live in the menu.
    expect(screen.queryByRole("link", { name: "About" })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Account/ })).toBeNull();
  });

  it("marks the library as the page you are on inside the menu", () => {
    render(<Library charts={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    expect(screen.getByRole("link", { name: "Library" }).getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: "About Bar Line" }).getAttribute("aria-current")).toBeNull();
  });

  it("carries the sync mark on the Menu button when signed in", () => {
    fake.state = { ...base, status: "signed_in", user: { id: "u1", email: "drummer@example.com" }, sync: "idle", lastSyncedAt: Date.now() };
    const { unmount } = render(<Library charts={[]} />);
    expect(screen.getByRole("button", { name: "Menu, synced" })).toBeTruthy();
    unmount();
    fake.state = { ...fake.state, sync: "offline" };
    render(<Library charts={[]} />);
    expect(screen.getByRole("button", { name: "Menu, not synced" })).toBeTruthy();
  });

  it("says nothing about sync signed out or on a build without sign-in", () => {
    const { unmount } = render(<Library charts={[]} />);
    expect(screen.getByRole("button", { name: "Menu" })).toBeTruthy();
    unmount();
    fake.state = { ...base, status: "unavailable" };
    render(<Library charts={[]} />);
    expect(screen.getByRole("button", { name: "Menu" })).toBeTruthy();
  });
});

describe("Library favourites", () => {
  const chart = CHARTS[0]!;
  const other = CHARTS[1]!;
  // The chart list, not the row of doors to your lists above it (M3-135), which is a list too.
  const list = () => screen.getByRole("list", { name: (n) => n !== "Your lists" });
  const titles = () => within(list()).getAllByRole("link").map((a) => a.textContent!.split("♩")[0]!.trim().replace(/(Straight|Swing|Shuffle|Half time|Double time|Latin|Linear).*$/, "").trim());

  it("offers a Favourites filter with an empty state that leads back to all charts", () => {
    render(<Library charts={CHARTS} />);
    expect(standingIn()).toContain("Catalogue");
    pickPlace("Favourites");
    expect(standingIn()).toContain("Favourites");
    expect(screen.queryByRole("list")).toBeNull();
    expect(screen.getByText("No favourites yet. Tap the heart on a chart to keep it here.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Show all charts" }));
    expect(standingIn()).toContain("Catalogue");
    expect(within(list()).getAllByRole("listitem")).toHaveLength(CHARTS.length);
  });

  it("toggles a favourite from the card without opening the chart, and the Favourites filter follows", () => {
    render(<Library charts={CHARTS} />);
    const row = within(list()).getAllByRole("listitem")[0]!;
    const heart = within(row).getByRole("button", { name: "Favourite" });
    expect(heart.getAttribute("aria-pressed")).toBe("false");
    expect(heart.closest("a")).toBeNull(); // a sibling of the link, never inside it
    fireEvent.click(heart);
    expect(isFavourite(localStorage, chart.id)).toBe(true);
    expect(within(row).getByRole("button", { name: "Remove favourite" }).getAttribute("aria-pressed")).toBe("true");
    expect(location.pathname).toBe("/");
    // Only the favourited chart shows under the filter; the card there can remove it, and the empty state returns.
    pickPlace("Favourites");
    expect(within(list()).getAllByRole("listitem")).toHaveLength(1);
    // The list carries the chip's name, so a screen reader landing in it is told which list it is.
    expect(list().getAttribute("aria-label")).toBe("Favourites");
    expect(titles()[0]!.startsWith(chart.title)).toBe(true);
    fireEvent.click(within(list()).getByRole("button", { name: "Remove favourite" }));
    expect(isFavourite(localStorage, chart.id)).toBe(false);
    expect(screen.getByText("No favourites yet. Tap the heart on a chart to keep it here.")).toBeTruthy();
  });

  it("reads stored favourites on first paint and follows a remote change while open", () => {
    setFavourite(localStorage, other.id, true);
    render(<Library charts={CHARTS} />);
    pickPlace("Favourites");
    expect(within(list()).getAllByRole("listitem")).toHaveLength(1);
    expect(titles()[0]!.startsWith(other.title)).toBe(true);
    act(() => { applyRemoteFavourite(localStorage, { chartId: chart.id, favourite: true, updatedAt: Date.now() }); });
    expect(within(list()).getAllByRole("listitem")).toHaveLength(2);
    act(() => { applyRemoteFavourite(localStorage, { chartId: other.id, favourite: false, updatedAt: Date.now() + 1 }); });
    expect(within(list()).getAllByRole("listitem")).toHaveLength(1);
    expect(titles()[0]!.startsWith(chart.title)).toBe(true);
  });

  it("leaves the Continue card alone when a favourite changes", () => {
    saveGlobalSettings(localStorage, { ...DEFAULT_GLOBAL, lastChartId: chart.id });
    render(<Library charts={CHARTS} />);
    const before = screen.getByRole("link", { name: /^Continue / }).getAttribute("aria-label");
    fireEvent.click(within(list()).getAllByRole("button", { name: "Favourite" })[0]!);
    expect(screen.getByRole("link", { name: /^Continue / }).getAttribute("aria-label")).toBe(before);
    expect(within(screen.getByRole("link", { name: /^Continue / })).queryByRole("button")).toBeNull();
  });
});

describe("the list header", () => {
  const head = () => document.querySelector<HTMLElement>(".library__head");
  const count = () => head()?.querySelector(".library__count")?.textContent ?? "";
  const said = () => document.querySelector<HTMLElement>("p.visually-hidden[role='status']")!.textContent ?? "";

  it("names the list and counts it, in the words the announcement uses, and holds the flip", () => {
    vi.useFakeTimers();
    try {
      render(<Library charts={CHARTS} />);
      act(() => { vi.advanceTimersByTime(400); });
      expect(count()).toBe(`Catalogue · ${CHARTS.length} charts`);
      expect(said()).toBe(`Catalogue. ${CHARTS.length} charts, easiest first.`);
      expect(within(head()!).getByRole("button", { name: /first\. Change to/ })).toBeTruthy();
      filterByWorkOn("Keeping a steady beat");
      act(() => { vi.advanceTimersByTime(400); });
      const grooves = CHARTS.filter((c) => c.tags?.kind === "groove").length;
      // The place is still the catalogue; the kind is a filter over it, and the head says so.
      expect(count()).toBe(`Catalogue, filtered · ${grooves} charts`);
      expect(said()).toBe(`Catalogue, filtered. ${grooves} charts, easiest first.`);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says how many charts match a search, and is absent when none do", () => {
    render(<Library charts={CHARTS} />);
    const box = screen.getByRole("searchbox", { name: "Search charts" });
    fireEvent.change(box, { target: { value: "money" } });
    expect(count()).toMatch(/^Catalogue · \d+ charts? match(es)?$/);
    fireEvent.change(box, { target: { value: "nothing matches this" } });
    // The head stays: with the kind chips gone it is the only thing saying which list this is.
    expect(count()).toBe("Catalogue · No charts");
    expect(document.querySelector(".empty")).toBeTruthy();
  });

  it("still says where you are standing on each of the empty lists, which is what it is there for", () => {
    render(<Library charts={CHARTS} />);
    // Nothing written, nothing hearted, nothing practiced: three empty lists, each naming itself.
    pickPlace("Mine");
    expect(count()).toBe("Mine · No charts");
    pickPlace("Favourites");
    expect(count()).toBe("Favourites · No charts");
    pickPlace("Practicing");
    expect(count()).toBe("Practicing · No charts");
    expect(document.querySelector(".empty")).toBeTruthy();
  });

  it("carries the name and the count without a flip on Mine and Practicing", () => {
    recordPass(localStorage, CHARTS[1]!.id, { seconds: 6, bpm: 80, at: Date.UTC(2026, 8, 1, 12) }, () => Date.UTC(2026, 8, 1, 12));
    render(<Library charts={CHARTS} />);
    pickPlace("Practicing");
    expect(count()).toBe("Practicing · 1 chart");
    expect(head()!.querySelector(".library__order-btn")).toBeNull();
  });
});

describe("the flip at the head of a by-level list", () => {
  it("reads the order it is in, flips the list, and is absent on Mine and Practicing", () => {
    render(<Library charts={CHARTS} />);
    const flip = () => screen.getByRole("button", { name: /first\. Change to/ });
    expect(flip().textContent).toBe("Easiest first");
    const rows = () => Array.from(document.querySelectorAll(".list .row__title, .list li")).map((el) => el.textContent ?? "");
    expect(rows()[0]).toContain("Quarter-note hi-hat beat");
    fireEvent.click(flip());
    expect(flip().textContent).toBe("Hardest first");
    expect(rows()[0]).toContain("Four-bar phrase with hi-hat foot ostinato");
    pickPlace("Mine");
    expect(screen.queryByRole("button", { name: /first\. Change to/ })).toBeNull();
    pickPlace("Practicing");
    expect(screen.queryByRole("button", { name: /first\. Change to/ })).toBeNull();
  });

  it("says the level in a word on every catalogue row, with the dots beside it for the eye only", () => {
    render(<Library charts={CHARTS} />);
    const first = document.querySelector(".list li")!;
    expect(first.textContent).toContain("Level 1");
    expect(first.querySelector(".dots")!.getAttribute("aria-hidden")).toBe("true");
    expect(screen.queryByRole("img", { name: /Difficulty/ })).toBeNull();
  });
});

describe("Library order and the Practicing chip", () => {
  // The chart list, not the row of doors to your lists above it (M3-135), which is a list too.
  const list = () => screen.getByRole("list", { name: (n) => n !== "Your lists" });
  const titles = () => within(list()).getAllByRole("link").map((a) => a.textContent!.split("\u2669")[0]!.trim().replace(/(Straight|Swing|Shuffle|Half time|Double time|Latin|Linear).*$/, "").trim());
  const T0 = Date.UTC(2026, 8, 1, 12);
  const DAY = 24 * 3_600_000;

  it("holds the catalogue in level order, with no control to change it", () => {
    const [a, b, c] = [CHARTS[0]!, CHARTS[1]!, CHARTS[2]!];
    recordPass(localStorage, c.id, { seconds: 6, bpm: 80, at: T0 }, () => T0);
    render(<Library charts={CHARTS} />);
    expect(screen.queryByRole("group", { name: "Sort" })).toBeNull();
    expect(titles().slice(0, 3)).toEqual([a.title, b.title, c.title]);
    // Practicing is a place, not an order: the catalogue list is unmoved by a pass.
    const sheet = openSheet();
    fireEvent.click(sheetRow("Which charts"));
    expect(sheet.getAllByRole("radio").map((el) => el.querySelector(".picker__option-name")!.textContent))
      .toEqual(["Catalogue", "Mine", "Favourites", "Practicing"]);
  });

  it("shows the charts with practice history under Practicing, most recent first, following new passes", () => {
    const [a, b, c] = [CHARTS[0]!, CHARTS[1]!, CHARTS[2]!];
    recordPass(localStorage, b.id, { seconds: 6, bpm: 80, at: T0 }, () => T0);
    recordPass(localStorage, c.id, { seconds: 6, bpm: 80, at: T0 + DAY }, () => T0);
    render(<Library charts={CHARTS} />);
    pickPlace("Practicing");
    expect(standingIn()).toContain("Practicing");
    // Only what has been practiced, and only that: c yesterday, then b the day before.
    expect(titles()).toEqual([c.title, b.title]);
    expect(list().getAttribute("aria-label")).toBe("Practicing");
    // A pass played now, or a day that arrives from the account, moves that chart up while the library is open.
    act(() => { recordPass(localStorage, a.id, { seconds: 6, bpm: 80, at: T0 + 2 * DAY }, () => T0); });
    expect(titles()).toEqual([a.title, c.title, b.title]);
    act(() => { applyRemotePracticeDay(localStorage, { chartId: b.id, day: localDay(T0 + 3 * DAY), deviceId: "another-device", passes: 2, seconds: 60, bpmLow: 90, bpmHigh: 90, bpmLast: 90, logged: false, lastAt: T0, updatedAt: T0 }); });
    expect(titles()).toEqual([b.title, a.title, c.title]); // the latest day on any device counts
    // The search field still narrows what is on screen, and a query that matches nothing inside
    // Practicing falls through to the search empty state rather than the one about practicing.
    fireEvent.change(screen.getByRole("searchbox", { name: "Search charts" }), { target: { value: "nothing like this" } });
    expect(document.querySelector(".empty")!.textContent).toContain('No charts match "nothing like this"');
  });

  it("says what Practicing is for when nothing has been practiced, and leads back to all charts", () => {
    render(<Library charts={CHARTS} />);
    pickPlace("Practicing");
    const empty = document.querySelector<HTMLElement>(".empty")!;
    expect(empty.textContent).toContain("Nothing practiced yet. Play a chart with the metronome and it turns up here.");
    expect(within(empty).getByRole("button", { name: "Help me choose" })).toBeTruthy();
    fireEvent.click(within(empty).getByRole("button", { name: "Show all charts" }));
    expect(standingIn()).toContain("Catalogue");
    expect(within(list()).getAllByRole("listitem")).toHaveLength(CHARTS.length);
  });

  it("announces which list it is, how many charts and the order, politely and once", () => {
    vi.useFakeTimers();
    try {
      recordPass(localStorage, CHARTS[1]!.id, { seconds: 6, bpm: 80, at: T0 }, () => T0);
      render(<Library charts={CHARTS} />);
      const said = () => document.querySelector<HTMLElement>("p.visually-hidden[role='status']")!;
      expect(said().getAttribute("aria-live")).toBe("polite");
      expect(said().getAttribute("aria-atomic")).toBe("true");
      act(() => { vi.advanceTimersByTime(400); });
      expect(said().textContent).toBe(`Catalogue. ${CHARTS.length} charts, easiest first.`);
      pickPlace("Practicing");
      act(() => { vi.advanceTimersByTime(400); });
      expect(said().textContent).toBe("Practicing. 1 chart, most recent first.");
      // Back to the catalogue, then a filter and a search on top of it: all three facts in one line.
      pickPlace("Catalogue");
      filterByWorkOn("Keeping a steady beat");
      fireEvent.change(screen.getByRole("searchbox", { name: "Search charts" }), { target: { value: "swing" } });
      act(() => { vi.advanceTimersByTime(400); });
      expect(said().textContent).toMatch(/^Catalogue, filtered matching swing\. (No charts\.|\d+ charts?, easiest first\.)$/);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Library search field", () => {
  const box = () => screen.getByRole("searchbox", { name: "Search charts" }) as HTMLInputElement;
  const clear = () => screen.queryByRole("button", { name: "Clear search" });

  it("offers no Clear until something is typed, then clears the query and keeps the chip", () => {
    render(<Library charts={CHARTS} />);
    filterByWorkOn("Fills and breaks");
    // Nothing typed, nothing to clear: the placeholder keeps the whole field.
    expect(clear()).toBeNull();
    fireEvent.change(box(), { target: { value: "swing" } });
    expect(box().value).toBe("swing");
    fireEvent.click(clear()!);
    expect(box().value).toBe("");
    // The filter a drummer set survives the press; only the query goes.
    expect(screen.getByRole("button", { name: "Filter charts, 1 set" })).toBeTruthy();
    expect(document.activeElement).toBe(box());
    expect(clear()).toBeNull();
    // A query of only spaces filters nothing and still needs one press out of it.
    fireEvent.change(box(), { target: { value: "   " } });
    expect(clear()).toBeTruthy();
  });

  it("clears the search on Escape", () => {
    render(<Library charts={CHARTS} />);
    filterByWorkOn("Fills and breaks");
    fireEvent.change(box(), { target: { value: "swing" } });
    fireEvent.keyDown(box(), { key: "Escape" });
    expect(box().value).toBe("");
    // Escape is the search field's, not the sheet's: the filter set behind it stays set.
    expect(screen.getByRole("button", { name: "Filter charts, 1 set" })).toBeTruthy();
    expect(document.activeElement).toBe(box());
  });
});

describe("Library lists block (M3-135)", () => {
  const month = CHARTS.find((c) => c.id === FIRST_MONTH[0])!;

  it("is absent on a first run and until a chart in the month has opened here, then one row of doors under Continue", () => {
    render(<Library charts={CHARTS} />);
    expect(screen.queryByRole("list", { name: "Your lists" })).toBeNull();
    // Opened a chart outside the month: the Continue card, but no row for a list nothing of has been opened.
    act(() => { saveGlobalSettings(localStorage, { ...DEFAULT_GLOBAL, lastChartId: AFTER_FIRST_MONTH_ID }); });
    expect(screen.getByRole("link", { name: /^Continue / })).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Your lists" })).toBeNull();
    // A chart in the month opened on the chart screen records the place, and the row appears.
    act(() => { noteListOpened(localStorage, FIRST_MONTH_LIST_ID, month.id); });
    const rows = screen.getByRole("list", { name: "Your lists" });
    const door = within(rows).getByRole("link", { name: /Your first month/ });
    expect(door.getAttribute("href")).toBe("/list/first-month");
    expect(door.textContent).toBe("Your first month12 charts");
    // Nothing of where you are: the Continue card and the chart head say that.
    expect(rows.textContent).not.toContain(" of 12");
    // Under the Continue card, above the filters.
    const block = rows.closest(".lists")!;
    expect(block.previousElementSibling!.className).toBe("continue");
    expect(document.querySelector(".library__filters")!.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
  });

  it("counts a chart in the month opened last or practiced before places were kept, and never a first run", () => {
    saveGlobalSettings(localStorage, { ...DEFAULT_GLOBAL, lastChartId: month.id });
    render(<Library charts={CHARTS} />);
    expect(within(screen.getByRole("list", { name: "Your lists" })).getByRole("link", { name: /Your first month/ })).toBeTruthy();
  });
});

describe("Library ways into the three questions", () => {
  const find = () => screen.getAllByRole("button", { name: "Help me choose" });
  const T0 = Date.UTC(2026, 8, 1, 12);

  it("keeps the filter block to search and New chart on one row, then the chips; the finder is not in it", () => {
    saveGlobalSettings(localStorage, { ...DEFAULT_GLOBAL, lastChartId: CHARTS[0]!.id });
    render(<Library charts={CHARTS} />);
    const block = document.querySelector<HTMLElement>(".library__filters")!;
    // The layout workshop of 8 September: a row shared with New chart left New chart alone on a first
    // run, so the finder keeps the card, the empty states and the menu, and search takes that row.
    expect(within(block).queryByRole("button", { name: "Help me choose" })).toBeNull();
    const row = block.firstElementChild as HTMLElement;
    expect(row.className).toBe("library__find");
    expect(row.firstElementChild).toBe(document.querySelector(".library__search"));
    expect(within(row).getByRole("button", { name: "New chart" })).toBeTruthy();
    // One row and only one: where a chart lives went into the sheet, so nothing follows it here.
    expect(row.nextElementSibling).toBeNull();
    expect(screen.queryByRole("group", { name: "Which charts" })).toBeNull();
  });

  it("offers them in both empty states, beside Show all charts, and opens them where you stand", () => {
    render(<Library charts={CHARTS} />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search charts" }), { target: { value: "nothing matches this" } });
    const noMatch = document.querySelector<HTMLElement>(".empty")!;
    expect(within(noMatch).getByRole("button", { name: "Show all charts" })).toBeTruthy();
    // No navigation left in it: the questions open in the sheet over the list (M3-146).
    fireEvent.click(within(noMatch).getByRole("button", { name: "Help me choose" }));
    expect(screen.getByRole("heading", { name: "Help me choose" })).toBeTruthy();
    expect(screen.getByRole("dialog").textContent).toContain("What can you already play?");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    fireEvent.click(within(document.querySelector<HTMLElement>(".empty")!).getByRole("button", { name: "Show all charts" }));

    pickPlace("Favourites");
    const noFavourites = document.querySelector<HTMLElement>(".empty")!;
    expect(noFavourites.textContent).toContain("No favourites yet");
    expect(within(noFavourites).getByRole("button", { name: "Help me choose" })).toBeTruthy();
  });

  it("carries the first run card until a chart has been opened or a day practiced here", () => {
    const card = () => screen.queryByText("New here? Start your first month with the first beat, or answer three questions and get a list to start on.");
    const { unmount } = render(<Library charts={CHARTS} />);
    expect(card()).toBeTruthy();
    // The card is the one way in while it shows; the filter block never offers the finder.
    expect(find().length).toBe(1);
    expect(within(document.querySelector<HTMLElement>(".library__find")!).queryByRole("button", { name: "Help me choose" })).toBeNull();
    expect(within(document.querySelector<HTMLElement>(".library__find")!).getByRole("button", { name: "New chart" })).toBeTruthy();
    unmount();

    saveGlobalSettings(localStorage, { ...DEFAULT_GLOBAL, lastChartId: CHARTS[0]!.id });
    const withChart = render(<Library charts={CHARTS} />);
    expect(card()).toBeNull();
    // With a chart opened and a list on screen, the questions wait inside the filter sheet.
    expect(screen.queryByRole("button", { name: "Help me choose" })).toBeNull();
    withChart.unmount();

    localStorage.clear(); sessionStorage.clear();
    recordPass(localStorage, CHARTS[0]!.id, { seconds: 6, bpm: 80, at: T0 }, () => T0);
    render(<Library charts={CHARTS} />);
    expect(card()).toBeNull();
  });

  it("offers to keep a copy in the first run card's slot after a first week of practice here, signed out, and not signed in", () => {
    const DAY = 24 * 3600_000;
    for (let i = 0; i < 5; i++) recordPass(localStorage, CHARTS[0]!.id, { seconds: 6, bpm: 80, at: T0 + i * DAY }, () => T0 + i * DAY);
    const { unmount } = render(<Library charts={CHARTS} />);
    const offer = screen.getByRole("complementary", { name: "Keep a copy" });
    // Where the first run card sat: above the filters, and the first run card itself is gone.
    expect(offer.compareDocumentPosition(document.querySelector(".library__filters")!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText(/^New here\?/)).toBeNull();
    unmount();
    fake.state = { ...base, status: "signed_in", user: { id: "u1", email: "drummer@example.com" } as AccountState["user"] };
    const signedIn = render(<Library charts={CHARTS} />);
    expect(screen.queryByRole("complementary", { name: "Keep a copy" })).toBeNull();
    signedIn.unmount();
    // A cold load: the account state is still signed out while the session is looked up, but the stored
    // session says whose practice this is, so the card never flashes for a drummer whose account holds it.
    fake.state = base;
    localStorage.setItem(AUTH_STORAGE_KEY, "{}");
    render(<Library charts={CHARTS} />);
    expect(screen.queryByRole("complementary", { name: "Keep a copy" })).toBeNull();
  });
});
