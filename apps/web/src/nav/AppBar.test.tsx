// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ROUTE_EVENT } from "../route";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AccountState } from "../sync/useAccount";
import { COARSE_POINTER, NARROW_VIEWPORT, STANDALONE } from "../screens/HomeScreenHint";

const fake = vi.hoisted(() => ({ state: null as unknown as AccountState }));
vi.mock("../sync/useAccount", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../sync/useAccount")>()),
  useAccount: () => [fake.state, {}] as const,
}));

const update = vi.hoisted(() => ({ offer: { waiting: false, version: null as string | null, applying: false }, apply: vi.fn() }));
vi.mock("../update", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../update")>()),
  useUpdateOffer: () => ({ ...update.offer, update: update.apply }),
}));

import { AppBar } from "./AppBar";
import { installLine } from "../install";

const base: AccountState = { status: "signed_out", user: null, email: "", codeSentAt: null, error: null, sync: "off", lastSyncedAt: null, handover: null };

/** A matchMedia fake, as the home screen hint's own tests use: each query answers from `on`. */
function fakeMedia(on: Record<string, boolean>) {
  window.matchMedia = ((q: string) => ({
    matches: on[q] === true,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}
const desktop = () => fakeMedia({ [COARSE_POINTER]: false, [NARROW_VIEWPORT]: false, [STANDALONE]: false });
const phone = () => fakeMedia({ [COARSE_POINTER]: true, [NARROW_VIEWPORT]: true, [STANDALONE]: false });

const menuButton = () => screen.getByRole("button", { name: /^Menu/ });
const open = () => fireEvent.click(menuButton());
const dialog = () => screen.getByRole("dialog", { name: "Menu" });

beforeEach(() => { fake.state = base; update.offer = { waiting: false, version: null, applying: false }; update.apply.mockClear(); localStorage.clear(); desktop(); });
afterEach(cleanup);

describe("App bar", () => {
  it("leads with the wordmark when there is no way back, and with the named back link when there is", () => {
    const { unmount } = render(<AppBar here="library" />);
    expect(screen.getByRole("link", { name: "Bar Line" }).getAttribute("href")).toBe("/");
    unmount();
    render(<AppBar back={{ href: "/chart/x", label: "Chart" }} />);
    expect(screen.queryByRole("link", { name: "Bar Line" })).toBeNull();
    expect(screen.getByRole("link", { name: "Chart" }).getAttribute("href")).toBe("/chart/x");
  });

  it("sticks by default and scrolls with the page where the screen asks it to", () => {
    const { unmount } = render(<AppBar here="library" />);
    expect(document.querySelector(".appbar")!.className).toBe("appbar");
    unmount();
    render(<AppBar back={{ href: "/", label: "Library" }} sticky={false} />);
    expect(document.querySelector(".appbar")!.className).toBe("appbar appbar--scrolls");
  });

  it("names the menu it opens and says whether it is open", () => {
    render(<AppBar here="library" />);
    expect(menuButton().getAttribute("aria-haspopup")).toBe("dialog");
    expect(menuButton().getAttribute("aria-controls")).toBe("app-menu");
    expect(menuButton().getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("dialog")).toBeNull();
    open();
    expect(menuButton().getAttribute("aria-expanded")).toBe("true");
    expect(dialog().id).toBe("app-menu");
  });

  it("carries the sync state on the button only when signed in", () => {
    render(<AppBar here="library" />);
    expect(screen.getByRole("button", { name: "Menu" })).toBeTruthy();
    cleanup();
    fake.state = { ...base, status: "signed_in", user: { id: "u1", email: "drummer@example.com" }, sync: "idle", lastSyncedAt: Date.now() };
    render(<AppBar here="library" />);
    expect(screen.getByRole("button", { name: "Menu, synced" }).querySelector(".appbar__menu-mark.is-synced")).toBeTruthy();
    cleanup();
    fake.state = { ...fake.state, sync: "error" };
    render(<AppBar here="library" />);
    const mark = screen.getByRole("button", { name: "Menu, not synced" }).querySelector(".appbar__menu-mark")!;
    expect(mark.className).toBe("appbar__menu-mark");
    expect(mark.getAttribute("title")).toBe("Not synced");
  });
});

describe("Menu opening and closing", () => {
  it("moves focus into the menu, and back to the button when Close is pressed", () => {
    render(<AppBar here="library" />);
    open();
    const close = within(dialog()).getByRole("button", { name: "Close" });
    expect(document.activeElement).toBe(close);
    fireEvent.click(close);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(menuButton());
  });

  it("closes on Escape and on a tap on the scrim, giving the button its focus back each time", () => {
    render(<AppBar here="library" />);
    open();
    fireEvent.keyDown(dialog(), { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(menuButton());
    open();
    fireEvent.click(document.querySelector(".scrim")!);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(menuButton());
  });

  it("keeps Tab inside the menu, in both directions", () => {
    render(<AppBar here="library" />);
    open();
    const items = Array.from(dialog().querySelectorAll<HTMLElement>("a[href], button"));
    const [first, last] = [items[0]!, items[items.length - 1]!];
    last.focus();
    fireEvent.keyDown(dialog(), { key: "Tab" });
    expect(document.activeElement).toBe(first);
    fireEvent.keyDown(dialog(), { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(last);
  });

  it("locks the page behind it while it is open, and lets it scroll again after", () => {
    render(<AppBar here="library" />);
    open();
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.keyDown(dialog(), { key: "Escape" });
    expect(document.body.style.overflow).toBe("");
  });

  it("closes when a row takes the page somewhere else", () => {
    render(<AppBar here="library" />);
    open();
    act(() => { window.dispatchEvent(new Event(ROUTE_EVENT)); });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("keeps the chart screen's keyboard shortcuts out while it is open", () => {
    const keys: string[] = [];
    const onKey = (e: KeyboardEvent) => keys.push(e.key);
    window.addEventListener("keydown", onKey);
    render(<AppBar back={{ href: "/", label: "Library" }} sticky={false} />);
    open();
    fireEvent.keyDown(dialog(), { key: " " });
    window.removeEventListener("keydown", onKey);
    expect(keys).toEqual([]);
  });
});

describe("Menu contents", () => {
  it("offers the library, the about page and the line about what is stored, and marks the page you are on", () => {
    render(<AppBar here="about" />);
    open();
    const rows = within(dialog()).getByRole("list");
    expect(within(rows).getByRole("link", { name: "Library" }).getAttribute("href")).toBe("/");
    expect(within(rows).getByRole("link", { name: "About Bar Line" }).getAttribute("href")).toBe("/about");
    expect(within(rows).getByRole("link", { name: "About Bar Line" }).getAttribute("aria-current")).toBe("page");
    expect(within(rows).getByRole("link", { name: "Library" }).getAttribute("aria-current")).toBeNull();
    expect(screen.getByText("Nothing is stored on our servers unless you sign in.")).toBeTruthy();
    // The build a phone runs, so a bug report can name it: the version in apps/web/package.json, which CHANGELOG.md describes.
    expect(screen.getByText(/^Bar Line \d+\.\d+\.\d+$/)).toBeTruthy();
  });

  it("offers Report a problem, after the roadmap, and marks it when it is the page you are on", () => {
    const { unmount } = render(<AppBar here="library" />);
    open();
    const rows = within(dialog()).getByRole("list");
    const row = within(rows).getByRole("link", { name: "Report a problem" });
    expect(row.getAttribute("href")).toBe("/report");
    expect(row.getAttribute("aria-current")).toBeNull();
    const labels = within(rows).getAllByRole("link").map((a) => a.textContent);
    expect(labels.indexOf("Report a problem")).toBe(labels.indexOf("What we are building") + 1);
    // Whose recordings the kit plays: the licence asks for the credit, so it is a row on every screen and not a footnote.
    expect(labels.indexOf("Credits")).toBe(labels.indexOf("Report a problem") + 1);
    expect(within(dialog()).getByRole("link", { name: "Credits" }).getAttribute("href")).toBe("/credits");
    unmount();
    render(<AppBar here="report" />);
    open();
    expect(within(dialog()).getByRole("link", { name: "Report a problem" }).getAttribute("aria-current")).toBe("page");
  });

  it("offers the roadmap, and marks it when it is the page you are on", () => {
    const { unmount } = render(<AppBar here="library" />);
    open();
    const row = within(dialog()).getByRole("link", { name: "What we are building" });
    expect(row.getAttribute("href")).toBe("/roadmap");
    expect(row.getAttribute("aria-current")).toBeNull();
    unmount();
    render(<AppBar here="roadmap" />);
    open();
    expect(within(dialog()).getByRole("link", { name: "What we are building" }).getAttribute("aria-current")).toBe("page");
  });

  it("asks a signed-out drummer to sign in, and says why", () => {
    render(<AppBar here="library" />);
    open();
    const card = document.querySelector<HTMLElement>(".menu__account")!;
    expect(card.getAttribute("href")).toBe("/account");
    expect(within(card).getByText("Sign in")).toBeTruthy();
    expect(within(card).getByText("Your loops, tempos and favourites on your other devices.")).toBeTruthy();
    expect(card.querySelector(".menu__dot")).toBeNull();
  });

  it("shows the address and the sync line when signed in", () => {
    fake.state = { ...base, status: "signed_in", user: { id: "u1", email: "drummer@example.com" }, sync: "idle", lastSyncedAt: Date.now() - 1_000 };
    const { unmount } = render(<AppBar here="library" />);
    open();
    const card = document.querySelector<HTMLElement>(".menu__account")!;
    expect(within(card).getByText("drummer@example.com")).toBeTruthy();
    expect(within(card).getByText("Synced just now")).toBeTruthy();
    expect(card.querySelector(".menu__dot.is-synced")).toBeTruthy();
    expect(card.getAttribute("aria-label")).toBe("Account, drummer@example.com, synced just now");
    unmount();
    fake.state = { ...fake.state, sync: "offline" };
    render(<AppBar here="library" />);
    open();
    expect(screen.getByText("Offline, will sync later")).toBeTruthy();
    expect(document.querySelector(".menu__account .menu__dot.is-synced")).toBeNull();
  });

  it("has no account card on a build without sign-in", () => {
    fake.state = { ...base, status: "unavailable" };
    render(<AppBar here="library" />);
    open();
    expect(document.querySelector(".menu__account")).toBeNull();
    expect(within(dialog()).getByRole("link", { name: "Library" })).toBeTruthy();
  });
});

describe("Menu add to home screen row", () => {
  it("stays away from a desktop, a wide viewport and the installed app", () => {
    render(<AppBar here="library" />);
    open();
    expect(screen.queryByRole("button", { name: "Add to home screen" })).toBeNull();
    cleanup();
    fakeMedia({ [COARSE_POINTER]: true, [NARROW_VIEWPORT]: true, [STANDALONE]: true });
    render(<AppBar here="library" />);
    open();
    expect(screen.queryByRole("button", { name: "Add to home screen" })).toBeNull();
  });

  it("shows on a phone and says where the option is when the browser offers no prompt", () => {
    phone();
    render(<AppBar here="library" />);
    open();
    const row = screen.getByRole("button", { name: "Add to home screen" });
    expect(row.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText(installLine())).toBeNull();
    fireEvent.click(row);
    expect(screen.getByText(installLine())).toBeTruthy();
  });

  it("opens the browser's own prompt where there is one", () => {
    phone();
    render(<AppBar here="library" />);
    const prompt = vi.fn(() => Promise.resolve());
    const ev = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(ev, { prompt });
    open();
    act(() => { window.dispatchEvent(ev); });
    fireEvent.click(screen.getByRole("button", { name: "Add to home screen" }));
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(installLine())).toBeNull();
  });
});

describe("the places to go", () => {
  it("leads to your practice across every chart, between My charts and About", () => {
    render(<AppBar here="practice" />);
    open();
    const labels = within(dialog()).getAllByRole("link").map((a) => a.textContent);
    expect(labels.indexOf("Practice")).toBe(labels.indexOf("My charts") + 1);
    expect(labels.indexOf("About Bar Line")).toBe(labels.indexOf("Practice") + 1);
    const row = within(dialog()).getByRole("link", { name: "Practice" });
    expect(row.getAttribute("href")).toBe("/practice");
    expect(row.getAttribute("aria-current")).toBe("page");
  });
});

describe("Update from the menu", () => {
  it("has no update row while nothing waits", () => {
    render(<AppBar here="library" />);
    open();
    expect(within(dialog()).queryByRole("button", { name: /^Update/ })).toBeNull();
  });

  it("leads the list with Update to the waiting version, and one tap applies it", () => {
    update.offer = { waiting: true, version: "1.0.9", applying: false };
    render(<AppBar here="library" />);
    open();
    const rows = within(dialog()).getAllByRole("listitem");
    const row = within(rows[0]!).getByRole("button", { name: "Update to 1.0.9" });
    fireEvent.click(row);
    expect(update.apply).toHaveBeenCalledTimes(1);
    // The menu stays open: the page is about to reload on the new build.
    expect(screen.queryByRole("dialog")).not.toBeNull();
  });

  it("reads Update Bar Line when the version is not known, and Updating once tapped", () => {
    update.offer = { waiting: true, version: null, applying: false };
    render(<AppBar here="library" />);
    open();
    expect(within(dialog()).getByRole("button", { name: "Update Bar Line" })).toBeTruthy();
    cleanup();
    update.offer = { waiting: true, version: "1.0.9", applying: true };
    render(<AppBar here="library" />);
    open();
    const busy = within(dialog()).getByRole("button", { name: "Updating" });
    expect(busy.hasAttribute("disabled")).toBe(true);
  });
});
