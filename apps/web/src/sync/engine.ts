import { mergePracticeDays, samePracticeContent, type StorageLike } from "../settings";
import type { ChartSettingsRecord, FavouriteRecord, LastChartRecord, PracticeDayRecord, PreferencesRecord, PrivateChartRecord, SyncErrorKind, SyncSnapshot } from "./backend";
import { samePrivateChartContent, validateChartSettingsRecord, validateFavouriteRecord, validateLastChartRecord, validatePracticeDayRecord, validatePreferencesRecord, validatePrivateChartRecord } from "./records";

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
  | { type: "lastChart"; userId: string; record: LastChartRecord }
  | { type: "chart"; userId: string; record: ChartSettingsRecord }
  | { type: "favourite"; userId: string; record: FavouriteRecord }
  | { type: "practice"; userId: string; record: PracticeDayRecord }
  /** One of the drummer's own charts: the whole record, `deletedAt` set when the write is a deletion. Sent one at a time through the API, not as a batch. */
  | { type: "chartDoc"; userId: string; record: PrivateChartRecord };

export type OutboxEntryType = OutboxEntry["type"];
export type Outbox = readonly OutboxEntry[];

export const EMPTY_OUTBOX: Outbox = [];

/** The slot an entry occupies: preferences and the last chart have one each, chart settings, favourites and own charts one per chart, practice one per chart, day and device. */
export function entryKey(entry: OutboxEntry): string {
  switch (entry.type) {
    case "preferences": return "preferences";
    case "lastChart": return "lastChart";
    case "chart": return `chart:${entry.record.chartId}`;
    case "favourite": return `favourite:${entry.record.chartId}`;
    case "practice": return `practice:${entry.record.chartId}:${entry.record.day}:${entry.record.deviceId}`;
    case "chartDoc": return `chartDoc:${entry.record.id}`;
  }
}

/** The slot a practice row occupies, for maps keyed by chart, day and device. */
export const practiceKey = (r: { chartId: string; day: string; deviceId: string }) => `${r.chartId}\n${r.day}\n${r.deviceId}`;

/**
 * Adds an entry, coalescing with the one already in its slot for the same
 * user: a second change to the same chart replaces the queued one, so a burst
 * of tempo nudges is one upsert and ten passes on one chart are one row.
 */
export function enqueue(outbox: Outbox, entry: OutboxEntry): Outbox {
  const key = entryKey(entry);
  const index = outbox.findIndex((e) => e.userId === entry.userId && entryKey(e) === key);
  if (index === -1) return [...outbox, entry];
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
    case "lastChart": { const r = validateLastChartRecord(record); return r && { type, userId, record: r }; }
    case "chart": { const r = validateChartSettingsRecord(record); return r && { type, userId, record: r }; }
    case "favourite": { const r = validateFavouriteRecord(record); return r && { type, userId, record: r }; }
    case "practice": { const r = validatePracticeDayRecord(record); return r && { type, userId, record: r }; }
    case "chartDoc": { const r = validatePrivateChartRecord(record); return r && { type, userId, record: r }; }
    default: return null;
  }
}

/**
 * The practice pull cursor per user id: the server time of the newest
 * practice day this device has seen for that account. Kept under the outbox
 * key, beside the entries, because it has the same life: it exists only
 * while someone syncs on this device and is cleared when they sign out.
 */
export type PracticeCursors = Readonly<Record<string, number>>;

export const NO_CURSORS: PracticeCursors = {};

const asMap = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function readOutboxStore(storage: StorageLike | null | undefined): { entries: unknown[]; cursors: Record<string, unknown>; chartCursors: Record<string, unknown> } {
  const empty = { entries: [], cursors: {}, chartCursors: {} };
  if (!storage) return empty;
  try {
    const raw = storage.getItem(OUTBOX_KEY);
    if (!raw) return empty;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return empty;
    const { entries, cursors, chartCursors } = parsed as { entries?: unknown; cursors?: unknown; chartCursors?: unknown };
    return { entries: Array.isArray(entries) ? entries : [], cursors: asMap(cursors), chartCursors: asMap(chartCursors) };
  } catch {
    return empty;
  }
}

const stamps = (raw: Record<string, unknown>): PracticeCursors => {
  const out: Record<string, number> = {};
  for (const [userId, at] of Object.entries(raw)) {
    if (userId && typeof at === "number" && Number.isFinite(at) && at >= 0) out[userId] = at;
  }
  return out;
};

/** The stored outbox, each entry validated; corrupt entries are dropped and an unreadable store is empty. Never throws. */
export function readOutbox(storage: StorageLike | null | undefined): Outbox {
  return readOutboxStore(storage).entries.flatMap((e) => validateOutboxEntry(e) ?? []);
}

/** The stored practice cursors, each a finite non-negative number, or none. Never throws. */
export function readPracticeCursors(storage: StorageLike | null | undefined): PracticeCursors {
  return stamps(readOutboxStore(storage).cursors);
}

