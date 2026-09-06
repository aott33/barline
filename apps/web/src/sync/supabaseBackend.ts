import type { SupabaseClient } from "@supabase/supabase-js";
import { supabaseEnv, type SupabaseEnv } from "../env";
import { safeStorage, validateRemotePreferences, type StorageLike } from "../settings";
import { hasLinkSignIn, type AuthBackend, type AuthUser } from "./auth";
import { SyncError, type ChartSettingsRecord, type FavouriteRecord, type LastChartRecord, type PracticeDayRecord, type PreferencesRecord, type PullOptions, type SyncBackend, type SyncErrorKind, type SyncSnapshot } from "./backend";
import { validateChartSettingsRecord, validateFavouriteRecord, validateLastChartRecord, validatePracticeDayRecord } from "./records";

/**
 * The one file that touches the Supabase client. Everything else depends on
 * `SyncBackend` and `AuthBackend`. The client library is imported lazily,
 * inside a function, so first paint never loads it; and because the session
 * is kept under a key this file chooses, a device nobody ever signed in on
 * can answer "signed out" without loading the library at all.
 *
 * Rows arriving from the database are validated with the same functions that
 * validate localStorage; rows that fail are dropped, never applied.
 */

/** Where the Supabase client keeps the session. Ours, not the library default, so `getUser` can check for one without the library. */
export const AUTH_STORAGE_KEY = "barline.auth.v1";

// Row shapes as PostgREST returns them: snake_case, times as ISO strings.
interface PreferencesRow { user_id: string; guide_level: number; updated_at: string }
interface LastChartRow { user_id: string; chart_id: string | null; updated_at: string }
interface ChartSettingsRow {
  user_id: string; chart_id: string; bpm: number; loop: unknown; count_mode: string;
  count_in: boolean; counts: boolean; bar_numbers: boolean; updated_at: string;
}
interface FavouriteRow { user_id: string; chart_id: string; favourite: boolean; updated_at: string }
/** `day` is a Postgres date, which PostgREST returns as YYYY-MM-DD; `synced_at` is read for the cursor and never written. */
interface PracticeDayRow {
  user_id: string; chart_id: string; day: string; device_id: string; passes: number; seconds: number;
  bpm_low: number; bpm_high: number; bpm_last: number; last_at: string; updated_at: string; synced_at?: string;
}

/**
 * How far behind the cursor a pull looks. `synced_at` is `now()` in the
 * writing transaction, which is its start time, and the row becomes visible
 * only when it commits; a pull that runs between the two advances the cursor
 * past a row it never saw. Asking for rows a minute before the cursor as well
 * closes that gap for any write that commits within a minute of starting, and
 * costs nothing but bytes: the practice merge is idempotent, so a row seen
 * twice changes nothing.
 */
export const PRACTICE_PULL_OVERLAP_MS = 60_000;

/** The parts of a PostgREST response the error mapping needs. */
interface Reply<T> { data: T | null; error: { message: string; code?: string } | null; status?: number }

const toIso = (ms: number) => new Date(ms).toISOString();
const fromIso = (s: unknown): number | null => {
  if (typeof s !== "string") return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
};
/** Network failures arrive with no HTTP status; RLS and auth failures arrive as 401 or 403. */
function kindOf(status: number | undefined): SyncErrorKind {
  if (!status) return "offline";
  if (status === 401) return "unauthorized";
  if (status === 403) return "forbidden";
  return "unknown";
}

function unwrap<T>(reply: Reply<T>, what: string): T {
  if (reply.error) throw new SyncError(kindOf(reply.status), `${what}: ${reply.error.message}`, reply.status);
  if (reply.data === null) throw new SyncError("unknown", `${what}: empty reply`);
  return reply.data;
}

/** Auth calls fail with the library's error object: a status when the server answered, none when the network did not. */
interface AuthFailure { message: string; status?: number; code?: string }

function authError(error: AuthFailure, what: string, unauthorizedStatuses: readonly number[] = [401]): SyncError {
  const status = error.status || undefined;
  const kind: SyncErrorKind = !status ? "offline" : unauthorizedStatuses.includes(status) ? "unauthorized" : status === 403 ? "forbidden" : "unknown";
  return new SyncError(kind, `${what}: ${error.message}`, status);
}

const userOf = (u: { id: string; email?: string } | null | undefined): AuthUser | null => (u ? { id: u.id, email: u.email ?? null } : null);

