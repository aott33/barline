// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { CHARTS } from "../charts";
import { applyRemoteFavourite, isFavourite } from "../settings";
import { ChartScreen } from "./ChartScreen";

/**
 * The chart screen renders without audio: the AudioContext is created on
 * Play, which these tests never press. The favourite toggle is what is under
 * test; the header toolbar and the dock tools each carry one heart.
 */
beforeEach(() => { localStorage.clear(); });
afterEach(cleanup);

describe("ChartScreen app bar", () => {
  it("puts the bar above the title block, scrolling with it, with the way back to the library and the menu", () => {
    render(<ChartScreen chart={CHARTS[0]!} />);
    const bar = document.querySelector<HTMLElement>(".appbar")!;
    expect(bar.className).toBe("appbar appbar--scrolls"); // not sticky: the notation keeps the height
    expect(bar.nextElementSibling!.className).toBe("chart-head");
    expect(within(bar).getByRole("link", { name: "Library" }).getAttribute("href")).toBe("#/");
    expect(within(bar).getByRole("button", { name: "Menu" })).toBeTruthy();
    // The floating pill and the dock are untouched: Back is still under the thumb.
    expect(within(document.querySelector<HTMLElement>(".toolbar")!).getByRole("link", { name: "Back to library" })).toBeTruthy();
    expect(document.querySelector(".dock")).toBeTruthy();
  });
});

describe("ChartScreen tempo unit", () => {
  it("shows a 12/8 chart's tempo as a dotted quarter and moves the slider in that unit", () => {
    const shuffle = CHARTS.find((c) => c.timeSignature?.num === 12 && c.timeSignature.den === 8)!;
    render(<ChartScreen chart={shuffle} />);
    expect(document.querySelector(".tempo__bpm")!.textContent).toBe("\u2669. 64");
    fireEvent.click(screen.getByRole("button", { name: "Show practice settings" }));
    const slider = screen.getByRole("slider", { name: "Tempo in dotted quarter beats per minute" });
    expect(slider.getAttribute("aria-valuetext")).toBe("64 dotted quarter beats per minute, 100 percent of the written tempo");
    fireEvent.click(screen.getByRole("button", { name: "Faster by 5 bpm" }));
    expect(document.querySelector(".tempo__bpm")!.textContent).toBe("\u2669. 69");
    expect(screen.getByRole("button", { name: "Written \u2669. 64" })).toBeTruthy();
    expect(JSON.parse(localStorage.getItem("barline.settings.v2")!)[shuffle.id].bpm).toBe(69);
  });
  it("keeps the plain quarter for a 4/4 chart", () => {
    render(<ChartScreen chart={CHARTS[0]!} />);
    expect(document.querySelector(".tempo__bpm")!.textContent).toMatch(/^\u2669 \d+$/);
    fireEvent.click(screen.getByRole("button", { name: "Show practice settings" }));
    expect(screen.getByRole("slider", { name: "Tempo in beats per minute" })).toBeTruthy();
  });
});

describe("ChartScreen favourite", () => {
  const chart = CHARTS[0]!;

  it("toggles the favourite from the header, keeps both hearts in step, and follows a remote change", () => {
    render(<ChartScreen chart={chart} />);
    const toolbar = document.querySelector<HTMLElement>(".toolbar")!;
    const hearts = () => screen.getAllByRole("button", { name: /^(Favourite|Remove favourite)$/ });
    expect(hearts()).toHaveLength(2);
    expect(hearts().every((b) => b.getAttribute("aria-pressed") === "false")).toBe(true);
    fireEvent.click(within(toolbar).getByRole("button", { name: "Favourite" }));
    expect(isFavourite(localStorage, chart.id)).toBe(true);
    expect(hearts().every((b) => b.getAttribute("aria-pressed") === "true" && b.getAttribute("aria-label") === "Remove favourite")).toBe(true);
    fireEvent.click(hearts()[1]!);
    expect(isFavourite(localStorage, chart.id)).toBe(false);
    expect(hearts().every((b) => b.getAttribute("aria-pressed") === "false")).toBe(true);
    act(() => { applyRemoteFavourite(localStorage, { chartId: chart.id, favourite: true, updatedAt: Date.now() + 1 }); });
    expect(hearts().every((b) => b.getAttribute("aria-pressed") === "true")).toBe(true);
  });

  it("offers the practice view from the header toolbar, beside the heart, and from the dock tools", () => {
    render(<ChartScreen chart={chart} />);
    const links = screen.getAllByRole("link", { name: "Practice history" });
    expect(links).toHaveLength(2);
    expect(links.every((a) => a.getAttribute("href") === `#/chart/${chart.id}/practice`)).toBe(true);
    const toolbar = document.querySelector<HTMLElement>(".toolbar")!;
    const order = Array.from(toolbar.children).map((el) => el.textContent);
    expect(order.indexOf("Practice")).toBe(order.indexOf("Favourite") + 1);
  });
});