/** The stored private chart cursors, the same thing for the charts list; kept apart because the two pulls have their own server times. */
export function readChartCursors(storage: StorageLike | null | undefined): PracticeCursors {
  return stamps(readOutboxStore(storage).chartCursors);
}

/**
 * Writes the outbox and both sets of cursors together; when all three are
 * empty the key is removed, so a device that never syncs keeps no trace.
 * Cursors left out are kept as stored. Never throws.
 */
export function writeOutbox(storage: StorageLike | null | undefined, outbox: Outbox, cursors: PracticeCursors = readPracticeCursors(storage), chartCursors: PracticeCursors = readChartCursors(storage)): void {
  if (!storage) return;
  try {
    if (outbox.length === 0 && Object.keys(cursors).length === 0 && Object.keys(chartCursors).length === 0) storage.removeItem(OUTBOX_KEY);
    else storage.setItem(OUTBOX_KEY, JSON.stringify({ entries: outbox, cursors, chartCursors }));
  } catch {
    /* quota exceeded or disabled storage: the queue lives in memory until the next write */
  }
}

/**
 * The types one backend call can send together. Own charts are not among
 * them: each goes to the API on its own, so one chart the API refuses can be
 * dropped without taking the others with it (`chartEntries`).
 */
export type BatchType = Exclude<OutboxEntryType, "chartDoc">;

/** Entries grouped by the backend call that sends them, in the order the types first appear. */
export interface PushBatch { type: BatchType; entries: OutboxEntry[] }

export function batches(entries: readonly OutboxEntry[]): PushBatch[] {
  const out: PushBatch[] = [];
  for (const e of entries) {
    if (e.type === "chartDoc") continue;
    const batch = out.find((b) => b.type === e.type);
    if (batch) batch.entries.push(e);
    else out.push({ type: e.type, entries: [e] });
  }
  return out;
}

/** The queued own-chart writes, in queue order: one call each. */
export function chartEntries(entries: readonly OutboxEntry[]): Extract<OutboxEntry, { type: "chartDoc" }>[] {
  return entries.flatMap((e) => (e.type === "chartDoc" ? [e] : []));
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
  return a.guideLevel === b.guideLevel;
}

export function sameLastChartContent(a: LastChartRecord, b: LastChartRecord): boolean {
  return a.chartId === b.chartId;
}

