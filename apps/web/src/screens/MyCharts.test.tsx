// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AccountState } from "../sync/useAccount";
import { CHARTS } from "../charts";
import { MY_CHARTS_CAP, applyRemoteChart, listMyCharts, newChartDocument, saveMyChart, tagMyChart } from "../myCharts";
import { markSent } from "../sent";
import { isFavourite } from "../settings";

const fake = vi.hoisted(() => ({ state: null as unknown as AccountState }));
vi.mock("../sync/useAccount", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sync/useAccount")>()),
  useAccount: () => [fake.state, {}] as const,
}));

import { Library } from "./Library";

/**
 * The charts a drummer writes are a filter on the library's one list, not a
 * second list above it: Mine is a chip beside Catalogue and Favourites, New chart
 * lives in the filter block whichever chip is pressed, and a row of your own
 * is the same row a catalogue chart gets.
 */

const base: AccountState = { status: "signed_out", user: null, email: "", codeSentAt: null, error: null, sync: "off", lastSyncedAt: null, handover: null };
const ID = "11111111-0000-0000-0000-000000000001";
const OTHER = "22222222-0000-0000-0000-000000000002";
const write = (id: string, title: string, at: number) => saveMyChart(localStorage, { id, title, chart: newChartDocument(id, title) }, () => at);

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
/** One list on the screen, and it carries the pressed chip's name, so it is found by role alone. */
const list = () => screen.getByRole("list");
const rows = () => within(list()).getAllByRole("listitem");
const titles = () => rows().map((r) => r.querySelector(".list__title")!.textContent);
/** New chart in the filter block, which is the one that is there whatever the filter says. */
const newChart = () => within(document.querySelector<HTMLElement>(".library__find")!).getByRole("button", { name: "New chart" });
/** Tick an answer in the sheet's What to work on row and apply it, which is what a chip used to do. */
const filterByWorkOn = (label: string) => {
  const sheet = openSheet();
  fireEvent.click(sheetRow("What to work on"));
  fireEvent.click(sheet.getByRole("checkbox", { name: new RegExp(`^${label}`) }));
  applySheet();
};

beforeEach(() => { fake.state = base; localStorage.clear(); sessionStorage.clear(); history.replaceState(null, "", "/"); });
afterEach(cleanup);

