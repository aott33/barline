// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { HERO_NAME, Landing, SITE_DATA, STRUCTURED_DATA } from "./Landing";

beforeEach(() => { localStorage.clear(); });
afterEach(cleanup);

/** Every string in docs/landing-page-brief.md except the user count (M2-39) and the phone-only hint (tested with the hint). */
const COPY = [
  "Bar Line",
  "Beat 1 from the teacher's lesson sheet.",
  "Play",
  "Stop",
  "Bar Line is a drum practice app: charts to read, loop and practice, written the way a teacher writes them.",
  "Open Bar Line",
  "Charts a teacher would write",
  "Proper drum notation: hands up, feet down, counts above the staff.",
  "Loop any bar or beat, with a real counting voice",
  "Set a loop, slow it down, hear the counts spoken, and bump the tempo a few bpm each pass.",
  "Write a beat and hand it over",
  "Write it on your phone, name it, and send one link. Your student opens it with no account, at the tempo and the loop you set.",
  "Nothing is stored on our servers unless you sign in. No analytics, no tracking, no ads.",
  "Account and privacy",
];

describe("Landing copy", () => {
  it("carries every string from the brief, verbatim, in the brief's order", () => {
    const { container } = render(<Landing onOpen={() => {}} />);
    const text = container.textContent ?? "";
    let at = 0;
    for (const s of COPY) {
      const i = text.indexOf(s, at);
      expect(i, `missing or out of order: ${s}`).toBeGreaterThanOrEqual(at);
      at = i;
    }
    expect(screen.getByRole("heading", { level: 1, name: "Bar Line" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Account and privacy" }).getAttribute("href")).toBe("/account");
    expect(document.title).toBe("Bar Line");
  });

  it("points at the roadmap from the footer, where a first-time visitor can reach it", () => {
    render(<Landing onOpen={() => {}} />);
    const foot = document.querySelector<HTMLElement>(".landing__foot")!;
    expect(within(foot).getByRole("link", { name: "What we are building" }).getAttribute("href")).toBe("/roadmap");
  });

  it("promises nothing about price, on screen or in the record a search engine reads", () => {
    // The owner's call of 10 September: the early access pricing line came off every screen
    // rather than being reworded, because a promise about what happens when it ends is a box
    // to stand in later. The Offer in the structured data went with it: a machine-readable
    // price of zero is the same promise, made where nobody would think to look for it. The
    // privacy line in the footer is a separate promise and stays.
    const { container } = render(<Landing onOpen={() => {}} />);
    const seen = (container.querySelector("main")?.textContent ?? "").toLowerCase();
    for (const promise of ["free", "early access", "price", "no ads, ever"]) {
      expect(seen).not.toContain(promise);
    }
    expect(Object.keys(STRUCTURED_DATA)).not.toContain("offers");
    expect(JSON.stringify(STRUCTURED_DATA).toLowerCase()).not.toContain("price");
  });

  it("has no input element, no image file and no em dash", () => {
    const { container } = render(<Landing onOpen={() => {}} />);
    expect(container.querySelectorAll("input, textarea, select").length).toBe(0);
    expect(container.querySelectorAll("img").length).toBe(0);
    expect(container.textContent).not.toContain("\u2014");
  });

  it("carries the app bar and the menu on a first visit, with the wordmark as the one heading", () => {
    render(<Landing onOpen={() => {}} />);
    const bar = document.querySelector<HTMLElement>(".appbar")!;
    expect(within(bar).getByRole("button", { name: "Menu" })).toBeTruthy();
    expect(within(bar).queryByRole("link", { name: "Library" })).toBeNull();
    // The wordmark is the heading, so Bar Line is written once at the top, not in the bar and again under it.
    expect(screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)).toEqual(["Bar Line"]);
    expect(document.querySelector(".landing__head")).toBeNull();
  });

  it("carries the Library back link in the bar when reached from the library, and keeps its own head", () => {
    render(<Landing back onOpen={() => {}} />);
    const bar = document.querySelector<HTMLElement>(".appbar")!;
    expect(within(bar).getByRole("link", { name: "Library" }).getAttribute("href")).toBe("/");
    expect(within(bar).getByRole("button", { name: "Menu" })).toBeTruthy();
    expect(document.querySelector(".landing__head .landing__title")?.textContent).toBe("Bar Line");
  });

  it("tells the caller when a link in the menu is followed, and not when the page's own links are", () => {
    const onLeave = vi.fn();
    render(<Landing onOpen={() => {}} onLeave={onLeave} />);
    fireEvent.click(screen.getByRole("link", { name: "What we are building" }));
    expect(onLeave).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    fireEvent.click(within(document.querySelector<HTMLElement>("#app-menu")!).getByRole("link", { name: "Library" }));
    expect(onLeave).toHaveBeenCalledTimes(1);
  });
});

describe("Landing document", () => {
  it("titles the page Bar Line, with no suffix", () => {
    document.title = "Library · Bar Line";
    render(<Landing onOpen={() => {}} />);
    expect(document.title).toBe("Bar Line");
  });

  it("carries the site and the app records as JSON-LD, and no executable script", () => {
    const { container } = render(<Landing onOpen={() => {}} />);
    const scripts = Array.from(container.querySelectorAll("script"));
    expect(scripts.length).toBe(1);
    expect(scripts[0]!.getAttribute("type")).toBe("application/ld+json");
    expect(scripts[0]!.textContent).not.toContain("<");
    const data = JSON.parse(scripts[0]!.textContent ?? "");
    expect(data).toEqual([SITE_DATA, STRUCTURED_DATA]);
    // The site record is what a search result reads the name above the link from, so it says the
    // name in full and never the one word address, and every record carries its own context.
    const site = data[0];
    expect(site["@type"]).toBe("WebSite");
    expect(site.name).toBe("Bar Line");
    expect(site.url).toBe("https://barline.io/");
    expect(site.alternateName).toBeUndefined();
    const app = data[1];
    expect(app["@type"]).toBe("WebApplication");
    expect(app.url).toBe("https://barline.io/");
    expect(app.offers).toBeUndefined();
    expect(app.description).toBe("Bar Line is a drum practice app: charts to read, loop and practice, written the way a teacher writes them.");
    for (const record of data) expect(record["@context"]).toBe("https://schema.org");
  });
});

describe("Landing hero", () => {
  it("is the engraver's SVG of bar 1 with the four counts and the three drum labels", () => {
    const { container } = render(<Landing onOpen={() => {}} />);
    const svg = container.querySelector("svg.chart-svg")!;
    expect(svg).toBeTruthy();
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toBe(HERO_NAME);
    const texts = Array.from(svg.querySelectorAll("text")).map((t) => t.textContent);
    for (const count of ["1", "2", "3", "4"]) expect(texts).toContain(count);
    for (const label of ["HH", "SD", "BD"]) expect(texts).toContain(label);
    // Bar 1 only: eight eighth-note hi-hat crosses, no second bar's counts.
    expect(texts.filter((t) => t === "1").length).toBe(1);
    expect(texts).toContain("Beat 1");
    expect(svg.querySelector(".playhead")).toBeTruthy();
  });

  it("offers Play and Stop, and stays quiet where there is no audio", () => {
    render(<Landing onOpen={() => {}} />);
    const play = screen.getByRole("button", { name: "Play" });
    const stop = screen.getByRole("button", { name: "Stop" });
    expect((stop as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(play);
    expect((play as HTMLButtonElement).disabled).toBe(false);
    expect((stop as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("Open Bar Line", () => {
  it("hands the click to the app", () => {
    const onOpen = vi.fn();
    render(<Landing onOpen={onOpen} />);
    fireEvent.click(screen.getByRole("button", { name: "Open Bar Line" }));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });
});
