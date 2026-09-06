// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

// The Supabase client must never load for the routing decision; the boundary test allows a test to name the package.
const supabase = vi.hoisted(() => ({ loaded: 0 }));
vi.mock("@supabase/supabase-js", () => {
  supabase.loaded++;
  return { createClient: () => { throw new Error("the Supabase client must not load on first paint"); } };
});

import { App } from "./App";
import { DEVICE_KEY, DEFAULT_GLOBAL, saveGlobalSettings } from "./settings";
import { AUTH_STORAGE_KEY } from "./sync/supabaseBackend";

const landing = () => screen.queryByRole("button", { name: "Open Barline" });
const library = () => screen.queryByRole("searchbox", { name: "Filter charts" });

beforeEach(() => {
  localStorage.clear();
  vi.stubEnv("VITE_SUPABASE_URL", "");
  vi.stubEnv("VITE_SUPABASE_ANON_KEY", "");
  location.hash = "#/";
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
    location.hash = "#/about";
    render(<App />);
    expect(landing()).toBeTruthy();
    expect(screen.getByRole("link", { name: "Library" }).getAttribute("href")).toBe("#/");
    // jsdom delivers hashchange as a queued task, so the library arrives a tick later.
    location.hash = "#/";
    await waitFor(() => expect(library()).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: "Menu" }));
    expect(screen.getByRole("link", { name: "About Barline" }).getAttribute("href")).toBe("#/about");
  });

  it("Open Barline writes the device record and routes to #/, and the next visit lands in the library", () => {
    render(<App />);
    expect(localStorage.getItem(DEVICE_KEY)).toBeNull();
    fireEvent.click(landing()!);
    expect(location.hash).toBe("#/");
    expect(JSON.parse(localStorage.getItem(DEVICE_KEY)!)).toMatchObject({ keepAwake: true, playSide: "right", labels: {} });
    expect(library()).toBeTruthy();
    expect(landing()).toBeNull();
    // A new page load with that record present goes straight to the library.
    cleanup();
    render(<App />);
    expect(library()).toBeTruthy();
    expect(landing()).toBeNull();
  });

  it("Open Barline from #/about reaches the library too", async () => {
    location.hash = "#/about";
    render(<App />);
    fireEvent.click(landing()!);
    expect(location.hash).toBe("#/");
    await waitFor(() => expect(library()).toBeTruthy());
    expect(localStorage.getItem(DEVICE_KEY)).not.toBeNull();
  });
});