/** Whether the account's copy of a practice row already holds everything in `mine`: the same chart, day and device, and merging `mine` in would change nothing. Another device's row never covers this one. */
export function coversPracticeDay(theirs: PracticeDayRecord, mine: PracticeDayRecord): boolean {
  return practiceKey(theirs) === practiceKey(mine) && samePracticeContent(mergePracticeDays(theirs, mine), theirs);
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

/** What this device holds of the latest-write-wins records. Practice days are reconciled apart, by `reconcilePracticeDays`. */
export interface LocalStore {
  preferences: PreferencesRecord | null;
  lastChart: LastChartRecord | null;
  chartSettings: readonly ChartSettingsRecord[];
  favourites: readonly FavouriteRecord[];
}

export interface RecordSet {
  preferences: PreferencesRecord | null;
  lastChart: LastChartRecord | null;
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
    apply: { preferences: null, lastChart: null, chartSettings: [], favourites: [] },
    push: { preferences: null, lastChart: null, chartSettings: [], favourites: [] },
    adopt: { preferences: null, lastChart: null, chartSettings: [], favourites: [] },
  };
  const prefs = compare(local.preferences, remote.preferences);
  if (prefs === "local" && local.preferences && remote.preferences && samePreferencesContent(local.preferences, remote.preferences)) plan.adopt.preferences = remote.preferences;
  else if (prefs === "local") plan.push.preferences = local.preferences;
  else if (prefs === "remote" && remote.preferences) plan.apply.preferences = remote.preferences;

  const last = compare(local.lastChart, remote.lastChart);
  if (last === "local" && local.lastChart && remote.lastChart && sameLastChartContent(local.lastChart, remote.lastChart)) plan.adopt.lastChart = remote.lastChart;
  else if (last === "local") plan.push.lastChart = local.lastChart;
  else if (last === "remote" && remote.lastChart) plan.apply.lastChart = remote.lastChart;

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
 * Practice rows are not latest write wins: both sides end up holding the
 * merge. Rows are per chart, day and device, so a remote row only ever meets
 * the local copy of the same device's row; rows of other devices are stored
 * beside this device's and never merged with it. For each remote row, the
 * merge with the local copy (or the remote row itself when the device never
 * saw it) is applied locally when it adds something to the local copy and
 * pushed when it adds something to the account's. On a full pull (no cursor)
 * the account holds every row, so a local row the pull did not return is the
 * account's first sight of it and goes up; on a pull from a cursor an absent
 * row means nothing and only queued writes carry local changes.
 */
export function reconcilePracticeDays(local: readonly PracticeDayRecord[], remote: readonly PracticeDayRecord[], full: boolean): { apply: PracticeDayRecord[]; push: PracticeDayRecord[] } {
  const apply: PracticeDayRecord[] = [], push: PracticeDayRecord[] = [];
  const mine = new Map(local.map((r) => [practiceKey(r), r] as const));
  const theirs = new Set(remote.map(practiceKey));
  for (const r of remote) {
    const l = mine.get(practiceKey(r));
    if (!l) { apply.push(r); continue; }
    const merged = mergePracticeDays(l, r);
    if (!samePracticeContent(merged, l)) apply.push(merged);
    if (!samePracticeContent(merged, r)) push.push(merged);
  }
  if (full) for (const l of local) if (!theirs.has(practiceKey(l))) push.push(l);
  return { apply, push };
}

/**
 * The drummer's own charts, reconciled like the other latest-write-wins
 * records: both sides means the later `updatedAt` wins (a tie goes to the
 * account, which stamped it), only remote means apply, and only local means
 * push. A deletion is a write like any other here: `deletedAt` travels with
 * the record, so a delete stamped later than an edit elsewhere wins and an
 * edit stamped later than a delete brings the chart back.
 *
 * `full` says whether the list was a whole one (no cursor). Only then does a
 * chart the account did not return mean the account has never seen it; from
 * a cursor an absent chart means nothing and only queued writes carry local
 * changes.
 *
 * `adopt` is the same trick as the other records: the account's copy says
 * what this device says under an older stamp, so the device takes the
 * account's stamp rather than pushing the chart again for ever.
 */
export function reconcileCharts(local: readonly PrivateChartRecord[], remote: readonly PrivateChartRecord[], full: boolean): { apply: PrivateChartRecord[]; push: PrivateChartRecord[]; adopt: PrivateChartRecord[] } {
  const apply: PrivateChartRecord[] = [], push: PrivateChartRecord[] = [], adopt: PrivateChartRecord[] = [];
  const theirs = new Map(remote.map((r) => [r.id, r] as const));
  const mine = new Map(local.map((r) => [r.id, r] as const));
  for (const r of local) {
    const other = theirs.get(r.id);
    if (!other) {
      if (full) push.push(r);
      continue;
    }
    const same = samePrivateChartContent(r, other);
    if (compare(r, other) === "local") {
      if (same) adopt.push(other);
      else push.push(r);
    // A remote copy that says the same thing under the same stamp is not worth applying; everything else in `apply` changes something.
    } else if (!(same && other.updatedAt === r.updatedAt)) apply.push(other);
  }
  for (const r of remote) if (!mine.has(r.id)) apply.push(r);
  return { apply, push, adopt };
}

/**
 * Splits queued entries into those still worth sending and those the account
 * already has a later (or equal) copy of, which would only push an old write
 * over a newer one. Used when a user signs in with entries that waited on
 * this device. An entry that says what the account already says is stale
 * too: sending it again would only move the server stamp. A practice row is
 * stale when the account's copy of that device's row already covers it,
 * whatever the stamps.
 */
export function dropStale(entries: readonly OutboxEntry[], remote: SyncSnapshot, remoteCharts: readonly PrivateChartRecord[] = []): { keep: OutboxEntry[]; stale: OutboxEntry[] } {
  const charts = new Map(remote.chartSettings.map((r) => [r.chartId, r] as const));
  const favs = new Map(remote.favourites.map((r) => [r.chartId, r] as const));
  const days = new Map(remote.practiceDays.map((r) => [practiceKey(r), r] as const));
  const docs = new Map(remoteCharts.map((r) => [r.id, r] as const));
  const covered = <T extends { updatedAt: number }>(theirs: T | null | undefined, mine: T, same: (a: T, b: T) => boolean) =>
    !!theirs && (theirs.updatedAt >= mine.updatedAt || same(theirs, mine));
  const keep: OutboxEntry[] = [], stale: OutboxEntry[] = [];
  for (const e of entries) {
    let old = false;
    switch (e.type) {
      case "preferences": old = covered(remote.preferences, e.record, samePreferencesContent); break;
      case "lastChart": old = covered(remote.lastChart, e.record, sameLastChartContent); break;
      case "chart": old = covered(charts.get(e.record.chartId), e.record, sameChartContent); break;
      case "favourite": old = covered(favs.get(e.record.chartId), e.record, sameFavouriteContent); break;
      case "practice": { const theirs = days.get(practiceKey(e.record)); old = !!theirs && coversPracticeDay(theirs, e.record); break; }
      case "chartDoc": old = covered(docs.get(e.record.id), e.record, samePrivateChartContent); break;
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
    // The server asked for a moment. Waiting is the whole point: a dropped rate-limited write is a lost one.
    case "busy": return "wait_error";
    case "forbidden": return "drop";
    case "signed_out": return "sign_out";
    default: return "wait_error";
  }
}