describe("the Mine filter", () => {
  it("sits second in the sheet's first row, which is where where-a-chart-lives went (M3-143)", () => {
    render(<Library charts={CHARTS} />);
    // No row of chips above the list at all: one control narrows the list, and this is it.
    expect(screen.queryByRole("group", { name: "Which charts" })).toBeNull();
    const sheet = openSheet();
    fireEvent.click(sheetRow("Which charts"));
    expect(sheet.getAllByRole("radio").map((b) => b.querySelector(".picker__option-name")!.textContent))
      .toEqual(["Catalogue", "Mine", "Favourites", "Practicing"]);
    // Always offered, empty or not: the line inside an empty Mine is how a drummer learns what it is for.
    expect(sheet.getByRole("radio", { name: "Mine, nothing here yet" }).hasAttribute("disabled")).toBe(false);
    expect(sheet.getByRole("radio", { name: `Catalogue, ${CHARTS.length} charts` })).toBeTruthy();
  });

  it("says what Mine is for when there is nothing in it, and offers both ways on", () => {
    render(<Library charts={CHARTS} />);
    pickPlace("Mine");
    expect(screen.queryByRole("list")).toBeNull();
    const empty = document.querySelector<HTMLElement>(".empty")!;
    expect(empty.textContent).toContain("Nothing here yet. Write your own beat, or keep a chart your teacher sent, and it lives in the library with the rest.");
    expect(within(empty).getByRole("button", { name: "New chart" })).toBeTruthy();
    fireEvent.click(within(empty).getByRole("button", { name: "Show all charts" }));
    expect(standingIn()).toContain("Catalogue");
    expect(rows()).toHaveLength(CHARTS.length);
  });

  it("lists the charts on this device, newest first, in the same row a catalogue chart gets", () => {
    write(ID, "Lesson beat", 1_000);
    write(OTHER, "Second beat", 2_000);
    render(<Library charts={CHARTS} />);
    // They are not in the catalogue list; Mine swaps the source rather than stacking a second list on top of it.
    expect(titles()).toHaveLength(CHARTS.length);
    expect(titles()).not.toContain("Lesson beat");

    pickPlace("Mine");
    expect(titles()).toEqual(["Second beat", "Lesson beat"]);
    expect(list().getAttribute("aria-label")).toBe("Mine");
    const row = rows()[0]!;
    expect(row.querySelector<HTMLAnchorElement>(".list__link")!.getAttribute("href")).toBe(`/chart/${OTHER}`);
    // An untagged chart reads bars, meter and tempo where a catalogue chart reads feel and subdivision.
    expect(row.querySelector(".list__meta")!.textContent).toContain("1 bar");
    expect(row.querySelector(".list__meta")!.textContent).toContain("4/4");
    // One row shape, one list: the heart and the chevron, no pencil and no bin. Editing and deleting are the editor's.
    expect(within(row).getAllByRole("button")).toHaveLength(1);
    expect(within(row).getByRole("button", { name: "Favourite" })).toBeTruthy();
    expect(within(row).queryByRole("link", { name: /^Edit / })).toBeNull();
    expect(within(row).queryByRole("button", { name: /^Delete / })).toBeNull();
  });

  it("searches the charts of your own that are on screen, by title", () => {
    write(ID, "Lesson beat", 1_000);
    write(OTHER, "Something else", 2_000);
    render(<Library charts={CHARTS} />);
    pickPlace("Mine");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search charts" }), { target: { value: "lesson" } });
    expect(titles()).toEqual(["Lesson beat"]);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search charts" }), { target: { value: "nothing like this" } });
    expect(document.querySelector(".empty")!.textContent).toContain('No charts match "nothing like this"');
  });

  it("narrows with a kind rather than being replaced by one, which the single chip row could never do", () => {
    write(ID, "Lesson beat", 1_000);
    write(OTHER, "Second beat", 2_000);
    tagMyChart(localStorage, ID, { kind: "groove" }, () => 3_000);
    render(<Library charts={CHARTS} />);
    pickPlace("Mine");
    expect(titles()).toEqual(["Lesson beat", "Second beat"]);
    // Mine and Grooves at once: your own charts, cut to the ones you called a groove.
    filterByWorkOn("Keeping a steady beat");
    expect(standingIn()).toContain("Mine");
    expect(titles()).toEqual(["Lesson beat"]);
  });

  it("says the Level row cannot apply here rather than going quiet, since your charts carry no level", () => {
    write(ID, "Lesson beat", 1_000);
    render(<Library charts={CHARTS} />);
    pickPlace("Mine");
    const sheet = openSheet();
    expect(sheet.queryByRole("button", { name: /^Level/ })).toBeNull();
    expect(screen.getByRole("dialog").textContent).toContain("Not on your charts");
    // The rows that do apply are still there to open.
    expect(sheet.getByRole("button", { name: /^What to work on/ })).toBeTruthy();
    expect(sheet.getByRole("button", { name: /^Music/ })).toBeTruthy();
  });

  it("reaches Rudiments the same way, since the sheet offers whatever the list on hand carries", () => {
    render(<Library charts={CHARTS} />);
    filterByWorkOn("Faster hands");
    expect(titles().length).toBeGreaterThan(0);
    for (const t of titles()) {
      const chart = CHARTS.find((c) => c.title === t);
      expect(chart?.tags?.kind, t ?? "").toBe("rudiment");
    }
  });

  it("takes the store's own order, newest change first, with no control to say so", () => {
    write(ID, "Lesson beat", 1_000);
    write(OTHER, "Second beat", 2_000);
    render(<Library charts={CHARTS} />);
    // There is one row of controls in the block, and nothing to relabel under Mine.
    expect(screen.queryByRole("group", { name: "Sort" })).toBeNull();
    pickPlace("Mine");
    expect(titles()).toEqual(["Second beat", "Lesson beat"]);
    // Editing the older chart makes it the newest change, and the list follows while the screen is open.
    act(() => { write(ID, "Lesson beat, edited", 3_000); });
    expect(titles()).toEqual(["Lesson beat, edited", "Second beat"]);
  });

  it("hearts one of your own charts like a catalogue card", () => {
    write(ID, "Lesson beat", 1_000);
    render(<Library charts={CHARTS} />);
    pickPlace("Mine");
    fireEvent.click(within(list()).getByRole("button", { name: "Favourite" }));
    expect(isFavourite(localStorage, ID)).toBe(true);
    expect(within(list()).getByRole("button", { name: "Remove favourite" }).getAttribute("aria-pressed")).toBe("true");
    // Favourites is a cut across both sources, so it holds the chart too.
    pickPlace("Favourites");
    expect(titles()).toEqual(["Lesson beat"]);
  });

  it("follows the account: a chart applied from a pull appears, and one deleted there leaves", () => {
    render(<Library charts={CHARTS} />);
    pickPlace("Mine");
    const record = { id: ID, title: "From the laptop", chart: newChartDocument(ID, "From the laptop"), rightsSource: "original" as const, updatedAt: 5_000, deletedAt: null };
    act(() => { applyRemoteChart(localStorage, record); });
    expect(titles()).toEqual(["From the laptop"]);
    act(() => { applyRemoteChart(localStorage, { ...record, updatedAt: 6_000, deletedAt: 6_000 }); });
    expect(screen.queryByRole("list")).toBeNull();
    expect(document.querySelector(".empty")!.textContent).toContain("Nothing here yet");
  });

  it("offers the last chart opened again, whether it came from the catalogue or from Mine", () => {
    write(ID, "Lesson beat", 1_000);
    localStorage.setItem("barline.lastchart.v1", JSON.stringify({ chartId: ID, updatedAt: 2_000 }));
    render(<Library charts={CHARTS} />);
    const card = screen.getByRole("link", { name: /^Continue / });
    expect(card.getAttribute("href")).toBe(`/chart/${ID}`);
    expect(card.getAttribute("aria-label")).toContain("Lesson beat");
    // The card reads a chart of your own the way the row does, bars and meter, not the tempo alone.
    expect(card.querySelector(".list__meta")!.textContent).toMatch(/1 bar.*4\/4.*saved /);
    // The shortcut past the list is not part of the list: the filter leaves it alone.
    filterByWorkOn("Keeping a steady beat");
    expect(screen.getByRole("link", { name: /^Continue / }).getAttribute("href")).toBe(`/chart/${ID}`);
  });
});

