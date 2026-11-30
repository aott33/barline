import { describe, it, expect } from "vitest";
import { createWakeLockController, type WakeLockDocumentLike, type WakeLockNavigatorLike, type WakeLockSentinelLike } from "./useWakeLock";

function fakeBrowser(opts: { supported?: boolean; deny?: boolean } = {}) {
  const requests: string[] = [];
  const sentinels: (WakeLockSentinelLike & { releases: number; lose(): void })[] = [];
  const navigator: WakeLockNavigatorLike = opts.supported === false ? {} : {
    wakeLock: {
      request(type) {
        requests.push(type);
        if (opts.deny) return Promise.reject(new Error("NotAllowedError"));
        const s = {
          released: false, releases: 0, onRelease: null as (() => void) | null,
          release() { s.releases++; s.released = true; return Promise.resolve(); },
          addEventListener(_t: "release", cb: () => void) { s.onRelease = cb; },
          /** The browser lets the lock go on its own. */
          lose() { s.released = true; s.onRelease?.(); },
        };
        sentinels.push(s);
        return Promise.resolve(s);
      },
    },
  };
  let listener: (() => void) | null = null;
  const document: WakeLockDocumentLike & { hidden: boolean } = {
    hidden: false,
    addEventListener(_t, cb) { listener = cb; },
    removeEventListener() { listener = null; },
  };
  return {
    navigator, document, requests, sentinels,
    setHidden(h: boolean) { document.hidden = h; listener?.(); },
    get listening() { return listener !== null; },
  };
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

describe("wake lock controller", () => {
  it("acquires the lock when active and releases it when inactive", async () => {
    const b = fakeBrowser();
    const c = createWakeLockController({ navigator: b.navigator, document: b.document });
    expect(b.requests).toEqual([]);
    c.setActive(true);
    await tick();
    expect(b.requests).toEqual(["screen"]);
    expect(c.held).toBe(true);
    c.setActive(true);
    await tick();
    expect(b.requests).toHaveLength(1); // no duplicate while held
    c.setActive(false);
    expect(c.held).toBe(false);
    expect(b.sentinels[0]!.releases).toBe(1);
    c.setActive(false);
    expect(b.sentinels[0]!.releases).toBe(1);
  });

  it("asks again when the page becomes visible while still active, and not when inactive", async () => {
    const b = fakeBrowser();
    const c = createWakeLockController({ navigator: b.navigator, document: b.document });
    c.setActive(true);
    await tick();
    b.setHidden(true);   // the browser drops the lock
    expect(c.held).toBe(false);
    b.setHidden(false);
    await tick();
    expect(b.requests).toEqual(["screen", "screen"]);
    expect(c.held).toBe(true);
    c.setActive(false);
    b.setHidden(true);
    b.setHidden(false);
    await tick();
    expect(b.requests).toHaveLength(2);
    // Becoming active while hidden waits for the page to show.
    b.setHidden(true);
    c.setActive(true);
    await tick();
    expect(b.requests).toHaveLength(2);
    b.setHidden(false);
    await tick();
    expect(b.requests).toHaveLength(3);
    c.dispose();
    expect(b.listening).toBe(false);
    expect(b.sentinels[2]!.releases).toBe(1);
  });

  it("is a silent no-op without the API, with a denied request, or with no browser objects at all", async () => {
    const none = fakeBrowser({ supported: false });
    const c1 = createWakeLockController({ navigator: none.navigator, document: none.document });
    expect(() => { c1.setActive(true); c1.setActive(false); c1.dispose(); }).not.toThrow();
    expect(none.listening).toBe(false);
    const denied = fakeBrowser({ deny: true });
    const c2 = createWakeLockController({ navigator: denied.navigator, document: denied.document });
    c2.setActive(true);
    await tick();
    expect(denied.requests).toEqual(["screen"]);
    expect(c2.held).toBe(false);
    c2.setActive(false);
    c2.dispose();
    const c3 = createWakeLockController({ navigator: null, document: null });
    expect(() => { c3.setActive(true); c3.setActive(false); c3.dispose(); }).not.toThrow();
  });

  it("asks again when the browser lets the lock go on its own, while still active and visible", async () => {
    const b = fakeBrowser();
    const c = createWakeLockController({ navigator: b.navigator, document: b.document });
    c.setActive(true);
    await tick();
    expect(c.held).toBe(true);
    b.sentinels[0]!.lose();
    expect(c.held).toBe(false);
    await tick();
    expect(b.requests).toEqual(["screen", "screen"]);
    expect(c.held).toBe(true);
    // Lost while hidden: wait for the page, as a hide would.
    b.document.hidden = true;
    b.sentinels[1]!.lose();
    await tick();
    expect(b.requests).toHaveLength(2);
    b.setHidden(false);
    await tick();
    expect(b.requests).toHaveLength(3);
    // Lost after we stopped wanting it: nothing.
    c.setActive(false);
    b.sentinels[2]!.lose();
    await tick();
    expect(b.requests).toHaveLength(3);
    c.dispose();
  });

  it("releases a lock that arrives after it was turned off", async () => {
    const b = fakeBrowser();
    const c = createWakeLockController({ navigator: b.navigator, document: b.document });
    c.setActive(true);
    c.setActive(false);
    await tick();
    expect(b.sentinels[0]!.releases).toBe(1);
    expect(c.held).toBe(false);
  });
});
