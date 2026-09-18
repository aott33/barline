import { describe, it, expect } from "vitest";
import { ACCOUNT_HREF, CREDITS_HREF, FINDER_HREF, MY_CHARTS_HREF, PRACTICE_HREF, ROADMAP_HREF, WORDS_HREF, chartHref, editHref, listHref, parseRoute, practiceHref, printHref, sharedHref, sharedPrintHref } from "./route";
import { FINDER_QUESTIONS } from "./finder";

describe("parseRoute", () => {
  it("treats the empty, root and unknown hashes as the library", () => {
    expect(parseRoute("")).toEqual({ screen: "library" });
    expect(parseRoute("#")).toEqual({ screen: "library" });
    expect(parseRoute("/")).toEqual({ screen: "library" });
    expect(parseRoute("/nope")).toEqual({ screen: "library" });
    expect(parseRoute("/chart/")).toEqual({ screen: "library" });
    expect(parseRoute("/chart/a/b")).toEqual({ screen: "library" });
  });

  it("parses #/report as the report screen", () => {
    expect(parseRoute("/report")).toEqual({ screen: "report" });
    expect(parseRoute("/report/")).toEqual({ screen: "report" });
  });

  it("parses #/my-charts as the library opened on My charts", () => {
    expect(MY_CHARTS_HREF).toBe("/my-charts");
    expect(parseRoute(MY_CHARTS_HREF)).toEqual({ screen: "library", focus: "mine" });
    expect(parseRoute("/my-charts/")).toEqual({ screen: "library", focus: "mine" });
    expect(parseRoute("/my-chart")).toEqual({ screen: "library" });
  });

  it("parses a list of charts at /list/<id> (M3-135), and nothing else under /list", () => {
    expect(listHref("first-month")).toBe("/list/first-month");
    expect(parseRoute("/list/first-month")).toEqual({ screen: "list", id: "first-month" });
    expect(parseRoute("/list/first-month/")).toEqual({ screen: "list", id: "first-month" });
    expect(parseRoute("#/list/first-month")).toEqual({ screen: "list", id: "first-month" });
    expect(parseRoute(listHref("a b"))).toEqual({ screen: "list", id: "a b" });
    expect(parseRoute("/list/")).toEqual({ screen: "library" });
    expect(parseRoute("/list")).toEqual({ screen: "library" });
    expect(parseRoute("/list/a/b")).toEqual({ screen: "library" });
    expect(parseRoute("/list/%E0%A4%A")).toEqual({ screen: "library" });
    expect(parseRoute("/lists")).toEqual({ screen: "library" });
  });

  it("parses chart routes, with or without a trailing slash", () => {
    expect(parseRoute("/chart/01J9YB2G7QZ4N8S5T1KX3M9VWE")).toEqual({ screen: "chart", id: "01J9YB2G7QZ4N8S5T1KX3M9VWE" });
    expect(parseRoute("/chart/abc/")).toEqual({ screen: "chart", id: "abc" });
  });

  it("round-trips ids that need escaping", () => {
    const id = "beats (lesson 1)";
    expect(parseRoute(chartHref(id))).toEqual({ screen: "chart", id });
  });

  it("falls back to the library on a malformed escape", () => {
    expect(parseRoute("/chart/%E0%A4%A")).toEqual({ screen: "library" });
  });

  it("parses a chart's edit route", () => {
    expect(editHref("abc")).toBe("/chart/abc/edit");
    expect(parseRoute(editHref("abc"))).toEqual({ screen: "edit", id: "abc" });
    expect(parseRoute("/chart/abc/edit/")).toEqual({ screen: "edit", id: "abc" });
    expect(parseRoute(editHref("beats (lesson 1)"))).toEqual({ screen: "edit", id: "beats (lesson 1)" });
    expect(parseRoute("/chart/abc/editor")).toEqual({ screen: "library" });
  });

  it("parses a chart's print route, and the print route of a chart somebody sent", () => {
    expect(printHref("abc")).toBe("/chart/abc/print");
    expect(parseRoute(printHref("abc"))).toEqual({ screen: "print", id: "abc" });
    expect(parseRoute("/chart/abc/print/")).toEqual({ screen: "print", id: "abc" });
    expect(parseRoute("/chart/abc/printed")).toEqual({ screen: "library" });
    expect(sharedPrintHref("AbC_-9")).toBe("#/s/AbC_-9/print");
    expect(parseRoute(sharedHref("AbC_-9"))).toEqual({ screen: "shared", payload: "AbC_-9" });
    expect(parseRoute(sharedPrintHref("AbC_-9"))).toEqual({ screen: "shared", payload: "AbC_-9", print: true });
    expect(parseRoute("#/s/AbC_-9/printed")).toEqual({ screen: "library" });
  });

  it("parses a chart's practice route, and nothing else under a chart", () => {
    expect(practiceHref("abc")).toBe("/chart/abc/practice");
    expect(parseRoute(practiceHref("abc"))).toEqual({ screen: "practice", id: "abc" });
    expect(parseRoute("/chart/abc/practice/")).toEqual({ screen: "practice", id: "abc" });
    expect(parseRoute(practiceHref("beats (lesson 1)"))).toEqual({ screen: "practice", id: "beats (lesson 1)" });
    expect(parseRoute("/chart/abc/practicing")).toEqual({ screen: "library" });
    expect(parseRoute("/chart//practice")).toEqual({ screen: "library" });
  });

  it("parses the practice across every chart route, and keeps it apart from a chart's own", () => {
    expect(PRACTICE_HREF).toBe("/practice");
    expect(parseRoute(PRACTICE_HREF)).toEqual({ screen: "practice_all" });
    expect(parseRoute("/practice/")).toEqual({ screen: "practice_all" });
    expect(parseRoute("/practice/abc")).toEqual({ screen: "library" });
  });

  it("parses the credits route", () => {
    expect(CREDITS_HREF).toBe("/credits");
    expect(parseRoute(CREDITS_HREF)).toEqual({ screen: "credits" });
    expect(parseRoute("/credits/")).toEqual({ screen: "credits" });
    expect(parseRoute("/credits/kit")).toEqual({ screen: "library" });
  });

  it("parses the drum words route", () => {
    expect(WORDS_HREF).toBe("/words");
    expect(parseRoute(WORDS_HREF)).toEqual({ screen: "words" });
    expect(parseRoute("/words/")).toEqual({ screen: "words" });
    expect(parseRoute("/words/ghost")).toEqual({ screen: "library" });
  });

  it("parses the account route, with or without a trailing slash", () => {
    expect(ACCOUNT_HREF).toBe("/account");
    expect(parseRoute(ACCOUNT_HREF)).toEqual({ screen: "account" });
    expect(parseRoute("/account/")).toEqual({ screen: "account" });
  });

  it("parses the roadmap, with or without a trailing slash, and nothing under it", () => {
    expect(ROADMAP_HREF).toBe("/roadmap");
    expect(parseRoute(ROADMAP_HREF)).toEqual({ screen: "roadmap" });
    expect(parseRoute("/roadmap/")).toEqual({ screen: "roadmap" });
    expect(parseRoute("/roadmaps")).toEqual({ screen: "library" });
    expect(parseRoute("/roadmap/1.0")).toEqual({ screen: "library" });
    expect(parseRoute("/road")).toEqual({ screen: "library" });
  });

  it("lands #/find on the library with the questions open, now that they live in its filter sheet", () => {
    expect(FINDER_HREF).toBe("/find");
    expect(parseRoute(FINDER_HREF)).toEqual({ screen: "library", focus: "find" });
    expect(parseRoute("/find/")).toEqual({ screen: "library", focus: "find" });
  });

  it("keeps the wizard's four routes working, for anyone who bookmarked one", () => {
    // The questions and the results were a route each once, then one screen, and now a view in the
    // library's filter sheet. Every one of them still opens the questions rather than a dead end.
    const asking = { screen: "library", focus: "find" };
    for (const q of FINDER_QUESTIONS) expect(parseRoute(`/find/${q.id}`)).toEqual(asking);
    expect(parseRoute("/find/results")).toEqual(asking);
    expect(parseRoute("/find/results/")).toEqual(asking);
    expect(parseRoute("/find/gear")).toEqual(asking);
    expect(parseRoute("/find/RESULTS")).toEqual(asking);
  });

  it("leaves the other routes alone", () => {
    expect(parseRoute("/finder")).toEqual({ screen: "library" });
    expect(parseRoute("/find/level/1")).toEqual({ screen: "library" });
    expect(parseRoute("/chart/find")).toEqual({ screen: "chart", id: "find" });
  });

  it("does not mistake near misses or sign-in link tokens for the account route", () => {
    expect(parseRoute("/accounts")).toEqual({ screen: "library" });
    expect(parseRoute("/account/settings")).toEqual({ screen: "library" });
    expect(parseRoute("#access_token=abc&refresh_token=def")).toEqual({ screen: "library" });
  });
});
