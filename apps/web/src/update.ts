import { useEffect, useState } from "react";

/**
 * Update from the menu (M3-96). The service worker installs a new build and
 * then waits until every window of the app is closed before it switches
 * (vite.config.ts says why: a worker that took over mid-session would delete
 * a chunk the running page has not loaded yet). An installed app that sits
 * in the background for days therefore looks stuck on the old build, and the
 * owner was clearing the cache to move on.
 *
 * So the app watches the registration: when a new worker is installed and
 * waiting, the menu grows a row, "Update to 1.0.9", and one tap tells the
 * waiting worker to take over and reloads the page on it. The restart is the
 * drummer's own, at a moment they chose, so the mid-session loss cannot
 * happen. While the app is open it also asks for updates every hour, and
 * again each time it comes back to the front, because the browser's own
 * check only runs on a navigation and an installed app rarely makes one.
 *
 * The version of the waiting build comes from `version.json`, which the build
 * writes beside the bundle (vite.config.ts) and the worker never caches: the
 * request goes to the network and answers with the build that is deployed,
 * which is the one waiting. Without it the row still works and reads
 * "Update Bar Line".
 *
 * Everything here is written against small interfaces so it can be tested
 * with a fake registration; the real ones are `navigator.serviceWorker` and
 * what it returns.
 */

/** The parts of a ServiceWorker this module uses. */
export interface WorkerLike {
  state: string;
  postMessage(message: unknown): void;
  addEventListener(type: "statechange", listener: () => void): void;
}

/** The parts of a ServiceWorkerRegistration this module uses. */
export interface RegistrationLike {
  waiting: WorkerLike | null;
  installing: WorkerLike | null;
  update(): Promise<unknown>;
  addEventListener(type: "updatefound", listener: () => void): void;
}

/** The parts of a ServiceWorkerContainer this module uses. */
export interface WorkerContainerLike {
  ready: Promise<RegistrationLike>;
  addEventListener(type: "controllerchange", listener: () => void): void;
  removeEventListener(type: "controllerchange", listener: () => void): void;
}

export interface UpdateDeps {
  /** `navigator.serviceWorker`, or null where there is none (an old browser, a test). */
  workers: WorkerContainerLike | null;
  /** Reload the page: `location.reload()`. */
  reload(): void;
  /** The version the deployed build reports, or null when it cannot be read. */
  fetchVersion(): Promise<string | null>;
  /** Whether the document is in front, for the check on returning to it. */
  visible(): boolean;
  /** Where the visibility change is announced; `document` in the app. */
  visibilityTarget: { addEventListener(type: "visibilitychange", listener: () => void): void } | null;
  setInterval(fn: () => void, ms: number): unknown;
}

export interface UpdateOffer {
  /** A new build is installed and waiting. */
  waiting: boolean;
  /** The waiting build's version, once known. */
  version: string | null;
  /** The tap happened and the page is about to reload. */
  applying: boolean;
}

export interface UpdateWatcher {
  offer(): UpdateOffer;
  subscribe(listener: (offer: UpdateOffer) => void): () => void;
  /** Ask the browser to look for a new build now. */
  check(): void;
  /** Switch to the waiting build and reload the page on it. Nothing happens when nothing waits. */
  apply(): void;
}

/** How often the app asks for a new build while it is open. */
export const CHECK_EVERY_MS = 60 * 60 * 1000;
/** If the new worker has not taken over by then, the page reloads anyway: a stuck "Updating" is worse than one more tap. */
export const RELOAD_FALLBACK_MS = 4000;

const WAITING_STATE = "installed";

