import { beforeEach, describe, expect, it, vi } from "vitest";
import type { StorageLike } from "../settings";
import { SyncError } from "./backend";

/**
 * The adapter against a mocked client library. Two things matter: that a
 * device without a stored session never loads the library, and that rows
 * from the database go through the same validators as localStorage.
 */

const lib = vi.hoisted(() => {
  const state = {
    session: null as null | { user: { id: string; email?: string } },
    refreshError: null as null | { message: string; status?: number },
    upserts: [] as { table: string; rows: unknown; options: unknown }[],
    /** Rows each table answers a select with. */
    rows: {} as Record<string, unknown[]>,
    /** Every filter a select chain added: [table, column, value]. */
    filters: [] as [string, string, unknown][],
    /** Every range a select chain asked for: [table, from, to]. */
    ranges: [] as [string, number, number][],
  };
  const auth = {
    onAuthStateChange: vi.fn(),
    getSession: vi.fn(async () => ({ data: { session: state.session }, error: null })),
    refreshSession: vi.fn(async () => (state.refreshError ? { data: { session: null, user: null }, error: state.refreshError } : { data: { session: state.session, user: state.session?.user ?? null }, error: null })),
    signOut: vi.fn(async () => { state.session = null; return { error: null }; }),
  };
  /** A select chain: awaitable for the rows, `.maybeSingle()` for the first, `.gt()` records a filter and returns the chain. */
  const select = (table: string) => {
    const reply = () => ({ data: state.rows[table] ?? [], error: null, status: 200 });
    const chain = {
      gt(column: string, value: unknown) { state.filters.push([table, column, value]); return chain; },
      range(from: number, to: number) { state.ranges.push([table, from, to]); return chain; },
      maybeSingle: async () => ({ data: (state.rows[table] ?? [])[0] ?? null, error: null, status: 200 }),
      then(resolve: (v: unknown) => unknown, reject?: (e: unknown) => unknown) { return Promise.resolve(reply()).then(resolve, reject); },
    };
    return chain;
  };
  const from = vi.fn((table: string) => ({
    upsert: vi.fn(async (rows: unknown, options: unknown) => { state.upserts.push({ table, rows, options }); return { data: null, error: null, status: 201 }; }),
    select: vi.fn(() => select(table)),
  }));
  const createClient = vi.fn((_url: string, _key: string, _options: unknown) => ({ auth, from }));
  return { state, auth, from, createClient };
});
vi.mock("@supabase/supabase-js", () => ({ createClient: lib.createClient }));

import { CODE_TTL_MS, SIGNIN_KEY } from "./auth";
import { AUTH_STORAGE_KEY, CHART_PULL_OVERLAP_MS, PRACTICE_PULL_OVERLAP_MS, chartFromRow, favouriteFromRow, lastChartFromRow, practiceDayFromRow, preferencesFromRow, privateChartFromRow, supabaseServices, type ServiceOptions } from "./supabaseBackend";
import { readFileSync } from "node:fs";
import type { Chart } from "@barline/chart-schema";
import type { PrivateChartRecord } from "./backend";

function fakeStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => (k in data ? data[k]! : null), setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}

let n = 0;
/** A fresh pair of services per test: the module shares one pair per project URL. Chart sync is off unless a test passes an API URL. */
const services = (storage: StorageLike | null, options: ServiceOptions = { apiUrl: null }) => supabaseServices({ url: `https://test-${++n}.example`, anonKey: "public" }, storage, options);

const fixture = (name: string): Chart => JSON.parse(readFileSync(new URL(`../../../../packages/chart-schema/fixtures/${name}`, import.meta.url), "utf8"));
function privateChart(id: string, title = "Lesson beat"): PrivateChartRecord {
  const chart = { ...fixture("teacher-beats.chart.json"), id, title };
  delete chart.rights;
  return { id, title, chart, rightsSource: "original", updatedAt: 1_700_000_000_000, deletedAt: null };
}

const chart = { chartId: "c1", bpm: 90, loop: null, countMode: "off" as const, countIn: true, counts: false, barNumbers: true, updatedAt: 1_700_000_000_000 };

const dayRecord = { chartId: "c1", day: "2026-09-01", deviceId: "dev-1", passes: 4, seconds: 120, bpmLow: 80, bpmHigh: 88, bpmLast: 84, logged: false, lastAt: 1_700_000_000_000, updatedAt: 1_700_000_000_000 };
const dayRow = { user_id: "u1", chart_id: "c1", day: "2026-09-01", device_id: "dev-1", passes: 4, seconds: 120, bpm_low: 80, bpm_high: 88, bpm_last: 84, logged: false, last_at: "2023-11-14T22:13:20.000Z", updated_at: "2023-11-14T22:13:20.000Z", synced_at: "2023-11-14T22:13:21.000Z" };

