import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import type { Chart } from "@barline/chart-schema";
import { CHART_CAP, FakeAuthBackend, FakeSyncBackend, fakeTokenFor } from "./fakeBackend";
import { SyncError, type ChartSettingsRecord, type PracticeDayRecord, type PrivateChartRecord } from "./backend";

const fixture = (name: string): Chart => JSON.parse(readFileSync(new URL(`../../../../packages/chart-schema/fixtures/${name}`, import.meta.url), "utf8"));
/** A private chart on the teacher's lesson sheet under a client-generated id. */
function privateChart(id: string, title = "Lesson beat", updatedAt = 1000): PrivateChartRecord {
  const chart = { ...fixture("teacher-beats.chart.json"), id, title };
  delete chart.rights;
  return { id, title, chart, rightsSource: "original", updatedAt, deletedAt: null };
}

const userA = { id: "a", email: "a@example.com" };
const userB = { id: "b", email: null };
const chart = (chartId: string, bpm: number, updatedAt: number): ChartSettingsRecord =>
  ({ chartId, bpm, loop: null, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt });
const day = (chartId: string, d: string, passes: number, deviceId = "d1"): PracticeDayRecord =>
  ({ chartId, day: d, deviceId, passes, seconds: passes * 30, bpmLow: 80, bpmHigh: 84, bpmLast: 84, logged: false, lastAt: 1000, updatedAt: 1000 });
const empty = { preferences: null, lastChart: null, chartSettings: [], favourites: [], practiceDays: [], practiceCursor: null };

async function kindOf(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return "ok";
  } catch (e) {
    return e instanceof SyncError ? e.kind : "other";
  }
}

