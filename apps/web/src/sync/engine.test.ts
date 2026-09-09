import { describe, it, expect } from "vitest";
import type { StorageLike } from "../settings";
import { newChartDocument } from "../myCharts";
import type { ChartSettingsRecord, FavouriteRecord, LastChartRecord, PracticeDayRecord, PreferencesRecord, PrivateChartRecord, SyncSnapshot } from "./backend";
import { httpErrorKind } from "./backend";
import { BACKOFF_BASE_MS, BACKOFF_CAP_MS, OUTBOX_KEY, backoffDelay, batches, chartEntries, compare, coversPracticeDay, dropStale, enqueue, entriesFor, entryKey, failurePlan, quarantined, readChartCursors, readOutbox, readPracticeCursors, reconcile, reconcileCharts, reconcilePracticeDays, validateOutboxEntry, withoutEntries, withoutUser, writeOutbox, type Outbox, type OutboxEntry } from "./engine";

function fakeStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => (k in data ? data[k]! : null), setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}

const chart = (chartId: string, bpm: number, updatedAt: number): ChartSettingsRecord =>
  ({ chartId, bpm, loop: null, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt });
const prefs = (guideLevel: number, updatedAt: number): PreferencesRecord => ({ guideLevel, updatedAt });
const last = (chartId: string, updatedAt: number): LastChartRecord => ({ chartId, updatedAt });
const fav = (chartId: string, favourite: boolean, updatedAt: number): FavouriteRecord => ({ chartId, favourite, updatedAt });
/** A practice row of device "d1" unless `over` names another. */
const day = (chartId: string, d: string, passes: number, over: Partial<PracticeDayRecord> = {}): PracticeDayRecord =>
  ({ chartId, day: d, deviceId: "d1", passes, seconds: passes * 30, bpmLow: 80, bpmHigh: 84, bpmLast: 84, logged: false, lastAt: 1000, updatedAt: 1000, ...over });
const empty: SyncSnapshot = { preferences: null, lastChart: null, chartSettings: [], favourites: [], practiceDays: [], practiceCursor: null };

const A = "user-a", B = "user-b";
const e = {
  prefs: (userId: string, level: number, at: number): OutboxEntry => ({ type: "preferences", userId, record: prefs(level, at) }),
  last: (userId: string, id: string, at: number): OutboxEntry => ({ type: "lastChart", userId, record: last(id, at) }),
  chart: (userId: string, id: string, bpm: number, at: number): OutboxEntry => ({ type: "chart", userId, record: chart(id, bpm, at) }),
  fav: (userId: string, id: string, on: boolean, at: number): OutboxEntry => ({ type: "favourite", userId, record: fav(id, on, at) }),
  day: (userId: string, id: string, d: string, passes: number, over: Partial<PracticeDayRecord> = {}): OutboxEntry => ({ type: "practice", userId, record: day(id, d, passes, over) }),
};