describe("New chart", () => {
  it("sits in the filter block beside the search field, so it is there whichever chip is pressed", () => {
    write(ID, "Lesson beat", 1_000);
    localStorage.setItem("barline.lastchart.v1", JSON.stringify({ chartId: ID, updatedAt: 2_000 }));
    render(<Library charts={CHARTS} />);
    const row = document.querySelector<HTMLElement>(".library__find")!;
    expect(within(row).getByRole("searchbox", { name: "Search charts" })).toBeTruthy();
    expect(within(row).getByRole("button", { name: "New chart" })).toBeTruthy();
    // Search is first and takes the width: it is the every-visit action, and New chart the rare one.
    expect(row.firstElementChild).toBe(document.querySelector(".library__search"));
    filterByWorkOn("Keeping a steady beat");
    expect(within(document.querySelector<HTMLElement>(".library__find")!).getByRole("button", { name: "New chart" })).toBeTruthy();
  });

  it("saves a valid one-bar chart and opens it in the editor", () => {
    render(<Library charts={CHARTS} />);
    fireEvent.click(newChart());
    const made = listMyCharts(localStorage);
    expect(made).toHaveLength(1);
    expect(made[0]!.title).toMatch(/^New chart, \d{1,2} [A-Z][a-z]{2}$/);
    expect(made[0]!.chart.bars).toHaveLength(1);
    // Straight into the editor, so the fastest beat is six taps: New chart, kick on 1 and 3, snare on 2 and 4, Save.
    expect(location.pathname).toBe(`/chart/${made[0]!.id}/edit`);
  });

  it("does the same from the Mine empty state", () => {
    render(<Library charts={CHARTS} />);
    pickPlace("Mine");
    fireEvent.click(within(document.querySelector<HTMLElement>(".empty")!).getByRole("button", { name: "New chart" }));
    expect(listMyCharts(localStorage)).toHaveLength(1);
    expect(location.pathname).toBe(`/chart/${listMyCharts(localStorage)[0]!.id}/edit`);
  });

  it("says what is wrong when the device already holds as many charts as an account can", () => {
    for (let i = 0; i < MY_CHARTS_CAP; i++) {
      const id = `1111111-0000-0000-0000-${String(i).padStart(12, "0")}`;
      write(id, `Chart ${i}`, 1_000 + i);
    }
    render(<Library charts={CHARTS} />);
    fireEvent.click(newChart());
    expect(screen.getByRole("alert").textContent).toContain(`You have ${MY_CHARTS_CAP} charts`);
    expect(location.pathname).toBe("/");
  });
});