describe("FakeSyncBackend", () => {
  it("starts empty, signed out, and refuses writes until someone signs in", async () => {
    const b = new FakeSyncBackend();
    expect(await b.currentUser()).toBeNull();
    expect(await kindOf(b.pullAll("a"))).toBe("signed_out");
    expect(await kindOf(b.pushPreferences({ guideLevel: 50, updatedAt: 1 }, "a"))).toBe("signed_out");
    b.signIn(userA);
    expect(await b.currentUser()).toEqual(userA);
    expect(await b.pullAll("a")).toEqual(empty);
  });

  it("upserts per record and keeps each user's rows apart", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    await b.pushPreferences({ guideLevel: 50, updatedAt: 1 }, "a");
    await b.pushLastChart({ chartId: "c1", updatedAt: 1 }, "a");
    await b.pushLastChart({ chartId: "c2", updatedAt: 2 }, "a");
    await b.pushChartSettings([chart("c1", 90, 1), chart("c2", 100, 1)], "a");
    await b.pushChartSettings([chart("c1", 96, 2)], "a");
    await b.pushFavourites([{ chartId: "c1", favourite: true, updatedAt: 1 }], "a");
    await b.pushFavourites([{ chartId: "c1", favourite: false, updatedAt: 2 }], "a");
    const a = await b.pullAll("a");
    expect(a.preferences).toEqual({ guideLevel: 50, updatedAt: 1 });
    expect(a.lastChart).toEqual({ chartId: "c2", updatedAt: 2 });
    expect(a.chartSettings.map((r) => [r.chartId, r.bpm, r.updatedAt])).toEqual([["c1", 96, 2], ["c2", 100, 1]]);
    expect(a.favourites).toEqual([{ chartId: "c1", favourite: false, updatedAt: 2 }]);

    b.signIn(userB);
    expect(await b.pullAll("b")).toEqual(empty);
    await b.pushChartSettings([chart("c1", 60, 5)], "b");
    expect((await b.pullAll("b")).chartSettings).toEqual([chart("c1", 60, 5)]);
    expect(b.rowsFor("a").chartSettings.find((r) => r.chartId === "c1")?.bpm).toBe(96);
    b.signOut();
    expect(await b.currentUser()).toBeNull();
  });

  it("upserts practice days per chart, day and device, and pulls from a cursor only the rows written since", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    await b.pushPracticeDays([day("c1", "2026-09-01", 3), day("c2", "2026-09-01", 1)], "a");
    const first = await b.pullAll("a");
    expect(first.practiceDays.map((r) => [r.chartId, r.passes])).toEqual([["c1", 3], ["c2", 1]]);
    expect(first.practiceCursor).toBe(1); // the fake's server clock ticks once per write
    // A plain upsert: the later row replaces the earlier one, as the real table does; the merge is the client's job.
    await b.pushPracticeDays([day("c1", "2026-09-01", 1)], "a");
    const since = await b.pullAll("a", { practiceSince: first.practiceCursor });
    expect(since.practiceDays.map((r) => [r.chartId, r.passes])).toEqual([["c1", 1]]);
    expect(since.practiceCursor).toBe(2);
    const nothing = await b.pullAll("a", { practiceSince: since.practiceCursor });
    expect(nothing.practiceDays).toEqual([]);
    expect(nothing.practiceCursor).toBeNull();
    expect(b.pulls.map((o) => o?.practiceSince ?? null)).toEqual([null, 1, 2]);
    expect((await b.pullAll("a", { practiceSince: null })).practiceDays).toHaveLength(2);
    expect(b.rowsFor("a").practiceDays).toHaveLength(2);
    // Two devices on the same chart and day are two rows; the same device's row again is one.
    await b.pushPracticeDays([day("c1", "2026-09-01", 5, "d2")], "a");
    await b.pushPracticeDays([day("c1", "2026-09-01", 2)], "a");
    expect(b.rowsFor("a").practiceDays.filter((r) => r.chartId === "c1").map((r) => [r.deviceId, r.passes]).sort()).toEqual([["d1", 2], ["d2", 5]]);
    expect(b.serverTick).toBe(4);
  });

  it("can commit a write with an earlier server time, and can widen a pull from a cursor by an overlap, as the adapter does", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    await b.pushPracticeDays([day("c1", "2026-09-01", 1)], "a");           // tick 1
    await b.pushPracticeDays([day("c2", "2026-09-01", 1)], "a");           // tick 2
    await b.pushPracticeDaysAt([day("c3", "2026-09-01", 1)], "a", 1);      // began at 1, commits now (tick 3 passes)
    await b.pushPracticeDays([day("c4", "2026-09-01", 1)], "a");           // tick 4
    expect(b.serverTick).toBe(4);
    expect((await b.pullAll("a", { practiceSince: 2 })).practiceDays.map((r) => r.chartId)).toEqual(["c4"]); // c3 is behind the cursor
    b.setPullOverlap(1);
    expect((await b.pullAll("a", { practiceSince: 2 })).practiceDays.map((r) => r.chartId)).toEqual(["c2", "c4"]);
    b.setPullOverlap(2);
    const wide = await b.pullAll("a", { practiceSince: 2 });
    expect(wide.practiceDays.map((r) => r.chartId)).toEqual(["c1", "c2", "c3", "c4"]);
    expect(wide.practiceCursor).toBe(4); // the cursor is the newest row seen, not the window
    expect(b.calls.filter((c) => c === "pushPracticeDays")).toHaveLength(4);
    expect(b.rowsFor("a").practiceDays).toHaveLength(4);
  });

  it("hands back copies, so a caller cannot change the store by mutating a result", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    const rec = chart("c1", 90, 1);
    await b.pushChartSettings([rec], "a");
    rec.bpm = 200;
    const pulled = (await b.pullAll("a")).chartSettings[0]!;
    expect(pulled.bpm).toBe(90);
    pulled.bpm = 201;
    expect((await b.pullAll("a")).chartSettings[0]!.bpm).toBe(90);
  });

  it("can be offline: every call fails with kind offline and currentUser is null", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    b.setOffline(true);
    expect(await b.currentUser()).toBeNull();
    expect(await kindOf(b.pullAll("a"))).toBe("offline");
    expect(await kindOf(b.pushChartSettings([chart("c1", 90, 1)], "a"))).toBe("offline");
    b.setOffline(false);
    expect(await b.currentUser()).toEqual(userA);
    expect((await b.pullAll("a")).chartSettings).toEqual([]); // the offline push did not land
  });

  it("refuses a push that names another user, as the real adapter does when the session changed under a flush", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    expect(await kindOf(b.pushChartSettings([chart("c1", 90, 1)], "b"))).toBe("signed_out");
    expect(await kindOf(b.pushPreferences({ guideLevel: 1, updatedAt: 1 }, "b"))).toBe("signed_out");
    expect(await kindOf(b.pushLastChart({ chartId: "c1", updatedAt: 1 }, "b"))).toBe("signed_out");
    expect(await kindOf(b.pushPracticeDays([day("c1", "2026-09-01", 1)], "b"))).toBe("signed_out");
    expect(b.rowsFor("a").chartSettings).toEqual([]);
    expect(b.rowsFor("b").chartSettings).toEqual([]);
    // The session is read after the delay, so a switch during the call is seen.
    b.setDelay(10);
    const push = b.pushChartSettings([chart("c1", 90, 1)], "a");
    b.signIn(userB);
    expect(await kindOf(push)).toBe("signed_out");
    expect(b.rowsFor("b").chartSettings).toEqual([]);
  });

  it("can clamp stamps like the database trigger: never more than five minutes past the server clock", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    b.clampStamps(() => 1_000_000);
    await b.pushChartSettings([chart("c1", 90, 1_000_000 + 600_000), chart("c2", 90, 1_000_000)], "a");
    await b.pushPreferences({ guideLevel: 1, updatedAt: 2_000_000 }, "a");
    await b.pushLastChart({ chartId: "c1", updatedAt: 2_000_000 }, "a");
    await b.pushPracticeDays([{ ...day("c1", "2026-09-01", 1), updatedAt: 2_000_000 }], "a");
    const rows = await b.pullAll("a");
    expect(rows.chartSettings.map((r) => r.updatedAt)).toEqual([1_300_000, 1_000_000]);
    expect(rows.preferences?.updatedAt).toBe(1_300_000);
    expect(rows.lastChart?.updatedAt).toBe(1_300_000);
    expect(rows.practiceDays[0]?.updatedAt).toBe(1_300_000);
  });

  it("can fail with 401 or 403, mapped to unauthorized and forbidden, and anything else to unknown", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    b.failWith(401);
    expect(await kindOf(b.pullAll("a"))).toBe("unauthorized");
    b.failWith(403);
    const err = await b.pushFavourites([{ chartId: "c1", favourite: true, updatedAt: 1 }], "a").catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SyncError);
    expect((err as SyncError).kind).toBe("forbidden");
    expect((err as SyncError).status).toBe(403);
    b.failWith(500);
    expect(await kindOf(b.pullAll("a"))).toBe("unknown");
    b.failWith(null);
    expect(await kindOf(b.pullAll("a"))).toBe("ok");
  });

  it("refuses a pull for a user other than the session's, like a push, and hands nothing back", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    await b.pushChartSettings([chart("c1", 90, 1)], "a");
    expect(await kindOf(b.pullAll("b"))).toBe("signed_out");
    expect((await b.pullAll("a")).chartSettings).toHaveLength(1);
    expect(b.calls).toEqual(["pushChartSettings", "pullAll", "pullAll"]);
  });

  it("caps each list at 1000 rows and marks the snapshot truncated, as one request to the real API is capped", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    await b.pushFavourites(Array.from({ length: 999 }, (_, i) => ({ chartId: `c${i}`, favourite: true, updatedAt: 1 })), "a");
    expect((await b.pullAll("a")).truncated).toBeUndefined();
    await b.pushFavourites([{ chartId: "one-more", favourite: true, updatedAt: 1 }], "a");
    const capped = await b.pullAll("a");
    expect(capped.truncated).toBe(true);
    expect(capped.favourites).toHaveLength(1000);
    expect(b.rowsFor("a").favourites).toHaveLength(1000); // the store itself is not capped
  });

  it("can delay, and records every call in order", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    b.setDelay(20);
    const started = Date.now();
    await b.pullAll("a");
    expect(Date.now() - started).toBeGreaterThanOrEqual(15);
    b.setDelay(0);
    await b.pushPreferences({ guideLevel: 1, updatedAt: 1 }, "a");
    b.setOffline(true);
    await b.pullAll("a").catch(() => undefined);
    expect(b.calls).toEqual(["pullAll", "pushPreferences", "pullAll"]);
  });
});

