import type { SupabaseClient } from "@supabase/supabase-js";
import type { Chart } from "@barline/chart-schema";
import { barlineApiUrl, supabaseEnv, type SupabaseEnv } from "../env";
import { validatePhotoReading, type PhotoReading } from "../photo/reading";
import { safeStorage, validateRemotePreferences, type StorageLike } from "../settings";
import { hasLinkSignIn, readPendingSignIn, type AuthBackend, type AuthUser, type LinkSignInResult } from "./auth";
import { PULL_LIMIT, SyncError, httpErrorKind, type ChartSettingsRecord, type FavouriteRecord, type LastChartRecord, type PhotoMediaType, type PracticeDayRecord, type PreferencesRecord, type PrivateChartList, type PrivateChartRecord, type PullOptions, type SyncBackend, type SyncErrorKind, type SyncSnapshot } from "./backend";
import { validateChartSettingsRecord, validateFavouriteRecord, validateLastChartRecord, validatePracticeDayRecord, validatePrivateChartRecord } from "./records";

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

/** Whether a session is stored on this device. Reads one key and never loads the client, so the router can ask on first paint. */
export function hasStoredSession(storage: StorageLike | null | undefined): boolean {
  try {
    return !!storage && storage.getItem(AUTH_STORAGE_KEY) !== null;
  } catch {
    return false;
  }
}

// Row shapes as PostgREST returns them: snake_case, times as ISO strings.
interface PreferencesRow { user_id: string; guide_level: number; updated_at: string }
interface LastChartRow { user_id: string; chart_id: string | null; updated_at: string }
interface ChartSettingsRow {
  user_id: string; chart_id: string; bpm: number; loop: unknown; count_mode: string;
  count_in: boolean; counts: boolean; bar_numbers: boolean; updated_at: string;
}
interface FavouriteRow { user_id: string; chart_id: string; favourite: boolean; updated_at: string }
/**
 * `day` is a Postgres date, which PostgREST returns as YYYY-MM-DD; `synced_at`
 * is read for the cursor and never written. The tempos are null on a row no
 * pass has touched and `logged` marks a day practiced by hand (0005); a row
 * written before that migration comes back with `logged` false.
 */
interface PracticeDayRow {
  user_id: string; chart_id: string; day: string; device_id: string; passes: number; seconds: number;
  bpm_low: number | null; bpm_high: number | null; bpm_last: number | null; logged: boolean; last_at: string; updated_at: string; synced_at?: string;
}
/** One row of `charts` (0004); read here, written only by the API. */
interface ChartRow {
  id: string; user_id: string; title: string; chart: unknown; rights_source: string;
  updated_at: string; deleted_at: string | null; synced_at?: string;
}

/** The body of PUT /charts/{id} as the API's ChartWrite model reads it. */
interface ChartWriteBody { title: string; rightsSource: string; rightsStatus: "private"; updatedAt: number; chart: unknown }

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

/** How far behind the cursor a chart list looks, for the same reason as the practice pull. */
export const CHART_PULL_OVERLAP_MS = PRACTICE_PULL_OVERLAP_MS;

/** The parts of a PostgREST response the error mapping needs. */
interface Reply<T> { data: T | null; error: { message: string; code?: string } | null; status?: number }

const toIso = (ms: number) => new Date(ms).toISOString();
const fromIso = (s: unknown): number | null => {
  if (typeof s !== "string") return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
};
/**
 * Network failures arrive with no HTTP status; RLS and auth failures arrive as
 * 401 or 403; the row cap trigger raises P0001, which PostgREST returns as 400.
 * That last one is why this delegates rather than keeping its own list.
 */
const kindOf = httpErrorKind;

function unwrap<T>(reply: Reply<T>, what: string): T {
  if (reply.error) throw new SyncError(kindOf(reply.status), `${what}: ${reply.error.message}`, reply.status);
  if (reply.data === null) throw new SyncError("unknown", `${what}: empty reply`);
  return reply.data;
}

/** Auth calls fail with the library's error object: a status when the server answered, none when the network did not. */
interface AuthFailure { message: string; status?: number; code?: string }

