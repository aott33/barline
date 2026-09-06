// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AccountState } from "../sync/useAccount";
import { CHARTS } from "../charts";
import { MY_CHARTS_CAP, applyRemoteChart, listMyCharts, newChartDocument, readMyChartRecord, saveMyChart } from "../myCharts";
import { isFavourite } from "../settings";

const fake = vi.hoisted(() => ({ state: null as unknown as AccountState }));
vi.mock("../sync/useAccount", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sync/useAccount")>()),
  useAccount: () => [fake.state, {}] as const,
}));

import { Library } from "./Library";

const base: AccountState = { status: "signed_out", user: null, email: "", codeSentAt: null, error: null, sync: "off", lastSyncedAt: null, handover: null };
const ID = "11111111-0000-0000-0000-000000000001";
const OTHER = "22222222-0000-0000-0000-000000000002";
const write = (id: string, title: string, at: number) => saveMyChart(localStorage, { id, title, chart: newChartDocument(id, title) }, () => at);
const section = () => screen.getByRole("region", { name: "My charts" });

beforeEach(() => { fake.state = base; localStorage.clear(); location.hash = "#/"; });
afterEach(cleanup);

describe("My charts in the library", () => {
  it("offers New chart with nothing there yet, and says so in one line", () => {
    render(<Library charts={CHARTS} />);
    const mine = section();
    expect(within(mine).getByRole("heading", { name: "My charts" })).toBeTruthy();
    expect(within(mine).getByRole("button", { name: "New chart" })).toBeTruthy();
    expect(within(mine).getByText("No charts of your own yet. New chart starts one.")).toBeTruthy();
    expect(within(mine).queryByRole("list")).toBeNull();
  });

  it("lists the charts on this device above the catalogue, newest first, with title and meta", () => {
    write(ID, "Lesson beat", 1_000);
    write(OTHER, "Second beat", 2_000);
    render(<Library charts={CHARTS} />);
    const rows = within(section()).getAllByRole("listitem");
    expect(rows.map((r) => r.querySelector(".list__title")!.textContent)).toEqual(["Second beat", "Lesson beat"]);
    expect(rows[0]!.querySelector(".list__meta")!.textContent).toContain("1 bar");
    expect(rows[0]!.querySelector(".list__meta")!.textContent).toContain("4/4");
    expect(rows[0]!.querySelector<HTMLAnchorElement>(".list__link")!.getAttribute("href")).toBe(`#/chart/${OTHER}`);
    // Every row of your own has a way into the editor.
    expect(within(rows[0]!).getByRole("link", { name: "Edit Second beat" }).getAttribute("href")).toBe(`#/chart/${OTHER}/edit`);
    // The section comes before the catalogue's own list on the page.
    const lists = screen.getAllByRole("list");
    expect(lists[0]!.getAttribute("aria-label")).toBe("Charts you wrote");
  });

  it("New chart saves a valid one-bar chart and opens it in the editor", () => {
    render(<Library charts={CHARTS} />);
    fireEvent.click(within(section()).getByRole("button", { name: "New chart" }));
    const made = listMyCharts(localStorage);
    expect(made).toHaveLength(1);
    expect(made[0]!.title).toBe("New chart");
    expect(made[0]!.chart.bars).toHaveLength(1);
    // Straight into the editor, so the fastest beat is six taps: New chart, kick on 1 and 3, snare on 2 and 4, Save.
    expect(location.hash).toBe(`#/chart/${made[0]!.id}/edit`);
  });

  it("says what is wrong when the device already holds as many charts as an account can", () => {
    for (let i = 0; i < MY_CHARTS_CAP; i++) {
      const id = `1111111-0000-0000-0000-${String(i).padStart(12, "0")}`;
      write(id, `Chart ${i}`, 1_000 + i);
    }
    render(<Library charts={CHARTS} />);
    fireEvent.click(within(section()).getByRole("button", { name: "New chart" }));
    expect(screen.getByRole("alert").textContent).toContain(`You have ${MY_CHARTS_CAP} charts`);
    expect(location.hash).toBe("#/");
  });

  it("deletes only after the row asks, and Keep leaves the chart alone", () => {
    write(ID, "Lesson beat", 1_000);
    render(<Library charts={CHARTS} />);
    fireEvent.click(within(section()).getByRole("button", { name: "Delete Lesson beat" }));
    expect(within(section()).getByText("Delete Lesson beat?")).toBeTruthy();
    fireEvent.click(within(section()).getByRole("button", { name: "Keep" }));
    expect(listMyCharts(localStorage)).toHaveLength(1);

    fireEvent.click(within(section()).getByRole("button", { name: "Delete Lesson beat" }));
    fireEvent.click(within(section()).getByRole("button", { name: "Delete" }));
    expect(listMyCharts(localStorage)).toEqual([]);
    expect(within(section()).getByText("No charts of your own yet. New chart starts one.")).toBeTruthy();
    // The row is kept with deletedAt set, so the deletion reaches the account like any other write.
    expect(readMyChartRecord(localStorage, ID)!.deletedAt).not.toBeNull();
  });

  it("hearts one of your own charts like a catalogue card", () => {
    write(ID, "Lesson beat", 1_000);
    render(<Library charts={CHARTS} />);
    fireEvent.click(within(section()).getByRole("button", { name: "Favourite" }));
    expect(isFavourite(localStorage, ID)).toBe(true);
    expect(within(section()).getByRole("button", { name: "Remove favourite" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("follows the account: a chart applied from a pull appears, and one deleted there leaves", () => {
    render(<Library charts={CHARTS} />);
    const record = { id: ID, title: "From the laptop", chart: newChartDocument(ID, "From the laptop"), rightsSource: "original" as const, updatedAt: 5_000, deletedAt: null };
    act(() => { applyRemoteChart(localStorage, record); });
    expect(within(section()).getByText("From the laptop")).toBeTruthy();
    act(() => { applyRemoteChart(localStorage, { ...record, updatedAt: 6_000, deletedAt: 6_000 }); });
    expect(within(section()).queryByText("From the laptop")).toBeNull();
  });

  it("offers the last chart opened again, whether it came from the catalogue or from My charts", () => {
    write(ID, "Lesson beat", 1_000);
    localStorage.setItem("barline.lastchart.v1", JSON.stringify({ chartId: ID, updatedAt: 2_000 }));
    render(<Library charts={CHARTS} />);
    const card = screen.getByRole("link", { name: /^Continue / });
    expect(card.getAttribute("href")).toBe(`#/chart/${ID}`);
    expect(card.getAttribute("aria-label")).toContain("Lesson beat");
  });
});