beforeEach(() => {
  lib.state.session = null;
  lib.state.refreshError = null;
  lib.state.upserts.length = 0;
  lib.state.rows = {};
  lib.state.filters.length = 0;
  lib.state.ranges.length = 0;
  lib.createClient.mockClear();
  lib.from.mockClear();
});

describe("a device nobody signed in on", () => {
  it("answers signed out from getUser, currentUser and refresh without loading the library", async () => {
    const { auth, data } = services(fakeStorage());
    expect(await auth.getUser()).toBeNull();
    expect(await data.currentUser()).toBeNull();
    expect(await auth.refresh()).toBeNull();
    await auth.signOut();
    expect(lib.createClient).not.toHaveBeenCalled();
    const noStorage = services(null);
    expect(await noStorage.auth.getUser()).toBeNull();
    expect(lib.createClient).not.toHaveBeenCalled();
  });

  it("loads the library once a session is stored under barline.auth.v1, and asks it for the session", async () => {
    lib.state.session = { user: { id: "u1", email: "drummer@example.com" } };
    const { auth } = services(fakeStorage({ [AUTH_STORAGE_KEY]: "{}" }));
    expect(await auth.getUser()).toEqual({ id: "u1", email: "drummer@example.com" });
    expect(lib.createClient).toHaveBeenCalledTimes(1);
    expect(lib.createClient.mock.calls[0]![1]).toBe("public");
    const options = lib.createClient.mock.calls[0]![2] as unknown as { auth: Record<string, unknown> };
    // PKCE, not implicit: the code comes back in the query and is exchanged with a verifier
    // this device stored, rather than tokens arriving in the fragment from anywhere.
    expect(options.auth).toMatchObject({ storageKey: AUTH_STORAGE_KEY, flowType: "pkce", persistSession: true });
    expect(await auth.getUser()).toEqual({ id: "u1", email: "drummer@example.com" });
    expect(lib.createClient).toHaveBeenCalledTimes(1); // one client per pair
  });
});