function authError(error: AuthFailure, what: string, unauthorizedStatuses: readonly number[] = [401]): SyncError {
  const status = error.status || undefined;
  // Supabase rate-limits code emails per address, roughly a minute apart, and answers 429.
  // Without the busy kind that arrived as "unknown" and the screen told the drummer to check
  // their email address, which was the one thing that was not wrong.
  const kind: SyncErrorKind = !status
    ? "offline"
    : unauthorizedStatuses.includes(status)
      ? "unauthorized"
      : status === 403
        ? "forbidden"
        : httpErrorKind(status) === "busy"
          ? "busy"
          : "unknown";
  return new SyncError(kind, `${what}: ${error.message}`, status);
}

const userOf = (u: { id: string; email?: string } | null | undefined): AuthUser | null => (u ? { id: u.id, email: u.email ?? null } : null);

/** Where the sign-in link should land: this app, without whatever route or tokens the page currently has. */
/** The link comes back to the root, whichever screen asked: the one address the auth project is told to allow. */
function redirectTarget(): string | undefined {
  if (typeof location === "undefined") return undefined;
  return `${location.origin}/`;
}

export interface SupabaseServices {
  auth: AuthBackend;
  data: SyncBackend;
  /** Finishes a sign-in that arrived by link; see the module-level `completeLinkSignIn`. */
  completeLinkSignIn(url: string): Promise<LinkSignInResult>;
}

/** The statuses on which a refused refresh means the session is over, rather than the server having a bad moment. */
const REFRESH_DEAD_STATUSES: readonly number[] = [400, 401, 403];

/**
 * The API's answer to a chart write, in the queue's terms. The same rule as
 * every other call: a chart the API refused, an id another account holds, the
 * cap and an oversized body are all dropped and reported, while a rate limit
 * waits instead of losing the write.
 */
const apiErrorKind = httpErrorKind;

/** The one line of an API error body worth showing: FastAPI's `detail`, a string or an object with a message. */
async function apiErrorMessage(response: Response): Promise<string> {
  try {
    const body: unknown = await response.json();
    const detail = (body as { detail?: unknown })?.detail;
    if (typeof detail === "string") return detail;
    if (detail && typeof detail === "object" && typeof (detail as { message?: unknown }).message === "string") return (detail as { message: string }).message;
  } catch {
    /* not JSON */
  }
  return `status ${response.status}`;
}

/**
 * The auth and data halves over one lazily created client. The client is
 * created by the first call that needs it; `getUser` and `currentUser` first
 * look for a stored session and answer null without the library when there
 * is none, so a signed-out device never downloads it.
 *
 * `apiUrl` is the Bar Line API for private chart writes; null means chart
 * sync is off and the two write methods throw without a call.
 */