describe("FakeAuthBackend", () => {
  it("signs in with the fixed code, refuses a wrong one, and keeps the same id for the same address", async () => {
    const a = new FakeAuthBackend();
    expect(await a.getUser()).toBeNull();
    await a.requestCode("a@example.com");
    expect(a.pending).toBe("a@example.com");
    expect(await kindOf(a.verifyCode("a@example.com", "000000"))).toBe("unauthorized");
    expect(await kindOf(a.verifyCode("b@example.com", a.code))).toBe("unauthorized"); // a code is for the address it was sent to
    const user = await a.verifyCode("a@example.com", "123456");
    expect(user).toEqual({ id: "user-1", email: "a@example.com" });
    expect(await a.getUser()).toEqual(user);
    await a.signOut();
    expect(await a.getUser()).toBeNull();
    await a.requestCode("a@example.com");
    expect((await a.verifyCode("a@example.com", a.code)).id).toBe("user-1");
    a.code = "999999";
    await a.requestCode("b@example.com");
    expect((await a.verifyCode("b@example.com", "999999")).id).toBe("user-2");
    expect(a.calls).toEqual(["getUser", "requestCode", "verifyCode", "verifyCode", "verifyCode", "getUser", "signOut", "getUser", "requestCode", "verifyCode", "requestCode", "verifyCode"]);
  });

  it("fires onChange on sign-in, sign-out and deletion, once per change", async () => {
    const a = new FakeAuthBackend();
    const seen: (string | null)[] = [];
    const off = a.onChange((u) => { seen.push(u?.id ?? null); });
    await a.requestCode("a@example.com");
    await a.verifyCode("a@example.com", a.code);
    a.setUser({ id: "user-1", email: "a@example.com" }); // same user: no event
    await a.signOut();
    await a.signOut();
    a.setUser({ id: "x", email: null });
    await a.deleteAccount();
    off();
    a.setUser({ id: "y", email: null });
    expect(seen).toEqual(["user-1", null, "x", null]);
  });

  it("linked to a FakeSyncBackend, signs it in and out alongside and wipes the user's rows on deleteAccount", async () => {
    const data = new FakeSyncBackend();
    const a = new FakeAuthBackend(data);
    expect(await kindOf(a.deleteAccount())).toBe("signed_out");
    await a.requestCode("a@example.com");
    const user = await a.verifyCode("a@example.com", a.code);
    expect(await data.currentUser()).toEqual(user);
    await data.pushChartSettings([chart("c1", 90, 1)], user.id);
    await a.deleteAccount();
    expect(await data.currentUser()).toBeNull();
    expect(data.rowsFor(user.id).chartSettings).toEqual([]);
    expect(await a.getUser()).toBeNull();
  });

  it("refreshes the session: the same user, null once the server has dropped it (quietly), and offline throws rather than signing out", async () => {
    const data = new FakeSyncBackend();
    const a = new FakeAuthBackend(data);
    const seen: (string | null)[] = [];
    a.onChange((u) => { seen.push(u?.id ?? null); });
    expect(await a.refresh()).toBeNull();
    a.setUser({ id: "u", email: "a@example.com" });
    expect((await a.refresh())?.id).toBe("u");
    a.setOffline(true);
    expect(await kindOf(a.refresh())).toBe("offline");
    a.setOffline(false);
    a.failRefresh(true);
    expect(await a.refresh()).toBeNull();
    expect(await a.getUser()).toBeNull();
    expect(await data.currentUser()).toBeNull();
    expect(seen).toEqual(["u"]); // no onChange for the dropped session: the controller reports it
  });

  it("can be offline: codes cannot be sent or checked and the user reads as null", async () => {
    const a = new FakeAuthBackend();
    a.setUser({ id: "u", email: "a@example.com" });
    a.setOffline(true);
    expect(await a.getUser()).toBeNull();
    expect(await kindOf(a.requestCode("a@example.com"))).toBe("offline");
    expect(await kindOf(a.verifyCode("a@example.com", a.code))).toBe("offline");
    expect(await kindOf(a.deleteAccount())).toBe("offline");
    a.setOffline(false);
    expect((await a.getUser())?.id).toBe("u");
    expect(await kindOf(a.requestCode("not an address"))).toBe("unknown");
  });
});

