import type { StorageLike } from "../settings";
import type { ChartSettingsRecord, FavouriteRecord, PracticeSessionRecord, PreferencesRecord, SyncErrorKind, SyncSnapshot } from "./backend";
import { validateChartSettingsRecord, validateFavouriteRecord, validatePracticeSessionRecord, validatePreferencesRecord } from "./records";

/**
 * The sync engine as pure functions: the outbox and its coalescing rules, the
 * latest-write-wins merge, the first sign-in reconciliation, backoff and what
 * to do after each kind of failure. No I/O and no clock here; the controller
 * owns those and is the only caller. Everything is over plain data so it can
 * be tested without a backend or a browser.
 */

export const OUTBOX_KEY = "barline.outbox.v1";

/** One queued write, tagged with the user who made it. Entries of another user are quarantined: kept, never sent for the current one. */
export type OutboxEntry =
  | { type: "preferences"; userId: string; record: PreferencesRecord }
  | { type: "chart"; userId: string; record: ChartSettingsRecord }
  | { type: "favourite"; userId: string; record: FavouriteRecord }
  | { type: "session"; userId: string; record: PracticeSessionRecord };

export type OutboxEntryType = OutboxEntry["type"];
export type Outbox = readonly OutboxEntry[];

export const EMPTY_OUTBOX: Outbox = [];

/** The slot an entry occupies: preferences have one, chart settings and favourites one per chart, sessions one per id. */
export function entryKey(entry: OutboxEntry): string {
  switch (entry.type) {
    case "preferences": return "preferences";
    case "chart": return `chart:${entry.record.chartId}`;
    case "favourite": return `favourite:${entry.record.chartId}`;
    case "session": return `session:${entry.record.id}`;
  }
}

/**
 * Adds an entry, coalescing with the one already in its slot for the same
 * user: a second change to the same chart replaces the queued one, so a burst
 * of tempo nudges is one upsert. A session with an id already queued is left
 * as it is; sessions are appended, never rewritten.
 */
export function enqueue(outbox: Outbox, entry: OutboxEntry): Outbox {
  const key = entryKey(entry);
  const index = outbox.findIndex((e) => e.userId === entry.userId && entryKey(e) === key);
  if (index === -1) return [...outbox, entry];
  if (entry.type === "session") return outbox;
  const next = [...outbox];
  next[index] = entry;
  return next;
}

/** The entries to send for this user, in queue order. */
export function entriesFor(outbox: Outbox, userId: string): OutboxEntry[] {
  return outbox.filter((e) => e.userId === userId);
}

/** Entries that belong to other users: quarantined on this device until they sign in again. */
export function quarantined(outbox: Outbox, userId: string): OutboxEntry[] {
  return outbox.filter((e) => e.userId !== userId);
}

/** The outbox without these exact entries (by identity, so an entry replaced meanwhile by a newer write stays). */
export function withoutEntries(outbox: Outbox, sent: readonly OutboxEntry[]): Outbox {
  if (sent.length === 0) return outbox;
  const gone = new Set(sent);
  return outbox.filter((e) => !gone.has(e));
}

/** The outbox without any entry of this user, for account deletion. */
export function withoutUser(outbox: Outbox, userId: string): Outbox {
  return outbox.filter((e) => e.userId !== userId);
}

/** One entry read back from storage, validated like a remote row; null when rejected. */
export function validateOutboxEntry(value: unknown): OutboxEntry | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { type, userId, record } = value as { type?: unknown; userId?: unknown; record?: unknown };
  if (typeof userId !== "string" || !userId) return null;
  switch (type) {
    case "preferences": { const r = validatePreferencesRecord(record); return r && { type, userId, record: r }; }
    case "chart": { const r = validateChartSettingsRecord(record); return r && { type, userId, record: r }; }
    case "favourite": { const r = validateFavouriteRecord(record); return r && { type, userId, record: r }; }
    case "session": { const r = validatePracticeSessionRecord(record); return r && { type, userId, record: r }; }
    default: return null;
  }
}

/** The stored outbox, each entry validated; corrupt entries are dropped and an unreadable store is empty. Never throws. */
export function readOutbox(storage: StorageLike | null | undefined): Outbox {
  if (!storage) return EMPTY_OUTBOX;
  try {
    const raw = storage.getItem(OUTBOX_KEY);
    if (!raw) return EMPTY_OUTBOX;
    const parsed: unknown = JSON.parse(raw);
    const entries = parsed && typeof parsed === "object" && Array.isArray((parsed as { entries?: unknown }).entries) ? (parsed as { entries: unknown[] }).entries : [];
    return entries.flatMap((e) => validateOutboxEntry(e) ?? []);
  } catch {
    return EMPTY_OUTBOX;
  }
}

