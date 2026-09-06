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