describe("the filter row on arrival at #/my-charts", () => {
  it("starts on Mine, said by the head above the list now that there is no row of chips", () => {
    write(ID, "Lesson beat", 1_000);
    render(<Library charts={CHARTS} focus="mine" />);
    expect(standingIn()).toBe("Mine \u00b7 1 chart");
    expect(titles()).toEqual(["Lesson beat"]);
    // And the sheet opens on it, so the one control and the head agree.
    const sheet = openSheet();
    fireEvent.click(sheetRow("Which charts"));
    expect(sheet.getByRole("radio", { name: /^Mine,/ }).getAttribute("aria-checked")).toBe("true");
  });

  it("moves the filter when the route says Mine while the screen is already open", () => {
    write(ID, "Lesson beat", 1_000);
    const { rerender } = render(<Library charts={CHARTS} />);
    expect(standingIn()).toContain("Catalogue");
    // The library stays mounted across the hash change, so the initial state is never read again.
    rerender(<Library charts={CHARTS} focus="mine" />);
    expect(standingIn()).toContain("Mine");
    expect(titles()).toEqual(["Lesson beat"]);
  });
});

describe("the library row says when your chart last saved", () => {
  it("adds the saved time to your own chart, and never to a catalogue chart", () => {
    // M3-57: the fact the editor now carries, in the place a teacher looks a week later.
    write(ID, "Lesson beat", Date.now() - 60_000);
    render(<Library charts={CHARTS} focus="mine" />);
    expect(rows()[0]!.querySelector(".list__meta")!.textContent).toMatch(/saved /);
    // Signed out, the row says the chart is on this phone and nowhere else (M3-21).
    expect(rows()[0]!.querySelector(".list__meta")!.textContent).toContain("On this device only");
    cleanup();
    // A fresh tab, since the library remembers the shelf you were on within one (M3-150).
    sessionStorage.clear();
    // A catalogue chart has no saved time to speak of, so it says nothing rather than guessing.
    render(<Library charts={CHARTS} />);
    expect(rows()[0]!.querySelector(".list__meta")!.textContent).not.toMatch(/saved /);
  });

  it("still reads bars, meter, saved time and home once the chart names the limbs it works", () => {
    // A chart of your own carries tags.limbs from its first save (1.1.20); the row must not read it as a catalogue chart.
    const chart = { ...newChartDocument(ID, "Lesson beat"), tags: { limbs: ["RH", "LH", "RF"] as ("RH" | "LH" | "RF" | "LF")[] } };
    saveMyChart(localStorage, { id: ID, title: "Lesson beat", chart }, () => Date.now() - 60_000);
    render(<Library charts={CHARTS} focus="mine" />);
    const meta = rows()[0]!.querySelector(".list__meta")!.textContent!;
    expect(meta).toContain("1 bar");
    expect(meta).toContain("4/4");
    expect(meta).toMatch(/saved /);
    expect(meta).toContain("On this device only");
  });

  it("says when you sent the chart from this device, after the saved time, and nothing when you never did", () => {
    // M3-128: one date, never a log, never a claim it arrived.
    write(ID, "Lesson beat", Date.now() - 60_000);
    render(<Library charts={CHARTS} focus="mine" />);
    expect(rows()[0]!.querySelector(".list__meta")!.textContent).not.toMatch(/sent/);
    act(() => { markSent(localStorage, ID); });
    const meta = rows()[0]!.querySelector(".list__meta")!.textContent!;
    expect(meta).toMatch(/saved .*sent today, \d{1,2}:\d{2} [ap]m.*On this device only/);
    expect(meta).not.toMatch(/last sent|deliver/);
  });
});