describe("outbox coalescing", () => {
  it("keeps one slot for preferences and the last chart, one per chart for settings and favourites, one per chart, day and device for practice", () => {
    let q: Outbox = [];
    q = enqueue(q, e.prefs(A, 50, 1));
    q = enqueue(q, e.prefs(A, 60, 2));
    q = enqueue(q, e.last(A, "c1", 1));
    q = enqueue(q, e.last(A, "c2", 2));
    q = enqueue(q, e.chart(A, "c1", 100, 1));
    q = enqueue(q, e.chart(A, "c2", 90, 1));
    q = enqueue(q, e.chart(A, "c1", 104, 2));
    q = enqueue(q, e.fav(A, "c1", true, 1));
    q = enqueue(q, e.fav(A, "c1", false, 2));
    q = enqueue(q, e.day(A, "c1", "2026-09-01", 1));
    q = enqueue(q, e.day(A, "c1", "2026-09-02", 1));
    q = enqueue(q, e.day(A, "c1", "2026-09-01", 2));
    q = enqueue(q, e.day(A, "c1", "2026-09-01", 9, { deviceId: "d2" })); // another device's row for the same day: its own slot
    expect(q.map(entryKey)).toEqual(["preferences", "lastChart", "chart:c1", "chart:c2", "favourite:c1", "practice:c1:2026-09-01:d1", "practice:c1:2026-09-02:d1", "practice:c1:2026-09-01:d2"]);
    expect(q[0]!.record).toEqual(prefs(60, 2));
    expect((q[1]!.record as LastChartRecord).chartId).toBe("c2");
    expect((q[2]!.record as ChartSettingsRecord).bpm).toBe(104);
    expect((q[4]!.record as FavouriteRecord).favourite).toBe(false);
    expect((q[5]!.record as PracticeDayRecord).passes).toBe(2); // ten passes on one day are one row
    expect((q[7]!.record as PracticeDayRecord).passes).toBe(9);
  });

  it("coalesces per user: the same chart for two users is two entries, and each user sees only their own", () => {
    let q: Outbox = [];
    q = enqueue(q, e.chart(A, "c1", 100, 1));
    q = enqueue(q, e.chart(B, "c1", 60, 1));
    q = enqueue(q, e.chart(A, "c1", 104, 2));
    expect(q).toHaveLength(2);
    expect(entriesFor(q, A)).toEqual([e.chart(A, "c1", 104, 2)]);
    expect(entriesFor(q, B)).toEqual([e.chart(B, "c1", 60, 1)]);
    expect(quarantined(q, A)).toEqual([e.chart(B, "c1", 60, 1)]);
    expect(withoutUser(q, A)).toEqual([e.chart(B, "c1", 60, 1)]);
  });

  it("removes sent entries by identity, so a write that replaced one meanwhile is kept", () => {
    const first = e.chart(A, "c1", 100, 1);
    let q: Outbox = enqueue([], first);
    const sent = entriesFor(q, A);
    q = enqueue(q, e.chart(A, "c1", 104, 2)); // arrived while the push was in flight
    q = withoutEntries(q, sent);
    expect(q).toEqual([e.chart(A, "c1", 104, 2)]);
    expect(withoutEntries(q, [])).toBe(q);
  });

  it("groups entries into one batch per record type, in first-seen order", () => {
    const q = [e.chart(A, "c1", 100, 1), e.prefs(A, 50, 1), e.chart(A, "c2", 90, 1), e.day(A, "c1", "2026-09-01", 1), e.fav(A, "c1", true, 1), e.last(A, "c1", 1)];
    expect(batches(q).map((b) => [b.type, b.entries.length])).toEqual([["chart", 2], ["preferences", 1], ["practice", 1], ["favourite", 1], ["lastChart", 1]]);
  });
});

