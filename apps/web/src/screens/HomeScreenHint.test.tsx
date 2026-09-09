// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { DEVICE_KEY, dismissHomeScreenHint, isHomeScreenHintDismissed, readDeviceId } from "../settings";
import { COARSE_POINTER, HomeScreenHint, NARROW_VIEWPORT, STANDALONE } from "./HomeScreenHint";
import { captureInstallPrompt, installLine, isApplePhone, resetInstallPrompt } from "../install";

/** jsdom is not an iPhone, so the default text says where Android browsers keep the option. */
const TEXT = "Add Bar Line to your home screen: open the browser menu, then tap Add to Home screen or Install app.";
const TEXT_IOS = "Add Bar Line to your home screen: tap Share, then Add to Home Screen.";

/** A matchMedia fake: each query answers from `on`, and can be flipped later through the change listeners. */
function fakeMedia(on: Record<string, boolean>) {
  const listeners = new Map<string, Set<() => void>>();
  window.matchMedia = ((q: string) => ({
    get matches() { return on[q] === true; },
    media: q,
    addEventListener: (_: string, l: () => void) => { (listeners.get(q) ?? listeners.set(q, new Set()).get(q)!).add(l); },
    removeEventListener: (_: string, l: () => void) => { listeners.get(q)?.delete(l); },
  })) as unknown as typeof window.matchMedia;
  return { set(q: string, v: boolean) { on[q] = v; for (const l of listeners.get(q) ?? []) l(); } };
}

const phone = () => fakeMedia({ [COARSE_POINTER]: true, [NARROW_VIEWPORT]: true, [STANDALONE]: false });

beforeEach(() => { localStorage.clear(); resetInstallPrompt(); delete (navigator as { standalone?: boolean }).standalone; });
afterEach(cleanup);

describe("HomeScreenHint", () => {
  it("says where the option lives on a phone that gives no install event: the browser menu here, Share on an iPhone", () => {
    phone();
    render(<HomeScreenHint storage={localStorage} />);
    expect(screen.getByText(TEXT)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Not now" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Add to home screen" })).toBeNull();
    // The wording follows the platform: Share is an iPhone thing; Android keeps it in the browser menu.
    expect(isApplePhone("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)", 5)).toBe(true);
    expect(isApplePhone("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe(true); // an iPad reporting as a Mac
    expect(isApplePhone("Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/128", 5)).toBe(false);
    expect(installLine(true)).toBe("Tap Share, then Add to Home Screen.");
    expect(`Add Bar Line to your home screen: ${installLine(true).charAt(0).toLowerCase()}${installLine(true).slice(1)}`).toBe(TEXT_IOS);
  });

  it("catches an install event that fired before the hint mounted, which is how Chrome usually fires it on a return visit", () => {
    phone();
    captureInstallPrompt();
    const prompt = vi.fn(() => Promise.resolve());
    const ev = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(ev, { prompt });
    window.dispatchEvent(ev);
    expect(ev.defaultPrevented).toBe(true);
    render(<HomeScreenHint storage={localStorage} />);
    expect(screen.queryByText(TEXT)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add to home screen" }));
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it("stays away from a fine pointer, a wide viewport and the installed app", () => {
    fakeMedia({ [COARSE_POINTER]: false, [NARROW_VIEWPORT]: true, [STANDALONE]: false });
    const a = render(<HomeScreenHint storage={localStorage} />);
    expect(a.container.textContent).toBe("");
    a.unmount();
    fakeMedia({ [COARSE_POINTER]: true, [NARROW_VIEWPORT]: false, [STANDALONE]: false });
    const b = render(<HomeScreenHint storage={localStorage} />);
    expect(b.container.textContent).toBe("");
    b.unmount();
    fakeMedia({ [COARSE_POINTER]: true, [NARROW_VIEWPORT]: true, [STANDALONE]: true });
    const c = render(<HomeScreenHint storage={localStorage} />);
    expect(c.container.textContent).toBe("");
    c.unmount();
    // iOS reports the installed app on navigator.standalone rather than the media query.
    phone();
    (navigator as { standalone?: boolean }).standalone = true;
    const d = render(<HomeScreenHint storage={localStorage} />);
    expect(d.container.textContent).toBe("");
  });

  it("follows the viewport while open", () => {
    const media = phone();
    const { container } = render(<HomeScreenHint storage={localStorage} />);
    expect(screen.getByText(TEXT)).toBeTruthy();
    act(() => media.set(NARROW_VIEWPORT, false));
    expect(container.textContent).toBe("");
    act(() => media.set(NARROW_VIEWPORT, true));
    expect(screen.getByText(TEXT)).toBeTruthy();
  });

  it("swaps to a button that calls the browser's prompt once beforeinstallprompt fires", () => {
    phone();
    render(<HomeScreenHint storage={localStorage} />);
    const prompt = vi.fn(() => Promise.resolve());
    const ev = new Event("beforeinstallprompt", { cancelable: true });
    Object.assign(ev, { prompt });
    act(() => { window.dispatchEvent(ev); });
    expect(ev.defaultPrevented).toBe(true);
    expect(screen.queryByText(TEXT)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Add to home screen" }));
    expect(prompt).toHaveBeenCalledTimes(1);
  });

  it("Not now writes a device-only flag and the hint never shows again", () => {
    phone();
    const { container, unmount } = render(<HomeScreenHint storage={localStorage} />);
    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(container.textContent).toBe("");
    expect(isHomeScreenHintDismissed(localStorage)).toBe(true);
    expect(JSON.parse(localStorage.getItem(DEVICE_KEY)!)).toMatchObject({ homeScreenHintDismissed: true });
    // The flag is not a device id and not a synced record: only the device key was written, without a stamp.
    expect(readDeviceId(localStorage)).toBeNull();
    expect(Object.keys(localStorage).filter((k) => k.startsWith("barline."))).toEqual([DEVICE_KEY]);
    expect(localStorage.getItem(DEVICE_KEY)).not.toContain("updatedAt");
    unmount();
    render(<HomeScreenHint storage={localStorage} />);
    expect(screen.queryByText(TEXT)).toBeNull();
  });

  it("stays away without storage for the flag, once it was set elsewhere", () => {
    phone();
    dismissHomeScreenHint(localStorage);
    render(<HomeScreenHint storage={localStorage} />);
    expect(screen.queryByText(TEXT)).toBeNull();
  });
});
