import { applyRemoteChartSettings, applyRemoteFavourite, applyRemotePreferences, listChartRecords, listFavouriteRecords, readChartRecord, readFavouriteRecord, readPreferencesRecord, subscribeSettings, type Clock, type SettingsChange, type StorageLike } from "../settings";
import type { AuthBackend, AuthUser } from "./auth";
import { SyncError, type SyncBackend, type SyncErrorKind, type SyncSnapshot } from "./backend";
import { backoffDelay, batches, dropStale, enqueue, entriesFor, entryKey, failurePlan, readOutbox, reconcile, withoutEntries, withoutUser, writeOutbox, type Outbox, type OutboxEntry, type PushBatch } from "./engine";
import type { AccountActions, AccountState } from "./useAccount";

/**
 * The account controller: one per page, owning the sign-in state machine,
 * the outbox and the flush schedule. It talks to an `AuthBackend` and a
 * `SyncBackend` and to the local store through the bridge in settings.ts;
 * everything it needs from the browser (clock, timers, online state, the
 * window events, the settings change feed) is injected so it runs in a unit
 * test with the fakes. The React hook in useAccount.ts subscribes to it.
 *
 * Flushes happen two seconds after a local write, on sign-in, on the online
 * event, on the page becoming visible and on syncNow. A flush pushes the
 * outbox, pulls everything, applies remote records that are newer, queues
 * local ones that are newer, and pushes again. Signed out, nothing runs and
 * no backend call is made.
 *
 * A flush is a chain of awaits, and the user can change under it: another
 * tab signs out, or a second person signs in on the same device. Every
 * sign-in and sign-out bumps a generation counter; a flush that finds the
 * counter moved after an await stops without touching state or storage. The
 * backend is the second guard: every push names the user it is for and is
 * refused when the session belongs to someone else.
 */

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export interface EventsLike {
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface ControllerDeps {
  auth: AuthBackend;
  data: SyncBackend;
  storage: StorageLike | null;
  /** Milliseconds since the epoch; Date.now in the app. */
  clock?: Clock;
  timers?: Timers;
  /** Whether the device believes it has a network; navigator.onLine in the app. */
  online?: () => boolean;
  /** Whether the page is visible; document.visibilityState in the app. */
  visible?: () => boolean;
  /** Where the online event arrives; window in the app. */
  windowEvents?: EventsLike | null;
  /** Where visibilitychange arrives; document in the app. */
  documentEvents?: EventsLike | null;
  /** The settings change feed; subscribeSettings in the app. */
  settings?: (listener: (change: SettingsChange) => void) => () => void;
  /** Where a dropped write is reported; console.warn in the app. */
  report?: (message: string, error?: unknown) => void;
  /** How long after a local write the flush runs. */
  debounceMs?: number;
}

export interface AccountController {
  getState(): AccountState;
  /** Subscribe to state changes. Returns the unsubscribe function. */
  subscribe(listener: () => void): () => void;
  readonly actions: AccountActions;
  /** Look up the stored session and start listening for auth, settings and window events. Idempotent; call it from an effect, never during render. */
  start(): void;
  /** Stop listening and cancel timers. For tests. */
  dispose(): void;
  /** Push the outbox and pull, waiting for the result. Never throws. */
  flush(): Promise<void>;
  /** The outbox as held, for tests. */
  outbox(): Outbox;
}

/** Where the "check your email" step is kept, so an installed app evicted while the user reads mail comes back to the code form. */
export const SIGNIN_KEY = "barline.signin.v1";
/** How long a sent code is worth waiting for. The server's expiry is longer; a stale form is worse than asking again. */
export const CODE_TTL_MS = 10 * 60_000;

interface PendingSignIn { email: string; codeSentAt: number }

const SIGNED_OUT: AccountState = { status: "signed_out", user: null, email: "", error: null, sync: "off", lastSyncedAt: null };

const MESSAGES = {
  noEmail: "Enter your email address.",
  offline: "You seem to be offline. Try again when you are back on the network.",
  sendFailed: "The code could not be sent. Check the address and try again in a moment.",
  wrongCode: "That code did not work. Check it, or ask for a new one.",
  verifyFailed: "The code could not be checked. Try again in a moment.",
  deleteFailed: "The account could not be deleted. Check your connection and try again.",
  dropped: "Some changes could not be saved to your account.",
  sessionEnded: "You were signed out. Sign in again to keep syncing.",
};

const kindOf = (e: unknown): SyncErrorKind => (e instanceof SyncError ? e.kind : "unknown");

const defaultTimers: Timers = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export function createAccountController(deps: ControllerDeps): AccountController {
  const { auth, data, storage } = deps;
  const clock = deps.clock ?? Date.now;
  const timers = deps.timers ?? defaultTimers;
  const online = deps.online ?? (() => typeof navigator === "undefined" || navigator.onLine !== false);
  const visible = deps.visible ?? (() => typeof document === "undefined" || document.visibilityState !== "hidden");
  const windowEvents = deps.windowEvents === undefined ? (typeof window === "undefined" ? null : window) : deps.windowEvents;
  const documentEvents = deps.documentEvents === undefined ? (typeof document === "undefined" ? null : document) : deps.documentEvents;
  const settings = deps.settings ?? subscribeSettings;
  const report = deps.report ?? ((message: string, error?: unknown) => console.warn(message, error));
  const debounceMs = deps.debounceMs ?? 2_000;

  let state: AccountState = SIGNED_OUT;
  const listeners = new Set<() => void>();
  const set = (patch: Partial<AccountState>) => {
    state = { ...state, ...patch };
    for (const l of listeners) {
      try {
        l();
      } catch {
        /* a subscriber must never break the controller */
      }
    }
  };

  let started = false;
  let unsubscribes: (() => void)[] = [];
  let outbox: Outbox = [];
  let debounce: unknown = null;
  let retry: unknown = null;
  let attempt = 0;
  /** Bumped on every sign-in and sign-out; a flush that sees it move after an await belongs to a session that is over. */
  let generation = 0;
  /** Whether the reconcile for the current sign-in has run; before it the flush pulls first, so old local writes never overwrite the account. */
  let reconciled = false;
  /** Slots the account refused with a 403 this sign-in. Reconcile would queue them again every pull, so they are skipped until the next sign-in. */
  const refused = new Set<string>();
  let running: Promise<void> | null = null;
  let runAgain = false;

  const persist = () => writeOutbox(storage, outbox);
  const clearTimer = (h: unknown) => {
    if (h !== null) timers.clearTimeout(h);
  };

  // The persisted "check your email" step.

  function readPendingSignIn(): PendingSignIn | null {
    if (!storage) return null;
    try {
      const raw = storage.getItem(SIGNIN_KEY);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return null;
      const { email, codeSentAt } = parsed as { email?: unknown; codeSentAt?: unknown };
      if (typeof email !== "string" || !email || typeof codeSentAt !== "number" || !Number.isFinite(codeSentAt)) return null;
      const age = clock() - codeSentAt;
      return age >= 0 && age < CODE_TTL_MS ? { email, codeSentAt } : null;
    } catch {
      return null;
    }
  }

  function writePendingSignIn(pending: PendingSignIn | null): void {
    if (!storage) return;
    try {
      if (pending) storage.setItem(SIGNIN_KEY, JSON.stringify(pending));
      else storage.removeItem(SIGNIN_KEY);
    } catch {
      /* the step lives in memory only */
    }
  }

  // Sign-in state.

  function becomeSignedIn(user: AuthUser): void {
    if (state.status === "signed_in" && state.user?.id === user.id) return;
    generation += 1;
    reconciled = false;
    refused.clear();
    attempt = 0;
    clearTimer(retry);
    retry = null;
    writePendingSignIn(null);
    set({ status: "signed_in", user, error: null, sync: online() ? "idle" : "offline", lastSyncedAt: null });
    void flush();
  }

  function becomeSignedOut(error: string | null = null): void {
    generation += 1;
    clearTimer(debounce);
    clearTimer(retry);
    debounce = retry = null;
    attempt = 0;
    reconciled = false;
    set({ status: "signed_out", user: null, error, sync: "off", lastSyncedAt: null });
  }

  // An auth change from elsewhere (another tab signing out, or deleting the account) ends the session here. Entries
  // queued for that user stay in the outbox: this tab cannot tell a sign-out from a deletion, and a deleted user's
  // entries are never sent because nobody can sign in as that user again. Only deleteAccount here clears them.
  const onAuthChange = (user: AuthUser | null) => {
    if (user) becomeSignedIn(user);
    else if (state.status === "signed_in") becomeSignedOut();
  };

  // Local writes.

  const onSettingsChange = (change: SettingsChange) => {
    if (change.source !== "local" || state.status !== "signed_in" || !state.user) return;
    const userId = state.user.id;
    const entry: OutboxEntry | null = change.kind === "chart"
      ? (() => { const r = readChartRecord(storage, change.chartId); return r ? { type: "chart", userId, record: r } : null; })()
      : change.kind === "favourite"
        ? (() => { const r = readFavouriteRecord(storage, change.chartId); return r ? { type: "favourite", userId, record: r } : null; })()
        : (() => { const r = readPreferencesRecord(storage); return r ? { type: "preferences", userId, record: r } : null; })();
    if (!entry) return;
    outbox = enqueue(outbox, entry);
    persist();
    clearTimer(debounce);
    debounce = timers.setTimeout(() => {
      debounce = null;
      void flush();
    }, debounceMs);
  };

  // Flushing.

  /** Runs a backend call; on a 401 asks auth for a fresh token and retries once. A session the server no longer knows ends the sign-in. */
  async function call<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (e) {
      if (failurePlan(kindOf(e), false) !== "refresh") throw e;
      const user = await auth.refresh();
      if (!user) throw new SyncError("signed_out", "the session has ended");
      return await fn();
    }
  }

  function pushBatch(batch: PushBatch, userId: string): Promise<void> {
    const { entries } = batch;
    switch (batch.type) {
      case "preferences": {
        const prefs = entries.flatMap((e) => (e.type === "preferences" ? [e.record] : []));
        return data.pushPreferences(prefs[prefs.length - 1]!, userId);
      }
      case "chart": return data.pushChartSettings(entries.flatMap((e) => (e.type === "chart" ? [e.record] : [])), userId);
      case "favourite": return data.pushFavourites(entries.flatMap((e) => (e.type === "favourite" ? [e.record] : [])), userId);
      case "session": return data.appendPracticeSessions(entries.flatMap((e) => (e.type === "session" ? [e.record] : [])), userId);
    }
  }

  /**
   * Sends this user's queue, one call per record type. A 403 drops that
   * batch and reports it; anything else stops the flush. Sent entries leave
   * the outbox even if the session changed meanwhile: the backend only
   * accepts a push for the user it names, so a sent batch did land under the
   * right account. Everything else stops as soon as the generation moves.
   */
  async function pushAll(userId: string, gen: number): Promise<void> {
    for (const batch of batches(entriesFor(outbox, userId))) {
      try {
        await call(() => pushBatch(batch, userId));
        outbox = withoutEntries(outbox, batch.entries);
        persist();
      } catch (e) {
        if (gen !== generation || failurePlan(kindOf(e), true) !== "drop") throw e;
        outbox = withoutEntries(outbox, batch.entries);
        for (const entry of batch.entries) refused.add(entryKey(entry));
        persist();
        report(`sync: dropped ${batch.entries.length} ${batch.type} write(s) the account refused`, e);
        set({ error: MESSAGES.dropped });
      }
      if (gen !== generation) return;
    }
  }

  /**
   * Pull, then per record: both sides latest wins; only local push; only
   * remote apply. A local copy that is newer only by its stamp adopts the
   * remote stamp instead (a clock ahead of the server's clamp would otherwise
   * push it on every flush), and any queued write for that slot goes with
   * it. Stale queued writes are dropped.
   */
  function applyRemote(userId: string, remote: SyncSnapshot): void {
    const local = { preferences: readPreferencesRecord(storage), chartSettings: listChartRecords(storage), favourites: listFavouriteRecords(storage) };
    const plan = reconcile(local, remote);
    if (plan.apply.preferences) applyRemotePreferences(storage, plan.apply.preferences, clock);
    for (const r of plan.apply.chartSettings) applyRemoteChartSettings(storage, r, clock);
    for (const r of plan.apply.favourites) applyRemoteFavourite(storage, r);
    if (plan.adopt.preferences) applyRemotePreferences(storage, plan.adopt.preferences, clock, { force: true });
    for (const r of plan.adopt.chartSettings) applyRemoteChartSettings(storage, r, clock, { force: true });
    for (const r of plan.adopt.favourites) applyRemoteFavourite(storage, r, { force: true });
    // Practice sessions have no local store until slice 4; the engine already handles them.
    const { stale } = dropStale(entriesFor(outbox, userId), remote);
    outbox = withoutEntries(outbox, stale);
    const queue = (entry: OutboxEntry) => {
      if (!refused.has(entryKey(entry))) outbox = enqueue(outbox, entry);
    };
    if (plan.push.preferences) queue({ type: "preferences", userId, record: plan.push.preferences });
    for (const r of plan.push.chartSettings) queue({ type: "chart", userId, record: r });
    for (const r of plan.push.favourites) queue({ type: "favourite", userId, record: r });
    persist();
  }

  function scheduleRetry(): void {
    retry = timers.setTimeout(() => {
      retry = null;
      void flush();
    }, backoffDelay(attempt++));
  }

  async function run(): Promise<void> {
    const user = state.user;
    if (state.status !== "signed_in" || !user) return;
    const gen = generation;
    clearTimer(retry);
    retry = null;
    if (!online()) {
      // The online event usually brings the flush back; the timer covers a device that never fires it.
      set({ sync: "offline" });
      scheduleRetry();
      return;
    }
    set({ sync: "syncing" });
    try {
      if (reconciled) {
        await pushAll(user.id, gen);
        if (gen !== generation) return;
      }
      const remote = await call(() => data.pullAll());
      if (gen !== generation) return;
      applyRemote(user.id, remote);
      reconciled = true;
      await pushAll(user.id, gen);
      if (gen !== generation) return;
      attempt = 0;
      set({ sync: "idle", lastSyncedAt: clock() });
    } catch (e) {
      // A session that ended on purpose while this flush ran (sign-out, a switch to another user) reports nothing.
      if (gen !== generation) return;
      const plan = failurePlan(kindOf(e), true);
      if (plan === "sign_out") {
        becomeSignedOut(MESSAGES.sessionEnded);
        return;
      }
      set({ sync: plan === "wait_offline" ? "offline" : "error" });
      scheduleRetry();
    }
  }

  function flush(): Promise<void> {
    if (running) {
      runAgain = true;
      return running;
    }
    running = run()
      .catch(() => undefined)
      .finally(() => {
        running = null;
        if (runAgain) {
          runAgain = false;
          void flush();
        }
      });
    return running;
  }

  // Window events.

  const onOnline = () => {
    if (state.status === "signed_in") void flush();
  };
  const onVisibility = () => {
    if (state.status === "signed_in" && visible()) void flush();
  };

  // Actions.

  const actions: AccountActions = {
    setEmail(email) {
      set({ email, error: null });
    },
    async requestCode() {
      const email = state.email.trim();
      if (!email) {
        set({ error: MESSAGES.noEmail });
        return;
      }
      set({ status: "sending", email, error: null });
      try {
        await auth.requestCode(email);
        writePendingSignIn({ email, codeSentAt: clock() });
        set({ status: "code_sent" });
      } catch (e) {
        set({ status: "signed_out", error: kindOf(e) === "offline" ? MESSAGES.offline : MESSAGES.sendFailed });
      }
    },
    async verifyCode(code) {
      set({ status: "verifying", error: null });
      try {
        const user = await auth.verifyCode(state.email.trim(), code.trim());
        becomeSignedIn(user);
      } catch (e) {
        const kind = kindOf(e);
        set({ status: "code_sent", error: kind === "unauthorized" ? MESSAGES.wrongCode : kind === "offline" ? MESSAGES.offline : MESSAGES.verifyFailed });
      }
    },
    cancelCode() {
      writePendingSignIn(null);
      set({ status: "signed_out", error: null });
    },
    async signOut() {
      try {
        await auth.signOut();
      } catch {
        /* the server call failed; the device is signed out regardless */
      }
      becomeSignedOut();
    },
    async deleteAccount() {
      const user = state.user;
      if (!user) return false;
      try {
        await auth.deleteAccount();
      } catch (e) {
        set({ error: kindOf(e) === "offline" ? MESSAGES.offline : MESSAGES.deleteFailed });
        return false;
      }
      // The account is gone, so its queued writes have nowhere to go.
      outbox = withoutUser(outbox, user.id);
      persist();
      becomeSignedOut();
      return true;
    },
    downloadData() {
      return data.pullAll();
    },
    async syncNow() {
      set({ error: null });
      await flush();
    },
  };

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    actions,
    start() {
      if (started) return;
      started = true;
      outbox = readOutbox(storage);
      // A code was sent a moment ago and the page was reloaded (or the installed app evicted): back to the code form.
      const pending = readPendingSignIn();
      if (pending) set({ status: "code_sent", email: pending.email });
      else writePendingSignIn(null);
      unsubscribes.push(auth.onChange(onAuthChange));
      unsubscribes.push(settings(onSettingsChange));
      windowEvents?.addEventListener("online", onOnline);
      documentEvents?.addEventListener("visibilitychange", onVisibility);
      void auth.getUser().then((user) => {
        if (user) becomeSignedIn(user);
      });
    },
    dispose() {
      for (const u of unsubscribes) u();
      unsubscribes = [];
      windowEvents?.removeEventListener("online", onOnline);
      documentEvents?.removeEventListener("visibilitychange", onVisibility);
      clearTimer(debounce);
      clearTimer(retry);
      debounce = retry = null;
      started = false;
    },
    flush,
    outbox: () => outbox,
  };
}