describe("outbox persistence", () => {
  it("round-trips through storage under barline.outbox.v1 and removes the key when empty", () => {
    const s = fakeStorage();
    const q = [e.prefs(A, 50, 1), e.chart(A, "c1", 100, 1), e.fav(B, "c2", true, 3), e.day(A, "c1", "2026-09-01", 1), e.last(A, "c1", 1)];
    writeOutbox(s, q);
    expect(Object.keys(s.data)).toEqual([OUTBOX_KEY]);
    expect(readOutbox(s)).toEqual(q);
    writeOutbox(s, []);
    expect(Object.keys(s.data)).toEqual([]);
    expect(readOutbox(s)).toEqual([]);
    expect(readOutbox(null)).toEqual([]);
  });

  it("keeps the practice cursors per user beside the entries, and the key stays while either exists", () => {
    const s = fakeStorage();
    writeOutbox(s, [e.prefs(A, 50, 1)], { [A]: 500 });
    expect(readPracticeCursors(s)).toEqual({ [A]: 500 });
    writeOutbox(s, []); // cursors left out are kept
    expect(Object.keys(s.data)).toEqual([OUTBOX_KEY]);
    expect(readOutbox(s)).toEqual([]);
    expect(readPracticeCursors(s)).toEqual({ [A]: 500 });
    writeOutbox(s, [], {});
    expect(Object.keys(s.data)).toEqual([]);
    expect(readPracticeCursors(s)).toEqual({});
    expect(readPracticeCursors(null)).toEqual({});
    // Only finite non-negative numbers under a non-empty user id count.
    expect(readPracticeCursors(fakeStorage({ [OUTBOX_KEY]: JSON.stringify({ entries: [], cursors: { [A]: 7, [B]: "late", "": 3, c: -1, d: null } }) }))).toEqual({ [A]: 7 });
    expect(readPracticeCursors(fakeStorage({ [OUTBOX_KEY]: JSON.stringify({ entries: [], cursors: [1] }) }))).toEqual({});
  });

  it("validates every entry on read like a remote row and drops the rest", () => {
    const good = e.chart(A, "c1", 100, 1);
    const s = fakeStorage({ [OUTBOX_KEY]: JSON.stringify({ entries: [
      good,
      { type: "chart", userId: A, record: { ...chart("c1", 100, 1), bpm: "fast" } },
      { type: "chart", userId: "", record: chart("c1", 100, 1) },
      { type: "preferences", userId: A, record: { guideLevel: "loud", updatedAt: 1 } },
      { type: "lastChart", userId: A, record: { chartId: null, updatedAt: 1 } },
      { type: "favourite", userId: A, record: { chartId: "c1", favourite: "yes", updatedAt: 1 } },
      { type: "practice", userId: A, record: { ...day("c1", "2026-09-01", 1), bpmHigh: 60 } },
      { type: "practice", userId: A, record: { ...day("c1", "2026-09-01", 1), deviceId: "" } },
      { type: "session", userId: A, record: {} },
      "nonsense",
      null,
    ] }) });
    expect(readOutbox(s)).toEqual([good]);
    expect(readOutbox(fakeStorage({ [OUTBOX_KEY]: "{broken" }))).toEqual([]);
    expect(readOutbox(fakeStorage({ [OUTBOX_KEY]: JSON.stringify([1, 2]) }))).toEqual([]);
  });

  it("accepts each record type when well formed and clamps like the local store", () => {
    expect(validateOutboxEntry({ type: "preferences", userId: A, record: { guideLevel: 250, lastChartId: "", updatedAt: 1 } }))
      .toEqual({ type: "preferences", userId: A, record: { guideLevel: 100, updatedAt: 1 } });
    expect(validateOutboxEntry({ type: "lastChart", userId: A, record: last("c1", 1) })).toEqual(e.last(A, "c1", 1));
    expect(validateOutboxEntry({ type: "chart", userId: A, record: { ...chart("c1", 999, 1), extra: true } })).toEqual(e.chart(A, "c1", 240, 1));
    expect(validateOutboxEntry({ type: "favourite", userId: A, record: fav("c1", true, 1) })).toEqual(e.fav(A, "c1", true, 1));
    expect(validateOutboxEntry({ type: "practice", userId: A, record: { ...day("c1", "2026-09-01", 2), bpmHigh: 999 } })).toEqual({ type: "practice", userId: A, record: day("c1", "2026-09-01", 2, { bpmHigh: 240 }) });
  });

  it("never throws on broken storage", () => {
    const broken: StorageLike = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("quota"); }, removeItem: () => { throw new Error("denied"); } };
    expect(readOutbox(broken)).toEqual([]);
    expect(() => writeOutbox(broken, [e.prefs(A, 1, 1)])).not.toThrow();
    expect(() => writeOutbox(broken, [])).not.toThrow();
  });
});