/** Writes the outbox; an empty one removes the key so a device that never syncs keeps no trace. Never throws. */
export function writeOutbox(storage: StorageLike | null | undefined, outbox: Outbox): void {
  if (!storage) return;
  try {
    if (outbox.length === 0) storage.removeItem(OUTBOX_KEY);
    else storage.setItem(OUTBOX_KEY, JSON.stringify({ entries: outbox }));
  } catch {
    /* quota exceeded or disabled storage: the queue lives in memory until the next write */
  }
}

/** Entries grouped by the backend call that sends them, in the order the types first appear. */
export interface PushBatch { type: OutboxEntryType; entries: OutboxEntry[] }

export function batches(entries: readonly OutboxEntry[]): PushBatch[] {
  const out: PushBatch[] = [];
  for (const e of entries) {
    const batch = out.find((b) => b.type === e.type);
    if (batch) batch.entries.push(e);
    else out.push({ type: e.type, entries: [e] });
  }
  return out;
}

// Merge.

const sameLoop = (x: { a: number; b: number; aBeat?: number; bBeat?: number } | null, y: typeof x) =>
  x === y || (!!x && !!y && x.a === y.a && x.b === y.b && x.aBeat === y.aBeat && x.bBeat === y.bBeat);

/** Whether two chart records say the same thing, the stamp aside. */
export function sameChartContent(a: ChartSettingsRecord, b: ChartSettingsRecord): boolean {
  return a.chartId === b.chartId && sameLoop(a.loop, b.loop) && a.bpm === b.bpm && a.countMode === b.countMode
    && a.countIn === b.countIn && a.counts === b.counts && a.barNumbers === b.barNumbers;
}

/** Whether two preferences records say the same thing, the stamp aside. */
export function samePreferencesContent(a: PreferencesRecord, b: PreferencesRecord): boolean {
  return a.guideLevel === b.guideLevel && a.lastChartId === b.lastChartId;
}

export function sameFavouriteContent(a: FavouriteRecord, b: FavouriteRecord): boolean {
  return a.chartId === b.chartId && a.favourite === b.favourite;
}

/** Which side of one record wins: later `updatedAt`; a tie goes to the remote copy because the server stamped it. */
export type Winner = "local" | "remote" | "same";

export function compare(local: { updatedAt: number } | null | undefined, remote: { updatedAt: number } | null | undefined): Winner {
  if (!local && !remote) return "same";
  if (!local) return "remote";
  if (!remote) return "local";
  if (local.updatedAt > remote.updatedAt) return "local";
  return "remote";
}

/** What this device holds of the synced records. Favourites arrive with slice 3; until then the list is empty. */
export interface LocalStore {
  preferences: PreferencesRecord | null;
  chartSettings: readonly ChartSettingsRecord[];
  favourites: readonly FavouriteRecord[];
}

export interface RecordSet {
  preferences: PreferencesRecord | null;
  chartSettings: ChartSettingsRecord[];
  favourites: FavouriteRecord[];
}

/**
 * The outcome of comparing both sides: `apply` to the local store, `push` to
 * the account, and `adopt`: remote copies that say what the device already
 * says under an older stamp. The device takes the remote stamp instead of
 * pushing; otherwise a clock running ahead of the server's clamp would push
 * the same record on every flush, forever.
 */
export interface ReconcilePlan { apply: RecordSet; push: RecordSet; adopt: RecordSet }

/**
 * First sign-in and every pull after it: per record, both sides means latest
 * wins; only local means push; only remote means apply. A brand-new account
 * has nothing remote, so the whole local store is pushed. A tie is a remote
 * win, but a remote copy that is byte-for-byte what the device holds is not
 * worth applying; the store bridge makes that check, this plan does not.
 */
