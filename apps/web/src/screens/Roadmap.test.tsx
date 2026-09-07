// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import {
  BUCKETS,
  COPY_FINGERPRINT,
  GLANCE_LINE,
  HONESTY,
  LAST_UPDATED,
  NO_DATES_LINE,
  ORDER_LINE,
  PLUMBING_LINE,
  Roadmap,
  SHIPPED_GAP,
  TRUST,
  copyFingerprint,
  fillCount,
  formatStamp,
  pageCopy,
} from "./Roadmap";
import { CHARTS } from "../charts";

afterEach(cleanup);

const text = () => document.querySelector<HTMLElement>(".roadmap")!.textContent ?? "";
const bucket = (id: string) => document.querySelector<HTMLElement>(`.roadmap__bucket--${id}`)!;

describe("Roadmap page", () => {
  it("says who makes Barline, that the list is not a promise, and when the page changes", () => {
    render(<Roadmap />);
    expect(screen.getByRole("heading", { level: 1, name: "What we are building" })).toBeTruthy();
    expect(screen.getByText(HONESTY)).toBeTruthy();
    expect(HONESTY).toContain("small team");
    expect(HONESTY).toContain("not a promise");
    expect(HONESTY).toContain("This page changes when something ships, not on a schedule.");
    expect(document.title).toBe("What we are building · Barline");
  });

  it("states the order, and says what stands in for dates", () => {
    render(<Roadmap />);
    expect(screen.getByText(ORDER_LINE)).toBeTruthy();
    expect(screen.getByText(NO_DATES_LINE)).toBeTruthy();
    expect(screen.getByText(GLANCE_LINE)).toBeTruthy();
  });

  it("carries the way back into the app", () => {
    render(<Roadmap />);
    const bar = document.querySelector<HTMLElement>(".appbar")!;
    expect(within(bar).getByRole("link", { name: "Library" }).getAttribute("href")).toBe("#/");
    expect(within(bar).getByRole("button", { name: "Menu" })).toBeTruthy();
  });
});

describe("Roadmap buckets", () => {
  it("shows the four buckets as sections down the page, in the plan's order", () => {
    render(<Roadmap />);
    const headings = screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);
    expect(headings).toEqual(["Shipped", "Building now", "Next", "Later, not promised"]);
    // Sections, not a row of columns: nothing on this page scrolls sideways.
    expect(document.querySelectorAll(".roadmap__bucket").length).toBe(4);
  });

  it("renders every line of every bucket, under its own release name", () => {
    render(<Roadmap />);
    for (const b of BUCKETS) {
      const section = bucket(b.id);
      expect(within(section).getByRole("heading", { level: 2, name: b.heading })).toBeTruthy();
      expect(within(section).getByText(b.release)).toBeTruthy();
      expect(within(section).getByText(b.lead)).toBeTruthy();
      const items = within(section).getAllByRole("listitem").map((li) => li.textContent);
      expect(items).toEqual(b.items.map((line) => fillCount(line, CHARTS.length)));
    }
  });

  it("counts the charts in the library rather than keeping a number in step by hand", () => {
    render(<Roadmap />);
    expect(within(bucket("shipped")).getByText(`${CHARTS.length} charts to play, at five levels, all written for this app.`)).toBeTruthy();
    expect(text()).not.toContain("{charts}");
    // A different catalogue changes the page without a word of copy being edited.
    cleanup();
    render(<Roadmap chartCount={4} />);
    expect(within(bucket("shipped")).getByText("4 charts to play, at five levels, all written for this app.")).toBeTruthy();
  });

  it("gives each release one done condition a visitor can check, and gives Later none", () => {
    render(<Roadmap />);
    for (const b of BUCKETS) {
      const done = bucket(b.id).querySelector(".roadmap__done");
      if (b.done === null) { expect(done).toBeNull(); continue; }
      expect(done!.textContent).toBe(`Done when ${b.done}`);
    }
    expect(document.querySelectorAll(".roadmap__done").length).toBe(3);
    expect(BUCKETS.find((b) => b.id === "building")!.done).toBe(
      "a teacher can write a chart, name it, and send a link a student can open with the tempo and the loop already set.",
    );
  });

  it("marks shipped work with a tick and everything else with a ring, and never with a bar or a percentage", () => {
    render(<Roadmap />);
    const marksIn = (id: string) => Array.from(bucket(id).querySelectorAll(`.roadmap__mark--${id}`));
    const shipped = marksIn("shipped");
    expect(shipped.length).toBe(BUCKETS[0]!.items.length);
    for (const mark of shipped) expect(mark.querySelector("svg")).toBeTruthy();
    for (const id of ["building", "next", "later"]) {
      const marks = marksIn(id);
      expect(marks.length).toBe(BUCKETS.find((b) => b.id === id)!.items.length);
      for (const mark of marks) expect(mark.querySelector("svg")).toBeNull();
    }
    expect(text()).not.toMatch(/%|\bper cent\b|\bprogress\b/i);
    expect(document.querySelector("progress, meter, [role='progressbar']")).toBeNull();
  });

  it("says plainly what Early access still cannot do", () => {
    render(<Roadmap />);
    expect(within(bucket("shipped")).getByText(SHIPPED_GAP)).toBeTruthy();
  });

  it("carries no version number in the shipped bucket", () => {
    render(<Roadmap />);
    // Early access was never numbered and is not being retrofitted with one.
    expect(bucket("shipped").textContent).toMatch(/Early access/);
    expect(bucket("shipped").textContent).not.toMatch(/\b\d+\.\d+\b/);
  });
});

