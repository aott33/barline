// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { listMyCharts, newChartDocument, readMyChart } from "../myCharts";
import { loadSettings, defaultSettings, safeStorage } from "../settings";
import { barContexts } from "barline-engrave";
import { encodeShare } from "../share";
import { parseRoute } from "../route";
import { SharedScreen } from "./SharedScreen";

const ID = "11111111-0000-0000-0000-000000000001";
const chart = () => newChartDocument(ID, "Lesson beat");

beforeEach(() => { localStorage.clear(); history.replaceState(null, "", "/"); });
afterEach(cleanup);

describe("a chart that arrived in a link", () => {
  it("routes on the payload, which is base64url and never a slash", async () => {
    const payload = await encodeShare({ chart: chart() });
    expect(parseRoute(`#/s/${payload}`)).toEqual({ screen: "shared", payload });
  });

  it("shows what was sent, including the tempo and the loop it was sent at", async () => {
    const payload = await encodeShare({ chart: chart(), bpm: 70, loop: { a: 0, b: 0 } });
    render(<SharedScreen payload={payload} />);
    await waitFor(() => expect(screen.getByText("Lesson beat")).toBeTruthy());
    expect(screen.getByText(/Someone sent you this chart/)).toBeTruthy();
    // M3-16: the assignment is the bars and the speed, so both travel with the link.
    expect(screen.getByText(/70/)).toBeTruthy();
  });

  it("keeps it as your own chart, at the tempo and loop it came with, and opens it", async () => {
    const payload = await encodeShare({ chart: chart(), bpm: 70, loop: { a: 0, b: 0 } });
    render(<SharedScreen payload={payload} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Keep this chart" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Keep this chart" }));

    const kept = listMyCharts(localStorage);
    expect(kept).toHaveLength(1);
    expect(kept[0]!.title).toBe("Lesson beat");
    // Kept as imported, which the charts table's own constraint then keeps private for ever.
    expect(kept[0]!.rightsSource).toBe("imported");
    // A new id: the sender's id belongs to the sender's chart, and two people keeping
    // the same link keep two charts, which is what a handed out sheet is.
    expect(kept[0]!.id).not.toBe(ID);
    expect(readMyChart(localStorage, kept[0]!.id)).not.toBeNull();

    // The loop is validated against the chart's own meters, so the reader needs them too.
    const settings = loadSettings(safeStorage(), kept[0]!.id, defaultSettings(80, false), barContexts(chart()));
    expect(settings.bpm).toBe(70);
    expect(settings.loop).toEqual({ a: 0, b: 0 });
    expect(location.pathname).toBe(`/chart/${kept[0]!.id}`);
  });

  it("offers the page to print before the chart is kept, and the print page finds its way back", async () => {
    const payload = await encodeShare({ chart: chart() });
    render(<SharedScreen payload={payload} />);
    await screen.findByRole("heading", { level: 1, name: "Lesson beat" });
    expect(screen.getByRole("link", { name: "Print" }).getAttribute("href")).toBe(`#/s/${payload}/print`);
    cleanup();
    render(<SharedScreen payload={payload} print />);
    await screen.findByRole("heading", { level: 1, name: "Lesson beat" });
    expect(document.querySelector(".print-sheet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Print" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Chart" }).getAttribute("href")).toBe(`#/s/${payload}`);
    // A chart somebody sent prints as theirs: no author line, and nothing was kept by looking.
    expect(document.querySelector(".print-sheet__author")).toBeNull();
    expect(listMyCharts(safeStorage()).length).toBe(0);
  });

  it("says so plainly when a link does not open, and keeps nothing", async () => {
    render(<SharedScreen payload="1notarealpayload" />);
    await waitFor(() => expect(screen.getByText(/This link does not open/)).toBeTruthy());
    expect(listMyCharts(localStorage)).toHaveLength(0);
  });
});

describe("the whole journey, one device to another", () => {
  it("a chart written here, sent, and kept there, arrives with its notes and its assignment", async () => {
    // The sender's side: a chart with the practice advice a teacher wrote on it.
    const written = { ...chart(), notes: "Practice bar 1 alone at 70 before you loop it." };
    const payload = await encodeShare({ chart: written, bpm: 70, loop: { a: 0, b: 0 } });

    // The link that goes in the message. Short enough to send in one.
    const link = `https://barline.io/#/s/${payload}`;
    expect(link.length).toBeLessThan(2_000);
    expect(parseRoute(new URL(link).hash)).toEqual({ screen: "shared", payload });

    // The receiver's side: a different device, nothing in its store.
    localStorage.clear();
    render(<SharedScreen payload={payload} />);
    await waitFor(() => expect(screen.getByRole("button", { name: "Keep this chart" })).toBeTruthy());
    // The advice travels with the chart, because it is part of the chart.
    expect(screen.getByText("Practice bar 1 alone at 70 before you loop it.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep this chart" }));

    const kept = listMyCharts(localStorage)[0]!;
    expect(kept.chart.notes).toBe("Practice bar 1 alone at 70 before you loop it.");
    expect(kept.chart.rights).toEqual({ source: "imported", status: "private" });
    // Nothing about this needed an account, which is the point.
    expect(loadSettings(safeStorage(), kept.id, defaultSettings(80, false), barContexts(kept.chart)).bpm).toBe(70);
  });
});
