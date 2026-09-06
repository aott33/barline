import type { SupabaseClient } from "@supabase/supabase-js";
import type { SupabaseEnv } from "../env";
import type { LoopRange } from "../playback";
import { validateRemoteChartSettings, validateRemotePreferences } from "../settings";
import { SyncError, type ChartSettingsRecord, type FavouriteRecord, type PracticeSessionRecord, type PreferencesRecord, type SyncBackend, type SyncErrorKind, type SyncSnapshot, type SyncUser } from "./backend";

/**
 * The one file that touches the Supabase client. Everything else depends on
 * `SyncBackend`. The client library is imported lazily, inside a function, so
 * first paint never loads it and a signed-out session never downloads it.
 *
 * Rows arriving from the database are validated with the same functions that
 * validate localStorage; rows that fail are dropped, never applied.
 */

// Row shapes as PostgREST returns them: snake_case, times as ISO strings.
interface PreferencesRow { user_id: string; guide_level: number; last_chart_id: string | null; updated_at: string }
interface ChartSettingsRow {
  user_id: string; chart_id: string; bpm: number; loop: unknown; count_mode: string;
  count_in: boolean; counts: boolean; bar_numbers: boolean; updated_at: string;
}
interface FavouriteRow { user_id: string; chart_id: string; favourite: boolean; updated_at: string }
interface PracticeSessionRow {
  id: string; user_id: string; chart_id: string; started_at: string; ended_at: string;
  passes: number; bpm_start: number; bpm_end: number; loop: unknown; device_id: string | null;
}

/** The parts of a PostgREST response the error mapping needs. */
interface Reply<T> { data: T | null; error: { message: string; code?: string } | null; status?: number }

const toIso = (ms: number) => new Date(ms).toISOString();
const fromIso = (s: unknown): number | null => {
  if (typeof s !== "string") return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
};
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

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

export function createSupabaseBackend(env: SupabaseEnv): SyncBackend {
  let clientPromise: Promise<SupabaseClient> | null = null;
  /** The client, created on first use. The dynamic import keeps the library out of the main chunk. */
  const client = (): Promise<SupabaseClient> =>
    (clientPromise ??= import("@supabase/supabase-js").then((m) => m.createClient(env.url, env.anonKey)));

  const userId = async (): Promise<string> => {
    const user = await currentUser();
    if (!user) throw new SyncError("signed_out", "no user is signed in");
    return user.id;
  };

  async function currentUser(): Promise<SyncUser | null> {
    try {
      const { data } = await (await client()).auth.getSession();
      const u = data.session?.user;
      return u ? { id: u.id, email: u.email ?? null } : null;
    } catch {
      return null;
    }
  }

  async function pullAll(): Promise<SyncSnapshot> {
    const c = await client();
    const [prefs, charts, favs, sessions] = await Promise.all([
      c.from("preferences").select("*").maybeSingle(),
      c.from("chart_settings").select("*"),
      c.from("favourites").select("*"),
      c.from("practice_sessions").select("*"),
    ]);
    if (prefs.error) throw new SyncError(kindOf(prefs.status), `pull preferences: ${prefs.error.message}`, prefs.status);
    return {
      preferences: prefs.data ? preferencesFromRow(prefs.data as PreferencesRow) : null,
      chartSettings: (unwrap(charts, "pull chart_settings") as ChartSettingsRow[]).flatMap((r) => chartFromRow(r) ?? []),
      favourites: (unwrap(favs, "pull favourites") as FavouriteRow[]).flatMap((r) => favouriteFromRow(r) ?? []),
      practiceSessions: (unwrap(sessions, "pull practice_sessions") as PracticeSessionRow[]).flatMap((r) => sessionFromRow(r) ?? []),
    };
  }

  async function pushPreferences(record: PreferencesRecord): Promise<void> {
    const uid = await userId();
    const row: PreferencesRow = { user_id: uid, guide_level: record.guideLevel, last_chart_id: record.lastChartId, updated_at: toIso(record.updatedAt) };
    const reply = await (await client()).from("preferences").upsert(row, { onConflict: "user_id" });
    if (reply.error) throw new SyncError(kindOf(reply.status), `push preferences: ${reply.error.message}`, reply.status);
  }

  async function pushChartSettings(records: readonly ChartSettingsRecord[]): Promise<void> {
    if (records.length === 0) return;
    const uid = await userId();
    const rows: ChartSettingsRow[] = records.map((r) => ({
      user_id: uid, chart_id: r.chartId, bpm: r.bpm, loop: r.loop, count_mode: r.countMode,
      count_in: r.countIn, counts: r.counts, bar_numbers: r.barNumbers, updated_at: toIso(r.updatedAt),
    }));
    const reply = await (await client()).from("chart_settings").upsert(rows, { onConflict: "user_id,chart_id" });
    if (reply.error) throw new SyncError(kindOf(reply.status), `push chart_settings: ${reply.error.message}`, reply.status);
  }

  async function pushFavourites(records: readonly FavouriteRecord[]): Promise<void> {
    if (records.length === 0) return;
    const uid = await userId();
    const rows: FavouriteRow[] = records.map((r) => ({ user_id: uid, chart_id: r.chartId, favourite: r.favourite, updated_at: toIso(r.updatedAt) }));
    const reply = await (await client()).from("favourites").upsert(rows, { onConflict: "user_id,chart_id" });
    if (reply.error) throw new SyncError(kindOf(reply.status), `push favourites: ${reply.error.message}`, reply.status);
  }

  /** Insert, ignoring ids already stored: a retried batch is harmless. */
  async function appendPracticeSessions(records: readonly PracticeSessionRecord[]): Promise<void> {
    if (records.length === 0) return;
    const uid = await userId();
    const rows: PracticeSessionRow[] = records.map((r) => ({
      id: r.id, user_id: uid, chart_id: r.chartId, started_at: toIso(r.startedAt), ended_at: toIso(r.endedAt),
      passes: r.passes, bpm_start: r.bpmStart, bpm_end: r.bpmEnd, loop: r.loop, device_id: r.deviceId,
    }));
    const reply = await (await client()).from("practice_sessions").upsert(rows, { onConflict: "id", ignoreDuplicates: true });
    if (reply.error) throw new SyncError(kindOf(reply.status), `append practice_sessions: ${reply.error.message}`, reply.status);
  }

  return { currentUser, pullAll, pushPreferences, pushChartSettings, pushFavourites, appendPracticeSessions };
}