describe("latest write wins", () => {
  it("picks the later updatedAt and gives a tie to the remote copy", () => {
    expect(compare(chart("c", 1, 5), chart("c", 2, 4))).toBe("local");
    expect(compare(chart("c", 1, 4), chart("c", 2, 5))).toBe("remote");
    expect(compare(chart("c", 1, 5), chart("c", 2, 5))).toBe("remote");
    expect(compare(chart("c", 1, 5), null)).toBe("local");
    expect(compare(null, chart("c", 2, 5))).toBe("remote");
    expect(compare(null, null)).toBe("same");
  });

  it("reconciles a first sign-in: both sides latest wins, local only pushes, remote only applies", () => {
    const local = { preferences: prefs(40, 10), lastChart: last("here", 20), chartSettings: [chart("both-local-newer", 100, 20), chart("both-remote-newer", 100, 5), chart("local-only", 90, 7), chart("tie", 100, 9)], favourites: [fav("f-local", true, 3)] };
    const remote: SyncSnapshot = { ...empty, preferences: prefs(70, 12), lastChart: last("there", 15), chartSettings: [chart("both-local-newer", 60, 15), chart("both-remote-newer", 60, 8), chart("remote-only", 120, 1), chart("tie", 60, 9)], favourites: [fav("f-remote", true, 4)] };
    const plan = reconcile(local, remote);
    expect(plan.apply.preferences).toEqual(prefs(70, 12));
    expect(plan.push.preferences).toBeNull();
    // The last chart has its own stamp: here the device opened a chart after the account's guide level changed, so each side wins one.
    expect(plan.push.lastChart).toEqual(last("here", 20));
    expect(plan.apply.lastChart).toBeNull();
    expect(plan.push.chartSettings.map((r) => r.chartId)).toEqual(["both-local-newer", "local-only"]);
    expect(plan.apply.chartSettings.map((r) => r.chartId)).toEqual(["both-remote-newer", "tie", "remote-only"]);
    expect(plan.push.favourites).toEqual([fav("f-local", true, 3)]);
    expect(plan.apply.favourites).toEqual([fav("f-remote", true, 4)]);
  });

  it("uploads the whole local store to a brand-new account and applies everything to a fresh device", () => {
    const local = { preferences: prefs(40, 10), lastChart: last("c2", 3), chartSettings: [chart("c1", 100, 1), chart("c2", 90, 2)], favourites: [] };
    const up = reconcile(local, empty);
    expect(up.push).toEqual({ preferences: prefs(40, 10), lastChart: last("c2", 3), chartSettings: local.chartSettings, favourites: [] });
    expect(up.apply).toEqual({ preferences: null, lastChart: null, chartSettings: [], favourites: [] });
    const remote: SyncSnapshot = { ...empty, preferences: prefs(40, 10), lastChart: last("c1", 2), chartSettings: [chart("c1", 100, 1)] };
    const down = reconcile({ preferences: null, lastChart: null, chartSettings: [], favourites: [] }, remote);
    expect(down.apply).toEqual({ preferences: prefs(40, 10), lastChart: last("c1", 2), chartSettings: [chart("c1", 100, 1)], favourites: [] });
    expect(down.push).toEqual({ preferences: null, lastChart: null, chartSettings: [], favourites: [] });
    expect(down.adopt).toEqual({ preferences: null, lastChart: null, chartSettings: [], favourites: [] });
  });

  it("adopts the remote stamp, instead of pushing, when the local copy is newer only by its stamp", () => {
    // A device clock ten minutes ahead: the server clamped every stamp, so the local copies look newer but say the same thing.
    const local = { preferences: prefs(40, 600), lastChart: last("c1", 600), chartSettings: [chart("same", 100, 600), chart("changed", 104, 600)], favourites: [fav("f", true, 600)] };
    const remote: SyncSnapshot = { ...empty, preferences: prefs(40, 300), lastChart: last("c1", 300), chartSettings: [chart("same", 100, 300), chart("changed", 100, 300)], favourites: [fav("f", true, 300)] };
    const plan = reconcile(local, remote);
    expect(plan.adopt).toEqual({ preferences: prefs(40, 300), lastChart: last("c1", 300), chartSettings: [chart("same", 100, 300)], favourites: [fav("f", true, 300)] });
    expect(plan.push).toEqual({ preferences: null, lastChart: null, chartSettings: [chart("changed", 104, 600)], favourites: [] });
    expect(plan.apply).toEqual({ preferences: null, lastChart: null, chartSettings: [], favourites: [] });
  });

  it("drops queued writes the account already has a later or equal copy of, and practice rows the same device's account copy already covers", () => {
    const remote: SyncSnapshot = { ...empty, preferences: prefs(1, 10), lastChart: last("c1", 10), chartSettings: [chart("c1", 60, 10)], favourites: [fav("c1", true, 10)], practiceDays: [day("c1", "2026-09-01", 5)] };
    const entries = [e.prefs(A, 2, 9), e.prefs(A, 3, 11), e.last(A, "c2", 9), e.last(A, "c2", 11), e.chart(A, "c1", 100, 10), e.chart(A, "c1", 100, 11), e.chart(A, "c2", 100, 1), e.fav(A, "c1", false, 9), e.fav(A, "c2", true, 1), e.day(A, "c1", "2026-09-01", 3), e.day(A, "c1", "2026-09-01", 6), e.day(A, "c1", "2026-09-02", 1), e.day(A, "c1", "2026-09-01", 1, { deviceId: "d2" })];
    const { keep, stale } = dropStale(entries, remote);
    expect(stale.map(entryKey)).toEqual(["preferences", "lastChart", "chart:c1", "favourite:c1", "practice:c1:2026-09-01:d1"]);
    expect(stale.map((x) => (x.type === "practice" ? x.record.passes : x.record.updatedAt))).toEqual([9, 9, 10, 9, 3]);
    // Another device's row is never covered by d1's, however small: a different record.
    expect(keep.map(entryKey)).toEqual(["preferences", "lastChart", "chart:c1", "chart:c2", "favourite:c2", "practice:c1:2026-09-01:d1", "practice:c1:2026-09-02:d1", "practice:c1:2026-09-01:d2"]);
  });

  it("drops a queued write that says what the account already says, whatever its stamp", () => {
    const remote: SyncSnapshot = { ...empty, preferences: prefs(1, 10), lastChart: last("c1", 10), chartSettings: [chart("c1", 60, 10)], favourites: [fav("c1", true, 10)], practiceDays: [day("c1", "2026-09-01", 5, { updatedAt: 10 })] };
    const { keep, stale } = dropStale([e.prefs(A, 1, 99), e.last(A, "c1", 99), e.chart(A, "c1", 60, 99), e.chart(A, "c1", 61, 99), e.fav(A, "c1", true, 99), { type: "practice", userId: A, record: day("c1", "2026-09-01", 5, { updatedAt: 99 }) }], remote);
    expect(stale.map(entryKey)).toEqual(["preferences", "lastChart", "chart:c1", "favourite:c1", "practice:c1:2026-09-01:d1"]);
    expect(keep.map((x) => (x.type === "chart" ? x.record.bpm : null))).toEqual([61]);
  });
});