/** Where the sign-in link should land: this app, without whatever route or tokens the page currently has. */
function redirectTarget(): string | undefined {
  if (typeof location === "undefined") return undefined;
  return `${location.origin}${location.pathname}`;
}

export interface SupabaseServices {
  auth: AuthBackend;
  data: SyncBackend;
  /** Finishes a sign-in that arrived by link; see the module-level `completeLinkSignIn`. */
  completeLinkSignIn(url: string): Promise<void>;
}

/**
 * The auth and data halves over one lazily created client. The client is
 * created by the first call that needs it; `getUser` and `currentUser` first
 * look for a stored session and answer null without the library when there
 * is none, so a signed-out device never downloads it.
 */
function createServices(env: SupabaseEnv, storage: StorageLike | null): SupabaseServices {
  let clientPromise: Promise<SupabaseClient> | null = null;
  const listeners = new Set<(user: AuthUser | null) => void>();
  let lastUserId: string | null | undefined;
  /** While set, the client's own auth events are not passed on; `refresh` drops a dead session this way so the controller can report it. */
  let muted = false;

  const emit = (user: AuthUser | null) => {
    const id = user?.id ?? null;
    if (lastUserId === id) return;
    lastUserId = id;
    for (const l of listeners) {
      try {
        l(user);
      } catch {
        /* a listener must never break the auth stream */
      }
    }
  };

  /** The client, created on first use. The dynamic import keeps the library out of the main chunk. */
  const client = (): Promise<SupabaseClient> =>
    (clientPromise ??= import("@supabase/supabase-js").then((m) => {
      const c = m.createClient(env.url, env.anonKey, {
        auth: { storageKey: AUTH_STORAGE_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit" },
      });
      c.auth.onAuthStateChange((_event, session) => {
        if (!muted) emit(userOf(session?.user));
      });
      return c;
    }));

  const hasStoredSession = (): boolean => {
    try {
      return storage !== null && storage.getItem(AUTH_STORAGE_KEY) !== null;
    } catch {
      return false;
    }
  };

  async function getUser(): Promise<AuthUser | null> {
    if (!clientPromise && !hasStoredSession()) return null;
    try {
      const { data } = await (await client()).auth.getSession();
      return userOf(data.session?.user);
    } catch {
      return null;
    }
  }

  /**
   * Asks the server for a new token now. `getSession` only refreshes when the
   * local clock says the token is old, so after a real 401 it would hand back
   * the same rejected token forever. A refused refresh means the session is
   * over: the local copy goes, quietly, and null is returned for the
   * controller to end the sign-in with a message. No answer at all is the
   * network, reported as offline.
   */
  async function refresh(): Promise<AuthUser | null> {
    if (!clientPromise && !hasStoredSession()) return null;
    const c = await client();
    const { data, error } = await c.auth.refreshSession();
    if (error && !error.status) throw authError(error, "refresh session");
    const user = error ? null : userOf(data.session?.user ?? data.user);
    if (!user) {
      muted = true;
      try {
        await c.auth.signOut({ scope: "local" });
      } catch {
        /* the stored session is gone either way */
      } finally {
        muted = false;
      }
      lastUserId = null;
    }
    return user;
  }

  async function requestCode(email: string): Promise<void> {
    const { error } = await (await client()).auth.signInWithOtp({ email, options: { shouldCreateUser: true, emailRedirectTo: redirectTarget() } });
    if (error) throw authError(error, "request code", []);
  }

  async function verifyCode(email: string, code: string): Promise<AuthUser> {
    const { data, error } = await (await client()).auth.verifyOtp({ email, token: code, type: "email" });
    // A wrong or expired code comes back as 400 or 403 depending on the server version; both mean "try again".
    if (error) throw authError(error, "verify code", [400, 401, 403]);
    const user = userOf(data.user ?? data.session?.user);
    if (!user) throw new SyncError("unknown", "verify code: no session in the reply");
    emit(user);
    return user;
  }

  /** Ends the session on this device only; other devices stay signed in. */
  async function signOut(): Promise<void> {
    if (!clientPromise && !hasStoredSession()) return;
    const { error } = await (await client()).auth.signOut({ scope: "local" });
    if (error) throw authError(error, "sign out");
    emit(null);
  }

  function onChange(listener: (user: AuthUser | null) => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  /** The security-definer function deletes the auth user; the foreign keys cascade. Then the local session goes. */
  async function deleteAccount(): Promise<void> {
    const c = await client();
    const reply = await c.rpc("delete_my_account");
    if (reply.error) throw new SyncError(kindOf(reply.status), `delete account: ${reply.error.message}`, reply.status);
    await c.auth.signOut({ scope: "local" });
    emit(null);
  }

  /** The session user's id, which must be the user the push names; otherwise the session changed under the flush and nothing is written. */
  const userId = async (expected: string): Promise<string> => {
    const user = await getUser();
    if (!user) throw new SyncError("signed_out", "no user is signed in");
    if (user.id !== expected) throw new SyncError("signed_out", "the session belongs to another user");
    return user.id;
  };

  /** Practice days from the cursor on: rows whose server write time is later than the last one this device saw, less the overlap (see `PRACTICE_PULL_OVERLAP_MS`). */
  async function pullAll(options: PullOptions = {}): Promise<SyncSnapshot> {
    const c = await client();
    const since = options.practiceSince ?? null;
    const daysQuery = c.from("practice_days").select("*");
    const [prefs, last, charts, favs, days] = await Promise.all([
      c.from("preferences").select("*").maybeSingle(),
      c.from("last_chart").select("*").maybeSingle(),
      c.from("chart_settings").select("*"),
      c.from("favourites").select("*"),
      since === null ? daysQuery : daysQuery.gt("synced_at", toIso(Math.max(0, since - PRACTICE_PULL_OVERLAP_MS))),
    ]);
    if (prefs.error) throw new SyncError(kindOf(prefs.status), `pull preferences: ${prefs.error.message}`, prefs.status);
    if (last.error) throw new SyncError(kindOf(last.status), `pull last_chart: ${last.error.message}`, last.status);
    const dayRows = unwrap(days, "pull practice_days") as PracticeDayRow[];
    const syncedAts = dayRows.flatMap((r) => fromIso(r.synced_at) ?? []);
    return {
      preferences: prefs.data ? preferencesFromRow(prefs.data as PreferencesRow) : null,
      lastChart: last.data ? lastChartFromRow(last.data as LastChartRow) : null,
      chartSettings: (unwrap(charts, "pull chart_settings") as ChartSettingsRow[]).flatMap((r) => chartFromRow(r) ?? []),
      favourites: (unwrap(favs, "pull favourites") as FavouriteRow[]).flatMap((r) => favouriteFromRow(r) ?? []),
      practiceDays: dayRows.flatMap((r) => practiceDayFromRow(r) ?? []),
      practiceCursor: syncedAts.length ? Math.max(...syncedAts) : null,
    };
  }

  async function pushPreferences(record: PreferencesRecord, expectedUserId: string): Promise<void> {
    const uid = await userId(expectedUserId);
    const row: PreferencesRow = { user_id: uid, guide_level: record.guideLevel, updated_at: toIso(record.updatedAt) };
    const reply = await (await client()).from("preferences").upsert(row, { onConflict: "user_id" });
    if (reply.error) throw new SyncError(kindOf(reply.status), `push preferences: ${reply.error.message}`, reply.status);
  }

  async function pushLastChart(record: LastChartRecord, expectedUserId: string): Promise<void> {
    const uid = await userId(expectedUserId);
    const row: LastChartRow = { user_id: uid, chart_id: record.chartId, updated_at: toIso(record.updatedAt) };
    const reply = await (await client()).from("last_chart").upsert(row, { onConflict: "user_id" });
    if (reply.error) throw new SyncError(kindOf(reply.status), `push last_chart: ${reply.error.message}`, reply.status);
  }

  async function pushChartSettings(records: readonly ChartSettingsRecord[], expectedUserId: string): Promise<void> {
    if (records.length === 0) return;
    const uid = await userId(expectedUserId);
    const rows: ChartSettingsRow[] = records.map((r) => ({
      user_id: uid, chart_id: r.chartId, bpm: r.bpm, loop: r.loop, count_mode: r.countMode,
      count_in: r.countIn, counts: r.counts, bar_numbers: r.barNumbers, updated_at: toIso(r.updatedAt),
    }));
    const reply = await (await client()).from("chart_settings").upsert(rows, { onConflict: "user_id,chart_id" });
    if (reply.error) throw new SyncError(kindOf(reply.status), `push chart_settings: ${reply.error.message}`, reply.status);
  }

  async function pushFavourites(records: readonly FavouriteRecord[], expectedUserId: string): Promise<void> {
    if (records.length === 0) return;
    const uid = await userId(expectedUserId);
    const rows: FavouriteRow[] = records.map((r) => ({ user_id: uid, chart_id: r.chartId, favourite: r.favourite, updated_at: toIso(r.updatedAt) }));
    const reply = await (await client()).from("favourites").upsert(rows, { onConflict: "user_id,chart_id" });
    if (reply.error) throw new SyncError(kindOf(reply.status), `push favourites: ${reply.error.message}`, reply.status);
  }

  /** A plain upsert, one row per chart, day and device: the rows were merged with the account's copies on the device before the push. */
  async function pushPracticeDays(records: readonly PracticeDayRecord[], expectedUserId: string): Promise<void> {
    if (records.length === 0) return;
    const uid = await userId(expectedUserId);
    const rows: PracticeDayRow[] = records.map((r) => ({
      user_id: uid, chart_id: r.chartId, day: r.day, device_id: r.deviceId, passes: r.passes, seconds: r.seconds,
      bpm_low: r.bpmLow, bpm_high: r.bpmHigh, bpm_last: r.bpmLast, last_at: toIso(r.lastAt), updated_at: toIso(r.updatedAt),
    }));
    const reply = await (await client()).from("practice_days").upsert(rows, { onConflict: "user_id,chart_id,day,device_id" });
    if (reply.error) throw new SyncError(kindOf(reply.status), `push practice_days: ${reply.error.message}`, reply.status);
  }

  /** Loads the client, which reads the tokens out of the URL and stores the session, and waits for it. Never throws. */
  async function completeLinkSignIn(url: string): Promise<void> {
    if (!hasLinkSignIn(url)) return;
    try {
      await (await client()).auth.getSession();
    } catch {
      /* the link was used, expired or the network failed: the account screen shows signed out */
    }
  }

  return {
    auth: { getUser, refresh, requestCode, verifyCode, signOut, onChange, deleteAccount },
    data: { currentUser: getUser, pullAll, pushPreferences, pushLastChart, pushChartSettings, pushFavourites, pushPracticeDays },
    completeLinkSignIn,
  };
}

const shared = new Map<string, SupabaseServices>();

/** The auth and data backends for this environment, one pair per project URL, so the sign-in link handler and the account controller share the client. */
export function supabaseServices(env: SupabaseEnv, storage: StorageLike | null = safeStorage()): SupabaseServices {
  const key = `${env.url}\n${env.anonKey}`;
  let services = shared.get(key);
  if (!services) {
    services = createServices(env, storage);
    shared.set(key, services);
  }
  return services;
}

/**
 * Finishes a sign-in that arrived by link. main.tsx calls it before the hash
 * router reads the URL, then replaces the hash itself. When the URL carries
 * tokens and the account layer is configured, it loads the client, which
 * exchanges them for a session, and waits for that to finish. A URL without
 * tokens, or no configuration, costs nothing: no client, no network. Never
 * throws; an expired or used link leaves the device signed out.
 */
export async function completeLinkSignIn(url: string): Promise<void> {
  const env = supabaseEnv();
  if (!env || !hasLinkSignIn(url)) return;
  await supabaseServices(env).completeLinkSignIn(url);
}

// Row to record. Each returns null for a row that fails validation, so it is dropped.

export function preferencesFromRow(row: PreferencesRow): PreferencesRecord | null {
  return validateRemotePreferences({ guideLevel: row.guide_level, updatedAt: fromIso(row.updated_at) });
}

export function lastChartFromRow(row: LastChartRow): LastChartRecord | null {
  return validateLastChartRecord({ chartId: row.chart_id, updatedAt: fromIso(row.updated_at) });
}

export function chartFromRow(row: ChartSettingsRow): ChartSettingsRecord | null {
  return validateChartSettingsRecord({
    chartId: row.chart_id, loop: row.loop ?? null, bpm: row.bpm, countMode: row.count_mode, countIn: row.count_in,
    counts: row.counts, barNumbers: row.bar_numbers, updatedAt: fromIso(row.updated_at),
  });
}

export function favouriteFromRow(row: FavouriteRow): FavouriteRecord | null {
  return validateFavouriteRecord({ chartId: row.chart_id, favourite: row.favourite, updatedAt: fromIso(row.updated_at) });
}

export function practiceDayFromRow(row: PracticeDayRow): PracticeDayRecord | null {
  return validatePracticeDayRecord({
    chartId: row.chart_id, day: row.day, deviceId: row.device_id, passes: row.passes, seconds: row.seconds,
    bpmLow: row.bpm_low, bpmHigh: row.bpm_high, bpmLast: row.bpm_last, lastAt: fromIso(row.last_at), updatedAt: fromIso(row.updated_at),
  });
}
