// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { Chart } from "@barline/chart-schema";
import type { AccountState } from "../sync/useAccount";
import { CHARTS } from "../charts";
import { FINDER_QUESTIONS, PAD_ANSWER, matchesAnswer, rankCharts } from "../finder";
import { readFinderAnswers, saveFinderAnswers } from "../settings";
import { OUTBOX_KEY, readOutbox } from "../sync/engine";

const fake = vi.hoisted(() => ({ state: null as unknown as AccountState }));
vi.mock("../sync/useAccount", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sync/useAccount")>()),
  useAccount: () => [fake.state, {}] as const,
}));

import { Finder } from "./Finder";

const base: AccountState = { status: "signed_out", user: null, email: "", codeSentAt: null, error: null, sync: "off", lastSyncedAt: null, handover: null };

const [LEVEL, FOCUS, GENRE] = FINDER_QUESTIONS;

/** A one-bar chart of quarter notes on the drums named, tagged as given. */
const played = (id: string, title: string, drums: string[], tags: Chart["tags"]): Chart => ({
  schemaVersion: "1.0", id, title, tags,
  bars: [{ voices: [{ stem: "up", events: drums.map((drum) => ({ dur: "1/4", notes: [{ drum }] })) }] }],
});

const titles = () => screen.getAllByRole("listitem").map((li) => within(li).getByRole("link").textContent ?? "");

beforeEach(() => { fake.state = base; localStorage.clear(); location.hash = "#/find"; });
afterEach(cleanup);