describe("practice rows merge per device instead of replacing", () => {
  const sept1 = "2026-09-01", sept2 = "2026-09-02";

  it("covers: the account's copy holds everything in mine when merging mine in changes nothing", () => {
    const theirs = day("c1", sept1, 5, { seconds: 200, bpmLow: 80, bpmHigh: 96, bpmLast: 92, lastAt: 5_000 });
    expect(coversPracticeDay(theirs, day("c1", sept1, 3, { seconds: 100, bpmLow: 84, bpmHigh: 90, bpmLast: 90, lastAt: 4_000 }))).toBe(true);
    expect(coversPracticeDay(theirs, theirs)).toBe(true);
    expect(coversPracticeDay(theirs, day("c1", sept1, 6))).toBe(false);          // more passes
    expect(coversPracticeDay(theirs, day("c1", sept1, 1, { bpmLow: 76 }))).toBe(false); // a lower tempo
    expect(coversPracticeDay(theirs, day("c1", sept1, 1, { bpmLast: 88, lastAt: 9_000 }))).toBe(false); // a later last pass
    expect(coversPracticeDay(theirs, day("c1", sept1, 1, { deviceId: "d2" }))).toBe(false); // another device's row, however small
    // The hand mark: an undo made later than the account's yes is news and is pushed; a yes the account already holds is not.
    const marked = { ...theirs, logged: true, updatedAt: 1_000 };
    expect(coversPracticeDay(marked, { ...theirs, logged: false, updatedAt: 2_000 })).toBe(false);
    expect(coversPracticeDay(marked, { ...theirs, logged: true, updatedAt: 500 })).toBe(true);
    expect(coversPracticeDay(theirs, { ...theirs, logged: true, updatedAt: 2_000 })).toBe(false); // a new mark is pushed
  });

  it("keeps two devices' rows for the same day apart: each is applied or pushed on its own, never merged into one", () => {
    const mine = day("c1", sept1, 3, { deviceId: "me", bpmLow: 80, bpmHigh: 88, bpmLast: 88, lastAt: 1_000 });
    const theirs = day("c1", sept1, 5, { deviceId: "other", bpmLow: 84, bpmHigh: 96, bpmLast: 92, lastAt: 2_000 });
    for (const [local, remote] of [[mine, theirs], [theirs, mine]] as const) {
      const plan = reconcilePracticeDays([local], [remote], true);
      expect(plan.apply).toEqual([remote]);   // stored beside the local row, as it came
      expect(plan.push).toEqual([local]);     // the account lacks the local device's row entirely
      expect(plan.apply[0]!.passes + local.passes).toBe(8); // what the screen will show: 5 and 3
      expect(reconcilePracticeDays([local], [remote], false)).toEqual({ apply: [remote], push: [] });
    }
    // Both rows already on both sides: nothing to do, in either order.
    expect(reconcilePracticeDays([mine, theirs], [theirs, mine], true)).toEqual({ apply: [], push: [] });
    // The same device's row on both sides still merges, and a re-pushed identical copy is a no-op.
    expect(reconcilePracticeDays([mine], [mine], true)).toEqual({ apply: [], push: [] });
    const grown = { ...mine, passes: 4, lastAt: 3_000 };
    expect(reconcilePracticeDays([grown], [mine], false)).toEqual({ apply: [], push: [grown] });
    expect(reconcilePracticeDays([mine], [grown], false)).toEqual({ apply: [grown], push: [] });
  });

  it("applies the merge where the local copy lacks something, pushes it where the account's copy does, and on a full pull pushes local-only days", () => {
    const local = [
      day("c1", sept1, 5, { bpmLow: 80, bpmHigh: 88, bpmLast: 88, lastAt: 1_000 }),  // both sides, each adds something
      day("c1", sept2, 2),                                                          // local only
      day("c2", sept1, 4, { bpmLow: 70, bpmHigh: 90 }),                               // both sides, local covers remote
      day("c3", sept1, 1),                                                          // both sides, remote covers local
    ];
    const remote = [
      day("c1", sept1, 3, { bpmLow: 84, bpmHigh: 96, bpmLast: 92, lastAt: 2_000 }),
      day("c2", sept1, 2, { bpmLow: 80, bpmHigh: 84 }),
      day("c3", sept1, 7),
      day("c4", sept1, 1),                                                          // remote only
    ];
    const merged = day("c1", sept1, 5, { bpmLow: 80, bpmHigh: 96, bpmLast: 92, lastAt: 2_000 });
    const full = reconcilePracticeDays(local, remote, true);
    expect(full.apply).toEqual([merged, day("c3", sept1, 7), day("c4", sept1, 1)]);
    expect(full.push).toEqual([merged, day("c2", sept1, 4, { bpmLow: 70, bpmHigh: 90 }), day("c1", sept2, 2)]);
    // From a cursor, an absent day means nothing: only what the pull returned is compared.
    const delta = reconcilePracticeDays(local, remote, false);
    expect(delta.apply).toEqual(full.apply);
    expect(delta.push).toEqual([merged, day("c2", sept1, 4, { bpmLow: 70, bpmHigh: 90 })]);
    // The same day from two devices in either order lands on the same merged row.
    const a = day("c1", sept1, 5, { bpmLow: 80, bpmHigh: 88, bpmLast: 88, lastAt: 1_000 }), b = day("c1", sept1, 3, { bpmLow: 84, bpmHigh: 96, bpmLast: 92, lastAt: 2_000 });
    expect(reconcilePracticeDays([a], [b], true).apply).toEqual(reconcilePracticeDays([b], [a], true).apply);
    expect(reconcilePracticeDays([], [], true)).toEqual({ apply: [], push: [] });
  });
});