export function reconcile(local: LocalStore, remote: SyncSnapshot): ReconcilePlan {
  const plan: ReconcilePlan = {
    apply: { preferences: null, chartSettings: [], favourites: [] },
    push: { preferences: null, chartSettings: [], favourites: [] },
    adopt: { preferences: null, chartSettings: [], favourites: [] },
  };
  const prefs = compare(local.preferences, remote.preferences);
  if (prefs === "local" && local.preferences && remote.preferences && samePreferencesContent(local.preferences, remote.preferences)) plan.adopt.preferences = remote.preferences;
  else if (prefs === "local") plan.push.preferences = local.preferences;
  else if (prefs === "remote" && remote.preferences) plan.apply.preferences = remote.preferences;

  const byChart = <T extends { chartId: string }>(rows: readonly T[]) => new Map(rows.map((r) => [r.chartId, r] as const));
  const splitByChart = <T extends { chartId: string; updatedAt: number }>(mine: readonly T[], theirs: readonly T[], same: (a: T, b: T) => boolean, out: { push: T[]; apply: T[]; adopt: T[] }) => {
    const remoteMap = byChart(theirs);
    const localMap = byChart(mine);
    for (const r of mine) {
      const other = remoteMap.get(r.chartId);
      const w = compare(r, other);
      if (w === "local" && other && same(r, other)) out.adopt.push(other);
      else if (w === "local") out.push.push(r);
      else if (w === "remote") out.apply.push(other!);
    }
    for (const r of theirs) if (!localMap.has(r.chartId)) out.apply.push(r);
  };
  splitByChart(local.chartSettings, remote.chartSettings, sameChartContent, { push: plan.push.chartSettings, apply: plan.apply.chartSettings, adopt: plan.adopt.chartSettings });
  splitByChart(local.favourites, remote.favourites, sameFavouriteContent, { push: plan.push.favourites, apply: plan.apply.favourites, adopt: plan.adopt.favourites });
  return plan;
}

/**
 * Splits queued entries into those still worth sending and those the account
 * already has a later (or equal) copy of, which would only push an old write
 * over a newer one. Used when a user signs in with entries that waited on
 * this device. A session whose id is already stored is stale too, and so is
 * an entry that says what the account already says: sending it again would
 * only move the server stamp.
 */
export function dropStale(entries: readonly OutboxEntry[], remote: SyncSnapshot): { keep: OutboxEntry[]; stale: OutboxEntry[] } {
  const charts = new Map(remote.chartSettings.map((r) => [r.chartId, r] as const));
  const favs = new Map(remote.favourites.map((r) => [r.chartId, r] as const));
  const sessions = new Set(remote.practiceSessions.map((r) => r.id));
  const covered = <T extends { updatedAt: number }>(theirs: T | null | undefined, mine: T, same: (a: T, b: T) => boolean) =>
    !!theirs && (theirs.updatedAt >= mine.updatedAt || same(theirs, mine));
  const keep: OutboxEntry[] = [], stale: OutboxEntry[] = [];
  for (const e of entries) {
    let old = false;
    switch (e.type) {
      case "preferences": old = covered(remote.preferences, e.record, samePreferencesContent); break;
      case "chart": old = covered(charts.get(e.record.chartId), e.record, sameChartContent); break;
      case "favourite": old = covered(favs.get(e.record.chartId), e.record, sameFavouriteContent); break;
      case "session": old = sessions.has(e.record.id); break;
    }
    (old ? stale : keep).push(e);
  }
  return { keep, stale };
}

// Backoff and failures.

export const BACKOFF_BASE_MS = 2_000;
export const BACKOFF_CAP_MS = 300_000;

/** Two seconds, doubling per failed attempt, capped at five minutes. */
export function backoffDelay(attempt: number, base = BACKOFF_BASE_MS, cap = BACKOFF_CAP_MS): number {
  const n = Math.max(0, Math.floor(attempt));
  return Math.min(cap, base * 2 ** Math.min(n, 30));
}

/**
 * What the controller does after a failed call:
 * - wait_offline: keep the queue, show offline, retry with backoff and on the online event.
 * - refresh: a 401; ask the auth backend for the user again and retry the call once.
 * - drop: a 403 is a policy bug, not a transient fault; drop the item and report it.
 * - sign_out: the session is gone; stop syncing and show signed out.
 * - wait_error: anything else; keep the queue and retry with backoff.
 */
export type FailurePlan = "wait_offline" | "refresh" | "drop" | "sign_out" | "wait_error";

export function failurePlan(kind: SyncErrorKind, alreadyRetried: boolean): FailurePlan {
  switch (kind) {
    case "offline": return "wait_offline";
    case "unauthorized": return alreadyRetried ? "wait_error" : "refresh";
    case "forbidden": return "drop";
    case "signed_out": return "sign_out";
    default: return "wait_error";
  }
}