describe("Roadmap trust line", () => {
  it("says a review happens and never says what it reviews", () => {
    render(<Roadmap />);
    const trust = document.querySelector<HTMLElement>(".roadmap__trust")!;
    // Trust sits in the release it gates, which is the one being written now.
    expect(bucket("building").contains(trust)).toBe(true);
    for (const line of TRUST) expect(within(trust).getByText(line)).toBeTruthy();
    expect(TRUST[1]).toBe("Before we invite more students, an independent security pass and paid hosting for your practice history.");
    const named = /\bendpoint|validate|unauthenticated|unbounded|token|service role|\bkey\b|origin|import path|engraver|attack|vulnerab|injection|upload/i;
    expect(trust.textContent).not.toMatch(named);
  });
});

describe("Roadmap and the work that stays off it", () => {
  /**
   * The items docs/releases.md section 7 rules off any public page, by id and
   * by the wording each is written in. One of them describes an unfixed
   * weakness in a public endpoint, so a card naming it would be a description
   * of how to attack the service; the rest are the price of the work rather
   * than the work. The plumbing line covers the whole category instead.
   */
  const OFF_THE_PAGE = [
    /\bM[0-9]-[0-9]+\b/, /\bM[0-9]-x\b/,
    /\bendpoint\b/i, /\bvalidat/i, /\bunauthenticated\b/i, /\bunbounded\b/i, /\bsize cap\b/i, /\brate limit/i,
    /\bqueue\b/i, /\brow cap\b/i, /\bretr(y|ies|ied)\b/i, /\bschema\b/i, /\bPydantic\b/i, /\bTypeScript\b/i, /\bdrift\b/i, /\bCI\b/,
    /\bsettings\.ts\b/i, /\bjsdom\b/i, /\bbrowser suite\b/i, /\bfixtures?\b/i, /\bgolden\b/i, /\bsnapshots?\b/i,
    /\bPostgREST\b/i, /\bSupabase\b/i, /\badapter\b/i, /\berror mapping\b/i, /\blinter\b/i, /\bmigrations?\b/i,
    /\bbacklog\b/i, /\bchangelog\b/i, /\btaxonomy\b/i, /\bmemory file\b/i, /\buser count\b/i,
    /\borganic reach\b/i, /\bpre-rendered\b/i, /\bredirects?\b/i, /\bpath routes\b/i, /\bsearch engines?\b/i, /\brouter\b/i,
  ];

  it("names no internal item, by id or by its wording", () => {
    render(<Roadmap />);
    const body = text();
    for (const pattern of OFF_THE_PAGE) expect(body, `internal wording on the page: ${pattern}`).not.toMatch(pattern);
  });

  it("covers the whole category in one line instead", () => {
    render(<Roadmap />);
    expect(screen.getByText(PLUMBING_LINE)).toBeTruthy();
    expect(PLUMBING_LINE).toContain("It does not get cards on this page.");
  });

  it("makes no promise about what anything costs, and links to no note that would", () => {
    render(<Roadmap />);
    expect(text()).not.toMatch(/\bpricing\b|\bprice\b|\bfree\b|\bbilling\b|\bsubscription\b|\btrial\b|\bper month\b|[£$]/i);
    const hrefs = Array.from(document.querySelectorAll(".roadmap a")).map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["#/"]);
  });
});

describe("Roadmap dates", () => {
  it("carries one date, the stamp, and no other date anywhere", () => {
    render(<Roadmap />);
    const stamp = document.querySelector<HTMLElement>(".roadmap__stamp")!;
    expect(stamp.textContent).toBe(`Last updated ${formatStamp(LAST_UPDATED)}`);
    const rest = text().replace(stamp.textContent ?? "", "");
    expect(rest).not.toMatch(/\b(19|20)\d{2}\b/);
    expect(rest).not.toMatch(/January|February|March|April|May|June|July|August|September|October|November|December/);
    expect(rest).not.toMatch(/\bin (a few|the next|about)\b|\bby the end of\b|\bcoming (weeks|months)\b|\bthis (month|quarter|year)\b|\bsoon\b|\bQ[1-4]\b/i);
  });

  it("writes the stamp in words, the same for every visitor", () => {
    expect(formatStamp("2026-09-07")).toBe("7 September 2026");
    expect(formatStamp("2026-12-31")).toBe("31 December 2026");
    expect(LAST_UPDATED).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  /**
   * The stamp is the failure mode of a roadmap: copy gets edited, the date does
   * not, and a page from four months ago looks like a page nobody maintains.
   * The fingerprint makes that impossible to do by accident. If this test
   * fails, the words changed: set LAST_UPDATED to the day of the change and
   * paste the fingerprint the failure prints.
   */
  it("cannot have its copy changed without its stamp being touched", () => {
    expect(copyFingerprint(), "the roadmap copy changed: set LAST_UPDATED to the day of the change and COPY_FINGERPRINT to the value received here").toBe(COPY_FINGERPRINT);
    expect(new Date(`${LAST_UPDATED}T00:00:00Z`).getTime()).toBeLessThanOrEqual(Date.now());
  });

  it("fingerprints every line the page renders", () => {
    render(<Roadmap />);
    const body = text();
    for (const line of pageCopy()) if (line) expect(body).toContain(fillCount(line, CHARTS.length));
    expect(copyFingerprint(["a"])).not.toBe(copyFingerprint(["b"]));
  });
});

describe("Roadmap house style", () => {
  it("uses no em dash, and speaks as we throughout", () => {
    render(<Roadmap />);
    const body = text();
    expect(body).not.toContain("\u2014");
    expect(body).toMatch(/\bwe\b/i);
    // The one first person singular on the page is the app's own button wording, quoted.
    expect(body.match(/\bI\b/g) ?? []).toEqual(["I"]);
  });
});