describe("backoff and failures", () => {
  it("doubles from two seconds and caps at five minutes", () => {
    expect([0, 1, 2, 3, 4].map((n) => backoffDelay(n))).toEqual([2_000, 4_000, 8_000, 16_000, 32_000]);
    expect(backoffDelay(7)).toBe(256_000);
    expect(backoffDelay(8)).toBe(BACKOFF_CAP_MS);
    expect(backoffDelay(1000)).toBe(BACKOFF_CAP_MS);
    expect(backoffDelay(-3)).toBe(BACKOFF_BASE_MS);
    expect(backoffDelay(2, 100, 250)).toBe(250);
  });

  it("maps each failure kind to what the controller does", () => {
    expect(failurePlan("offline", false)).toBe("wait_offline");
    expect(failurePlan("unauthorized", false)).toBe("refresh");
    expect(failurePlan("unauthorized", true)).toBe("wait_error");
    expect(failurePlan("forbidden", false)).toBe("drop");
    expect(failurePlan("signed_out", false)).toBe("sign_out");
    expect(failurePlan("unknown", false)).toBe("wait_error");
  });
});

// The drummer's own charts: one slot per chart id, sent one at a time, latest write wins with the deletion carried along.

const doc = (id: string, title: string, updatedAt: number, deletedAt: number | null = null): PrivateChartRecord =>
  ({ id, title, chart: newChartDocument(id, title), rightsSource: "original", updatedAt, deletedAt });
