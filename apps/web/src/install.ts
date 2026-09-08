/**
 * Chrome's install event, caught as early as the app can and kept for the
 * hint and the menu row. The browser fires `beforeinstallprompt` once it has
 * checked the manifest and the service worker, which on a return visit can be
 * before React has mounted the landing page; a listener attached inside a
 * component then misses it and the hint falls back to telling the drummer
 * where the option is. So the capture happens at startup, in main.tsx, and
 * again (harmlessly, it is guarded) from the hook, so a test that renders the
 * hint alone still catches an event fired after mount.
 */
export interface BeforeInstallPromptEvent extends Event { prompt(): Promise<unknown> }

type Listener = (e: BeforeInstallPromptEvent | null) => void;

let captured: BeforeInstallPromptEvent | null = null;
let capturing = false;
const listeners = new Set<Listener>();

/** Start listening. Safe to call more than once; only the first call attaches. */
export function captureInstallPrompt(): void {
  if (capturing || typeof window === "undefined") return;
  capturing = true;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    captured = e as BeforeInstallPromptEvent;
    for (const l of listeners) l(captured);
  });
  // Once the app is installed the prompt is spent, and the hint has nothing to offer.
  window.addEventListener("appinstalled", () => {
    captured = null;
    for (const l of listeners) l(null);
  });
}

/** The event caught so far, or null. */
export function installPrompt(): BeforeInstallPromptEvent | null {
  return captured;
}

/** Hear about a later event (or the install that spends it). Returns the unsubscribe. */
export function onInstallPrompt(l: Listener): () => void {
  listeners.add(l);
  return () => { listeners.delete(l); };
}

/** For tests: forget a captured event. */
export function resetInstallPrompt(): void {
  captured = null;
}

/**
 * Where the option lives when the browser offers no event: the Share sheet on
 * an iPhone or iPad, the browser's own menu everywhere else (Chrome and
 * Samsung Internet on Android both put Add to Home screen there; Chrome calls
 * it Install app once the site qualifies). Not Share, which on Android is a
 * different thing and was the wrong instruction.
 */
export function isApplePhone(ua: string = typeof navigator === "undefined" ? "" : navigator.userAgent, touchPoints: number = typeof navigator === "undefined" ? 0 : navigator.maxTouchPoints ?? 0): boolean {
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1);
}

export function installLine(apple: boolean = isApplePhone()): string {
  return apple ? "Tap Share, then Add to Home Screen." : "Open the browser menu, then tap Add to Home screen or Install app.";
}