function createServices(env: SupabaseEnv, storage: StorageLike | null, apiUrl: string | null, fetchImpl: typeof fetch = (...args) => fetch(...args)): SupabaseServices {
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
        auth: { storageKey: AUTH_STORAGE_KEY, persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
      });
      c.auth.onAuthStateChange((_event, session) => {
        if (!muted) emit(userOf(session?.user));
      });
      return c;
    }));

  async function getUser(): Promise<AuthUser | null> {
    if (!clientPromise && !hasStoredSession(storage)) return null;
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
   * the same rejected token forever. A refresh the server refused (400, 401
   * or 403) means the session is over: the local copy goes, quietly, and null
   * is returned for the controller to end the sign-in with a message. No
   * answer at all is the network, reported as offline; any other status (a
   * rate limit, an outage) is thrown as "unknown", so the controller waits
   * and tries again instead of signing the drummer out over a bad minute.
   */
  async function refresh(): Promise<AuthUser | null> {
    if (!clientPromise && !hasStoredSession(storage)) return null;
    const c = await client();
    const { data, error } = await c.auth.refreshSession();
    if (error && !REFRESH_DEAD_STATUSES.includes(error.status ?? 0)) throw authError(error, "refresh session", []);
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

  /** The session's access token for the API, or null. A stored session that cannot be read is null too, never an error. */
  async function accessToken(): Promise<string | null> {
    if (!clientPromise && !hasStoredSession(storage)) return null;
    try {
      const { data } = await (await client()).auth.getSession();
      return data.session?.access_token ?? null;
    } catch {
      return null;
    }
  }

  /** Ends the session on this device only; other devices stay signed in. */
  async function signOut(): Promise<void> {
    if (!clientPromise && !hasStoredSession(storage)) return;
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

  /**
   * The named user's rows, refused like a push when the session belongs to
   * someone else. Practice days from the cursor on: rows whose server write
   * time is later than the last one this device saw, less the overlap (see
   * `PRACTICE_PULL_OVERLAP_MS`). Each list asks for `PULL_LIMIT` rows by an
   * explicit range, which is also the API's page size; a table that fills it
   * may hold more, and the snapshot says so rather than passing a part off as
   * the whole.
   */
  async function pullAll(expectedUserId: string, options: PullOptions = {}): Promise<SyncSnapshot> {
    await userId(expectedUserId);
    const c = await client();
    const since = options.practiceSince ?? null;
    const daysQuery = c.from("practice_days").select("*");
    const [prefs, last, charts, favs, days] = await Promise.all([
      c.from("preferences").select("*").maybeSingle(),
      c.from("last_chart").select("*").maybeSingle(),
      c.from("chart_settings").select("*").range(0, PULL_LIMIT - 1),
      c.from("favourites").select("*").range(0, PULL_LIMIT - 1),
      (since === null ? daysQuery : daysQuery.gt("synced_at", toIso(Math.max(0, since - PRACTICE_PULL_OVERLAP_MS)))).range(0, PULL_LIMIT - 1),
    ]);
    if (prefs.error) throw new SyncError(kindOf(prefs.status), `pull preferences: ${prefs.error.message}`, prefs.status);
    if (last.error) throw new SyncError(kindOf(last.status), `pull last_chart: ${last.error.message}`, last.status);
    const chartRows = unwrap(charts, "pull chart_settings") as ChartSettingsRow[];
    const favRows = unwrap(favs, "pull favourites") as FavouriteRow[];
    const dayRows = unwrap(days, "pull practice_days") as PracticeDayRow[];
    const syncedAts = dayRows.flatMap((r) => fromIso(r.synced_at) ?? []);
    const out: SyncSnapshot = {
      preferences: prefs.data ? preferencesFromRow(prefs.data as PreferencesRow) : null,
      lastChart: last.data ? lastChartFromRow(last.data as LastChartRow) : null,
      chartSettings: chartRows.flatMap((r) => chartFromRow(r) ?? []),
      favourites: favRows.flatMap((r) => favouriteFromRow(r) ?? []),
      practiceDays: dayRows.flatMap((r) => practiceDayFromRow(r) ?? []),
      practiceCursor: syncedAts.length ? Math.max(...syncedAts) : null,
    };
    if (chartRows.length >= PULL_LIMIT || favRows.length >= PULL_LIMIT || dayRows.length >= PULL_LIMIT) out.truncated = true;
    return out;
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
      bpm_low: r.bpmLow, bpm_high: r.bpmHigh, bpm_last: r.bpmLast, logged: r.logged, last_at: toIso(r.lastAt), updated_at: toIso(r.updatedAt),
    }));
    const reply = await (await client()).from("practice_days").upsert(rows, { onConflict: "user_id,chart_id,day,device_id" });
    if (reply.error) throw new SyncError(kindOf(reply.status), `push practice_days: ${reply.error.message}`, reply.status);
  }

  const chartSyncEnabled = (): boolean => apiUrl !== null;

  /** The named user's charts, deleted ones included, from the cursor on (less the overlap), under row-level security. */
  async function listCharts(expectedUserId: string, since: number | null = null): Promise<PrivateChartList> {
    await userId(expectedUserId);
    const c = await client();
    const query = c.from("charts").select("*");
    const reply = await (since === null ? query : query.gt("synced_at", toIso(Math.max(0, since - CHART_PULL_OVERLAP_MS)))).range(0, PULL_LIMIT - 1);
    const rows = unwrap(reply, "pull charts") as ChartRow[];
    const syncedAts = rows.flatMap((r) => fromIso(r.synced_at) ?? []);
    const out: PrivateChartList = {
      charts: rows.flatMap((r) => privateChartFromRow(r) ?? []),
      cursor: syncedAts.length ? Math.max(...syncedAts) : null,
    };
    if (rows.length >= PULL_LIMIT) out.truncated = true;
    return out;
  }

  /** One call to the API with the session token as bearer. No answer is offline; the status decides the rest. */
  async function callApi(method: "PUT" | "DELETE", path: string, token: string, body?: ChartWriteBody): Promise<void> {
    if (apiUrl === null) throw new SyncError("unknown", "chart sync is off: the build has no API URL");
    let response: Response;
    try {
      response = await fetchImpl(`${apiUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new SyncError("offline", `${method} ${path}: ${e instanceof Error ? e.message : "network unreachable"}`);
    }
    if (!response.ok) throw new SyncError(apiErrorKind(response.status), `${method} ${path}: ${await apiErrorMessage(response)}`, response.status);
  }

  async function pushChart(record: PrivateChartRecord, token: string): Promise<void> {
    await callApi("PUT", `/charts/${encodeURIComponent(record.id)}`, token, {
      title: record.title, rightsSource: record.rightsSource, rightsStatus: "private", updatedAt: record.updatedAt, chart: record.chart,
    });
  }

  async function deleteChart(id: string, token: string): Promise<void> {
    await callApi("DELETE", `/charts/${encodeURIComponent(id)}`, token);
  }

  /** One call to the API that answers a body: the reply parsed as JSON, or a SyncError by the same rule as the writes. */
  async function askApi(method: "GET" | "POST", path: string, token: string, body?: unknown): Promise<{ status: number; body: unknown }> {
    if (apiUrl === null) throw new SyncError("unknown", "chart sync is off: the build has no API URL");
    let response: Response;
    try {
      response = await fetchImpl(`${apiUrl}${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
    } catch (e) {
      throw new SyncError("offline", `${method} ${path}: ${e instanceof Error ? e.message : "network unreachable"}`);
    }
    if (!response.ok) throw new SyncError(apiErrorKind(response.status), await apiErrorMessage(response), response.status);
    try {
      return { status: response.status, body: await response.json() };
    } catch {
      throw new SyncError("unknown", `${method} ${path}: the reply was not JSON`);
    }
  }

  /** The probe: 200 for an account on the API's list, the unknown-route 404 for anyone else, which is a plain no rather than an error. */
  async function photoAccess(token: string): Promise<boolean> {
    try {
      await askApi("GET", "/photo/access", token);
      return true;
    } catch (e) {
      if (e instanceof SyncError && e.status === 404) return false;
      throw e;
    }
  }

  /** One photo to the API; the reply is validated on arrival like a row from the database, and a reply that is not a reading is an error, never a draft. */
  async function readPhoto(image: string, mediaType: PhotoMediaType, token: string): Promise<PhotoReading> {
    const { body } = await askApi("POST", "/photo/chart", token, { image, mediaType });
    const reading = validatePhotoReading(body);
    if (!reading) throw new SyncError("unknown", "POST /photo/chart: the reply was not a reading");
    return reading;
  }

  /** The API's validator on a chart this side built: `valid` from `POST /charts/validate`. */
  async function checkChart(chart: Chart, token: string): Promise<boolean> {
    const { body } = await askApi("POST", "/charts/validate", token, chart);
    return !!body && typeof body === "object" && (body as { valid?: unknown }).valid === true;
  }

  /**
   * The paid flag for the token's account: `paid` from `GET /account/entitlement`.
   * A reply that is not the flag throws, where `checkChart` reads anything but
   * true as false. The difference is deliberate: a chart that cannot be
   * confirmed is not shown, so falling to false is the careful way round,
   * while a paid account read as free is the careless one.
   */
  async function entitlement(token: string): Promise<boolean> {
    const { body } = await askApi("GET", "/account/entitlement", token);
    const paid = !!body && typeof body === "object" ? (body as { paid?: unknown }).paid : undefined;
    if (typeof paid !== "boolean") throw new SyncError("unknown", "GET /account/entitlement: the reply was not the flag");
    return paid;
  }

  /**
   * Loads the client, which reads the tokens out of the URL and stores the
   * session, and waits for it. Only when this device asked for a code less
   * than `CODE_TTL_MS` ago: a link that lands here otherwise was made for
   * someone else (a crafted link, or one meant for another device), and
   * signing this device into that account would hand its data to whoever
   * sent it. In that case the client is not created, no session exists, and
   * the caller shows one line. Never throws.
   */
  /**
   * PKCE, so the link comes back with a `code` in the query rather than tokens
   * in the fragment, and the exchange needs the verifier this device stored
   * when it asked for the code. Creating the client is what performs the
   * exchange, because `detectSessionInUrl` reads the URL on the way up; the
   * `getSession` call is how we wait for it.
   *
   * A link opened on a device that never asked for it has no verifier and
   * cannot complete, which is the same answer `readPendingSignIn` already
   * gave. The device binding is now enforced by the flow as well as by us.
   */
  async function completeLinkSignIn(url: string): Promise<LinkSignInResult> {
    if (!hasLinkSignIn(url)) return "completed";
    if (!readPendingSignIn(storage)) return "not_requested";
    try {
      await (await client()).auth.getSession();
    } catch {
      /* the link was used, expired or the network failed: the account screen shows signed out */
    }
    return "completed";
  }

  return {
    auth: { getUser, refresh, requestCode, verifyCode, signOut, onChange, deleteAccount, accessToken },
    data: { currentUser: getUser, pullAll, pushPreferences, pushLastChart, pushChartSettings, pushFavourites, pushPracticeDays, chartSyncEnabled, listCharts, pushChart, deleteChart, photoAccess, readPhoto, checkChart, entitlement },
    completeLinkSignIn,
  };
}

const shared = new Map<string, SupabaseServices>();

/** What `supabaseServices` may be given beside the storage: the API URL (null turns chart sync off) and, for tests, a fetch. */
export interface ServiceOptions { apiUrl?: string | null; fetch?: typeof fetch }

/** The auth and data backends for this environment, one pair per project URL and API URL, so the sign-in link handler and the account controller share the client. */
export function supabaseServices(env: SupabaseEnv, storage: StorageLike | null = safeStorage(), options: ServiceOptions = {}): SupabaseServices {
  const apiUrl = (options.apiUrl === undefined ? barlineApiUrl() : options.apiUrl)?.replace(/\/+$/, "") || null;
  const key = `${env.url}\n${env.anonKey}\n${apiUrl ?? ""}`;
  let services = shared.get(key);
  if (!services) {
    services = createServices(env, storage, apiUrl, options.fetch);
    shared.set(key, services);
  }
  return services;
}

/**
 * Finishes a sign-in that arrived by link. main.tsx calls it before the hash
 * router reads the URL, then replaces the hash itself. When the URL carries
 * tokens, the account layer is configured and this device asked for a code
 * (see the service's `completeLinkSignIn`), it loads the client, which
 * exchanges them for a session, and waits for that to finish. A URL without
 * tokens, or no configuration, costs nothing: no client, no network. Never
 * throws; an expired or used link leaves the device signed out, and a link
 * this device never asked for is answered "not_requested" without a client.
 */
export async function completeLinkSignIn(url: string): Promise<LinkSignInResult> {
  const env = supabaseEnv();
  if (!env || !hasLinkSignIn(url)) return "completed";
  return supabaseServices(env).completeLinkSignIn(url);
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

/** A `charts` row to a record: the document goes through the chart types and the nine rules; a row that fails is dropped. */
export function privateChartFromRow(row: ChartRow): PrivateChartRecord | null {
  return validatePrivateChartRecord({
    id: row.id, title: row.title, chart: row.chart, rightsSource: row.rights_source,
    updatedAt: fromIso(row.updated_at), deletedAt: row.deleted_at === null ? null : fromIso(row.deleted_at),
  });
}

export function practiceDayFromRow(row: PracticeDayRow): PracticeDayRecord | null {
  return validatePracticeDayRecord({
    chartId: row.chart_id, day: row.day, deviceId: row.device_id, passes: row.passes, seconds: row.seconds,
    bpmLow: row.bpm_low, bpmHigh: row.bpm_high, bpmLast: row.bpm_last, logged: row.logged, lastAt: fromIso(row.last_at), updatedAt: fromIso(row.updated_at),
  });
}
