// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

// The Supabase client must never load for the routing decision; the boundary test allows a test to name the package.
const supabase = vi.hoisted(() => ({ loaded: 0 }));
vi.mock("@supabase/supabase-js", () => {
  supabase.loaded++;
  return { createClient: () => { throw new Error("the Supabase client must not load on first paint"); } };
});

import { App } from "./App";
import { deleteMyChart, newChartDocument, saveMyChart } from "./myCharts";
import { DEVICE_KEY, DEFAULT_GLOBAL, saveFinderAnswers, saveGlobalSettings } from "./settings";
import { CHARTS } from "./charts";
import { AUTH_STORAGE_KEY } from "./sync/supabaseBackend";

const landing = () => screen.queryByRole("button", { name: "Open Bar Line" });
const library = () => screen.queryByRole("searchbox", { name: "Search charts" });

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv("VITE_SUPABASE_URL", "");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "");
  history.replaceState(null, "", "/");
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

describe("App routing on first visit", () => {
  it("renders the landing page at #/ with no barline key and no session, with Supabase env unset", () => {
    render(<App />);
    expect(landing()).toBeTruthy();
    expect(library()).toBeNull();
    expect(screen.queryByRole("link", { name: "Library" })).toBeNull();
    expect(supabase.loaded).toBe(0);
  });

  it("carries the menu on a first visit, and Library from it opens the library and writes the device record", () => {
    render(<App />);
    expect(landing()).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    // The row's href is the hash the page is already at, so nothing else would move the visitor on.
    const row = within(document.querySelector<HTMLElement>("#app-menu")!).getByRole("link", { name: "Library" });
    expect(row.getAttribute("href")).toBe("/");
    fireEvent.click(row);
    expect(library()).toBeTruthy();
    expect(landing()).toBeNull();
    expect(localStorage.getItem(DEVICE_KEY)).not.toBeNull();
  });

  it("renders the library at #/ once any barline key exists", () => {
    saveGlobalSettings(localStorage, DEFAULT_GLOBAL);
    render(<App />);
    expect(library()).toBeTruthy();
    expect(landing()).toBeNull();
  });

  it("renders the library at #/ when a session is stored, without loading the client", () => {
    localStorage.setItem(AUTH_STORAGE_KEY, "{}");
    render(<App />);
    expect(library()).toBeTruthy();
    expect(landing()).toBeNull();
    expect(supabase.loaded).toBe(0);
  });

  it("always renders the landing page at #/about, with the Library back link, and the library reaches About through the menu", async () => {
    saveGlobalSettings(localStorage, DEFAULT_GLOBAL);
    location.hash = "/about";
    render(<App />);
    expect(landing()).toBeTruthy();
    expect(screen.getByRole("link", { name: "Library" }).getAttribute("href")).toBe("/");
    // jsdom delivers hashchange as a queued task, so the library arrives a tick later.
    history.replaceState(null, "", "/");
    await waitFor(() => expect(library()).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    expect(screen.getByRole("link", { name: "About Bar Line" }).getAttribute("href")).toBe("/about");
  });

  it("renders the roadmap at #/roadmap, from a cold visit, with the menu row marking it", () => {
    location.hash = "/roadmap";
    render(<App />);
    expect(screen.getByRole("heading", { level: 1, name: "What we are building" })).toBeTruthy();
    expect(landing()).toBeNull();
    expect(library()).toBeNull();
    expect(screen.getByRole("link", { name: "Library" }).getAttribute("href")).toBe("/");
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const row = screen.getByRole("link", { name: "What we are building" });
    expect(row.getAttribute("href")).toBe("/roadmap");
    expect(row.getAttribute("aria-current")).toBe("page");
  });

  it("Open Bar Line writes the device record and routes to #/, and the next visit lands in the library", () => {
    render(<App />);
    expect(localStorage.getItem(DEVICE_KEY)).toBeNull();
    fireEvent.click(landing()!);
    expect(location.pathname).toBe("/");
    expect(JSON.parse(localStorage.getItem(DEVICE_KEY)!)).toMatchObject({ keepAwake: true, playSide: "right", labels: {} });
    expect(library()).toBeTruthy();
    expect(landing()).toBeNull();
    // A new page load with that record present goes straight to the library.
    cleanup();
    render(<App />);
    expect(library()).toBeTruthy();
    expect(landing()).toBeNull();
  });

  it("Open Bar Line from #/about reaches the library too", async () => {
    location.hash = "/about";
    render(<App />);
    fireEvent.click(landing()!);
    expect(location.pathname).toBe("/");
    await waitFor(() => expect(library()).toBeTruthy());
    expect(localStorage.getItem(DEVICE_KEY)).not.toBeNull();
  });
});

describe("App routing for the charts a drummer writes", () => {
  const ID = "11111111-0000-0000-0000-000000000001";
  const write = (title: string) => saveMyChart(localStorage, { id: ID, title, chart: newChartDocument(ID, title) }, () => 1_000);

  it("opens one of your own charts at #/chart/<id>, with the full chart screen", async () => {
    write("Lesson beat");
    location.hash = `/chart/${ID}`;
    render(<App />);
    expect(screen.getByRole("heading", { level: 1, name: "Lesson beat" })).toBeTruthy();
    expect(document.title).toBe("Lesson beat · Bar Line");
    // The chart screen says whose it is, and the dock and the practice link are there as on any chart.
    // Signed out, the meta line says where the chart lives rather than whose it is (M3-21).
    expect(screen.getByText("On this device only")).toBeTruthy();
    expect(screen.getAllByRole("link", { name: "Practice history" })[0]!.getAttribute("href")).toBe(`/chart/${ID}/practice`);
    expect(document.querySelector("svg.chart-svg")).toBeTruthy();
  });

  it("shows its practice history at #/chart/<id>/practice", () => {
    write("Lesson beat");
    location.hash = `/chart/${ID}/practice`;
    render(<App />);
    expect(document.title).toBe("Practice · Lesson beat · Bar Line");
  });

  it("says the chart is not in the library once it is deleted, and follows a deletion from the account", async () => {
    location.hash = `/chart/${ID}`;
    render(<App />);
    expect(screen.getByText("That chart is not in the library.")).toBeTruthy();
    cleanup();

    write("Lesson beat");
    render(<App />);
    expect(screen.getByRole("heading", { level: 1, name: "Lesson beat" })).toBeTruthy();
    act(() => { deleteMyChart(localStorage, ID, () => 2_000); });
    expect(screen.getByText("That chart is not in the library.")).toBeTruthy();
  });

  it("/my-charts is the library with Mine pressed, and the menu says so", async () => {
    write("Lesson beat");
    location.hash = "/my-charts";
    render(<App />);
    expect(library()).toBeTruthy();
    const chips = within(screen.getByRole("group", { name: "Which charts" }));
    expect(chips.getByRole("button", { name: "Mine" }).getAttribute("aria-pressed")).toBe("true");
    expect(chips.getByRole("button", { name: "Catalogue" }).getAttribute("aria-pressed")).toBe("false");
    const list = within(screen.getByRole("list", { name: "Mine" }));
    expect(list.getAllByRole("listitem")).toHaveLength(1);
    expect(list.getByText("Lesson beat")).toBeTruthy();
    // The menu row for it says it is the page you are on.
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    const row = screen.getByRole("link", { name: "My charts" });
    expect(row.getAttribute("href")).toBe("/my-charts");
    expect(row.getAttribute("aria-current")).toBe("page");
  });

  it("moves the filter to Mine when My charts is followed from the library, which stays mounted across the hash change", () => {
    write("Lesson beat");
    render(<App />);
    const chip = (name: string) => within(screen.getByRole("group", { name: "Which charts" })).getByRole("button", { name });
    expect(chip("Catalogue").getAttribute("aria-pressed")).toBe("true");
    // The menu row is a link, so the screen behind it is never remounted: only a hashchange arrives.
    act(() => { location.hash = "/my-charts"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect(chip("Mine").getAttribute("aria-pressed")).toBe("true");
    expect(within(screen.getByRole("list", { name: "Mine" })).getAllByRole("listitem")).toHaveLength(1);
    // Tapping another chip changes the list and stands the hash down, because #/my-charts names a
    // list that is no longer on screen.
    fireEvent.click(chip("Catalogue"));
    expect(location.pathname).toBe("/");
    expect(within(screen.getByRole("list", { name: "Charts" })).getAllByRole("listitem")).toHaveLength(CHARTS.length);
  });

  it("My charts still works after a trip through another chip, because the hash stood down", () => {
    write("Lesson beat");
    render(<App />);
    const chip = (name: string) => within(screen.getByRole("group", { name: "Which charts" })).getByRole("button", { name });
    act(() => { location.hash = "/my-charts"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect(chip("Mine").getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(chip("Catalogue"));
    expect(chip("Catalogue").getAttribute("aria-pressed")).toBe("true");
    // The second tap of the menu row. It used to do nothing at all: the hash still read
    // #/my-charts, so following the link fired no hashchange and the filter never moved.
    act(() => { location.hash = "/my-charts"; window.dispatchEvent(new HashChangeEvent("hashchange")); });
    expect(chip("Mine").getAttribute("aria-pressed")).toBe("true");
    expect(within(screen.getByRole("list", { name: "Mine" })).getAllByRole("listitem")).toHaveLength(1);
  });

  it("a chip that is not Mine leaves the hash alone when it was never #/my-charts", () => {
    write("Lesson beat");
    history.replaceState(null, "", "/");
    render(<App />);
    const chip = (name: string) => within(screen.getByRole("group", { name: "Which charts" })).getByRole("button", { name });
    fireEvent.click(chip("Favourites"));
    expect(location.pathname).toBe("/");
  });
});

describe("App routing to the practice finder", () => {
  const ID = "11111111-0000-0000-0000-000000000009";

  it("opens the finder at #/find, with the questions and the results on one screen", async () => {
    saveGlobalSettings(localStorage, DEFAULT_GLOBAL);
    history.replaceState(null, "", "/find");
    const { unmount } = render(<App />);
    expect(screen.getByRole("heading", { level: 1, name: "Help me choose" })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 2, name: "What can you already play?" })).toBeTruthy();
    expect(library()).toBeNull();
    unmount();

    // The wizard's routes are aliases: a bookmark lands on the finder and the hash is replaced.
    saveFinderAnswers(localStorage, { level: ["A basic beat"] });
    location.hash = "/find/focus";
    render(<App />);
    expect(screen.getByRole("heading", { level: 1, name: "Help me choose" })).toBeTruthy();
    await waitFor(() => expect(location.pathname).toBe("/find"));
  });

  it("keeps a chart of your own out of the catalogue's list and puts it under Your charts", () => {
    saveMyChart(localStorage, { id: ID, title: "My own beat", chart: newChartDocument(ID, "My own beat") }, () => 1_000);
    history.replaceState(null, "", "/find");
    render(<App />);
    expect(screen.getByRole("heading", { level: 1, name: "Help me choose" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Charts" })).queryByText("My own beat")).toBeNull();
    expect(within(screen.getByRole("list", { name: "Charts" })).getAllByRole("listitem").length).toBe(CHARTS.length);
    expect(within(screen.getByRole("region", { name: "Your charts" })).getByText("My own beat")).toBeTruthy();
  });
});

describe("the crash screen and what a report says about a screen", () => {
  it("catches a throw, offers the library and Report this, and keeps the error for the report", async () => {
    const { ScreenBoundary } = await import("./App");
    const { diagnostics, resetDiagnostics } = await import("./diagnostics");
    resetDiagnostics();
    const Broken = () => { throw new TypeError("no such drum"); };
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      render(<ScreenBoundary><Broken /></ScreenBoundary>);
    } finally {
      quiet.mockRestore();
    }
    expect(screen.getByText("This screen could not be shown. The chart may be one Bar Line cannot draw.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to the library" }).getAttribute("href")).toBe("/");
    expect(screen.getByRole("link", { name: "Report this" }).getAttribute("href")).toBe("/report");
    expect(diagnostics().error).toBe("TypeError: no such drum");
  });

  it("names a screen for a report by its title for a catalogue chart and never by contents for your own", async () => {
    const { describeRoute } = await import("./App");
    expect(describeRoute({ screen: "chart", id: CHARTS[0]!.id })).toEqual(["chart", CHARTS[0]!.title]);
    expect(describeRoute({ screen: "edit", id: "01J9NOTINTHECATALOGUE00000" })).toEqual(["edit", "one of your own charts"]);
    expect(describeRoute({ screen: "library", focus: "mine" })).toEqual(["my charts", ""]);
    expect(describeRoute({ screen: "shared", payload: "abc" })).toEqual(["shared", ""]);
    expect(describeRoute({ screen: "roadmap" })).toEqual(["roadmap", ""]);
    // A list is named by its name, never read as a chart id (M3-135).
    expect(describeRoute({ screen: "list", id: "first-month" })).toEqual(["list", "Your first month"]);
    expect(describeRoute({ screen: "list", id: "month-two" })).toEqual(["list", "a list no longer here"]);
  });
});