describe("pushes name their user", () => {
  it("writes rows under the session user when it is the one named, and refuses when the session belongs to someone else", async () => {
    lib.state.session = { user: { id: "u1" } };
    const { data } = services(fakeStorage({ [AUTH_STORAGE_KEY]: "{}" }));
    await data.pushChartSettings([chart], "u1");
    expect(lib.state.upserts).toHaveLength(1);
    expect(lib.state.upserts[0]).toMatchObject({ table: "chart_settings", options: { onConflict: "user_id,chart_id" } });
    expect((lib.state.upserts[0]!.rows as { user_id: string; chart_id: string; updated_at: string }[])[0]).toMatchObject({ user_id: "u1", chart_id: "c1", updated_at: "2023-11-14T22:13:20.000Z" });

    lib.state.session = { user: { id: "u2" } }; // the session changed under the flush
    const err = await data.pushChartSettings([chart], "u1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SyncError);
    expect((err as SyncError).kind).toBe("signed_out");
    expect(await data.pushPreferences({ guideLevel: 50, updatedAt: 1 }, "u1").catch((e: SyncError) => e.kind)).toBe("signed_out");
    expect(await data.pushLastChart({ chartId: "c1", updatedAt: 1 }, "u1").catch((e: SyncError) => e.kind)).toBe("signed_out");
    expect(await data.pushFavourites([{ chartId: "c1", favourite: true, updatedAt: 1 }], "u1").catch((e: SyncError) => e.kind)).toBe("signed_out");
    expect(await data.pushPracticeDays([dayRecord], "u1").catch((e: SyncError) => e.kind)).toBe("signed_out");
    expect(lib.state.upserts).toHaveLength(1); // nothing else reached the database
    expect(lib.from).toHaveBeenCalledTimes(1);
  });

  it("upserts practice days on their chart, day and device, and the last chart on its own table", async () => {
    lib.state.session = { user: { id: "u1" } };
    const { data } = services(fakeStorage({ [AUTH_STORAGE_KEY]: "{}" }));
    await data.pushPracticeDays([dayRecord], "u1");
    await data.pushLastChart({ chartId: "c1", updatedAt: 1_700_000_000_000 }, "u1");
    await data.pushPreferences({ guideLevel: 50, updatedAt: 1_700_000_000_000 }, "u1");
    expect(lib.state.upserts[0]).toMatchObject({ table: "practice_days", options: { onConflict: "user_id,chart_id,day,device_id" } });
    const { synced_at: _server, ...sent } = dayRow;
    expect((lib.state.upserts[0]!.rows as unknown[])[0]).toEqual(sent); // synced_at is the server's, never sent
    expect(lib.state.upserts[1]).toMatchObject({ table: "last_chart", rows: { user_id: "u1", chart_id: "c1", updated_at: "2023-11-14T22:13:20.000Z" }, options: { onConflict: "user_id" } });
    expect(lib.state.upserts[2]).toMatchObject({ table: "preferences", rows: { user_id: "u1", guide_level: 50, updated_at: "2023-11-14T22:13:20.000Z" } });
    expect("last_chart_id" in (lib.state.upserts[2]!.rows as object)).toBe(false);
  });
});

describe("pulls", () => {
  it("read every table, filter practice days by synced_at a minute before the cursor when given one, and hand back the newest synced_at as the next cursor", async () => {
    lib.state.session = { user: { id: "u1" } };
    lib.state.rows = {
      preferences: [{ user_id: "u1", guide_level: 60, updated_at: "2023-11-14T22:13:20.000Z" }],
      last_chart: [{ user_id: "u1", chart_id: "c2", updated_at: "2023-11-14T22:13:20.000Z" }],
      practice_days: [dayRow, { ...dayRow, chart_id: "c2", synced_at: "2023-11-14T22:13:25.000Z" }, { ...dayRow, chart_id: "", synced_at: "2023-11-14T22:13:30.000Z" }],
    };
    const { data } = services(fakeStorage({ [AUTH_STORAGE_KEY]: "{}" }));
    const all = await data.pullAll("u1");
    expect(lib.state.filters).toEqual([]);
    expect(all.preferences).toEqual({ guideLevel: 60, updatedAt: 1_700_000_000_000 });
    expect(all.lastChart).toEqual({ chartId: "c2", updatedAt: 1_700_000_000_000 });
    expect(all.practiceDays).toEqual([dayRecord, { ...dayRecord, chartId: "c2" }]); // the row with no chart id was dropped
    expect(all.practiceCursor).toBe(1_700_000_010_000); // the newest synced_at seen, dropped rows included
    const since = await data.pullAll("u1", { practiceSince: 1_700_000_001_000 });
    // The window: synced_at is the writing transaction's start time and the row shows at commit, so a pull between the two would
    // move the cursor past the row; asking from a minute earlier costs nothing, since re-seeing a row merges to the same thing.
    expect(PRACTICE_PULL_OVERLAP_MS).toBe(60_000);
    expect(lib.state.filters).toEqual([["practice_days", "synced_at", "2023-11-14T22:12:21.000Z"]]);
    expect(since.practiceDays).toHaveLength(2); // the mock does not filter; the database does
    expect(since.practiceCursor).toBe(1_700_000_010_000); // the cursor is the newest row seen, not the window's start
    lib.state.filters.length = 0;
    await data.pullAll("u1", { practiceSince: 5_000 }); // a cursor inside the first minute never asks for a time before the epoch
    expect(lib.state.filters).toEqual([["practice_days", "synced_at", "1970-01-01T00:00:00.000Z"]]);
    lib.state.rows.practice_days = [];
    expect((await data.pullAll("u1", { practiceSince: null })).practiceCursor).toBeNull();
  });

  it("reads Postgres timestamps as PostgREST sends them: six fractional digits and an explicit offset", async () => {
    lib.state.session = { user: { id: "u1" } };
    const pg = "2026-09-06T05:00:21.123456+00:00";
    const ms = Date.UTC(2026, 8, 6, 5, 0, 21, 123);
    lib.state.rows = {
      preferences: [{ user_id: "u1", guide_level: 60, updated_at: pg }],
      practice_days: [{ ...dayRow, last_at: pg, updated_at: pg, synced_at: "2026-09-06T05:00:22.987654+00:00" }],
    };
    const { data } = services(fakeStorage({ [AUTH_STORAGE_KEY]: "{}" }));
    const all = await data.pullAll("u1");
    expect(all.preferences).toEqual({ guideLevel: 60, updatedAt: ms });
    expect(all.practiceDays).toEqual([{ ...dayRecord, lastAt: ms, updatedAt: ms }]);
    expect(all.practiceCursor).toBe(Date.UTC(2026, 8, 6, 5, 0, 22, 987));
    expect(chartFromRow({ user_id: "u1", chart_id: "c1", bpm: 90, loop: null, count_mode: "off", count_in: true, counts: false, bar_numbers: true, updated_at: "2026-09-06T07:00:21.5+02:00" })?.updatedAt).toBe(Date.UTC(2026, 8, 6, 5, 0, 21, 500));
  });
});

describe("refresh", () => {
  it("hands back the user on success, drops a session the server refused without an onChange event, and reports a dead network as offline", async () => {
    lib.state.session = { user: { id: "u1", email: "a@example.com" } };
    const { auth } = services(fakeStorage({ [AUTH_STORAGE_KEY]: "{}" }));
    const seen: (string | null)[] = [];
    auth.onChange((u) => { seen.push(u?.id ?? null); });
    expect(await auth.refresh()).toEqual({ id: "u1", email: "a@example.com" });
    lib.state.refreshError = { message: "Invalid Refresh Token", status: 400 };
    expect(await auth.refresh()).toBeNull();
    expect(lib.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(seen).toEqual([]);
    lib.state.session = { user: { id: "u1" } };
    lib.state.refreshError = { message: "Failed to fetch" };
    const err = await auth.refresh().catch((e: unknown) => e);
    expect((err as SyncError).kind).toBe("offline");
  });
});

describe("rows from the database are validated like localStorage", () => {
  it("keeps a good chart_settings row and drops a bad one field by field", () => {
    const row = { user_id: "u1", chart_id: "c1", bpm: 90, loop: { a: 0, b: 1 }, count_mode: "click", count_in: true, counts: false, bar_numbers: true, updated_at: "2023-11-14T22:13:20.000Z" };
    expect(chartFromRow(row)).toEqual({ chartId: "c1", bpm: 90, loop: { a: 0, b: 1 }, countMode: "click", countIn: true, counts: false, barNumbers: true, updatedAt: 1_700_000_000_000 });
    expect(chartFromRow({ ...row, bpm: 999 })?.bpm).toBe(240); // clamped, as the local store clamps
    expect(chartFromRow({ ...row, loop: null })?.loop).toBeNull();
    expect(chartFromRow({ ...row, loop: "all" })).toBeNull();
    expect(chartFromRow({ ...row, loop: { a: "x", b: 1 } })?.loop).toBeNull(); // a shapeless loop is dropped, the rest kept
    expect(chartFromRow({ ...row, chart_id: "" })).toBeNull();
    expect(chartFromRow({ ...row, chart_id: 7 as never })).toBeNull();
    expect(chartFromRow({ ...row, count_mode: "loud" })).toBeNull();
    expect(chartFromRow({ ...row, count_in: "yes" as never })).toBeNull();
    expect(chartFromRow({ ...row, bpm: "fast" as never })).toBeNull();
    expect(chartFromRow({ ...row, updated_at: "not a date" })).toBeNull();
    expect(chartFromRow({ ...row, updated_at: 5 as never })).toBeNull();
  });

  it("does the same for preferences, the last chart, favourites and practice days", () => {
    expect(preferencesFromRow({ user_id: "u1", guide_level: 250, updated_at: "2023-11-14T22:13:20.000Z" })).toEqual({ guideLevel: 100, updatedAt: 1_700_000_000_000 });
    expect(preferencesFromRow({ user_id: "u1", guide_level: "high" as never, updated_at: "2023-11-14T22:13:20.000Z" })).toBeNull();
    expect(preferencesFromRow({ user_id: "u1", guide_level: 50, updated_at: "" })).toBeNull();

    expect(lastChartFromRow({ user_id: "u1", chart_id: "c1", updated_at: "2023-11-14T22:13:20.000Z" })).toEqual({ chartId: "c1", updatedAt: 1_700_000_000_000 });
    expect(lastChartFromRow({ user_id: "u1", chart_id: null, updated_at: "2023-11-14T22:13:20.000Z" })).toBeNull();
    expect(lastChartFromRow({ user_id: "u1", chart_id: "c1", updated_at: "soon" })).toBeNull();

    expect(favouriteFromRow({ user_id: "u1", chart_id: "c1", favourite: true, updated_at: "2023-11-14T22:13:20.000Z" })).toEqual({ chartId: "c1", favourite: true, updatedAt: 1_700_000_000_000 });
    expect(favouriteFromRow({ user_id: "u1", chart_id: "c1", favourite: "yes" as never, updated_at: "2023-11-14T22:13:20.000Z" })).toBeNull();
    expect(favouriteFromRow({ user_id: "u1", chart_id: "", favourite: true, updated_at: "2023-11-14T22:13:20.000Z" })).toBeNull();

    expect(practiceDayFromRow(dayRow)).toEqual(dayRecord);
    expect(practiceDayFromRow({ ...dayRow, bpm_high: 999 })?.bpmHigh).toBe(240); // clamped like the dial
    expect(practiceDayFromRow({ ...dayRow, bpm_low: 90 })).toBeNull(); // low above high
    expect(practiceDayFromRow({ ...dayRow, passes: -1 })).toBeNull();
    expect(practiceDayFromRow({ ...dayRow, day: "01/09/2026" })).toBeNull();
    expect(practiceDayFromRow({ ...dayRow, chart_id: "" })).toBeNull();
    expect(practiceDayFromRow({ ...dayRow, device_id: "" })).toBeNull();
    expect(practiceDayFromRow({ ...dayRow, device_id: null as never })).toBeNull();
    // A day logged by hand or timed and never played has no tempo; a played day must have one.
    expect(practiceDayFromRow({ ...dayRow, passes: 0, bpm_low: null, bpm_high: null, bpm_last: null, logged: true })).toEqual({ ...dayRecord, passes: 0, bpmLow: null, bpmHigh: null, bpmLast: null, logged: true });
    expect(practiceDayFromRow({ ...dayRow, bpm_low: null, bpm_high: null, bpm_last: null })).toBeNull();
    expect(practiceDayFromRow({ ...dayRow, last_at: "not a date" })).toBeNull();
  });
});

describe("pulls name their user too", () => {
  it("refuses when the session belongs to someone else, and asks nothing of the database", async () => {
    lib.state.session = { user: { id: "u2" } };
    const { data } = services(fakeStorage({ [AUTH_STORAGE_KEY]: "{}" }));
    const err = await data.pullAll("u1").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SyncError);
    expect((err as SyncError).kind).toBe("signed_out");
    expect(lib.from).not.toHaveBeenCalled();
    lib.state.session = null;
    expect(await data.pullAll("u1").catch((e: SyncError) => e.kind)).toBe("signed_out");
  });

  it("asks each list for an explicit range of 1000 rows and marks the snapshot truncated when a table fills it", async () => {
    lib.state.session = { user: { id: "u1" } };
    const { data } = services(fakeStorage({ [AUTH_STORAGE_KEY]: "{}" }));
    const few = await data.pullAll("u1");
    expect(lib.state.ranges).toEqual([["chart_settings", 0, 999], ["favourites", 0, 999], ["practice_days", 0, 999]]);
    expect(few.truncated).toBeUndefined();
    lib.state.rows.favourites = Array.from({ length: 1_000 }, (_, i) => ({ user_id: "u1", chart_id: `c${i}`, favourite: true, updated_at: "2023-11-14T22:13:20.000Z" }));
    const full = await data.pullAll("u1");
    expect(full.truncated).toBe(true);
    expect(full.favourites).toHaveLength(1_000);
    lib.state.rows.favourites = [];
    lib.state.rows.practice_days = Array.from({ length: 1_000 }, (_, i) => ({ ...dayRow, chart_id: `c${i}` }));
    expect((await data.pullAll("u1", { practiceSince: 1_700_000_000_000 })).truncated).toBe(true);
    lib.state.rows.practice_days = Array.from({ length: 999 }, (_, i) => ({ ...dayRow, chart_id: `c${i}` }));
    expect((await data.pullAll("u1")).truncated).toBeUndefined();
  });
});

describe("a refresh the server could not serve", () => {
  it("keeps the session on a 429 or a 500, busy for the rate limit; only 400, 401 and 403 end the session", async () => {
    // What matters here is that the session survives and both kinds wait rather than dropping.
    // 429 is busy rather than unknown because the server named its reason: ask again shortly.
    for (const [status, kind] of [[429, "busy"], [500, "unknown"], [502, "unknown"]] as const) {
      lib.state.session = { user: { id: "u1", email: "a@example.com" } };
      lib.auth.signOut.mockClear();
      const { auth } = services(fakeStorage({ [AUTH_STORAGE_KEY]: "{}" }));
      lib.state.refreshError = { message: "try later", status };
      const err = await auth.refresh().catch((e: unknown) => e);
      expect(err).toBeInstanceOf(SyncError);
      expect((err as SyncError).kind).toBe(kind);
      expect((err as SyncError).status).toBe(status);
      expect(lib.auth.signOut).not.toHaveBeenCalled();
      lib.state.refreshError = null;
      expect(await auth.refresh()).toEqual({ id: "u1", email: "a@example.com" }); // the session was kept
    }
    for (const status of [400, 401, 403]) {
      lib.state.session = { user: { id: "u1" } };
      lib.auth.signOut.mockClear();
      const { auth } = services(fakeStorage({ [AUTH_STORAGE_KEY]: "{}" }));
      lib.state.refreshError = { message: "Invalid Refresh Token", status };
      expect(await auth.refresh()).toBeNull();
      expect(lib.auth.signOut).toHaveBeenCalledWith({ scope: "local" });
    }
  });
});

describe("a sign-in link", () => {
  const LINK = "https://barline.io/#access_token=abc&refresh_token=def&type=magiclink";
  const pending = (codeSentAt: number) => ({ [SIGNIN_KEY]: JSON.stringify({ email: "a@example.com", codeSentAt }) });

  it("is completed only on the device that asked for a code within the last ten minutes; otherwise no client is created and no session exists", async () => {
    // No code was ever requested here.
    const cold = services(fakeStorage());
    expect(await cold.completeLinkSignIn(LINK)).toBe("not_requested");
    expect(lib.createClient).not.toHaveBeenCalled();
    expect(await cold.auth.getUser()).toBeNull();
    // A code was requested, but too long ago.
    const stale = services(fakeStorage(pending(Date.now() - CODE_TTL_MS)));
    expect(await stale.completeLinkSignIn(LINK)).toBe("not_requested");
    expect(lib.createClient).not.toHaveBeenCalled();
    // A code was requested a moment ago: the client is created with the URL and exchanges the tokens.
    lib.state.session = { user: { id: "u1", email: "a@example.com" } };
    const warm = services(fakeStorage(pending(Date.now() - 1_000)));
    expect(await warm.completeLinkSignIn(LINK)).toBe("completed");
    expect(lib.createClient).toHaveBeenCalledTimes(1);
    expect(lib.auth.getSession).toHaveBeenCalled();
    expect(await warm.auth.getUser()).toEqual({ id: "u1", email: "a@example.com" });
    // A URL without tokens is nothing to complete, wherever it lands.
    lib.createClient.mockClear();
    expect(await cold.completeLinkSignIn("https://barline.io/#/account")).toBe("completed");
    expect(lib.createClient).not.toHaveBeenCalled();
  });
});

describe("private charts", () => {
  const CID = "11111111-0000-0000-0000-000000000001";
  const chartRow = (over: Partial<Record<string, unknown>> = {}) => ({
    id: CID, user_id: "u1", title: "Lesson beat", chart: privateChart(CID).chart, rights_source: "original",
    updated_at: "2023-11-14T22:13:20.000Z", deleted_at: null, synced_at: "2023-11-14T22:13:21.000Z", ...over,
  });

  it("privateChartFromRow validates the document and maps the times", () => {
    expect(privateChartFromRow(chartRow())).toMatchObject({ id: CID, title: "Lesson beat", rightsSource: "original", updatedAt: 1_700_000_000_000, deletedAt: null });
    expect(privateChartFromRow(chartRow({ deleted_at: "2023-11-14T22:13:22.000Z" }))!.deletedAt).toBe(1_700_000_002_000);
    expect(privateChartFromRow(chartRow({ chart: { schemaVersion: "1.0", id: CID, title: "t", bars: [{ voices: [{ events: [{ dur: "1/2", notes: [] }] }] }] } }))).toBeNull(); // rule 1
    expect(privateChartFromRow(chartRow({ rights_source: "licensed" }))).toBeNull();
    expect(privateChartFromRow(chartRow({ updated_at: "never" }))).toBeNull();
  });

  it("listCharts reads the charts table under the session, from a cursor less the overlap, and reports a full page", async () => {
    lib.state.session = { user: { id: "u1" } };
    lib.state.rows.charts = [chartRow(), chartRow({ id: "bad", chart: "not a chart" })];
    const { data } = services(fakeStorage({ [AUTH_STORAGE_KEY]: "{}" }));
    expect(data.chartSyncEnabled()).toBe(false);
    const all = await data.listCharts("u1");
    expect(all.charts.map((c) => c.id)).toEqual([CID]); // the bad row is dropped
    expect(all.cursor).toBe(1_700_000_001_000);
    expect(all.truncated).toBeUndefined();
    expect(lib.state.filters).toEqual([]);
    expect(lib.state.ranges).toEqual([["charts", 0, 999]]);
    await data.listCharts("u1", 1_700_000_001_000);
    expect(lib.state.filters).toEqual([["charts", "synced_at", new Date(1_700_000_001_000 - CHART_PULL_OVERLAP_MS).toISOString()]]);
    lib.state.rows.charts = Array.from({ length: 1000 }, (_, i) => chartRow({ id: `${i}`, chart: { ...privateChart(`${i}`).chart } }));
    expect((await data.listCharts("u1")).truncated).toBe(true);
    lib.state.session = { user: { id: "u2" } };
    expect(await data.listCharts("u1").catch((e: SyncError) => e.kind)).toBe("signed_out");
  });

  it("pushChart and deleteChart call the API with the token as bearer and map the answers", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    let reply: { status: number; body?: unknown } = { status: 200, body: { id: CID } };
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return new Response(JSON.stringify(reply.body ?? {}), { status: reply.status, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;
    const { data } = services(fakeStorage(), { apiUrl: "https://api.example/", fetch: fetchImpl });
    expect(data.chartSyncEnabled()).toBe(true);
    await data.pushChart(privateChart(CID), "tok");
    expect(calls[0]!.url).toBe(`https://api.example/charts/${CID}`); // the trailing slash of the URL is dropped
    expect(calls[0]!.init.method).toBe("PUT");
    expect(calls[0]!.init.headers).toEqual({ Authorization: "Bearer tok", "Content-Type": "application/json" });
    expect(JSON.parse(calls[0]!.init.body as string)).toMatchObject({ title: "Lesson beat", rightsSource: "original", rightsStatus: "private", updatedAt: 1_700_000_000_000, chart: { id: CID } });
    await data.deleteChart(CID, "tok");
    expect(calls[1]).toMatchObject({ url: `https://api.example/charts/${CID}`, init: { method: "DELETE", headers: { Authorization: "Bearer tok" } } });
    expect(calls[1]!.init.body).toBeUndefined();

    reply = { status: 401, body: { detail: "The sign-in has expired. Sign in again." } };
    let err = await data.pushChart(privateChart(CID), "old").catch((e: SyncError) => e);
    expect(err).toMatchObject({ kind: "unauthorized", status: 401 });
    expect((err as SyncError).message).toContain("expired");
    reply = { status: 422, body: { detail: { message: "The chart did not pass validation.", rules: [1], bars: [0] } } };
    err = await data.pushChart(privateChart(CID), "tok").catch((e: SyncError) => e);
    expect(err).toMatchObject({ kind: "forbidden", status: 422 });
    expect((err as SyncError).message).toContain("did not pass validation");
    reply = { status: 404, body: { detail: "No chart with that id in this account." } };
    expect(await data.deleteChart(CID, "tok").catch((e: SyncError) => e.kind)).toBe("forbidden");
    reply = { status: 503 };
    expect(await data.pushChart(privateChart(CID), "tok").catch((e: SyncError) => e.kind)).toBe("unknown");
    const down = services(fakeStorage(), { apiUrl: "https://api.example", fetch: (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch });
    expect(await down.data.pushChart(privateChart(CID), "tok").catch((e: SyncError) => e.kind)).toBe("offline");
  });

  it("without an API URL the writes throw at once and nothing is fetched", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const { data } = services(fakeStorage(), { apiUrl: null, fetch: fetchImpl });
    expect(data.chartSyncEnabled()).toBe(false);
    expect(await data.pushChart(privateChart(CID), "tok").catch((e: SyncError) => e.kind)).toBe("unknown");
    expect(await data.deleteChart(CID, "tok").catch((e: SyncError) => e.kind)).toBe("unknown");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("accessToken reads the session's token and is null without one, without loading the library", async () => {
    const none = services(fakeStorage());
    expect(await none.auth.accessToken()).toBeNull();
    expect(lib.createClient).not.toHaveBeenCalled();
    lib.state.session = { user: { id: "u1" }, access_token: "jwt-1" } as typeof lib.state.session;
    const { auth } = services(fakeStorage({ [AUTH_STORAGE_KEY]: "{}" }));
    expect(await auth.accessToken()).toBe("jwt-1");
  });
});

describe("photo import", () => {
  const CHART_ID = "11111111-0000-0000-0000-000000000001";
  const KICKS = ["x...x...", "x...xx.."];
  const reading = () => ({
    grid: { meter: { num: 4, den: 4 }, twoVoices: false, bars: KICKS.map((kick, i) => ({ label: `Beat ${i + 1}`, resolution: "1/8", rows: { hihat: "xxxxxxxx", snare: "..x...x.", kick }, marks: [] })) },
    title: "Six beats",
    bpm: 80,
    uncertainBars: [1],
    costCents: 4,
  });

  /** A fake API that answers whatever the test sets, and records every call. */
  function api(answer: (path: string) => { status: number; body?: unknown }) {
    const calls: { url: string; method: string; headers: unknown; body: unknown }[] = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      const path = new URL(String(url)).pathname;
      calls.push({ url: String(url), method: init?.method ?? "GET", headers: init?.headers, body: init?.body ? JSON.parse(init.body as string) : undefined });
      const { status, body } = answer(path);
      return new Response(body === undefined ? "" : JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }) as typeof fetch;
    const { data } = services(fakeStorage(), { apiUrl: "https://api.example", fetch: fetchImpl });
    return { data, calls };
  }

  it("photoAccess is true on a 200 and a plain false on the unknown-route 404", async () => {
    const allowed = api(() => ({ status: 200, body: { ok: true } }));
    expect(await allowed.data.photoAccess("tok")).toBe(true);
    expect(allowed.calls[0]).toMatchObject({ url: "https://api.example/photo/access", method: "GET", headers: { Authorization: "Bearer tok" } });
    const unlisted = api(() => ({ status: 404, body: { detail: "Not Found" } }));
    expect(await unlisted.data.photoAccess("tok")).toBe(false);
  });

  it("photoAccess throws for anything that is not an answer, so a bad session is not read as a no", async () => {
    const expired = api(() => ({ status: 401, body: { detail: "The sign-in has expired. Sign in again." } }));
    expect(await expired.data.photoAccess("old").catch((e: SyncError) => e.kind)).toBe("unauthorized");
    const down = services(fakeStorage(), { apiUrl: "https://api.example", fetch: (async () => { throw new TypeError("Failed to fetch"); }) as typeof fetch });
    expect(await down.data.photoAccess("tok").catch((e: SyncError) => e.kind)).toBe("offline");
  });

  it("readPhoto sends the photo with the token and validates the reading on arrival", async () => {
    const ok = api(() => ({ status: 200, body: reading() }));
    const read = await ok.data.readPhoto("Zm9v", "image/jpeg", "tok");
    expect(read.title).toBe("Six beats");
    expect(read.uncertainBars).toEqual([1]);
    expect(read.grid.bars[0]!.rows.kick).toBe("x...x...");
    expect(ok.calls[0]).toMatchObject({
      url: "https://api.example/photo/chart",
      method: "POST",
      headers: { Authorization: "Bearer tok", "Content-Type": "application/json" },
      body: { image: "Zm9v", mediaType: "image/jpeg" },
    });
  });

  it("a reply that is not a reading is an error, never a draft", async () => {
    const wrong = api(() => ({ status: 200, body: { grid: { meter: { num: 5, den: 4 }, twoVoices: false, bars: [] }, title: null, bpm: null, uncertainBars: [], costCents: 1 } }));
    expect(await wrong.data.readPhoto("Zm9v", "image/jpeg", "tok").catch((e: SyncError) => e.kind)).toBe("unknown");
  });

  it("the API's refusal arrives as its own sentence, and a rate limit waits rather than dropping", async () => {
    const refused = api(() => ({ status: 422, body: { detail: { message: "This sheet has triplets, which the editor cannot hold yet." } } }));
    const err = await refused.data.readPhoto("Zm9v", "image/jpeg", "tok").catch((e: SyncError) => e);
    expect(err).toMatchObject({ kind: "forbidden", status: 422 });
    expect((err as SyncError).message).toBe("This sheet has triplets, which the editor cannot hold yet.");
    const busy = api(() => ({ status: 429, body: { detail: { message: "That is a lot of sheets in a short time. Try again in a few minutes." } } }));
    expect(await busy.data.readPhoto("Zm9v", "image/jpeg", "tok").catch((e: SyncError) => e.kind)).toBe("busy");
  });

  it("checkChart asks the API's validator and answers what it said", async () => {
    const valid = api(() => ({ status: 200, body: { valid: true, issues: [], omitted: 0 } }));
    expect(await valid.data.checkChart(privateChart(CHART_ID).chart, "tok")).toBe(true);
    expect(valid.calls[0]).toMatchObject({ url: "https://api.example/charts/validate", method: "POST" });
    expect((valid.calls[0]!.body as { id: string }).id).toBe(CHART_ID);
    const invalid = api(() => ({ status: 200, body: { valid: false, issues: [{ rule: 1, message: "no" }], omitted: 0 } }));
    expect(await invalid.data.checkChart(privateChart(CHART_ID).chart, "tok")).toBe(false);
  });

  it("entitlement asks about the token's own account and hands back the flag it was given", async () => {
    const paid = api(() => ({ status: 200, body: { paid: true } }));
    expect(await paid.data.entitlement("tok")).toBe(true);
    expect(paid.calls[0]).toMatchObject({ url: "https://api.example/account/entitlement", method: "GET", headers: { Authorization: "Bearer tok" } });
    // Nothing in the request names an account: asking about somebody else's is not something the shape allows.
    expect(paid.calls[0]!.body).toBeUndefined();
    const free = api(() => ({ status: 200, body: { paid: false } }));
    expect(await free.data.entitlement("tok")).toBe(false);
  });

  it("entitlement throws rather than answering false when the reply is not the flag or the call did not land", async () => {
    for (const body of [{}, { paid: "yes" }, { paid: null }, []]) {
      const wrong = api(() => ({ status: 200, body }));
      expect(await wrong.data.entitlement("tok").catch((e: SyncError) => e.kind)).toBe("unknown");
    }
    const down = api(() => ({ status: 502, body: { detail: "The account store could not be reached." } }));
    expect(await down.data.entitlement("tok").catch((e: SyncError) => e.kind)).toBe("unknown");
    const expired = api(() => ({ status: 401, body: { detail: "The sign-in has expired. Sign in again." } }));
    expect(await expired.data.entitlement("old").catch((e: SyncError) => e.kind)).toBe("unauthorized");
  });

  it("without an API URL none of the four is called", async () => {
    const fetchImpl = vi.fn() as unknown as typeof fetch;
    const { data } = services(fakeStorage(), { apiUrl: null, fetch: fetchImpl });
    expect(await data.photoAccess("tok").catch((e: SyncError) => e.kind)).toBe("unknown");
    expect(await data.readPhoto("Zm9v", "image/jpeg", "tok").catch((e: SyncError) => e.kind)).toBe("unknown");
    expect(await data.checkChart(privateChart(CHART_ID).chart, "tok").catch((e: SyncError) => e.kind)).toBe("unknown");
    expect(await data.entitlement("tok").catch((e: SyncError) => e.kind)).toBe("unknown");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
