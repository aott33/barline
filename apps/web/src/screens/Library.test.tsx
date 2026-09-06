// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import type { AccountState } from "../sync/useAccount";
import { CHARTS } from "../charts";
import { applyRemoteChartSettings, applyRemotePreferences, saveGlobalSettings, DEFAULT_GLOBAL } from "../settings";

const fake = vi.hoisted(() => ({ state: null as unknown as AccountState }));
vi.mock("../sync/useAccount", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sync/useAccount")>()),
  useAccount: () => [fake.state, {}] as const,
}));

import { Library } from "./Library";

const base: AccountState = { status: "signed_out", user: null, email: "", error: null, sync: "off", lastSyncedAt: null };

beforeEach(() => { fake.state = base; localStorage.clear(); });
afterEach(cleanup);

describe("Library Continue card", () => {
  const chart = CHARTS[0]!;
  const other = CHARTS[1]!;

  it("appears when the account sets a last chart while the library is open, and follows that chart's settings", () => {
    render(<Library charts={CHARTS} />);
    expect(screen.queryByRole("link", { name: /^Continue / })).toBeNull();
    act(() => { applyRemotePreferences(localStorage, { guideLevel: 100, lastChartId: chart.id, updatedAt: 1 }); });
    const card = screen.getByRole("link", { name: /^Continue / });
    expect(card.getAttribute("href")).toBe(`#/chart/${chart.id}`);
    expect(card.getAttribute("aria-label")!.startsWith(`Continue ${chart.title}, whole chart`)).toBe(true);
    act(() => { applyRemoteChartSettings(localStorage, { chartId: chart.id, bpm: 72, loop: { a: 0, b: 0 }, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 2 }); });
    expect(screen.getByRole("link", { name: /^Continue / }).getAttribute("aria-label")).toMatch(/♩ 72$/);
    act(() => { applyRemotePreferences(localStorage, { guideLevel: 100, lastChartId: other.id, updatedAt: 3 }); });
    expect(screen.getByRole("link", { name: /^Continue / }).getAttribute("href")).toBe(`#/chart/${other.id}`);
  });

  it("reads the stored last chart on first paint", () => {
    saveGlobalSettings(localStorage, { ...DEFAULT_GLOBAL, lastChartId: chart.id });
    render(<Library charts={CHARTS} />);
    expect(screen.getByRole("link", { name: /^Continue / }).getAttribute("href")).toBe(`#/chart/${chart.id}`);
  });
});

describe("Library account entry point", () => {
  it("is absent on a build without sign-in", () => {
    fake.state = { ...base, status: "unavailable" };
    render(<Library charts={[]} />);
    expect(screen.queryByRole("link", { name: /Account/ })).toBeNull();
    expect(screen.getByRole("heading", { name: "Barline" })).toBeTruthy();
  });

  it("links to the account screen when signed out, with no sync mark", () => {
    render(<Library charts={[]} />);
    const link = screen.getByRole("link", { name: "Account" });
    expect(link.getAttribute("href")).toBe("#/account");
    expect(link.textContent).toBe("");
  });

  it("carries the sync mark when signed in", () => {
    fake.state = { ...base, status: "signed_in", user: { id: "u1", email: "drummer@example.com" }, sync: "idle", lastSyncedAt: Date.now() };
    const { unmount } = render(<Library charts={[]} />);
    expect(screen.getByRole("link", { name: "Account, synced" }).textContent).toBe("Synced");
    unmount();
    fake.state = { ...fake.state, sync: "offline" };
    render(<Library charts={[]} />);
    expect(screen.getByRole("link", { name: "Account, not synced" }).textContent).toBe("Not synced");
  });
});
