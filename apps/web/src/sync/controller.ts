import { applyRemoteChart, clearMyCharts, listMyChartRecords, readMyChartRecord } from "../myCharts";
import { applyRemoteChartSettings, applyRemoteFavourite, applyRemoteLastChart, applyRemotePracticeDay, applyRemotePreferences, clearAccountData, listChartRecords, listFavouriteRecords, listPracticeDays, readChartRecord, readDeviceAccount, readFavouriteRecord, readLastChartRecord, readPracticeDay, readPreferencesRecord, subscribeSettings, writeDeviceAccount, type Clock, type SettingsChange, type StorageLike } from "../settings";
import { CODE_TTL_MS, SIGNIN_KEY, readPendingSignIn as readPending, writePendingSignIn as writePending, type AuthBackend, type AuthUser, type PendingSignIn } from "./auth";
import { SyncError, type PrivateChartList, type PrivateChartRecord, type SyncBackend, type SyncErrorKind, type SyncSnapshot } from "./backend";
import { exportLocalData, type DataSnapshot } from "./dataFile";
import { backoffDelay, batches, chartEntries, dropStale, enqueue, entriesFor, entryKey, failurePlan, readChartCursors, readOutbox, readPracticeCursors, reconcile, reconcileCharts, reconcilePracticeDays, withoutEntries, withoutUser, writeOutbox, type Outbox, type OutboxEntry, type PracticeCursors, type PushBatch } from "./engine";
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
 * Practice rows are the exception to latest write wins: a queued practice
 * row (this device's, for one chart and day) waits for the pull, is merged
 * with the account's copy of the same row, and the merged row is what goes
 * up. The pull itself asks only for practice rows synced after the last one
 * this device saw (a cursor kept per user beside the outbox); the first pull
 * after a sign-in asks for all of them, and the cursor is forgotten whenever
 * the user on this device changes, since rows recorded meanwhile were never
 * queued for that account.
 *
 * The drummer's own charts (myCharts.ts) ride the same flush with two
 * differences: they are read through their own list, with their own cursor
 * and the same minute of overlap, and each one is written through the API on
 * its own call, so a chart the API refuses is dropped without taking the
 * others with it. A build with no API URL never queues one, so My charts
 * stays on the device and no call is made for it.
 *
 * A flush is a chain of awaits, and the user can change under it: another
 * tab signs out, or a second person signs in on the same device. Every
 * sign-in and sign-out bumps a generation counter; a flush that finds the
 * counter moved after an await stops without touching state or storage. The
 * backend is the second guard: every push names the user it is for and is
 * refused when the session belongs to someone else.
 *
 * The device remembers the last account that signed in on it (in the device
 * record). When a different account signs in, or when the first account ever
 * signs in on a device that already holds chart settings, favourites,
 * practice or charts of its own, the first sync waits for a choice (`handover` in the state): keep
 * the data saved here and upload it, or start fresh from the account. The
 * same account signing in again, and the first sign-in on an empty device,
 * ask nothing.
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

/** The pending sign-in record lives in auth.ts, beside the adapter that also reads it; re-exported so callers keep one import. */
export { CODE_TTL_MS, SIGNIN_KEY };

const SIGNED_OUT: AccountState = { status: "signed_out", user: null, email: "", codeSentAt: null, error: null, sync: "off", lastSyncedAt: null, handover: null };

const MESSAGES = {
  noEmail: "Enter your email address.",
  offline: "You seem to be offline. Try again when you are back on the network.",
  sendFailed: "The code could not be sent. Check the address and try again in a moment.",
  tooSoon: "A code was just sent. Wait a moment, then ask for another.",
  wrongCode: "That code did not work. Check it, or ask for a new one.",
  verifyFailed: "The code could not be checked. Try again in a moment.",
  deleteFailed: "The account could not be deleted. Check your connection and try again.",
  dropped: "Some changes could not be saved to your account.",
  chartRefused: "This chart could not be saved to your account.",
  sessionEnded: "You were signed out. Sign in again to keep syncing.",
  tooMuch: "Too much data to sync; contact support.",
  readerFailed: "The reader could not be reached. Try again in a minute.",
  readerLost: "That reading did not come back. A long sheet can take a minute; try again, and try a clearer photo if it keeps happening.",
};

const kindOf = (e: unknown): SyncErrorKind => (e instanceof SyncError ? e.kind : "unknown");

/** The line for a reading that never reached the API (M3-121). */
export const READ_SHEET_OFFLINE = "You seem to be offline. Photo import needs the network.";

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
  let cursors: PracticeCursors = {};
  let chartCursors: PracticeCursors = {};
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

  const persist = () => writeOutbox(storage, outbox, cursors, chartCursors);
  const clearTimer = (h: unknown) => {
    if (h !== null) timers.clearTimeout(h);
  };

  // The persisted "check your email" step (the record itself is defined in auth.ts).

  const readPendingSignIn = (): PendingSignIn | null => readPending(storage, clock);
  const writePendingSignIn = (pending: PendingSignIn | null): void => writePending(storage, pending);

  // Sign-in state.

  /**
   * Forgets a user's practice cursor, so their next sign-in pulls every
   * practice row again. Called when they sign out and when someone else
   * signs in over them: rows recorded on this device meanwhile were never
   * queued for their account, so only a full pull lets the two meet.
   */
  function forgetCursor(userId: string | undefined): void {
    if (!userId || !(userId in cursors || userId in chartCursors)) return;
    const { [userId]: _gone, ...rest } = cursors;
    const { [userId]: _alsoGone, ...restCharts } = chartCursors;
    cursors = rest;
    chartCursors = restCharts;
    persist();
  }

  function becomeSignedIn(user: AuthUser): void {
    if (state.status === "signed_in" && state.user?.id === user.id) return;
    if (state.user && state.user.id !== user.id) forgetCursor(state.user.id);
    generation += 1;
    reconciled = false;
    refused.clear();
    attempt = 0;
    clearTimer(retry);
    retry = null;
    writePendingSignIn(null);
    // A different account than the device remembers, or a first account on a device that already holds someone's
    // settings, favourites or practice: hold the first sync until the user says what happens to the data here.
    const remembered = readDeviceAccount(storage);
    const asks = remembered === null ? hasAccountData() : remembered !== user.id;
    const handover = asks ? { previousAccountId: remembered } : null;
    if (!handover) writeDeviceAccount(storage, user.id);
    photoProbe = null;
    paidProbe = null;
    set({ status: "signed_in", user, codeSentAt: null, error: null, sync: handover ? "off" : online() ? "idle" : "offline", lastSyncedAt: null, handover, chartSync: data.chartSyncEnabled(), photoImport: undefined, paid: undefined });
    if (!handover) void flush();
  }

  function becomeSignedOut(error: string | null = null): void {
    generation += 1;
    clearTimer(debounce);
    clearTimer(retry);
    debounce = retry = null;
    attempt = 0;
    reconciled = false;
    forgetCursor(state.user?.id);
    photoProbe = null;
    paidProbe = null;
    // `paid` goes back to unasked, where `photoImport` goes to false. False is the right answer for a
    // control that must not be drawn, but this flag is a claim about an account, and signed out there
    // is no account to make it about. The story that enforces a free number reads a false as a fact,
    // and signed out is the state where nothing is enforced at all.
    set({ status: "signed_out", user: null, codeSentAt: null, error, sync: "off", lastSyncedAt: null, handover: null, chartSync: false, photoImport: false, paid: undefined });
  }

  // Photo import (M3-121).

  /** The probe in flight or answered for this sign-in, so a screen that asks twice costs one call and a sign-out forgets the answer. */
  let photoProbe: Promise<boolean> | null = null;

  /** The token for a call to the Bar Line API, or null: signed out, or a build without the API. */
  async function apiToken(): Promise<string | null> {
    if (state.status !== "signed_in" || !state.user || !data.chartSyncEnabled()) return null;
    return await auth.accessToken();
  }

  // Does the account pay to write (M3-52).

  /** The paid flag in flight or answered for this sign-in, so two screens asking costs one call and a sign-out forgets the answer. */
  let paidProbe: Promise<boolean | undefined> | null = null;

  /**
   * Asks the API whether this account pays to write, once per sign-in, when a
   * screen that shows the answer asks for it. The same shape as the photo
   * probe above and for the same reason: most sessions never open the screen
   * that reads it, and a question nobody asked is a round trip nobody needed.
   *
   * A call that does not answer leaves the flag exactly as it was, unasked
   * included, and is forgotten so the next ask may try again. Coming back as
   * false would be the easy way to write this and the wrong one: the story
   * that enforces a free number reads a false as the account's own answer, so
   * a dropped connection would go on to bill somebody.
   *
   * Nothing is asked while the shared-device question is pending. Until the
   * drummer has said whose device this is, the rule is that no backend call is
   * made at all, and a question about the account is a backend call like any
   * other.
   *
   * Never stored. A flag about money should not outlive the session that
   * proved it, so it is not in localStorage and not in the data file, and a
   * device that was paid for yesterday asks again today.
   */
  function askEntitlement(refresh: boolean): Promise<boolean | undefined> {
    // Checked here rather than inside the probe, and not remembered: the question is answered during a
    // sign-in, so an answer cached from the pending window would be the one this session kept.
    if (state.handover) return Promise.resolve(undefined);
    if (paidProbe && !refresh) return paidProbe;
    const gen = generation;
    let probe: Promise<boolean | undefined> | null = null;
    probe = (async () => {
      const token = await apiToken();
      if (!token) return undefined;
      try {
        const paid = await call(async () => data.entitlement((await auth.accessToken()) ?? token));
        if (gen === generation) set({ paid });
        return paid;
      } catch {
        // Not an answer: forgotten, so the next screen that asks may try again, and the flag stays as it was.
        if (paidProbe === probe) paidProbe = null;
        return undefined;
      }
    })();
    paidProbe = probe;
    return probe;
  }

  /**
   * The API's own sentence for a sheet it would not hand over, or the line for the way the call
   * failed. Only the two statuses that carry a sentence for the drummer are read from: a 422 is a
   * refusal the reader wrote in plain words, a 429 is the wait. Every other 4xx maps to the same
   * "forbidden" kind and carries the raw HTTP wording, which is ours and not a teacher's.
   */
  function readSheetLine(e: unknown): string {
    // A call that comes back with no status at all is the network as far as the queue rules are
    // concerned, and for a chart write that is the right reading. A photo is different: it is the
    // one call that runs for a minute, so it is also the one that dies mid-flight while the device
    // is plainly online. Saying "you seem to be offline" to somebody whose catalogue just loaded
    // sends them to look at their wifi instead of at the sheet, so the device is asked before the
    // word is used.
    if (kindOf(e) === "offline") return online() ? MESSAGES.readerLost : READ_SHEET_OFFLINE;
    const detail = e instanceof SyncError && (e.status === 422 || e.status === 429) ? e.message.trim() : "";
    return detail || MESSAGES.readerFailed;
  }

  /** Whether this device holds anything an account would sync besides the guide level: chart settings, favourites, practice or charts of its own. */
  const hasAccountData = (): boolean =>
    listChartRecords(storage).length > 0 || listFavouriteRecords(storage).length > 0 || listPracticeDays(storage).length > 0 || listMyChartRecords(storage).length > 0;

  /** Removes the account-synced stores from this device (the drummer's own charts among them) and the user's queued writes and cursors; the device record stays. */
  function clearLocalData(userId: string): void {
    clearAccountData(storage);
    clearMyCharts(storage);
    outbox = withoutUser(outbox, userId);
    const { [userId]: _gone, ...rest } = cursors;
    const { [userId]: _alsoGone, ...restCharts } = chartCursors;
    cursors = rest;
    chartCursors = restCharts;
    persist();
  }

  /** Ends the handover with the given account as this device's: from here on the device syncs as usual. */
  function settleHandover(user: AuthUser): Promise<void> {
    writeDeviceAccount(storage, user.id);
    set({ handover: null, error: null, sync: online() ? "idle" : "offline" });
    return flush();
  }

  // An auth change from elsewhere (another tab signing out, or deleting the account) ends the session here. Entries
  // queued for that user stay in the outbox: this tab cannot tell a sign-out from a deletion, and a deleted user's
  // entries are never sent because nobody can sign in as that user again. Only deleteAccount here clears them.
  const onAuthChange = (user: AuthUser | null) => {
    if (user) becomeSignedIn(user);
    else if (state.status === "signed_in") becomeSignedOut();
  };

  // Local writes.

  /** The outbox entry for a local change: the record as stored now, or null when there is nothing complete to send. */
  function entryFor(change: SettingsChange, userId: string): OutboxEntry | null {
    switch (change.kind) {
      case "chart": { const r = readChartRecord(storage, change.chartId); return r && { type: "chart", userId, record: r }; }
      case "favourite": { const r = readFavouriteRecord(storage, change.chartId); return r && { type: "favourite", userId, record: r }; }
      case "global": { const r = readPreferencesRecord(storage); return r && { type: "preferences", userId, record: r }; }
      case "lastChart": { const r = readLastChartRecord(storage); return r && { type: "lastChart", userId, record: r }; }
      case "practice": {
        // The change names the exact row (chart, day, device), so a pass recorded just before midnight is queued under its own day.
        const r = readPracticeDay(storage, change.chartId, change.day, change.deviceId);
        return r && { type: "practice", userId, record: r };
      }
      case "chart_doc": {
        // Without an API URL there is nowhere to send a chart, so nothing is queued and My charts stays on the device.
        if (!data.chartSyncEnabled()) return null;
        const r = readMyChartRecord(storage, change.id);
        return r && { type: "chartDoc", userId, record: r };
      }
    }
  }

  // A local save and an imported record both queue; a record the engine wrote from the account does not.
  const onSettingsChange = (change: SettingsChange) => {
    if (change.source === "remote" || state.status !== "signed_in" || !state.user) return;
    const entry = entryFor(change, state.user.id);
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

  /**
   * One chart write through the API: the record when it is a save, a delete
   * when `deletedAt` is set. The token comes from the session at the moment
   * of the call, so a refresh after a 401 is picked up by the retry. A
   * session with no token reads as a 401 for the same reason.
   */
  async function sendChart(record: PrivateChartRecord): Promise<void> {
    const token = await auth.accessToken();
    if (!token) throw new SyncError("unauthorized", "no access token for the chart write", 401);
    if (record.deletedAt !== null) return await data.deleteChart(record.id, token);
    return await data.pushChart(record, token);
  }

  /** The API's message without the method and path the adapter puts in front of it, so the user reads the rule and not the request. */
  const chartRefusedLine = (e: unknown): string => {
    const detail = e instanceof SyncError ? e.message.replace(/^(?:PUT|DELETE) [^\s:]*: /, "").trim() : "";
    return detail ? `${MESSAGES.chartRefused} ${detail}` : MESSAGES.chartRefused;
  };

  /**
   * Sends queued own-chart writes, one call each, so a chart the API refuses
   * is dropped on its own and the others still go. A 422 (the chart failed
   * validation there, which is a bug: the device validated before queueing),
   * a 409 (an id another account holds, or the account at its cap) and any
   * other 4xx are dropped and reported once, with the API's own line. The
   * exception is a delete the account answers 404: the chart is not there,
   * which is what the delete wanted, so it goes quietly.
   */
  async function pushCharts(entries: readonly Extract<OutboxEntry, { type: "chartDoc" }>[], gen: number): Promise<void> {
    if (entries.length === 0 || !data.chartSyncEnabled()) return;
    for (const entry of entries) {
      try {
        await call(() => sendChart(entry.record));
        outbox = withoutEntries(outbox, [entry]);
        persist();
      } catch (e) {
        if (gen !== generation || failurePlan(kindOf(e), true) !== "drop") throw e;
        outbox = withoutEntries(outbox, [entry]);
        refused.add(entryKey(entry));
        persist();
        report(`sync: dropped the chart write the account refused (${entry.record.id})`, e);
        const gone = entry.record.deletedAt !== null && e instanceof SyncError && e.status === 404;
        if (!gone) set({ error: chartRefusedLine(e) });
      }
      if (gen !== generation) return;
    }
  }

  function pushBatch(batch: PushBatch, userId: string): Promise<void> {
    const { entries } = batch;
    switch (batch.type) {
      case "preferences": {
        const prefs = entries.flatMap((e) => (e.type === "preferences" ? [e.record] : []));
        return data.pushPreferences(prefs[prefs.length - 1]!, userId);
      }
      case "lastChart": {
        const last = entries.flatMap((e) => (e.type === "lastChart" ? [e.record] : []));
        return data.pushLastChart(last[last.length - 1]!, userId);
      }
      case "chart": return data.pushChartSettings(entries.flatMap((e) => (e.type === "chart" ? [e.record] : [])), userId);
      case "favourite": return data.pushFavourites(entries.flatMap((e) => (e.type === "favourite" ? [e.record] : [])), userId);
      case "practice": return data.pushPracticeDays(entries.flatMap((e) => (e.type === "practice" ? [e.record] : [])), userId);
    }
  }

  /**
   * Sends this user's queue, one call per record type. A 403 drops that
   * batch and reports it; anything else stops the flush. Sent entries leave
   * the outbox even if the session changed meanwhile: the backend only
   * accepts a push for the user it names, so a sent batch did land under the
   * right account. Everything else stops as soon as the generation moves.
   *
   * Before the pull, practice rows stay queued: a plain upsert of a row this
   * device grew would overwrite what another device added to the same day.
   * They go up after the pull has merged the account's copy into them.
   */
  async function pushAll(userId: string, gen: number, beforePull = false): Promise<void> {
    const entries = entriesFor(outbox, userId).filter((e) => !(beforePull && e.type === "practice"));
    // A chart write that fails must not strand everything else. Charts go through the Bar Line API,
    // while settings, favourites and practice go straight to the database, so the API being down
    // says nothing about whether those can land. They are sent either way and the chart failure is
    // raised after them, which is what puts the sync into its waiting state.
    let chartFailure: unknown = null;
    try {
      await pushCharts(chartEntries(entries), gen);
    } catch (e) {
      chartFailure = e;
    }
    if (gen !== generation) return;
    for (const batch of batches(entries)) {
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
    if (chartFailure !== null) throw chartFailure;
  }

  /**
   * Pull, then per record: both sides latest wins; only local push; only
   * remote apply. A local copy that is newer only by its stamp adopts the
   * remote stamp instead (a clock ahead of the server's clamp would otherwise
   * push it on every flush), and any queued write for that slot goes with
   * it. Stale queued writes are dropped.
   *
   * Practice rows are merged instead: the union of both sides is stored here
   * and, when the account's copy was missing something, queued to go up. The
   * cursor moves to the newest practice row the pull returned, but only once
   * every returned row is in storage: a row that could not be written (full
   * or disabled storage) must be pulled again next time, not skipped past.
   */
  function applyRemote(userId: string, remote: SyncSnapshot, full: boolean, charts: PrivateChartList | null = null, chartsFull = false): void {
    const local = { preferences: readPreferencesRecord(storage), lastChart: readLastChartRecord(storage), chartSettings: listChartRecords(storage), favourites: listFavouriteRecords(storage) };
    const plan = reconcile(local, remote);
    if (plan.apply.preferences) applyRemotePreferences(storage, plan.apply.preferences, clock);
    if (plan.apply.lastChart) applyRemoteLastChart(storage, plan.apply.lastChart);
    for (const r of plan.apply.chartSettings) applyRemoteChartSettings(storage, r, clock);
    for (const r of plan.apply.favourites) applyRemoteFavourite(storage, r);
    if (plan.adopt.preferences) applyRemotePreferences(storage, plan.adopt.preferences, clock, { force: true });
    if (plan.adopt.lastChart) applyRemoteLastChart(storage, plan.adopt.lastChart, { force: true });
    for (const r of plan.adopt.chartSettings) applyRemoteChartSettings(storage, r, clock, { force: true });
    for (const r of plan.adopt.favourites) applyRemoteFavourite(storage, r, { force: true });
    const practice = reconcilePracticeDays(listPracticeDays(storage), remote.practiceDays, full);
    // Every row in `apply` adds something to the store, so a false here is a write that failed, not a row already held.
    let stored = true;
    for (const r of practice.apply) stored = applyRemotePracticeDay(storage, r) && stored;
    // The drummer's own charts, latest write wins like the settings records; a deletion travels as `deletedAt`.
    const chartPlan = charts ? reconcileCharts(listMyChartRecords(storage), charts.charts, chartsFull) : null;
    let chartsStored = true;
    for (const r of chartPlan?.apply ?? []) chartsStored = applyRemoteChart(storage, r) && chartsStored;
    for (const r of chartPlan?.adopt ?? []) applyRemoteChart(storage, r, { force: true });
    const { stale } = dropStale(entriesFor(outbox, userId), remote, charts?.charts ?? []);
    outbox = withoutEntries(outbox, stale);
    const queue = (entry: OutboxEntry) => {
      if (!refused.has(entryKey(entry))) outbox = enqueue(outbox, entry);
    };
    if (plan.push.preferences) queue({ type: "preferences", userId, record: plan.push.preferences });
    if (plan.push.lastChart) queue({ type: "lastChart", userId, record: plan.push.lastChart });
    for (const r of plan.push.chartSettings) queue({ type: "chart", userId, record: r });
    for (const r of plan.push.favourites) queue({ type: "favourite", userId, record: r });
    for (const r of practice.push) queue({ type: "practice", userId, record: r });
    for (const r of chartPlan?.push ?? []) queue({ type: "chartDoc", userId, record: r });
    if (remote.practiceCursor !== null && stored) cursors = { ...cursors, [userId]: Math.max(cursors[userId] ?? 0, remote.practiceCursor) };
    if (charts && charts.cursor !== null && chartsStored) chartCursors = { ...chartCursors, [userId]: Math.max(chartCursors[userId] ?? 0, charts.cursor) };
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
    // Nothing moves while the handover question is open: the user has not said whether the data here is theirs to upload.
    if (state.status !== "signed_in" || !user || state.handover) return;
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
        await pushAll(user.id, gen, true);
        if (gen !== generation) return;
      }
      const since = cursors[user.id] ?? null;
      const remote = await call(() => data.pullAll(user.id, { practiceSince: since }));
      if (gen !== generation) return;
      // The drummer's own charts come from their own list, with their own cursor and the same minute of overlap.
      const chartsSince = chartCursors[user.id] ?? null;
      const charts = data.chartSyncEnabled() ? await call(() => data.listCharts(user.id, chartsSince)) : null;
      if (gen !== generation) return;
      if (remote.truncated || charts?.truncated) {
        // A page of the account, not the whole: applying it would push this device's copies over rows it never saw.
        report("sync: the account holds more rows than one pull returns; nothing was applied");
        set({ sync: "error", error: MESSAGES.tooMuch });
        return;
      }
      applyRemote(user.id, remote, since === null, charts, chartsSince === null);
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

  /** Everything the account holds, for the download: the settings snapshot plus the charts, which are read through their own list. Without chart sync the account holds none, so this device's own go in the file instead. */
  async function accountSnapshot(userId: string): Promise<DataSnapshot> {
    const snapshot = await data.pullAll(userId);
    const charts = data.chartSyncEnabled() ? (await data.listCharts(userId)).charts : listMyChartRecords(storage);
    return { ...snapshot, charts };
  }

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
        const codeSentAt = clock();
        writePendingSignIn({ email, codeSentAt });
        set({ status: "code_sent", codeSentAt });
      } catch (e) {
        const kind = kindOf(e);
        set({ status: "signed_out", error: kind === "offline" ? MESSAGES.offline : kind === "busy" ? MESSAGES.tooSoon : MESSAGES.sendFailed });
      }
    },
    async verifyCode(code) {
      set({ status: "verifying", error: null });
      try {
        const user = await auth.verifyCode(state.email.trim(), code.trim());
        becomeSignedIn(user);
      } catch (e) {
        const kind = kindOf(e);
        set({ status: "code_sent", error: kind === "unauthorized" ? MESSAGES.wrongCode : kind === "offline" ? MESSAGES.offline : kind === "busy" ? MESSAGES.tooSoon : MESSAGES.verifyFailed });
      }
    },
    cancelCode() {
      writePendingSignIn(null);
      set({ status: "signed_out", codeSentAt: null, error: null });
    },
    async signOut() {
      try {
        await auth.signOut();
      } catch {
        /* the server call failed; the device is signed out regardless */
      }
      becomeSignedOut();
    },
    async signOutAndClear() {
      // The stores go first, while the user is still known, so their queued writes and cursor go with them; then the session.
      const user = state.user;
      if (user) clearLocalData(user.id);
      else {
        clearAccountData(storage);
        clearMyCharts(storage);
      }
      await actions.signOut();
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
      // Signed out, and before the handover choice, the file is what this device holds, so a device with no account can be restored from it.
      const user = state.user;
      return state.status === "signed_in" && user && !state.handover ? accountSnapshot(user.id) : Promise.resolve(exportLocalData(storage));
    },
    async syncNow() {
      set({ error: null });
      await flush();
    },
    photoAccess() {
      if (photoProbe) return photoProbe;
      const gen = generation;
      let probe: Promise<boolean> | null = null;
      probe = (async () => {
        const token = await apiToken();
        if (!token) return false;
        try {
          const allowed = await call(async () => data.photoAccess((await auth.accessToken()) ?? token));
          if (gen === generation) set({ photoImport: allowed });
          return allowed;
        } catch {
          // Not an answer: forgotten, so the next screen that asks may try again.
          if (photoProbe === probe) photoProbe = null;
          return false;
        }
      })();
      photoProbe = probe;
      return probe;
    },
    entitlement(refresh = false) {
      return askEntitlement(refresh);
    },
    async readSheet(image, mediaType) {
      const token = await apiToken();
      if (!token) return { ok: false, line: READ_SHEET_OFFLINE };
      try {
        const reading = await call(async () => data.readPhoto(image, mediaType, (await auth.accessToken()) ?? token));
        return { ok: true, reading };
      } catch (e) {
        return { ok: false, line: readSheetLine(e) };
      }
    },
    async checkChart(chart) {
      const token = await apiToken();
      if (!token) return null;
      try {
        return await call(async () => data.checkChart(chart, (await auth.accessToken()) ?? token));
      } catch {
        return null;
      }
    },
    keepLocalData() {
      const user = state.user;
      if (state.status !== "signed_in" || !user || !state.handover) return Promise.resolve();
      return settleHandover(user);
    },
    startFresh() {
      const user = state.user;
      if (state.status !== "signed_in" || !user || !state.handover) return Promise.resolve();
      // The account-synced stores go; the device record (labels, play side, keep awake, the device id) stays.
      clearLocalData(user.id);
      return settleHandover(user);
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
      cursors = readPracticeCursors(storage);
      chartCursors = readChartCursors(storage);
      // A code was sent a moment ago and the page was reloaded (or the installed app evicted): back to the code form.
      const pending = readPendingSignIn();
      if (pending) set({ status: "code_sent", email: pending.email, codeSentAt: pending.codeSentAt });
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