const docEntry = (userId: string, id: string, title: string, at: number, deletedAt: number | null = null): OutboxEntry =>
  ({ type: "chartDoc", userId, record: doc(id, title, at, deletedAt) });
const C1 = "11111111-0000-0000-0000-000000000001";
const C2 = "22222222-0000-0000-0000-000000000002";

describe("own charts in the outbox", () => {
  it("keeps one slot per chart id, and a deletion replaces the save queued before it", () => {
    let q: Outbox = [];
    q = enqueue(q, docEntry(A, C1, "First", 1));
    q = enqueue(q, docEntry(A, C2, "Other", 1));
    q = enqueue(q, docEntry(A, C1, "First", 2, 2));
    expect(q.map(entryKey)).toEqual([`chartDoc:${C1}`, `chartDoc:${C2}`]);
    expect((q[0]!.record as PrivateChartRecord).deletedAt).toBe(2);
  });

  it("stays out of the batched pushes and comes back from chartEntries, since each one is its own call", () => {
    const q = [docEntry(A, C1, "First", 1), e.chart(A, "c1", 100, 1), docEntry(A, C2, "Other", 1)];
    expect(batches(q).map((b) => b.type)).toEqual(["chart"]);
    expect(chartEntries(q).map((x) => x.record.id)).toEqual([C1, C2]);
  });

  it("round-trips through storage and drops an entry whose chart fails the rules", () => {
    const s = fakeStorage();
    const q = [docEntry(A, C1, "First", 1), docEntry(B, C2, "Other", 2, 2)];
    writeOutbox(s, q);
    expect(readOutbox(s)).toEqual(q);
    const broken = doc(C1, "Broken", 3);
    broken.chart.bars[0]!.voices[0]!.events = [];
    expect(validateOutboxEntry({ type: "chartDoc", userId: A, record: broken })).toBeNull();
    expect(validateOutboxEntry({ type: "chartDoc", userId: A, record: doc(C1, "Fine", 3) })).not.toBeNull();
  });

  it("keeps the chart cursors beside the practice ones and removes the key when everything is empty", () => {
    const s = fakeStorage();
    writeOutbox(s, [], { [A]: 7 }, { [A]: 9 });
    expect(readPracticeCursors(s)).toEqual({ [A]: 7 });
    expect(readChartCursors(s)).toEqual({ [A]: 9 });
    writeOutbox(s, [], {}, {});
    expect(OUTBOX_KEY in s.data).toBe(false);
    expect(readChartCursors(s)).toEqual({});
  });
});