describe("FakeSyncBackend private charts", () => {
  it("writes under the user the token names, lists per user with a cursor, and soft-deletes", async () => {
    const b = new FakeSyncBackend();
    expect(b.chartSyncEnabled()).toBe(true);
    b.signIn(userA);
    await b.pushChart(privateChart("c1"), fakeTokenFor("a"));
    await b.pushChart(privateChart("c2", "Fill", 2000), fakeTokenFor("a"));
    const first = await b.listCharts("a");
    expect(first.charts.map((c) => [c.id, c.title, c.deletedAt])).toEqual([["c1", "Lesson beat", null], ["c2", "Fill", null]]);
    expect(first.cursor).toBe(2);
    expect(await kindOf(b.listCharts("b"))).toBe("signed_out"); // the session is A's
    await b.deleteChart("c1", fakeTokenFor("a"));
    const since = await b.listCharts("a", first.cursor);
    expect(since.charts.map((c) => [c.id, c.deletedAt !== null])).toEqual([["c1", true]]);
    expect(since.charts[0]!.updatedAt).toBeGreaterThan(1000);
    expect(b.chartsFor("a")).toHaveLength(2); // the row stays
    await b.pushChart(privateChart("c1", "Back", 5000), fakeTokenFor("a"));
    expect(b.chartsFor("a").find((c) => c.id === "c1")).toMatchObject({ title: "Back", deletedAt: null });
    expect(b.calls.filter((c) => c === "pushChart" || c === "deleteChart")).toHaveLength(4);
  });

  it("refuses a token it did not issue, another account's id, a chart that fails validation, and the cap", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    expect(await kindOf(b.pushChart(privateChart("c1"), "not-a-token"))).toBe("unauthorized");
    await b.pushChart(privateChart("c1"), fakeTokenFor("a"));
    expect(await kindOf(b.pushChart(privateChart("c1", "Taken"), fakeTokenFor("b")))).toBe("forbidden");
    expect(await kindOf(b.deleteChart("c1", fakeTokenFor("b")))).toBe("forbidden");
    expect(b.chartsFor("a")[0]!.title).toBe("Lesson beat");
    const bad = privateChart("c3");
    bad.chart.bars[0]!.voices[0]!.events.pop();
    expect(await kindOf(b.pushChart(bad, fakeTokenFor("a")))).toBe("forbidden");
    expect(b.chartsFor("a")).toHaveLength(1);
    for (let i = 1; i < CHART_CAP; i++) await b.pushChart(privateChart(`fill-${i}`), fakeTokenFor("a"));
    expect(b.chartsFor("a")).toHaveLength(CHART_CAP);
    expect(await kindOf(b.pushChart(privateChart("one-too-many"), fakeTokenFor("a")))).toBe("forbidden");
    await b.pushChart(privateChart("c1", "Still editable"), fakeTokenFor("a")); // an upsert at the cap goes through
    expect(b.chartsFor("a").find((c) => c.id === "c1")!.title).toBe("Still editable");
    expect((await b.listCharts("a")).charts).toHaveLength(CHART_CAP);
  });

  it("is off like a build without an API URL, and offline like any other call", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    b.setChartSync(false);
    expect(b.chartSyncEnabled()).toBe(false);
    expect(await kindOf(b.pushChart(privateChart("c1"), fakeTokenFor("a")))).toBe("unknown");
    expect(await kindOf(b.deleteChart("c1", fakeTokenFor("a")))).toBe("unknown");
    b.setChartSync(true);
    b.setOffline(true);
    expect(await kindOf(b.pushChart(privateChart("c1"), fakeTokenFor("a")))).toBe("offline");
    b.setOffline(false);
    b.failWith(401, { times: 1 });
    expect(await kindOf(b.pushChart(privateChart("c1"), fakeTokenFor("a")))).toBe("unauthorized");
    expect(await kindOf(b.pushChart(privateChart("c1"), fakeTokenFor("a")))).toBe("ok");
  });

  it("the fake auth hands out the token the fake API accepts, and none signed out", async () => {
    const data = new FakeSyncBackend();
    const auth = new FakeAuthBackend(data);
    expect(await auth.accessToken()).toBeNull();
    auth.setUser(userA);
    expect(await auth.accessToken()).toBe(fakeTokenFor("a"));
    await data.pushChart(privateChart("c1"), (await auth.accessToken())!);
    expect(data.chartsFor("a")).toHaveLength(1);
    await auth.signOut();
    expect(await auth.accessToken()).toBeNull();
  });
});
