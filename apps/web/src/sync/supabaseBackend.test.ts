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
  };
  const auth = {
    onAuthStateChange: vi.fn(),
    getSession: vi.fn(async () => ({ data: { session: state.session }, error: null })),
    refreshSession: vi.fn(async () => (state.refreshError ? { data: { session: null, user: null }, error: state.refreshError } : { data: { session: state.session, user: state.session?.user ?? null }, error: null })),
    signOut: vi.fn(async () => { state.session = null; return { error: null }; }),
  };
  const from = vi.fn((table: string) => ({
    upsert: vi.fn(async (rows: unknown, options: unknown) => { state.upserts.push({ table, rows, options }); return { data: null, error: null, status: 201 }; }),
  }));
  const createClient = vi.fn((_url: string, _key: string, _options: unknown) => ({ auth, from }));
  return { state, auth, from, createClient };
});
vi.mock("@supabase/supabase-js", () => ({ createClient: lib.createClient }));

import { AUTH_STORAGE_KEY, chartFromRow, favouriteFromRow, preferencesFromRow, sessionFromRow, supabaseServices } from "./supabaseBackend";

function fakeStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => (k in data ? data[k]! : null), setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}

let n = 0;
/** A fresh pair of services per test: the module shares one pair per project URL. */
const services = (storage: StorageLike | null) => supabaseServices({ url: `https://test-${++n}.example`, anonKey: "public" }, storage);

const chart = { chartId: "c1", bpm: 90, loop: null, countMode: "off" as const, countIn: true, counts: false, barNumbers: true, updatedAt: 1_700_000_000_000 };

beforeEach(() => {
  lib.state.session = null;
  lib.state.refreshError = null;
  lib.state.upserts.length = 0;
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
    expect(options.auth).toMatchObject({ storageKey: AUTH_STORAGE_KEY, flowType: "implicit", persistSession: true });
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
    expect(await data.pushPreferences({ guideLevel: 50, lastChartId: null, updatedAt: 1 }, "u1").catch((e: SyncError) => e.kind)).toBe("signed_out");
    expect(await data.pushFavourites([{ chartId: "c1", favourite: true, updatedAt: 1 }], "u1").catch((e: SyncError) => e.kind)).toBe("signed_out");
    expect(await data.appendPracticeSessions([{ id: "s1", chartId: "c1", startedAt: 1, endedAt: 2, passes: 1, bpmStart: 80, bpmEnd: 80, loop: null, deviceId: null }], "u1").catch((e: SyncError) => e.kind)).toBe("signed_out");
    expect(lib.state.upserts).toHaveLength(1); // nothing else reached the database
    expect(lib.from).toHaveBeenCalledTimes(1);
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

  it("does the same for preferences, favourites and practice sessions", () => {
    expect(preferencesFromRow({ user_id: "u1", guide_level: 250, last_chart_id: "c1", updated_at: "2023-11-14T22:13:20.000Z" })).toEqual({ guideLevel: 100, lastChartId: "c1", updatedAt: 1_700_000_000_000 });
    expect(preferencesFromRow({ user_id: "u1", guide_level: 50, last_chart_id: null, updated_at: "2023-11-14T22:13:20.000Z" })?.lastChartId).toBeNull();
    expect(preferencesFromRow({ user_id: "u1", guide_level: "high" as never, last_chart_id: null, updated_at: "2023-11-14T22:13:20.000Z" })).toBeNull();
    expect(preferencesFromRow({ user_id: "u1", guide_level: 50, last_chart_id: 3 as never, updated_at: "2023-11-14T22:13:20.000Z" })).toBeNull();
    expect(preferencesFromRow({ user_id: "u1", guide_level: 50, last_chart_id: null, updated_at: "" })).toBeNull();

    expect(favouriteFromRow({ user_id: "u1", chart_id: "c1", favourite: true, updated_at: "2023-11-14T22:13:20.000Z" })).toEqual({ chartId: "c1", favourite: true, updatedAt: 1_700_000_000_000 });
    expect(favouriteFromRow({ user_id: "u1", chart_id: "c1", favourite: "yes" as never, updated_at: "2023-11-14T22:13:20.000Z" })).toBeNull();
    expect(favouriteFromRow({ user_id: "u1", chart_id: "", favourite: true, updated_at: "2023-11-14T22:13:20.000Z" })).toBeNull();

    const session = { id: "s1", user_id: "u1", chart_id: "c1", started_at: "2023-11-14T22:13:20.000Z", ended_at: "2023-11-14T22:15:20.000Z", passes: 4, bpm_start: 80, bpm_end: 88, loop: { a: 0, b: 3 }, device_id: null };
    expect(sessionFromRow(session)).toEqual({ id: "s1", chartId: "c1", startedAt: 1_700_000_000_000, endedAt: 1_700_000_120_000, passes: 4, bpmStart: 80, bpmEnd: 88, loop: { a: 0, b: 3 }, deviceId: null });
    expect(sessionFromRow({ ...session, ended_at: "2023-11-14T22:13:19.000Z" })).toBeNull(); // ends before it starts
    expect(sessionFromRow({ ...session, passes: -1 })).toBeNull();
    expect(sessionFromRow({ ...session, id: "" })).toBeNull();
    expect(sessionFromRow({ ...session, loop: "some" })?.loop).toBeNull();
  });
});
