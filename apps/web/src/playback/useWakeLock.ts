import { useEffect, useRef } from "react";

/**
 * Keeps the screen awake while `active` is true, using the Screen Wake Lock
 * API. The browser drops the lock whenever the page is hidden, so it is asked
 * for again when the page comes back while still active; and a lock the
 * browser lets go of for its own reasons (the sentinel's release event) is
 * asked for again at once while the page is visible. Everything is
 * wrapped: a browser without the API, a denied request or a lock released
 * behind our back all end up as "nothing happens", never an error.
 */

export interface WakeLockSentinelLike {
  release(): Promise<void> | void;
  released?: boolean;
  /** The real sentinel fires "release" when the browser lets the lock go; a double may leave it out. */
  addEventListener?(type: "release", cb: () => void): void;
}
export interface WakeLockNavigatorLike { wakeLock?: { request(type: "screen"): Promise<WakeLockSentinelLike> } }
export interface WakeLockDocumentLike {
  hidden: boolean;
  addEventListener(type: "visibilitychange", cb: () => void): void;
  removeEventListener(type: "visibilitychange", cb: () => void): void;
}

/** Injectable browser objects; both default to the real ones when they exist. */
export interface WakeLockDeps { navigator?: WakeLockNavigatorLike | null; document?: WakeLockDocumentLike | null }

export interface WakeLockController {
  setActive(active: boolean): void;
  /** True while we believe a lock is held. */
  readonly held: boolean;
  dispose(): void;
}

export function createWakeLockController(deps: WakeLockDeps = {}): WakeLockController {
  const nav = deps.navigator === undefined ? (typeof navigator !== "undefined" ? (navigator as WakeLockNavigatorLike) : null) : deps.navigator;
  const doc = deps.document === undefined ? (typeof document !== "undefined" ? (document as unknown as WakeLockDocumentLike) : null) : deps.document;
  const supported = !!nav?.wakeLock && typeof nav.wakeLock.request === "function";

  let active = false;
  let sentinel: WakeLockSentinelLike | null = null;
  let requesting = false;
  let disposed = false;

  const request = () => {
    if (!supported || !active || disposed || requesting || sentinel || doc?.hidden) return;
    requesting = true;
    let p: Promise<WakeLockSentinelLike>;
    try { p = nav!.wakeLock!.request("screen"); } catch { requesting = false; return; }
    Promise.resolve(p).then((s) => {
      requesting = false;
      if (!active || disposed) { try { void s.release(); } catch { /* ignore */ } return; }
      sentinel = s;
      // Released behind our back (the system, a battery saver): ask again while still wanted and visible.
      try {
        s.addEventListener?.("release", () => {
          if (sentinel !== s) return;
          sentinel = null;
          if (active && !disposed && !doc?.hidden) request();
        });
      } catch { /* a sentinel without events */ }
    }, () => { requesting = false; });
  };

  const release = () => {
    const s = sentinel;
    sentinel = null;
    if (!s) return;
    try { const r = s.release(); if (r && typeof (r as Promise<void>).catch === "function") (r as Promise<void>).catch(() => undefined); } catch { /* already gone */ }
  };

  const onVisibility = () => {
    if (!doc) return;
    if (doc.hidden) { sentinel = null; return; } // the browser has released it for us
    if (active) request();
  };
  if (supported && doc) { try { doc.addEventListener("visibilitychange", onVisibility); } catch { /* ignore */ } }

  return {
    setActive(next) {
      active = !!next;
      if (active) request(); else release();
    },
    get held() { return sentinel !== null && sentinel.released !== true; },
    dispose() {
      disposed = true;
      active = false;
      release();
      if (supported && doc) { try { doc.removeEventListener("visibilitychange", onVisibility); } catch { /* ignore */ } }
    },
  };
}

/** React binding: the lock follows `active` and is dropped on unmount. */
export function useWakeLock(active: boolean, deps?: WakeLockDeps): void {
  const ref = useRef<WakeLockController | null>(null);
  useEffect(() => {
    const c = createWakeLockController(deps);
    ref.current = c;
    return () => { c.dispose(); ref.current = null; };
    // deps is an injection point for tests; the real hook is called without it, so the controller lives once.
  }, []);
  useEffect(() => { ref.current?.setActive(active); }, [active]);
}