// Row to record. Each returns null for a row that fails validation, so it is dropped.

export function preferencesFromRow(row: PreferencesRow): PreferencesRecord | null {
  return validateRemotePreferences({ guideLevel: row.guide_level, lastChartId: row.last_chart_id, updatedAt: fromIso(row.updated_at) });
}

export function chartFromRow(row: ChartSettingsRow): ChartSettingsRecord | null {
  const record = validateRemoteChartSettings({
    loop: row.loop ?? null, bpm: row.bpm, countMode: row.count_mode, countIn: row.count_in,
    counts: row.counts, barNumbers: row.bar_numbers, updatedAt: fromIso(row.updated_at),
  });
  return record && typeof row.chart_id === "string" && row.chart_id ? { ...record, chartId: row.chart_id } : null;
}

export function favouriteFromRow(row: FavouriteRow): FavouriteRecord | null {
  const updatedAt = fromIso(row.updated_at);
  if (typeof row.chart_id !== "string" || !row.chart_id || typeof row.favourite !== "boolean" || updatedAt === null) return null;
  return { chartId: row.chart_id, favourite: row.favourite, updatedAt };
}

export function sessionFromRow(row: PracticeSessionRow): PracticeSessionRecord | null {
  const startedAt = fromIso(row.started_at), endedAt = fromIso(row.ended_at);
  if (typeof row.id !== "string" || !row.id || typeof row.chart_id !== "string" || !row.chart_id) return null;
  if (startedAt === null || endedAt === null || endedAt < startedAt) return null;
  if (!isNum(row.passes) || row.passes < 0 || !isNum(row.bpm_start) || !isNum(row.bpm_end)) return null;
  const loop = row.loop && typeof row.loop === "object" && !Array.isArray(row.loop) ? (row.loop as LoopRange) : null;
  return {
    id: row.id, chartId: row.chart_id, startedAt, endedAt, passes: row.passes, bpmStart: row.bpm_start, bpmEnd: row.bpm_end,
    loop, deviceId: typeof row.device_id === "string" ? row.device_id : null,
  };
}