export function createUpdateWatcher(deps: UpdateDeps): UpdateWatcher {
  let registration: RegistrationLike | null = null;
  let offer: UpdateOffer = { waiting: false, version: null, applying: false };
  const listeners = new Set<(offer: UpdateOffer) => void>();

  const set = (next: Partial<UpdateOffer>) => {
    offer = { ...offer, ...next };
    for (const l of listeners) l(offer);
  };

  const foundWaiting = () => {
    if (offer.waiting) return;
    set({ waiting: true });
    deps.fetchVersion().then((version) => { if (version) set({ version }); }, () => undefined);
  };

  /**
   * A worker that is installing becomes waiting when its state reaches
   * "installed". One that becomes "redundant" (a newer build replaced it, or
   * it was discarded) is no longer an update, so the row follows whatever the
   * registration says is waiting now. One that goes on to "activated" while
   * the page is still up (a page no worker controls does not hold a new build
   * back, so it skips the wait) is the new build already: the row stays, and
   * the tap is a plain reload onto it.
   */
  const watchInstalling = (worker: WorkerLike | null) => {
    if (!worker) return;
    const look = () => {
      if (worker.state === WAITING_STATE || worker.state === "activating" || worker.state === "activated") foundWaiting();
      else if (worker.state === "redundant" && !offer.applying && !registration?.waiting) set({ waiting: false, version: null });
    };
    look();
    worker.addEventListener("statechange", look);
  };

  const check = () => { if (registration) registration.update().catch(() => undefined); };

  if (deps.workers) {
    deps.workers.ready.then((reg) => {
      registration = reg;
      if (reg.waiting) foundWaiting();
      watchInstalling(reg.installing);
      reg.addEventListener("updatefound", () => watchInstalling(reg.installing));
      deps.setInterval(check, CHECK_EVERY_MS);
      deps.visibilityTarget?.addEventListener("visibilitychange", () => { if (deps.visible()) check(); });
    }, () => undefined);
  }

  return {
    offer: () => offer,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    check,
    apply() {
      if (!deps.workers || offer.applying || !offer.waiting) return;
      const worker = registration?.waiting;
      set({ applying: true });
      // Nothing waiting means the new build is already the active worker (the page was not controlled, so it
      // did not have to wait, or another window let it through): a reload is the whole update.
      if (!worker) { deps.reload(); return; }
      const workers = deps.workers;
      let reloaded = false;
      const reload = () => {
        if (reloaded) return;
        reloaded = true;
        workers.removeEventListener("controllerchange", reload);
        deps.reload();
      };
      workers.addEventListener("controllerchange", reload);
      worker.postMessage({ type: "SKIP_WAITING" });
      // A worker told to skip waiting activates at once and the controller changes. If that never comes the page
      // reloads anyway, which at worst comes back on the old build with the row still showing.
      setTimeout(reload, RELOAD_FALLBACK_MS);
    },
  };
}

/** The deployed build's version, from the file the build writes beside the bundle. Never cached by the browser or the worker. */
export async function fetchDeployedVersion(): Promise<string | null> {
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}version.json`, { cache: "no-store" });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    const version = body && typeof body === "object" ? (body as { version?: unknown }).version : undefined;
    return typeof version === "string" && version ? version : null;
  } catch {
    return null;
  }
}

let watcher: UpdateWatcher | null = null;

/** Start watching for a new build. Safe to call more than once; only the first call attaches. */
export function watchForUpdates(): UpdateWatcher {
  if (watcher) return watcher;
  const workers = typeof navigator !== "undefined" && "serviceWorker" in navigator ? navigator.serviceWorker : null;
  watcher = createUpdateWatcher({
    workers,
    reload: () => location.reload(),
    fetchVersion: fetchDeployedVersion,
    visible: () => typeof document !== "undefined" && document.visibilityState === "visible",
    visibilityTarget: typeof document !== "undefined" ? document : null,
    setInterval: (fn, ms) => setInterval(fn, ms),
  });
  return watcher;
}

/** For tests: forget the watcher so the next call starts a fresh one. */
export function resetUpdateWatcher(): void { watcher = null; }

/** The menu's view of the update: whether one waits, which version it is, and the tap. */
export function useUpdateOffer(): UpdateOffer & { update(): void } {
  const w = watchForUpdates();
  const [offer, setOffer] = useState(w.offer);
  useEffect(() => {
    setOffer(w.offer());
    return w.subscribe(setOffer);
  }, [w]);
  return { ...offer, update: () => w.apply() };
}

/** The row's words: the version when it is known and differs from the one running, else the plain form. */
export function updateLabel(offer: UpdateOffer, running: string): string {
  if (offer.applying) return "Updating";
  return offer.version && offer.version !== running ? `Update to ${offer.version}` : "Update Bar Line";
}
