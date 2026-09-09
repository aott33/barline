import { useEffect, useState } from "react";
import { dismissHomeScreenHint, isHomeScreenHintDismissed, type StorageLike } from "../settings";
import { captureInstallPrompt, installLine, installPrompt, onInstallPrompt, type BeforeInstallPromptEvent } from "../install";

/** The hint is for phones (a coarse pointer under 600px wide) that have not installed the app. */
export const COARSE_POINTER = "(pointer: coarse)";
export const NARROW_VIEWPORT = "(max-width: 599px)";
export const STANDALONE = "(display-mode: standalone)";

function query(q: string): MediaQueryList | null {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(q) : null;
  } catch {
    return null;
  }
}

/** iOS Safari reports the installed app on `navigator.standalone`, not through the media query. */
function installed(): boolean {
  const nav = (typeof navigator !== "undefined" ? navigator : {}) as { standalone?: boolean };
  return query(STANDALONE)?.matches === true || nav.standalone === true;
}

/** Whether the hint belongs on this viewport right now. */
export function hintEligible(): boolean {
  return query(COARSE_POINTER)?.matches === true && query(NARROW_VIEWPORT)?.matches === true && !installed();
}

/**
 * The Add to home screen offer as both places need it: whether it belongs on
 * this device at all, kept up to date with the viewport, and the browser's
 * own install prompt where there is one. The hint on the landing page and the
 * menu row read the same answer.
 */
export function useHomeScreenOffer(): { eligible: boolean; canPrompt: boolean; install(): void } {
  const [eligible, setEligible] = useState(false);
  // The event caught at startup (install.ts), or one that arrives while this is open.
  const [installer, setInstaller] = useState<BeforeInstallPromptEvent | null>(() => installPrompt());

  useEffect(() => {
    captureInstallPrompt();
    setInstaller(installPrompt());
    const update = () => setEligible(hintEligible());
    update();
    const lists = [COARSE_POINTER, NARROW_VIEWPORT, STANDALONE].map(query).filter((q): q is MediaQueryList => q !== null && typeof q.addEventListener === "function");
    for (const q of lists) q.addEventListener("change", update);
    const stop = onInstallPrompt(setInstaller);
    return () => {
      for (const q of lists) q.removeEventListener("change", update);
      stop();
    };
  }, []);

  const install = () => { try { void installer?.prompt().catch(() => undefined); } catch { /* the prompt can only be shown once */ } };
  return { eligible, canPrompt: installer !== null, install };
}

/**
 * Add to home screen, phones only. With Chrome's install event the button
 * opens the browser's own prompt; without it (iOS Safari) the text says where
 * the option is. Not now writes a device-only flag and the hint never shows
 * again on this device, nor inside the installed app.
 */
export function HomeScreenHint({ storage }: { storage: StorageLike | null }) {
  const { eligible, canPrompt, install } = useHomeScreenOffer();
  const [dismissed, setDismissed] = useState(() => isHomeScreenHintDismissed(storage));

  if (!eligible || dismissed) return null;

  const notNow = () => { dismissHomeScreenHint(storage); setDismissed(true); };

  return (
    <aside className="landing__hint" aria-label="Add to home screen">
      {canPrompt
        ? <button type="button" className="btn" onClick={install}>Add to home screen</button>
        : <p>Add Bar Line to your home screen: {installLine().charAt(0).toLowerCase() + installLine().slice(1)}</p>}
      <button type="button" className="btn btn--quiet" onClick={notNow}>Not now</button>
    </aside>
  );
}
