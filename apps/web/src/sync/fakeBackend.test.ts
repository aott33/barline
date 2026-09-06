import { describe, it, expect } from "vitest";
import { FakeSyncBackend } from "./fakeBackend";
import { SyncError, type ChartSettingsRecord, type PracticeSessionRecord } from "./backend";

const userA = { id: "a", email: "a@example.com" };
const userB = { id: "b", email: null };
const chart = (chartId: string, bpm: number, updatedAt: number): ChartSettingsRecord =>
  ({ chartId, bpm, loop: null, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt });
const session = (id: string, passes: number): PracticeSessionRecord =>
  ({ id, chartId: "c1", startedAt: 1000, endedAt: 2000, passes, bpmStart: 80, bpmEnd: 84, loop: { a: 0, b: 1 }, deviceId: null });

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
    expect(await kindOf(b.pullAll())).toBe("signed_out");
    expect(await kindOf(b.pushPreferences({ guideLevel: 50, lastChartId: null, updatedAt: 1 }))).toBe("signed_out");
    b.signIn(userA);
    expect(await b.currentUser()).toEqual(userA);
    expect(await b.pullAll()).toEqual({ preferences: null, chartSettings: [], favourites: [], practiceSessions: [] });
  });

  it("upserts per record and keeps each user's rows apart", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    await b.pushPreferences({ guideLevel: 50, lastChartId: "c1", updatedAt: 1 });
    await b.pushChartSettings([chart("c1", 90, 1), chart("c2", 100, 1)]);
    await b.pushChartSettings([chart("c1", 96, 2)]);
    await b.pushFavourites([{ chartId: "c1", favourite: true, updatedAt: 1 }]);
    await b.pushFavourites([{ chartId: "c1", favourite: false, updatedAt: 2 }]);
    const a = await b.pullAll();
    expect(a.preferences).toEqual({ guideLevel: 50, lastChartId: "c1", updatedAt: 1 });
    expect(a.chartSettings.map((r) => [r.chartId, r.bpm, r.updatedAt])).toEqual([["c1", 96, 2], ["c2", 100, 1]]);
    expect(a.favourites).toEqual([{ chartId: "c1", favourite: false, updatedAt: 2 }]);

    b.signIn(userB);
    expect(await b.pullAll()).toEqual({ preferences: null, chartSettings: [], favourites: [], practiceSessions: [] });
    await b.pushChartSettings([chart("c1", 60, 5)]);
    expect((await b.pullAll()).chartSettings).toEqual([chart("c1", 60, 5)]);
    expect(b.rowsFor("a").chartSettings.find((r) => r.chartId === "c1")?.bpm).toBe(96);
    b.signOut();
    expect(await b.currentUser()).toBeNull();
  });

  it("appends practice sessions by id so a retry changes nothing", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    await b.appendPracticeSessions([session("s1", 3)]);
    await b.appendPracticeSessions([session("s1", 99), session("s2", 1)]);
    const rows = (await b.pullAll()).practiceSessions;
    expect(rows.map((r) => [r.id, r.passes])).toEqual([["s1", 3], ["s2", 1]]);
  });

  it("hands back copies, so a caller cannot change the store by mutating a result", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    const rec = chart("c1", 90, 1);
    await b.pushChartSettings([rec]);
    rec.bpm = 200;
    const pulled = (await b.pullAll()).chartSettings[0]!;
    expect(pulled.bpm).toBe(90);
    pulled.bpm = 201;
    expect((await b.pullAll()).chartSettings[0]!.bpm).toBe(90);
  });

  it("can be offline: every call fails with kind offline and currentUser is null", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    b.setOffline(true);
    expect(await b.currentUser()).toBeNull();
    expect(await kindOf(b.pullAll())).toBe("offline");
    expect(await kindOf(b.pushChartSettings([chart("c1", 90, 1)]))).toBe("offline");
    b.setOffline(false);
    expect(await b.currentUser()).toEqual(userA);
    expect((await b.pullAll()).chartSettings).toEqual([]); // the offline push did not land
  });

  it("can fail with 401 or 403, mapped to unauthorized and forbidden, and anything else to unknown", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    b.failWith(401);
    expect(await kindOf(b.pullAll())).toBe("unauthorized");
    b.failWith(403);
    const err = await b.pushFavourites([{ chartId: "c1", favourite: true, updatedAt: 1 }]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(SyncError);
    expect((err as SyncError).kind).toBe("forbidden");
    expect((err as SyncError).status).toBe(403);
    b.failWith(500);
    expect(await kindOf(b.pullAll())).toBe("unknown");
    b.failWith(null);
    expect(await kindOf(b.pullAll())).toBe("ok");
  });

  it("can delay, and records every call in order", async () => {
    const b = new FakeSyncBackend();
    b.signIn(userA);
    b.setDelay(20);
    const started = Date.now();
    await b.pullAll();
    expect(Date.now() - started).toBeGreaterThanOrEqual(15);
    b.setDelay(0);
    await b.pushPreferences({ guideLevel: 1, lastChartId: null, updatedAt: 1 });
    b.setOffline(true);
    await b.pullAll().catch(() => undefined);
    expect(b.calls).toEqual(["pullAll", "pushPreferences", "pullAll"]);
  });
});