describe("Finder steps", () => {
  it("renders each question and its answers from the taxonomy, one per screen", () => {
    render(<Finder charts={CHARTS} step={LEVEL!.id} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(LEVEL!.text);
    expect(screen.getByText("Question 1 of 3")).toBeTruthy();
    const group = screen.getByRole("radiogroup");
    for (const option of LEVEL!.options) expect(within(group).getByRole("radio", { name: option.label })).toBeTruthy();
    cleanup();

    render(<Finder charts={CHARTS} step={FOCUS!.id} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(FOCUS!.text);
    expect(screen.getByText("Question 2 of 3")).toBeTruthy();
    for (const option of FOCUS!.options) expect(screen.getByRole("radio", { name: option.label })).toBeTruthy();
  });

  it("renders the hint under each level answer", () => {
    render(<Finder charts={CHARTS} step={LEVEL!.id} />);
    for (const option of LEVEL!.options) expect(screen.getByText(option.hint!)).toBeTruthy();
    const radio = screen.getByRole("radio", { name: "A basic beat" });
    expect(document.getElementById(radio.getAttribute("aria-describedby")!)!.textContent)
      .toBe("hi-hat, kick and snare, kept going for a whole song");
  });

  it("takes one answer on level, and more than one on genre, writing every tap to the device", () => {
    render(<Finder charts={CHARTS} step={LEVEL!.id} />);
    fireEvent.click(screen.getByRole("radio", { name: "A basic beat" }));
    expect(screen.getByRole("radio", { name: "A basic beat" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("radio", { name: "Beats and fills" }));
    expect(screen.getByRole("radio", { name: "A basic beat" }).getAttribute("aria-checked")).toBe("false");
    expect(readFinderAnswers(localStorage)).toEqual({ level: ["Beats and fills"] });
    cleanup();

    render(<Finder charts={CHARTS} step={GENRE!.id} />);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Rock and pop" }));
    fireEvent.click(screen.getByRole("button", { name: "Funk and soul" }));
    expect(screen.getByRole("button", { name: "Rock and pop" }).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: "Funk and soul" }).getAttribute("aria-pressed")).toBe("true");
    expect(readFinderAnswers(localStorage).genre).toEqual(["Rock and pop", "Funk and soul"]);
    // Tapping a chosen answer again takes it back off.
    fireEvent.click(screen.getByRole("button", { name: "Rock and pop" }));
    expect(readFinderAnswers(localStorage).genre).toEqual(["Funk and soul"]);
  });

  it("counts the ranked list for the answers so far and offers it as the way to stop early", () => {
    render(<Finder charts={CHARTS} step={LEVEL!.id} />);
    const count = () => screen.getByRole("link", { name: /^See / });
    expect(count().textContent).toBe(`See ${CHARTS.length} charts now`);
    expect(count().getAttribute("href")).toBe("#/find/results");
    fireEvent.click(screen.getByRole("radio", { name: "Just starting" }));
    const ranked = rankCharts(CHARTS, { level: ["Just starting"] }).charts.length;
    expect(count().textContent).toBe(`See ${ranked} charts now`);
    expect(ranked).toBeLessThan(CHARTS.length);
  });

  it("Skip records nothing for the question and moves on, and Next moves on with the answer kept", () => {
    render(<Finder charts={CHARTS} step={LEVEL!.id} />);
    fireEvent.click(screen.getByRole("radio", { name: "Just starting" }));
    fireEvent.click(screen.getByRole("button", { name: "Skip" }));
    expect(readFinderAnswers(localStorage)).toEqual({});
    expect(location.hash).toBe(`#/find/${FOCUS!.id}`);
    cleanup();

    render(<Finder charts={CHARTS} step={FOCUS!.id} />);
    fireEvent.click(screen.getByRole("radio", { name: "My feet" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(readFinderAnswers(localStorage)).toEqual({ focus: ["My feet"] });
    expect(location.hash).toBe(`#/find/${GENRE!.id}`);
    cleanup();

    render(<Finder charts={CHARTS} step={GENRE!.id} />);
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(location.hash).toBe("#/find/results");
  });

  it("carries a named Back link to the library and says the finder is the page you are on", () => {
    render(<Finder charts={CHARTS} step={LEVEL!.id} />);
    const bar = document.querySelector<HTMLElement>(".appbar")!;
    expect(within(bar).getByRole("link", { name: "Library" }).getAttribute("href")).toBe("#/");
    fireEvent.click(within(bar).getByRole("button", { name: "Menu" }));
    const menu = within(screen.getByRole("dialog"));
    expect(menu.getByRole("link", { name: "Help me choose" }).getAttribute("aria-current")).toBe("page");
    expect(menu.getByRole("link", { name: "Library" }).getAttribute("aria-current")).toBeNull();
  });
});

describe("Finder results", () => {
  it("with no answers lists every catalogue chart in the finder's order", () => {
    render(<Finder charts={CHARTS} step="results" />);
    expect(screen.getByText("Every chart, easiest first.")).toBeTruthy();
    expect(titles().length).toBe(CHARTS.length);
    expect(titles()[0]!.startsWith(rankCharts(CHARTS, {}).charts[0]!.title)).toBe(true);
  });

  it("opens #/find on the results once this device has answers, and question 1 before that", () => {
    const { unmount } = render(<Finder charts={CHARTS} step="" />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(LEVEL!.text);
    unmount();
    saveFinderAnswers(localStorage, { level: ["A basic beat"] });
    render(<Finder charts={CHARTS} step="" />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Your short list");
  });

  it("puts the genre matches first and keeps the rest under them", () => {
    saveFinderAnswers(localStorage, { level: ["Ghost notes and shuffles"], genre: ["Funk and soul"] });
    render(<Finder charts={CHARTS} step="results" />);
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
    render(<Finder charts={charts} step="results" />);
    expect(titles().length).toBe(2);
    const line = screen.getByText(/^Nothing yet in /).textContent!;
    expect(line).toBe("Nothing yet in jazz and blues, fills and breaks, just starting, so here is every chart. Easiest first.");
    expect(line.indexOf("jazz and blues")).toBeLessThan(line.indexOf("fills and breaks"));

    // Change answers goes back to question 1 with everything still selected.
    expect(screen.getByRole("link", { name: "Change answers" }).getAttribute("href")).toBe(`#/find/${LEVEL!.id}`);
    cleanup();
    render(<Finder charts={charts} step={LEVEL!.id} />);
    expect(screen.getByRole("radio", { name: "Just starting" }).getAttribute("aria-checked")).toBe("true");
    cleanup();
    render(<Finder charts={charts} step={FOCUS!.id} />);
    expect(screen.getByRole("radio", { name: "Fills and breaks" }).getAttribute("aria-checked")).toBe("true");
  });

  it("holds the pad toggle: hands only, and the paradiddle under a kick is not offered", () => {
    render(<Finder charts={CHARTS} step="results" />);
    const pad = () => screen.getByRole("button", { name: "Pad only, hands" });
    expect(pad().getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(pad());
    expect(pad().getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByText("Hands only, playable on a pad. Easiest first.")).toBeTruthy();
    const onPad = CHARTS.filter((c) => matchesAnswer(c, PAD_ANSWER));
    expect(onPad.length).toBeGreaterThan(0);
    expect(titles().length).toBe(onPad.length);
    for (const chart of CHARTS) {
      const shown = titles().some((t) => t.startsWith(chart.title));
      expect(shown, chart.title).toBe(matchesAnswer(chart, PAD_ANSWER));
    }
    fireEvent.click(pad());
    expect(titles().length).toBe(CHARTS.length);
  });

  it("opens a chart at #/chart/<id>, like a library row", () => {
    render(<Finder charts={CHARTS} step="results" />);
    const first = rankCharts(CHARTS, {}).charts[0]!;
    const row = screen.getAllByRole("listitem")[0]!;
    expect(within(row).getByRole("link").getAttribute("href")).toBe(`#/chart/${first.id}`);
    expect(within(row).getByRole("button", { name: /favourite/i })).toBeTruthy();
  });

  it("keeps the answers across a remount and a route change, and Start over forgets them", () => {
    render(<Finder charts={CHARTS} step={LEVEL!.id} />);
    fireEvent.click(screen.getByRole("radio", { name: "A basic beat" }));
    cleanup();
    // A route change and a fresh mount both find the answer where it was left.
    render(<Finder charts={CHARTS} step={GENRE!.id} />);
    fireEvent.click(screen.getByRole("button", { name: "Latin and reggae" }));
    cleanup();
    render(<Finder charts={CHARTS} step={LEVEL!.id} />);
    expect(screen.getByRole("radio", { name: "A basic beat" }).getAttribute("aria-checked")).toBe("true");
    expect(readFinderAnswers(localStorage)).toEqual({ level: ["A basic beat"], genre: ["Latin and reggae"] });
    cleanup();

    render(<Finder charts={CHARTS} step="results" />);
    fireEvent.click(screen.getByRole("button", { name: "Start over" }));
    expect(readFinderAnswers(localStorage)).toEqual({});
    expect(location.hash).toBe(`#/find/${LEVEL!.id}`);
    // A finder pass is a starting point, not a preference: nothing is queued for an account.
    expect(localStorage.getItem(OUTBOX_KEY)).toBeNull();
    expect(readOutbox(localStorage)).toEqual([]);
  });
});