describe("reconcileCharts", () => {
  it("applies the newer remote copy, pushes the newer local one and gives a tie to the account", () => {
    const plan = reconcileCharts(
      [doc(C1, "Here, newer", 5), doc(C2, "Here, older", 1)],
      [doc(C1, "Account, older", 4), doc(C2, "Account, newer", 3)],
      true,
    );
    expect(plan.push.map((r) => r.title)).toEqual(["Here, newer"]);
    expect(plan.apply.map((r) => r.title)).toEqual(["Account, newer"]);
    const tie = reconcileCharts([doc(C1, "Here", 5)], [doc(C1, "Account", 5)], true);
    expect(tie.apply.map((r) => r.title)).toEqual(["Account"]);
    expect(tie.push).toEqual([]);
  });

  it("applies a chart only the account has, and pushes one only this device has when the list was a whole one", () => {
    const full = reconcileCharts([doc(C1, "Only here", 5)], [doc(C2, "Only there", 1)], true);
    expect(full.push.map((r) => r.id)).toEqual([C1]);
    expect(full.apply.map((r) => r.id)).toEqual([C2]);
    // From a cursor, a chart the list did not return means nothing: only queued writes carry local changes.
    const partial = reconcileCharts([doc(C1, "Only here", 5)], [doc(C2, "Only there", 1)], false);
    expect(partial.push).toEqual([]);
    expect(partial.apply.map((r) => r.id)).toEqual([C2]);
  });

  it("adopts the account's stamp for a chart it already agrees with, instead of pushing it for ever", () => {
    const local = doc(C1, "Same", 9_000);
    const remote = doc(C1, "Same", 5_000);
    // The document came back through the database with its keys in another order; it is still the same chart.
    remote.chart = JSON.parse(JSON.stringify({ bars: local.chart.bars, id: local.chart.id, title: local.chart.title, rights: local.chart.rights, tempo: local.chart.tempo, timeSignature: local.chart.timeSignature, schemaVersion: "1.0" }));
    const plan = reconcileCharts([local], [remote], true);
    expect(plan.push).toEqual([]);
    expect(plan.adopt.map((r) => r.updatedAt)).toEqual([5_000]);
  });

  it("settles a deletion by the same rule: the later write wins, whichever side deleted", () => {
    const deletedThere = reconcileCharts([doc(C1, "Here", 5)], [doc(C1, "Here", 7, 7)], true);
    expect(deletedThere.apply.map((r) => r.deletedAt)).toEqual([7]);
    const deletedHere = reconcileCharts([doc(C1, "Here", 8, 8)], [doc(C1, "Here", 7)], true);
    expect(deletedHere.push.map((r) => r.deletedAt)).toEqual([8]);
  });
});

describe("dropStale for own charts", () => {
  it("drops a queued chart the account already holds at the same or a later stamp, and keeps the rest", () => {
    const entries = [docEntry(A, C1, "Old", 1), docEntry(A, C2, "Newer here", 9)];
    const { keep, stale } = dropStale(entries, empty, [doc(C1, "Old", 3), doc(C2, "Older there", 2)]);
    expect(stale.map((x) => (x.record as PrivateChartRecord).id)).toEqual([C1]);
    expect(keep.map((x) => (x.record as PrivateChartRecord).id)).toEqual([C2]);
    // Without a chart list nothing is covered, so a first sign-in still uploads what is queued.
    expect(dropStale(entries, empty).stale).toEqual([]);
  });
});

describe("what an HTTP status means to the queue", () => {
  it("drops the row cap's refusal instead of retrying it forever", () => {
    // The trigger raises P0001, which PostgREST returns as 400. This used to read as
    // "unknown", which waits and retries, so an account at its cap blocked its own
    // queue permanently while the app showed an ordinary waiting state.
    expect(httpErrorKind(400)).toBe("forbidden");
    expect(failurePlan(httpErrorKind(400), false)).toBe("drop");
  });

  it("waits on a rate limit rather than losing the write", () => {
    expect(httpErrorKind(429)).toBe("busy");
    expect(failurePlan(httpErrorKind(429), false)).toBe("wait_error");
    expect(failurePlan(httpErrorKind(408), false)).toBe("wait_error");
  });

  it("keeps the kinds the queue already relied on", () => {
    expect(httpErrorKind(undefined)).toBe("offline");
    expect(httpErrorKind(401)).toBe("unauthorized");
    expect(httpErrorKind(403)).toBe("forbidden");
    expect(httpErrorKind(500)).toBe("unknown");
    expect(failurePlan(httpErrorKind(500), false)).toBe("wait_error");
  });

  it("drops the other refusals a chart write can earn", () => {
    // An oversized body (413, the API's new cap), a chart that failed validation (422),
    // and an id another account holds (409). None of them get better by being retried.
    for (const status of [409, 413, 422, 404]) expect(httpErrorKind(status)).toBe("forbidden");
  });
});
