import { describe, it, expect } from "vitest";
import { chartHref, parseRoute } from "./route";

describe("parseRoute", () => {
  it("treats the empty, root and unknown hashes as the library", () => {
    expect(parseRoute("")).toEqual({ screen: "library" });
    expect(parseRoute("#")).toEqual({ screen: "library" });
    expect(parseRoute("#/")).toEqual({ screen: "library" });
    expect(parseRoute("#/nope")).toEqual({ screen: "library" });
    expect(parseRoute("#/chart/")).toEqual({ screen: "library" });
    expect(parseRoute("#/chart/a/b")).toEqual({ screen: "library" });
  });

  it("parses chart routes, with or without a trailing slash", () => {
    expect(parseRoute("#/chart/01J9YB2G7QZ4N8S5T1KX3M9VWE")).toEqual({ screen: "chart", id: "01J9YB2G7QZ4N8S5T1KX3M9VWE" });
    expect(parseRoute("#/chart/abc/")).toEqual({ screen: "chart", id: "abc" });
  });

  it("round-trips ids that need escaping", () => {
    const id = "beats (lesson 1)";
    expect(parseRoute(chartHref(id))).toEqual({ screen: "chart", id });
  });

  it("falls back to the library on a malformed escape", () => {
    expect(parseRoute("#/chart/%E0%A4%A")).toEqual({ screen: "library" });
  });
});
