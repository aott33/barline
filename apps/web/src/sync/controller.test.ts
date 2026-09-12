import { describe, it, expect, afterEach } from "vitest";
import { OUTBOX_KEY } from "./engine";
import { DEVICE_KEY, FAVOURITES_KEY, LAST_CHART_KEY, PRACTICE_KEY, PREFS_KEY, STORAGE_KEY, applyRemoteChartSettings, defaultSettings, deviceId, isFavourite, listChartRecords, listPracticeDays, loadGlobalSettings, loadSettings, readDeviceAccount, readFavouriteRecord, readLastChartRecord, readPracticeDay, readPracticeDays, recordPass, saveGlobalSettings, saveSettings, setFavourite, subscribeSettings, DEFAULT_GLOBAL, localDay, type PracticeDayRecord, type SettingsChange, type StorageLike } from "../settings";
import { importDataFile } from "./dataFile";
import type { BarMeter } from "../chart/loop";
import { deleteMyChart, listMyCharts, newChartDocument, readMyChartRecord, saveMyChart } from "../myCharts";
import { FakeAuthBackend, FakeSyncBackend, fakeTokenFor } from "./fakeBackend";
import { CODE_TTL_MS, READ_SHEET_OFFLINE, SIGNIN_KEY, createAccountController, type AccountController, type ControllerDeps, type EventsLike } from "./controller";
import type { PhotoReading } from "../photo/reading";

/**
 * The controller against the fakes, with an injected clock and timers. Time
 * only moves when a test says so, and every backend call is on the fakes'
 * call logs, so "nothing was sent" is a real assertion.
 */

function fakeStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data = { ...initial };
  return { data, getItem: (k) => (k in data ? data[k]! : null), setItem: (k, v) => { data[k] = v; }, removeItem: (k) => { delete data[k]; } };
}

/** Lets promise chains settle: the fakes answer in microtasks, one macrotask drains them all. */
const settle = () => new Promise<void>((r) => setTimeout(r, 0));

function fakeTime(start = 1_700_000_000_000) {
  let now = start;
  let ids = 0;
  const due = new Map<number, { at: number; fn: () => void }>();
  return {
    clock: () => now,
    timers: {
      setTimeout(fn: () => void, ms: number) { const h = ++ids; due.set(h, { at: now + ms, fn }); return h; },
      clearTimeout(h: unknown) { due.delete(h as number); },
    },
    /** Move forward, firing timers in order and letting each one's promises settle. */
    async advance(ms: number) {
      const end = now + ms;
      for (;;) {
        const next = [...due.entries()].filter(([, t]) => t.at <= end).sort((x, y) => x[1].at - y[1].at)[0];
        if (!next) break;
        now = next[1].at;
        due.delete(next[0]);
        next[1].fn();
        await settle();
      }
      now = end;
    },
    pending: () => [...due.values()].map((t) => t.at - now).sort((x, y) => x - y),
  };
}

function fakeEvents(): EventsLike & { fire(type: string): void } {
  const map = new Map<string, Set<() => void>>();
  return {
    addEventListener(type, l) { (map.get(type) ?? map.set(type, new Set()).get(type)!).add(l); },
    removeEventListener(type, l) { map.get(type)?.delete(l); },
    fire(type) { for (const l of map.get(type) ?? []) l(); },
  };
}

const defaults = defaultSettings(84, false);
const EMAIL = "drummer@example.com";

function harness(overrides: Partial<ControllerDeps> & { initial?: Record<string, string>; start?: number } = {}) {
  const data = new FakeSyncBackend();
  const auth = new FakeAuthBackend(data);
  const storage = fakeStorage(overrides.initial);
  const time = fakeTime(overrides.start);
  const windowEvents = fakeEvents();
  const documentEvents = fakeEvents();
  let isOnline = true, isVisible = true;
  const reports: string[] = [];
  const controller = createAccountController({
    auth, data, storage, clock: time.clock, timers: time.timers,
    online: () => isOnline, visible: () => isVisible, windowEvents, documentEvents,
    report: (m) => { reports.push(m); },
    ...overrides,
  });
  live.push(controller);
  const signIn = async (email = EMAIL) => {
    controller.actions.setEmail(email);
    await controller.actions.requestCode();
    await controller.actions.verifyCode(auth.code);
    await settle();
    return controller.getState().user!;
  };
  /** Answers the shared-device question with Keep and upload, and waits for the first sync it starts. */
  const keep = async () => {
    await controller.actions.keepLocalData();
    await settle();
  };
  return {
    data, auth, storage, time, windowEvents, documentEvents, controller, reports, signIn, keep,
    setOnline(v: boolean) { isOnline = v; }, setVisible(v: boolean) { isVisible = v; },
    state: () => controller.getState(),
    settingsAt: (chartId: string) => JSON.parse(storage.data[STORAGE_KEY] ?? "{}")[chartId],
  };
}

const live: AccountController[] = [];
afterEach(() => { for (const c of live.splice(0)) c.dispose(); });

describe("signed out", () => {
  it("makes no backend call: not on creation, not on start, not on a local write", async () => {
    const h = harness();
    expect(h.auth.calls).toEqual([]); // creating the controller touches nothing
    h.controller.start();
    await settle();
    expect(h.auth.calls).toEqual(["getUser"]); // the stored session lookup, which the adapter answers without the client
    expect(h.state()).toMatchObject({ status: "signed_out", user: null, sync: "off", lastSyncedAt: null });
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    saveGlobalSettings(h.storage, { ...DEFAULT_GLOBAL, guideLevel: 40 }, h.time.clock);
    await h.time.advance(10_000);
    h.windowEvents.fire("online");
    h.documentEvents.fire("visibilitychange");
    await h.controller.actions.syncNow();
    expect(h.data.calls).toEqual([]);
    expect(h.controller.outbox()).toEqual([]);
    expect(OUTBOX_KEY in h.storage.data).toBe(false);
  });

  it("starts signed in when the auth backend already has a session, and reports one start per page", async () => {
    const h = harness();
    h.auth.setUser({ id: "u1", email: EMAIL });
    h.controller.start();
    h.controller.start();
    await settle();
    expect(h.state()).toMatchObject({ status: "signed_in", user: { id: "u1" }, sync: "idle" });
    expect(h.auth.calls).toEqual(["getUser"]);
  });
});

describe("sign-in flow", () => {
  it("asks for an email, sends a code, rejects a wrong code, accepts the right one and uploads the local store", async () => {
    const h = harness();
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100, loop: { a: 1, b: 2 } }, () => 5_000);
    saveGlobalSettings(h.storage, { ...DEFAULT_GLOBAL, guideLevel: 40, lastChartId: "c1" }, () => 6_000);
    h.controller.start();
    await settle();

    await h.controller.actions.requestCode();
    expect(h.state()).toMatchObject({ status: "signed_out", error: "Enter your email address." });
    h.controller.actions.setEmail(EMAIL);
    expect(h.state()).toMatchObject({ email: EMAIL, error: null }); // synchronous: the field is controlled by this state
    const sending = h.controller.actions.requestCode();
    expect(h.state().status).toBe("sending");
    await sending;
    expect(h.state().status).toBe("code_sent");
    expect(h.auth.pending).toBe(EMAIL);

    await h.controller.actions.verifyCode("000000");
    expect(h.state()).toMatchObject({ status: "code_sent", error: "That code did not work. Check it, or ask for a new one." });
    await h.controller.actions.verifyCode(" 123456 ");
    await settle();
    await h.keep(); // the device already held data: the first sign-in asks, and the test keeps it
    const user = h.state().user!;
    expect(h.state()).toMatchObject({ status: "signed_in", sync: "idle", lastSyncedAt: h.time.clock(), error: null });
    expect(user.email).toBe(EMAIL);

    // A brand-new account: pull found nothing, so the local store went up.
    const rows = h.data.rowsFor(user.id);
    expect(rows.preferences).toEqual({ guideLevel: 40, updatedAt: 6_000 });
    expect(rows.lastChart).toEqual({ chartId: "c1", updatedAt: 6_000 });
    expect(rows.chartSettings).toEqual([{ chartId: "c1", loop: { a: 1, b: 2 }, bpm: 100, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 5_000 }]);
    expect(h.data.calls).toEqual(["pullAll", "listCharts", "pushPreferences", "pushLastChart", "pushChartSettings"]);
    expect(h.controller.outbox()).toEqual([]);
    // Local settings were not touched.
    expect(h.settingsAt("c1").bpm).toBe(100);
  });

  it("goes back from the code form and reports offline while requesting a code", async () => {
    const h = harness();
    h.controller.start();
    h.controller.actions.setEmail(EMAIL);
    await h.controller.actions.requestCode();
    h.controller.actions.cancelCode();
    expect(h.state()).toMatchObject({ status: "signed_out", email: EMAIL, error: null });
    h.auth.setOffline(true);
    await h.controller.actions.requestCode();
    expect(h.state()).toMatchObject({ status: "signed_out", error: "You seem to be offline. Try again when you are back on the network." });
  });

  it("says a code was just sent when the address is rate limited, rather than blaming the address", async () => {
    // Supabase allows one code email per address about a minute apart and answers 429. That used
    // to read as an unknown failure, so the screen said "Check the address", which was the one
    // thing that was not wrong.
    const h = harness();
    h.controller.start();
    h.controller.actions.setEmail(EMAIL);
    h.auth.rateLimited = true;
    await h.controller.actions.requestCode();
    expect(h.state()).toMatchObject({ status: "signed_out", error: "A code was just sent. Wait a moment, then ask for another." });
  });

  it("reconciles on first sign-in: newer remote records are applied and notified as remote, newer local ones pushed", async () => {
    const h = harness();
    const changes: SettingsChange[] = [];
    const unsub = subscribeSettings((c) => { changes.push(c); });
    try {
      saveSettings(h.storage, "older-here", { ...defaults, bpm: 100 }, () => 1_000);
      saveSettings(h.storage, "newer-here", { ...defaults, bpm: 100 }, () => 9_000);
      saveGlobalSettings(h.storage, { ...DEFAULT_GLOBAL, guideLevel: 40 }, () => 1_000);
      h.data.signIn({ id: "u1", email: EMAIL });
      await h.data.pushChartSettings([
        { chartId: "older-here", bpm: 60, loop: null, countMode: "counts", countIn: false, counts: true, barNumbers: false, updatedAt: 2_000 },
        { chartId: "newer-here", bpm: 60, loop: null, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 2_000 },
        { chartId: "remote-only", bpm: 120, loop: { a: 0, b: 3 }, countMode: "click", countIn: true, counts: false, barNumbers: true, updatedAt: 3_000 },
      ], "u1");
      await h.data.pushPreferences({ guideLevel: 70, updatedAt: 2_000 }, "u1");
      await h.data.pushLastChart({ chartId: "remote-only", updatedAt: 2_000 }, "u1");
      h.data.signOut();
      h.data.calls.length = 0;
      changes.length = 0;

      h.controller.start();
      h.auth.setUser({ id: "u1", email: EMAIL });
      await settle();
      await h.keep(); // the device already held data: the first sign-in asks, and the test keeps it

      expect(h.settingsAt("older-here")).toMatchObject({ bpm: 60, countMode: "counts", updatedAt: 2_000 });
      expect(h.settingsAt("newer-here")).toMatchObject({ bpm: 100, updatedAt: 9_000 });
      expect(h.settingsAt("remote-only")).toMatchObject({ bpm: 120, loop: { a: 0, b: 3 }, updatedAt: 3_000 });
      expect(JSON.parse(h.storage.data[PREFS_KEY]!)).toEqual({ guideLevel: 70, updatedAt: 2_000 });
      expect(JSON.parse(h.storage.data[LAST_CHART_KEY]!)).toEqual({ chartId: "remote-only", updatedAt: 2_000 });
      expect(changes).toEqual([
        { kind: "global", source: "remote" },
        { kind: "lastChart", source: "remote" },
        { kind: "chart", chartId: "older-here", source: "remote" },
        { kind: "chart", chartId: "remote-only", source: "remote" },
      ]);
      expect(h.data.rowsFor("u1").chartSettings.find((r) => r.chartId === "newer-here")).toMatchObject({ bpm: 100, updatedAt: 9_000 });
      expect(h.data.calls).toEqual(["pullAll", "listCharts", "pushChartSettings"]);
    } finally {
      unsub();
    }
  });
});

describe("local writes", () => {
  it("queues each save tagged with the user, coalesces a burst, and flushes two seconds after the last write", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    h.data.calls.length = 0;

    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    await h.time.advance(1_000);
    saveSettings(h.storage, "c1", { ...defaults, bpm: 104 }, h.time.clock);
    saveGlobalSettings(h.storage, { ...DEFAULT_GLOBAL, guideLevel: 40 }, h.time.clock);
    expect(h.controller.outbox().map((e) => [e.type, e.userId])).toEqual([["chart", user.id], ["preferences", user.id]]);
    expect(JSON.parse(h.storage.data[OUTBOX_KEY]!).entries).toHaveLength(2);
    expect(h.data.calls).toEqual([]);
    await h.time.advance(1_500); // 1.5 s after the last write: the debounce restarted
    expect(h.data.calls).toEqual([]);
    await h.time.advance(500);
    expect(h.data.calls).toEqual(["pushChartSettings", "pushPreferences", "pullAll", "listCharts"]); // push, then pull
    expect(h.data.rowsFor(user.id).chartSettings[0]).toMatchObject({ chartId: "c1", bpm: 104 });
    expect(h.data.rowsFor(user.id).preferences).toMatchObject({ guideLevel: 40 });
    expect(h.controller.outbox()).toEqual([]);
    expect(OUTBOX_KEY in h.storage.data).toBe(false);
    expect(h.state()).toMatchObject({ sync: "idle", lastSyncedAt: h.time.clock() });
  });

  it("ignores remote-sourced changes and a re-save of unchanged content; a device-only change still notifies", async () => {
    const h = harness();
    h.controller.start();
    await h.signIn();
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    expect(h.controller.outbox()).toHaveLength(1);
    await h.time.advance(2_500);
    expect(h.controller.outbox()).toEqual([]);
    // The bridge applying a remote record notifies with source remote, which must not re-queue.
    const remoteStamp = h.time.clock() + 5;
    applyRemoteChartSettings(h.storage, { chartId: "c1", bpm: 90, loop: null, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: remoteStamp });
    expect(h.controller.outbox()).toEqual([]);
    // A screen re-saving what it just loaded from that remote apply is not a local write either: nothing is queued.
    saveGlobalSettings(h.storage, DEFAULT_GLOBAL, h.time.clock);
    await h.time.advance(2_500);
    expect(h.controller.outbox()).toEqual([]);
    saveSettings(h.storage, "c1", { ...defaults, bpm: 90 }, h.time.clock);
    saveGlobalSettings(h.storage, DEFAULT_GLOBAL, h.time.clock);
    expect(h.controller.outbox()).toEqual([]);
    // A device-only field changing is still a change the screens may care about, so it notifies; the queued record is the unchanged one.
    saveSettings(h.storage, "c1", { ...defaults, bpm: 90, labels: true }, h.time.clock);
    expect(h.controller.outbox().map((e) => (e.type === "chart" ? [e.record.bpm, e.record.updatedAt] : null))).toEqual([[90, remoteStamp]]);
  });

  it("adopts the server's clamped stamp when the device clock runs ahead, instead of re-pushing the same record on every flush", async () => {
    const h = harness();
    // The server clock is ten minutes behind this device; its trigger clamps stamps to five minutes past its own time.
    h.data.clampStamps(() => h.time.clock() - 600_000);
    h.controller.start();
    const user = await h.signIn();
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    saveGlobalSettings(h.storage, { ...DEFAULT_GLOBAL, guideLevel: 40 }, h.time.clock);
    const written = h.time.clock();
    await h.time.advance(2_500);
    const clamped = written + 2_000 - 300_000; // the flush ran two seconds after the write, at the server's now plus five minutes
    expect(h.data.rowsFor(user.id).chartSettings[0]).toMatchObject({ bpm: 100, updatedAt: clamped });
    // The pull after the push saw a local copy "newer" by its stamp only: the device took the server's stamp and queued nothing.
    expect(h.settingsAt("c1")).toMatchObject({ bpm: 100, updatedAt: clamped });
    expect(JSON.parse(h.storage.data[PREFS_KEY]!)).toMatchObject({ guideLevel: 40, updatedAt: clamped });
    expect(h.controller.outbox()).toEqual([]);
    h.data.calls.length = 0;
    await h.controller.actions.syncNow();
    await h.controller.actions.syncNow();
    expect(h.data.calls).toEqual(["pullAll", "listCharts", "pullAll", "listCharts"]); // and nothing is pushed again
    // A real change still goes up, with its own (clamped) stamp.
    await h.time.advance(60_000);
    saveSettings(h.storage, "c1", { ...defaults, bpm: 104 }, h.time.clock);
    const changed = h.time.clock();
    await h.time.advance(2_500);
    expect(h.data.rowsFor(user.id).chartSettings[0]).toMatchObject({ bpm: 104, updatedAt: changed + 2_000 - 300_000 });
    expect(h.settingsAt("c1")).toMatchObject({ bpm: 104, updatedAt: changed + 2_000 - 300_000 });
    expect(h.controller.outbox()).toEqual([]);
  });
});

describe("network trouble", () => {
  it("offline keeps the queue and shows offline; the online event flushes it", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    h.data.calls.length = 0;
    h.setOnline(false);
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    await h.time.advance(2_500);
    expect(h.state().sync).toBe("offline");
    expect(h.data.calls).toEqual([]); // the device knows it is offline: zero calls
    expect(h.controller.outbox()).toHaveLength(1);
    h.setOnline(true);
    h.windowEvents.fire("online");
    await settle();
    expect(h.data.calls).toEqual(["pushChartSettings", "pullAll", "listCharts"]);
    expect(h.data.rowsFor(user.id).chartSettings[0]).toMatchObject({ bpm: 100 });
    expect(h.state()).toMatchObject({ sync: "idle", lastSyncedAt: h.time.clock() });
    expect(h.time.pending()).toEqual([]); // the retry the offline branch had set is gone
  });

  it("while the device says offline, retries with backoff anyway, for a device that never fires the online event", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    h.data.calls.length = 0;
    h.setOnline(false);
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    await h.time.advance(2_000);
    expect(h.state().sync).toBe("offline");
    expect(h.time.pending()).toEqual([2_000]);
    await h.time.advance(2_000);
    expect(h.data.calls).toEqual([]); // still offline: still no call
    expect(h.time.pending()).toEqual([4_000]);
    for (let i = 0; i < 12; i++) await h.time.advance(h.time.pending()[0]!);
    expect(h.time.pending()).toEqual([300_000]); // capped
    h.setOnline(true); // the network is back but no event arrives
    await h.time.advance(300_000);
    expect(h.data.calls).toEqual(["pushChartSettings", "pullAll", "listCharts"]);
    expect(h.data.rowsFor(user.id).chartSettings[0]).toMatchObject({ bpm: 100 });
    expect(h.state().sync).toBe("idle");
    expect(h.time.pending()).toEqual([]);
  });

  it("backs off from two seconds, doubling, when the backend is unreachable, and recovers", async () => {
    const h = harness();
    h.controller.start();
    await h.signIn();
    h.data.setOffline(true);
    h.data.calls.length = 0;
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    await h.time.advance(2_000);
    expect(h.data.calls).toEqual(["pushChartSettings"]);
    expect(h.state().sync).toBe("offline");
    expect(h.time.pending()).toEqual([2_000]);
    await h.time.advance(2_000);
    expect(h.data.calls).toEqual(["pushChartSettings", "pushChartSettings"]);
    expect(h.time.pending()).toEqual([4_000]);
    await h.time.advance(4_000);
    expect(h.time.pending()).toEqual([8_000]);
    expect(h.controller.outbox()).toHaveLength(1);
    h.data.setOffline(false);
    await h.time.advance(8_000);
    expect(h.state().sync).toBe("idle");
    expect(h.controller.outbox()).toEqual([]);
    expect(h.time.pending()).toEqual([]);
  });

  it("an unknown failure shows error and retries with backoff; the cap is five minutes", async () => {
    const h = harness();
    h.controller.start();
    await h.signIn();
    h.data.failWith(500);
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    await h.time.advance(2_000);
    expect(h.state().sync).toBe("error");
    for (let i = 0; i < 12; i++) await h.time.advance(h.time.pending()[0]!);
    expect(h.time.pending()).toEqual([300_000]);
    expect(h.controller.outbox()).toHaveLength(1);
  });

  it("a 401 refreshes the session and retries once; a session the server has dropped signs out", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    h.data.calls.length = 0;
    h.auth.calls.length = 0;
    h.data.failWith(401, { times: 1 });
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    await h.time.advance(2_000);
    expect(h.auth.calls).toEqual(["refresh"]); // a real refresh, not a look at the stored session
    expect(h.data.calls).toEqual(["pushChartSettings", "pushChartSettings", "pullAll", "listCharts"]);
    expect(h.data.rowsFor(user.id).chartSettings).toHaveLength(1);
    expect(h.state().sync).toBe("idle");

    h.data.failWith(401);
    h.auth.failRefresh(true); // the server no longer knows the session
    saveSettings(h.storage, "c2", { ...defaults, bpm: 90 }, h.time.clock);
    await h.time.advance(2_000);
    expect(h.state()).toMatchObject({ status: "signed_out", sync: "off", error: "You were signed out. Sign in again to keep syncing." });
    expect(h.controller.outbox()).toHaveLength(1); // kept for the next sign-in
    expect(h.time.pending()).toEqual([]); // no retry loop for a dead session
  });

  it("a 401 while the refresh cannot reach the server waits as offline; a 401 that outlives the refresh backs off", async () => {
    const h = harness();
    h.controller.start();
    await h.signIn();
    h.data.failWith(401);
    h.auth.setOffline(true);
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    await h.time.advance(2_000);
    expect(h.state()).toMatchObject({ status: "signed_in", sync: "offline" });
    expect(h.time.pending()).toEqual([2_000]);
    h.auth.setOffline(false); // the refresh works but the data call still says 401: a server-side problem, retried with backoff
    await h.time.advance(2_000);
    expect(h.state()).toMatchObject({ status: "signed_in", sync: "error" });
    expect(h.time.pending()).toEqual([4_000]);
    expect(h.controller.outbox()).toHaveLength(1);
  });

  it("a 403 drops that write, reports it, and the rest of the flush goes on", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    h.data.failWith(403, { methods: ["pushPreferences"] });
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    saveGlobalSettings(h.storage, { ...DEFAULT_GLOBAL, guideLevel: 40 }, h.time.clock);
    await h.time.advance(2_000);
    expect(h.controller.outbox()).toEqual([]);
    expect(h.reports).toHaveLength(1);
    expect(h.reports[0]).toMatch(/dropped 1 preferences/);
    expect(h.state()).toMatchObject({ sync: "idle", error: "Some changes could not be saved to your account." });
    expect(h.data.rowsFor(user.id).chartSettings).toHaveLength(1);
    expect(h.data.rowsFor(user.id).preferences).toBeNull();
    expect(h.time.pending()).toEqual([]); // nothing to retry
    await h.controller.actions.syncNow();
    expect(h.state().error).toBeNull(); // the next action clears the message
    expect(h.reports).toHaveLength(1); // the refused record is not queued again by the pull
  });

  it("flushes when the page becomes visible and once more after a flush that was asked for mid-flight", async () => {
    const h = harness();
    h.controller.start();
    await h.signIn();
    h.data.calls.length = 0;
    h.setVisible(false);
    h.documentEvents.fire("visibilitychange");
    await settle();
    expect(h.data.calls).toEqual([]);
    h.setVisible(true);
    h.documentEvents.fire("visibilitychange");
    await settle();
    expect(h.data.calls).toEqual(["pullAll", "listCharts"]);
    h.data.calls.length = 0;
    const first = h.controller.actions.syncNow();
    const second = h.controller.actions.syncNow();
    await Promise.all([first, second]);
    await settle();
    expect(h.data.calls).toEqual(["pullAll", "listCharts", "pullAll", "listCharts"]);
  });
});

describe("a user switch during a flush", () => {
  it("never files the first user's queued write under the second, and keeps it queued for its owner", async () => {
    const h = harness();
    h.controller.start();
    const a = await h.signIn("a@example.com");
    h.data.calls.length = 0;
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    h.data.setDelay(50); // real milliseconds: the push is in flight when the user changes
    await h.time.advance(2_000);
    expect(h.data.calls).toEqual(["pushChartSettings"]);
    const b = { id: "user-b", email: "b@example.com" };
    h.auth.setUser(b); // another tab, or a quick sign-out and sign-in as someone else
    h.data.setDelay(10_000); // B's own flush must not land during this test
    await new Promise((r) => setTimeout(r, 80));
    expect(h.data.rowsFor(b.id).chartSettings).toEqual([]);
    expect(h.data.rowsFor(a.id).chartSettings).toEqual([]);
    expect(h.controller.outbox()).toEqual([expect.objectContaining({ type: "chart", userId: a.id })]);
    expect(h.state()).toMatchObject({ status: "signed_in", user: { id: b.id }, error: null });
  });

  it("does not apply the first user's pull under the second, nor report a session that ended on purpose", async () => {
    const h = harness();
    h.controller.start();
    const a = await h.signIn("a@example.com");
    h.data.signIn(a);
    await h.data.pushChartSettings([{ chartId: "from-a", bpm: 66, loop: null, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 1 }], a.id);
    h.data.setDelay(50);
    const flushing = h.controller.actions.syncNow(); // pullAll in flight
    await h.controller.actions.signOut();
    expect(h.state()).toMatchObject({ status: "signed_out", error: null });
    await flushing;
    await new Promise((r) => setTimeout(r, 80));
    expect(h.state()).toMatchObject({ status: "signed_out", error: null, sync: "off" }); // no "You were signed out" for a deliberate sign-out
    expect(h.settingsAt("from-a")).toBeUndefined(); // A's rows were never written to the device after the sign-out
  });
});

describe("the code step survives a reload", () => {
  it("remembers the address and the code form under barline.signin.v1 for ten minutes, and clears it on sign-in", async () => {
    const h = harness();
    h.controller.start();
    h.controller.actions.setEmail(EMAIL);
    await h.controller.actions.requestCode();
    expect(JSON.parse(h.storage.data[SIGNIN_KEY]!)).toEqual({ email: EMAIL, codeSentAt: h.time.clock() });
    h.controller.dispose();

    // The installed app was evicted while the user read the email; a fresh controller comes back to the code form.
    const again = harness({ initial: h.storage.data, clock: () => h.time.clock() + CODE_TTL_MS - 1 });
    again.controller.start();
    await settle();
    expect(again.state()).toMatchObject({ status: "code_sent", email: EMAIL });
    await again.controller.actions.verifyCode(again.auth.code); // the fake keeps the pending address across controllers? no: ask again
    expect(again.state().status).toBe("code_sent"); // the wrong-code path: the fake had no pending code for this address
    await again.controller.actions.requestCode();
    await again.controller.actions.verifyCode(again.auth.code);
    await settle();
    expect(again.state().status).toBe("signed_in");
    expect(SIGNIN_KEY in again.storage.data).toBe(false);
  });

  it("forgets it after ten minutes, on Use a different email, and when a session is already stored", async () => {
    const h = harness();
    h.controller.start();
    h.controller.actions.setEmail(EMAIL);
    await h.controller.actions.requestCode();
    h.controller.dispose();

    const late = harness({ initial: h.storage.data, clock: () => h.time.clock() + CODE_TTL_MS });
    late.controller.start();
    await settle();
    expect(late.state()).toMatchObject({ status: "signed_out", email: "" });
    expect(SIGNIN_KEY in late.storage.data).toBe(false);

    const back = harness();
    back.controller.start();
    back.controller.actions.setEmail(EMAIL);
    await back.controller.actions.requestCode();
    back.controller.actions.cancelCode();
    expect(SIGNIN_KEY in back.storage.data).toBe(false);

    const stored = harness({ initial: { [SIGNIN_KEY]: JSON.stringify({ email: EMAIL, codeSentAt: 1_700_000_000_000 }) } });
    stored.auth.setUser({ id: "u1", email: EMAIL });
    stored.controller.start();
    await settle();
    expect(stored.state().status).toBe("signed_in");
    expect(SIGNIN_KEY in stored.storage.data).toBe(false);

    const corrupt = harness({ initial: { [SIGNIN_KEY]: "{not json" } });
    corrupt.controller.start();
    await settle();
    expect(corrupt.state().status).toBe("signed_out");
    expect(SIGNIN_KEY in corrupt.storage.data).toBe(false);
  });
});

describe("two users on one device", () => {
  it("quarantines the first user's queued writes while the second is signed in, and sends them when the first returns", async () => {
    const h = harness();
    h.controller.start();
    const a = await h.signIn("a@example.com");
    h.setOnline(false);
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    await h.time.advance(2_500);
    expect(h.controller.outbox().map((e) => e.userId)).toEqual([a.id]);
    await h.controller.actions.signOut();
    expect(h.state()).toMatchObject({ status: "signed_out", sync: "off" });
    expect(h.controller.outbox()).toHaveLength(1); // the write waits for its owner

    h.setOnline(true);
    h.data.calls.length = 0;
    const b = await h.signIn("b@example.com");
    expect(b.id).not.toBe(a.id);
    await h.keep(); // the device remembers A, so B is asked; keeping is the old behaviour
    // B's first sync uploaded the local store (this device's settings) under B; A's queued entry stayed put and was never sent.
    expect(h.data.rowsFor(a.id).chartSettings).toEqual([]);
    expect(h.controller.outbox().map((e) => e.userId)).toEqual([a.id]);
    saveSettings(h.storage, "c2", { ...defaults, bpm: 70 }, h.time.clock);
    await h.time.advance(2_500);
    expect(h.controller.outbox().map((e) => e.userId)).toEqual([a.id]);
    expect(h.data.rowsFor(b.id).chartSettings.map((r) => r.chartId).sort()).toEqual(["c1", "c2"]);
    await h.controller.actions.signOut();

    await h.signIn("a@example.com");
    await h.keep(); // the device now remembers B, so A is asked on the way back
    expect(h.controller.outbox()).toEqual([]);
    expect(h.data.rowsFor(a.id).chartSettings.find((r) => r.chartId === "c1")).toMatchObject({ bpm: 100 });
  });

  it("drops a quarantined write when the account already has a later copy", async () => {
    const h = harness();
    h.controller.start();
    const a = await h.signIn("a@example.com");
    h.setOnline(false);
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, () => 1_000);
    await h.time.advance(2_500);
    await h.controller.actions.signOut();
    // Meanwhile another device wrote c1 later.
    h.data.signIn(a);
    await h.data.pushChartSettings([{ chartId: "c1", bpm: 60, loop: null, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 2_000 }], a.id);
    h.data.signOut();
    h.setOnline(true);
    await h.signIn("a@example.com");
    expect(h.controller.outbox()).toEqual([]);
    expect(h.data.rowsFor(a.id).chartSettings[0]).toMatchObject({ bpm: 60, updatedAt: 2_000 });
    expect(h.settingsAt("c1")).toMatchObject({ bpm: 60, updatedAt: 2_000 }); // and the device took the later copy
  });
});

describe("account actions", () => {
  it("deleteAccount removes the rows, clears that user's queue, and is signed out when it resolves true; local settings stay", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    await h.time.advance(2_500);
    expect(h.data.rowsFor(user.id).chartSettings).toHaveLength(1);
    h.setOnline(false);
    saveSettings(h.storage, "c1", { ...defaults, bpm: 104 }, h.time.clock);
    expect(h.controller.outbox()).toHaveLength(1);
    expect(await h.controller.actions.deleteAccount()).toBe(true);
    expect(h.state()).toMatchObject({ status: "signed_out", user: null, sync: "off", error: null });
    expect(h.controller.outbox()).toEqual([]);
    expect(h.data.rowsFor(user.id)).toEqual({ preferences: null, lastChart: null, chartSettings: [], favourites: [], practiceDays: [], practiceCursor: null });
    expect(h.settingsAt("c1").bpm).toBe(104);
    expect(h.auth.calls.at(-1)).toBe("deleteAccount");
  });

  it("deleteAccount that fails resolves false and leaves the user signed in with a message", async () => {
    const h = harness();
    h.controller.start();
    await h.signIn();
    h.auth.setOffline(true);
    expect(await h.controller.actions.deleteAccount()).toBe(false);
    expect(h.state()).toMatchObject({ status: "signed_in", error: "You seem to be offline. Try again when you are back on the network." });
    h.controller.actions.signOut();
    expect(await h.controller.actions.deleteAccount()).toBe(false); // nobody signed in
  });

  it("downloadData returns everything the account holds, or what this device holds when signed out, and syncNow never throws", async () => {
    const h = harness();
    h.controller.start();
    saveSettings(h.storage, "local-only", { ...defaults, bpm: 90 }, h.time.clock);
    const local = await h.controller.actions.downloadData();
    expect(local.chartSettings.map((r) => r.chartId)).toEqual(["local-only"]); // signed out: the device's stores, in the account file's shape
    expect(h.data.calls).toEqual([]);
    await h.signIn();
    await h.keep(); // the device already held data: the first sign-in asks, and the test keeps it
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    await h.time.advance(2_500);
    const snapshot = await h.controller.actions.downloadData();
    expect(snapshot.chartSettings.map((r) => r.chartId).sort()).toEqual(["c1", "local-only"]); // signed in: the account, which the sign-in filled
    h.data.failWith(500);
    await expect(h.controller.actions.syncNow()).resolves.toBeUndefined();
    expect(h.state().sync).toBe("error");
  });

  it("a queued write survives a reload: a new controller over the same storage sends it", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    h.setOnline(false);
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    await h.time.advance(2_500);
    h.controller.dispose();

    const again = harness({ initial: h.storage.data });
    again.auth.setUser(user);
    again.controller.start();
    await settle();
    expect(again.data.rowsFor(user.id).chartSettings[0]).toMatchObject({ bpm: 100 });
    expect(again.controller.outbox()).toEqual([]);
  });

  it("an auth change from elsewhere (another tab signing out) ends the session here", async () => {
    const h = harness();
    h.controller.start();
    await h.signIn();
    h.auth.setUser(null);
    expect(h.state()).toMatchObject({ status: "signed_out", sync: "off" });
  });
});

describe("favourites", () => {
  it("queues a local toggle under the user, coalesces a burst per chart, and pushes it with pushFavourites; removal goes up as favourite false", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    h.data.calls.length = 0;

    setFavourite(h.storage, "c1", true, h.time.clock);
    setFavourite(h.storage, "c2", true, h.time.clock);
    await h.time.advance(500);
    setFavourite(h.storage, "c1", false, h.time.clock);
    expect(h.controller.outbox().map((e) => [e.type, e.userId, e.type === "favourite" ? e.record.favourite : null])).toEqual([["favourite", user.id, false], ["favourite", user.id, true]]);
    expect(h.data.calls).toEqual([]);
    await h.time.advance(2_500);
    expect(h.data.calls).toEqual(["pushFavourites", "pullAll", "listCharts"]);
    expect(h.data.rowsFor(user.id).favourites.map((r) => [r.chartId, r.favourite]).sort()).toEqual([["c1", false], ["c2", true]]);
    expect(h.controller.outbox()).toEqual([]);
    // A remote apply is not a local write: nothing is queued for it.
    h.data.calls.length = 0;
    h.data.signIn(user);
    await h.data.pushFavourites([{ chartId: "c3", favourite: true, updatedAt: h.time.clock() + 1 }], user.id);
    h.data.calls.length = 0;
    await h.controller.actions.syncNow();
    expect(isFavourite(h.storage, "c3")).toBe(true);
    expect(h.controller.outbox()).toEqual([]);
    expect(h.data.calls).toEqual(["pullAll", "listCharts"]);
  });

  it("local newer wins: the local flag is kept and pushed, the older remote copy is not applied", async () => {
    const h = harness();
    const changes: SettingsChange[] = [];
    const unsub = subscribeSettings((c) => { changes.push(c); });
    try {
      h.data.signIn({ id: "u1", email: EMAIL });
      // Another device favourited c1 at 2000; this device removed it at 9000 while signed out.
      await h.data.pushFavourites([{ chartId: "c1", favourite: true, updatedAt: 2_000 }], "u1");
      h.data.signOut();
      setFavourite(h.storage, "c1", true, () => 1_000);
      setFavourite(h.storage, "c1", false, () => 9_000);
      changes.length = 0;
      h.data.calls.length = 0;

      h.controller.start();
      h.auth.setUser({ id: "u1", email: EMAIL });
      await settle();
      await h.keep(); // the device already held data: the first sign-in asks, and the test keeps it

      expect(readFavouriteRecord(h.storage, "c1")).toEqual({ chartId: "c1", favourite: false, updatedAt: 9_000 });
      expect(h.data.rowsFor("u1").favourites).toEqual([{ chartId: "c1", favourite: false, updatedAt: 9_000 }]);
      expect(h.data.calls).toEqual(["pullAll", "listCharts", "pushFavourites"]);
      expect(changes).toEqual([]);
      expect(h.controller.outbox()).toEqual([]);
    } finally {
      unsub();
    }
  });

  it("remote newer wins: the remote flag is applied and notified as remote, and nothing is pushed", async () => {
    const h = harness();
    const changes: SettingsChange[] = [];
    const unsub = subscribeSettings((c) => { changes.push(c); });
    try {
      h.data.signIn({ id: "u1", email: EMAIL });
      // This device favourited c1 at 1000; another device removed it later at 5000. And c2 is a favourite only on the account.
      await h.data.pushFavourites([{ chartId: "c1", favourite: false, updatedAt: 5_000 }, { chartId: "c2", favourite: true, updatedAt: 3_000 }], "u1");
      h.data.signOut();
      setFavourite(h.storage, "c1", true, () => 1_000);
      changes.length = 0;
      h.data.calls.length = 0;

      h.controller.start();
      h.auth.setUser({ id: "u1", email: EMAIL });
      await settle();
      await h.keep(); // the device already held data: the first sign-in asks, and the test keeps it

      expect(readFavouriteRecord(h.storage, "c1")).toEqual({ chartId: "c1", favourite: false, updatedAt: 5_000 });
      expect(isFavourite(h.storage, "c2")).toBe(true);
      expect(changes).toEqual([
        { kind: "favourite", chartId: "c1", source: "remote" },
        { kind: "favourite", chartId: "c2", source: "remote" },
      ]);
      expect(h.data.calls).toEqual(["pullAll", "listCharts"]);
      expect(h.controller.outbox()).toEqual([]);
    } finally {
      unsub();
    }
  });

  it("first sign-in on a brand-new account uploads the local favourites, removed ones included", async () => {
    const h = harness();
    setFavourite(h.storage, "c1", true, () => 1_000);
    setFavourite(h.storage, "c2", true, () => 2_000);
    setFavourite(h.storage, "c2", false, () => 3_000);
    h.controller.start();
    await settle();
    const user = await h.signIn();
    await h.keep(); // the device already held data: the first sign-in asks, and the test keeps it
    expect(h.data.rowsFor(user.id).favourites).toEqual([
      { chartId: "c1", favourite: true, updatedAt: 1_000 },
      { chartId: "c2", favourite: false, updatedAt: 3_000 },
    ]);
    expect(h.data.calls).toEqual(["pullAll", "listCharts", "pushFavourites"]);
    expect(h.controller.outbox()).toEqual([]);
  });

  it("adopts the server's clamped stamp for a favourite the device already has, instead of re-pushing it", async () => {
    const h = harness();
    h.data.clampStamps(() => h.time.clock() - 600_000);
    h.controller.start();
    const user = await h.signIn();
    setFavourite(h.storage, "c1", true, h.time.clock);
    const written = h.time.clock();
    await h.time.advance(2_500);
    const clamped = written + 2_000 - 300_000;
    expect(h.data.rowsFor(user.id).favourites[0]).toEqual({ chartId: "c1", favourite: true, updatedAt: clamped });
    expect(readFavouriteRecord(h.storage, "c1")).toEqual({ chartId: "c1", favourite: true, updatedAt: clamped });
    h.data.calls.length = 0;
    await h.controller.actions.syncNow();
    expect(h.data.calls).toEqual(["pullAll", "listCharts"]);
  });

  it("quarantines one user's queued favourite while another is signed in, and drops it when the account already has a later copy", async () => {
    const h = harness();
    h.controller.start();
    const a = await h.signIn("a@example.com");
    h.setOnline(false);
    setFavourite(h.storage, "c1", true, () => 1_000);
    await h.time.advance(2_500);
    expect(h.controller.outbox().map((e) => [e.type, e.userId])).toEqual([["favourite", a.id]]);
    await h.controller.actions.signOut();

    h.setOnline(true);
    const b = await h.signIn("b@example.com");
    await h.keep();
    // B's first sync uploaded this device's favourites under B; A's queued entry stayed put.
    expect(h.data.rowsFor(b.id).favourites).toEqual([{ chartId: "c1", favourite: true, updatedAt: 1_000 }]);
    expect(h.data.rowsFor(a.id).favourites).toEqual([]);
    expect(h.controller.outbox().map((e) => e.userId)).toEqual([a.id]);
    await h.controller.actions.signOut();

    // Meanwhile A removed c1 on another device, later than the queued write.
    h.data.signIn(a);
    await h.data.pushFavourites([{ chartId: "c1", favourite: false, updatedAt: 2_000 }], a.id);
    h.data.signOut();
    await h.signIn("a@example.com");
    await h.keep();
    expect(h.controller.outbox()).toEqual([]);
    expect(h.data.rowsFor(a.id).favourites).toEqual([{ chartId: "c1", favourite: false, updatedAt: 2_000 }]);
    expect(isFavourite(h.storage, "c1")).toBe(false); // and the device took the later copy
  });
});

describe("last chart", () => {
  it("is its own record: the account's newer guide level and this device's newer last chart both win, where one preferences row would have lost one", async () => {
    const h = harness();
    const changes: SettingsChange[] = [];
    const unsub = subscribeSettings((c) => { changes.push(c); });
    try {
      // This device: guide level set long ago, then a chart opened just now.
      saveGlobalSettings(h.storage, { ...DEFAULT_GLOBAL, guideLevel: 40 }, () => 1_000);
      saveGlobalSettings(h.storage, { ...DEFAULT_GLOBAL, guideLevel: 40, lastChartId: "here" }, () => 5_000);
      // The account: another device moved the guide level in between and opened a different chart before that.
      h.data.signIn({ id: "u1", email: EMAIL });
      await h.data.pushPreferences({ guideLevel: 70, updatedAt: 3_000 }, "u1");
      await h.data.pushLastChart({ chartId: "there", updatedAt: 2_000 }, "u1");
      h.data.signOut();
      changes.length = 0;
      h.data.calls.length = 0;

      h.controller.start();
      h.auth.setUser({ id: "u1", email: EMAIL });
      await settle();

      expect(loadGlobalSettings(h.storage)).toMatchObject({ guideLevel: 70, lastChartId: "here" });
      expect(h.data.rowsFor("u1").preferences).toEqual({ guideLevel: 70, updatedAt: 3_000 });
      expect(h.data.rowsFor("u1").lastChart).toEqual({ chartId: "here", updatedAt: 5_000 });
      expect(changes).toEqual([{ kind: "global", source: "remote" }]);
      expect(h.data.calls).toEqual(["pullAll", "listCharts", "pushLastChart"]);
      expect(h.controller.outbox()).toEqual([]);

      // Opening a chart later queues the last chart alone; the preferences row is not touched or pushed.
      h.data.calls.length = 0;
      saveGlobalSettings(h.storage, { ...loadGlobalSettings(h.storage), lastChartId: "next" }, h.time.clock);
      expect(h.controller.outbox().map((e) => e.type)).toEqual(["lastChart"]);
      await h.time.advance(2_500);
      expect(h.data.calls).toEqual(["pushLastChart", "pullAll", "listCharts"]);
      expect(h.data.rowsFor("u1").lastChart?.chartId).toBe("next");
      expect(h.data.rowsFor("u1").preferences?.updatedAt).toBe(3_000);
    } finally {
      unsub();
    }
  });
});

describe("practice days", () => {
  const T0 = 1_700_000_000_000;
  const day = localDay(T0);
  /** This device, as the harness storage is seeded, and another device of the same account. */
  const ME = "device-me", OTHER = "device-other";
  const seeded = { [DEVICE_KEY]: JSON.stringify({ id: ME }) };
  const row = (over: Partial<PracticeDayRecord>): PracticeDayRecord =>
    ({ chartId: "c1", day, deviceId: OTHER, passes: 1, seconds: 30, bpmLow: 80, bpmHigh: 80, bpmLast: 80, logged: false, lastAt: T0, updatedAt: T0, ...over });

  it("queues this device's row per chart and day on each pass, holds it until the pull has run, then pushes it beside the other device's row; the screen sees the sum", async () => {
    const h = harness({ initial: seeded });
    h.controller.start();
    const user = await h.signIn();
    h.data.calls.length = 0;
    // Another device already practiced this chart today.
    h.data.signIn(user);
    await h.data.pushPracticeDays([row({ passes: 5, seconds: 150, bpmLow: 84, bpmHigh: 96, bpmLast: 92, lastAt: T0 + 60_000, updatedAt: T0 + 60_000 })], user.id);
    h.data.calls.length = 0;

    const t = h.time.clock();
    recordPass(h.storage, "c1", { seconds: 6, bpm: 80, at: t }, h.time.clock);
    recordPass(h.storage, "c1", { seconds: 6, bpm: 88, at: t + 6_000 }, h.time.clock);
    recordPass(h.storage, "c2", { seconds: 4, bpm: 100, at: t }, h.time.clock);
    expect(h.controller.outbox().map((e) => [e.type, e.userId, e.type === "practice" ? [e.record.chartId, e.record.deviceId, e.record.passes] : null]))
      .toEqual([["practice", user.id, ["c1", ME, 2]], ["practice", user.id, ["c2", ME, 1]]]);
    expect(h.data.calls).toEqual([]);
    await h.time.advance(2_500);
    // Pull first, then this device's rows go up; the other device's row is untouched.
    expect(h.data.calls).toEqual(["pullAll", "listCharts", "pushPracticeDays"]);
    const today = localDay(t);
    const mine = { chartId: "c1", day: today, deviceId: ME, passes: 2, seconds: 12, bpmLow: 80, bpmHigh: 88, bpmLast: 88, lastAt: t + 6_000 };
    const theirs = { chartId: "c1", day: today, deviceId: OTHER, passes: 5, seconds: 150, bpmLow: 84, bpmHigh: 96, bpmLast: 92, lastAt: T0 + 60_000 };
    expect(readPracticeDay(h.storage, "c1", today, ME)).toMatchObject(mine);
    expect(readPracticeDay(h.storage, "c1", today, OTHER)).toMatchObject(theirs);
    const server = h.data.rowsFor(user.id).practiceDays;
    expect(server.find((r) => r.chartId === "c1" && r.deviceId === ME)).toMatchObject(mine);
    expect(server.find((r) => r.chartId === "c1" && r.deviceId === OTHER)).toMatchObject(theirs);
    expect(server.find((r) => r.chartId === "c2")).toMatchObject({ deviceId: ME, passes: 1, seconds: 4, bpmLow: 100, bpmHigh: 100 });
    expect(server).toHaveLength(3);
    // What the practice screen shows: 5 and 2 make 7, the widest range, the last tempo of the later pass.
    expect(readPracticeDays(h.storage, "c1")).toEqual([{ chartId: "c1", day: today, passes: 7, seconds: 162, bpmLow: 80, bpmHigh: 96, bpmLast: 92, logged: false, lastAt: T0 + 60_000 }]);
    expect(h.controller.outbox()).toEqual([]);
  });

  it("two devices recording the same day sum to 8 from 5 and 3, whichever syncs first, and the same device's row pushed again does not inflate", async () => {
    const mine = row({ deviceId: ME, passes: 3, seconds: 90, bpmLow: 80, bpmHigh: 88, bpmLast: 88, lastAt: T0 + 1_000, updatedAt: T0 + 1_000 });
    const theirs = row({ deviceId: OTHER, passes: 5, seconds: 60, bpmLow: 84, bpmHigh: 96, bpmLast: 92, lastAt: T0 + 5_000, updatedAt: T0 + 5_000 });
    const summed = { chartId: "c1", day, passes: 8, seconds: 150, bpmLow: 80, bpmHigh: 96, bpmLast: 92, logged: false, lastAt: T0 + 5_000 };
    for (const [local, remote] of [[mine, theirs], [theirs, mine]] as const) {
      const h = harness({ initial: { [DEVICE_KEY]: JSON.stringify({ id: local.deviceId }) } });
      const changes: SettingsChange[] = [];
      const unsub = subscribeSettings((c) => { changes.push(c); });
      try {
        // Recorded on this device while signed out, as the pass recorder would write it.
        const { chartId: _c, day: _d, deviceId: _v, ...fields } = local;
        h.storage.setItem(PRACTICE_KEY, JSON.stringify({ c1: { [day]: { [local.deviceId]: fields } } }));
        h.data.signIn({ id: "u1", email: EMAIL });
        await h.data.pushPracticeDays([remote], "u1");
        h.data.signOut();
        h.data.calls.length = 0;
        h.controller.start();
        h.auth.setUser({ id: "u1", email: EMAIL });
        await settle();
        await h.keep(); // the device already held data: the first sign-in asks, and the test keeps it
        expect(readPracticeDays(h.storage, "c1")).toEqual([summed]);
        expect(readPracticeDay(h.storage, "c1", day, local.deviceId)).toEqual(local);
        expect(readPracticeDay(h.storage, "c1", day, remote.deviceId)).toEqual(remote);
        expect(h.data.rowsFor("u1").practiceDays).toHaveLength(2);
        expect(h.data.rowsFor("u1").practiceDays.find((r) => r.deviceId === local.deviceId)).toEqual(local);
        expect(h.data.rowsFor("u1").practiceDays.find((r) => r.deviceId === remote.deviceId)).toEqual(remote);
        expect(h.data.calls).toEqual(["pullAll", "listCharts", "pushPracticeDays"]);
        expect(changes).toEqual([{ kind: "practice", chartId: "c1", day, deviceId: remote.deviceId, source: "remote" }]);
        expect(h.controller.outbox()).toEqual([]);
        // Nothing left to say: the next flush only pulls.
        h.data.calls.length = 0;
        await h.controller.actions.syncNow();
        expect(h.data.calls).toEqual(["pullAll", "listCharts"]);
        // This device's row lands on the account a second time (a retry after a lost reply, say): still 8, not 11.
        h.data.signIn({ id: "u1", email: EMAIL });
        await h.data.pushPracticeDays([local], "u1");
        h.data.calls.length = 0;
        await h.controller.actions.syncNow();
        expect(readPracticeDays(h.storage, "c1")).toEqual([summed]);
        expect(h.data.rowsFor("u1").practiceDays).toHaveLength(2);
        expect(h.data.calls).toEqual(["pullAll", "listCharts"]);
      } finally {
        unsub();
      }
    }
  });

  it("queues the row the pass was recorded under, not today's: a pass at 23:59:59 handled at 00:00:00 keeps its day", async () => {
    const midnight = new Date(2026, 8, 2, 0, 0, 0).getTime();
    const h = harness({ initial: seeded, start: midnight });
    h.controller.start();
    const user = await h.signIn();
    h.data.calls.length = 0;
    // The pass completed a second before midnight; the store writes it under 2026-09-01 and notifies at once, when the controller's clock reads 00:00:00.
    expect(localDay(h.time.clock())).toBe("2026-09-02");
    recordPass(h.storage, "c1", { seconds: 6, bpm: 80, at: midnight - 1_000 }, h.time.clock);
    expect(h.controller.outbox().map((e) => (e.type === "practice" ? [e.record.day, e.record.deviceId, e.record.passes] : null))).toEqual([["2026-09-01", ME, 1]]);
    await h.time.advance(2_500);
    expect(h.data.rowsFor(user.id).practiceDays.map((r) => [r.day, r.passes])).toEqual([["2026-09-01", 1]]);
    expect(h.controller.outbox()).toEqual([]);
  });

  it("pulls practice days from a cursor after the first pull, keeps the cursor across a reload, and starts over after a sign-out", async () => {
    const h = harness({ initial: seeded });
    h.controller.start();
    const user = await h.signIn();
    expect(h.data.pulls.map((o) => o?.practiceSince ?? null)).toEqual([null]); // the first pull is full
    recordPass(h.storage, "c1", { seconds: 6, bpm: 80, at: h.time.clock() }, h.time.clock);
    await h.time.advance(2_500);
    // The pull before that push saw no practice days yet, so still no cursor; the pull after it sees the row and takes its server time.
    await h.controller.actions.syncNow();
    expect(h.data.pulls.map((o) => o?.practiceSince ?? null)).toEqual([null, null, null]);
    expect(JSON.parse(h.storage.data[OUTBOX_KEY]!)).toEqual({ entries: [], cursors: { [user.id]: 1 }, chartCursors: {} });
    // Another device adds a day; this device's next pull gets only that row and moves the cursor.
    h.data.signIn(user);
    await h.data.pushPracticeDays([row({ chartId: "c2", passes: 2 })], user.id);
    await h.controller.actions.syncNow();
    expect(h.data.pulls.at(-1)?.practiceSince).toBe(1);
    expect(readPracticeDays(h.storage, "c2")).toHaveLength(1);
    expect(JSON.parse(h.storage.data[OUTBOX_KEY]!).cursors).toEqual({ [user.id]: 2 });

    // A reload keeps the cursor: whatever was recorded signed in was queued, so a full pull is not needed.
    h.controller.dispose();
    const again = harness({ initial: h.storage.data });
    again.auth.setUser(user);
    again.controller.start();
    await settle();
    expect(again.data.pulls.map((o) => o?.practiceSince ?? null)).toEqual([2]);

    // Signing out forgets it, so the next sign-in meets every day again (days recorded signed out must be merged).
    await again.controller.actions.signOut();
    expect(OUTBOX_KEY in again.storage.data).toBe(false);
    again.data.pulls.length = 0;
    await again.signIn();
    expect(again.data.pulls.map((o) => o?.practiceSince ?? null)).toEqual([null]);
  });

  it("forgets the first user's cursor when another user signs in over them, so the first user's return pulls everything", async () => {
    const h = harness({ initial: seeded });
    h.controller.start();
    const a = await h.signIn("a@example.com");
    recordPass(h.storage, "c1", { seconds: 6, bpm: 80, at: h.time.clock() }, h.time.clock);
    await h.time.advance(2_500);
    await h.controller.actions.syncNow();
    expect(JSON.parse(h.storage.data[OUTBOX_KEY]!).cursors).toEqual({ [a.id]: 1 });
    // Another tab signs in as someone else: no sign-out passes through this controller.
    const b = { id: "user-b", email: "b@example.com" };
    h.auth.setUser(b);
    await settle();
    expect(h.state()).toMatchObject({ status: "signed_in", user: { id: b.id } });
    expect(OUTBOX_KEY in h.storage.data).toBe(false); // A's cursor is gone, and B's first pull found nothing to take a cursor from
    // A pass recorded under B is B's; when A returns the pull has to be full so this device's rows meet A's account again.
    recordPass(h.storage, "c2", { seconds: 6, bpm: 80, at: h.time.clock() }, h.time.clock);
    await h.time.advance(2_500);
    h.data.pulls.length = 0;
    h.auth.setUser(a);
    await settle();
    expect(h.data.pulls.map((o) => o?.practiceSince ?? null)).toEqual([null]);
    expect(h.data.rowsFor(a.id).practiceDays.map((r) => r.chartId).sort()).toEqual(["c1", "c2"]);
  });

  it("still sees a row whose server time is earlier than the cursor, thanks to the adapter's overlap window, and the push after it leaves that row alone", async () => {
    const h = harness({ initial: seeded });
    h.controller.start();
    const user = await h.signIn();
    recordPass(h.storage, "c1", { seconds: 6, bpm: 80, at: h.time.clock() }, h.time.clock);
    await h.time.advance(2_500);
    await h.controller.actions.syncNow();
    expect(JSON.parse(h.storage.data[OUTBOX_KEY]!).cursors).toEqual({ [user.id]: 1 });
    // Another device's write began at server time 1 but commits only now, after this device's cursor moved to 1; a third write lands at tick 3.
    h.data.signIn(user);
    await h.data.pushPracticeDays([row({ chartId: "c3", passes: 2 })], user.id);
    await h.controller.actions.syncNow();
    expect(JSON.parse(h.storage.data[OUTBOX_KEY]!).cursors).toEqual({ [user.id]: 2 });
    const late = row({ chartId: "c2", passes: 4, seconds: 120, bpmLow: 84, bpmHigh: 96, bpmLast: 92, lastAt: T0 + 9_000, updatedAt: T0 + 9_000 });
    await h.data.pushPracticeDaysAt([late], user.id, 1);
    // Without the window the row is missed for good: the cursor is already past it.
    await h.controller.actions.syncNow();
    expect(readPracticeDays(h.storage, "c2")).toEqual([]);
    // With the window (the fake's stand-in for the adapter's minute) the next pull brings it, before this device pushes anything.
    h.data.setPullOverlap(2);
    h.data.calls.length = 0;
    recordPass(h.storage, "c2", { seconds: 6, bpm: 80, at: h.time.clock() }, h.time.clock);
    await h.time.advance(2_500);
    expect(h.data.calls).toEqual(["pullAll", "listCharts", "pushPracticeDays"]);
    expect(readPracticeDay(h.storage, "c2", day, OTHER)).toEqual(late);
    expect(readPracticeDays(h.storage, "c2")[0]).toMatchObject({ passes: 5 });
    // The push wrote this device's row only; the late row is on the account as it was.
    const server = h.data.rowsFor(user.id).practiceDays;
    expect(server.find((r) => r.chartId === "c2" && r.deviceId === OTHER)).toEqual(late);
    expect(server.find((r) => r.chartId === "c2" && r.deviceId === ME)).toMatchObject({ passes: 1 });
    expect(h.controller.outbox()).toEqual([]);
  });

  it("moves the cursor only when every pulled row was stored, so a row that could not be written is pulled again", async () => {
    const h = harness({ initial: seeded });
    // Storage that refuses the practice key (full, say) while everything else still writes.
    let practiceBroken = false;
    const setItem = h.storage.setItem;
    h.storage.setItem = (k, v) => {
      if (practiceBroken && k === PRACTICE_KEY) throw new Error("quota");
      setItem(k, v);
    };
    h.controller.start();
    const user = await h.signIn();
    h.data.signIn(user);
    await h.data.pushPracticeDays([row({ passes: 2 })], user.id);
    practiceBroken = true;
    await h.controller.actions.syncNow();
    expect(readPracticeDays(h.storage, "c1")).toEqual([]);
    expect(JSON.parse(h.storage.data[OUTBOX_KEY] ?? "{}").cursors ?? {}).toEqual({}); // not advanced past a row this device does not hold
    expect(h.state().sync).toBe("idle");
    practiceBroken = false;
    await h.controller.actions.syncNow();
    expect(h.data.pulls.at(-1)?.practiceSince ?? null).toBeNull(); // pulled in full again
    expect(readPracticeDays(h.storage, "c1")).toHaveLength(1);
    expect(JSON.parse(h.storage.data[OUTBOX_KEY]!).cursors).toEqual({ [user.id]: 1 });
  });

  it("quarantines one user's queued practice row while another is signed in, and drops it when the account's copy of this device's row already covers it", async () => {
    const h = harness({ initial: seeded });
    h.controller.start();
    const a = await h.signIn("a@example.com");
    h.setOnline(false);
    recordPass(h.storage, "c1", { seconds: 6, bpm: 80, at: T0 }, () => T0);
    await h.time.advance(2_500);
    expect(h.controller.outbox().map((e) => [e.type, e.userId])).toEqual([["practice", a.id]]);
    await h.controller.actions.signOut();

    h.setOnline(true);
    const b = await h.signIn("b@example.com");
    await h.keep();
    // B's first sync uploaded this device's practice, as it uploads its settings; A's queued row stayed put.
    expect(h.data.rowsFor(b.id).practiceDays.map((r) => [r.deviceId, r.passes])).toEqual([[ME, 1]]);
    expect(h.data.rowsFor(a.id).practiceDays).toEqual([]);
    expect(h.controller.outbox().map((e) => e.userId)).toEqual([a.id]);
    await h.controller.actions.signOut();

    // Meanwhile A's account came to hold this device's row with more in it (an earlier push whose reply was lost), and A's other device recorded that day too.
    h.data.signIn(a);
    await h.data.pushPracticeDays([row({ deviceId: ME, passes: 4, seconds: 120, bpmLow: 76, bpmHigh: 90, bpmLast: 90, lastAt: T0 + 9_000 }), row({ passes: 2 })], a.id);
    h.data.signOut();
    h.data.calls.length = 0;
    await h.signIn("a@example.com");
    await h.keep();
    expect(h.controller.outbox()).toEqual([]);
    expect(h.data.calls).toEqual(["pullAll", "listCharts"]); // the queued row added nothing to this device's account copy: dropped, not pushed
    expect(readPracticeDay(h.storage, "c1", day, ME)).toMatchObject({ passes: 4, bpmLow: 76, bpmHigh: 90, bpmLast: 90 });
    expect(readPracticeDays(h.storage, "c1")).toEqual([{ chartId: "c1", day, passes: 6, seconds: 150, bpmLow: 76, bpmHigh: 90, bpmLast: 90, logged: false, lastAt: T0 + 9_000 }]);
  });
});

describe("a shared device", () => {
  const bars: BarMeter = Array.from({ length: 4 }, () => ({ ts: { num: 4, den: 4 } }));

  it("asks nothing on the first sign-in ever on an empty device, remembers the account, and asks nothing when the same account signs in again", async () => {
    const h = harness();
    saveGlobalSettings(h.storage, { ...DEFAULT_GLOBAL, guideLevel: 40 }, () => 1_000); // the guide level alone is not someone's data
    h.controller.start();
    expect(readDeviceAccount(h.storage)).toBeNull();
    const a = await h.signIn("a@example.com");
    expect(h.state()).toMatchObject({ status: "signed_in", handover: null, sync: "idle" });
    expect(readDeviceAccount(h.storage)).toBe(a.id);
    expect(h.data.rowsFor(a.id).preferences).toEqual({ guideLevel: 40, updatedAt: 1_000 }); // uploaded at once, as before
    await h.controller.actions.signOut();
    h.data.calls.length = 0;
    await h.signIn("a@example.com");
    expect(h.state()).toMatchObject({ status: "signed_in", handover: null, sync: "idle" });
    expect(h.data.calls[0]).toBe("pullAll");
    // A stored session on a reload is the same account too.
    h.controller.dispose();
    const again = harness({ initial: h.storage.data });
    again.auth.setUser(a);
    again.controller.start();
    await settle();
    expect(again.state()).toMatchObject({ status: "signed_in", handover: null });
  });

  it("asks on the first sign-in ever when the device already holds practice, favourites or chart settings, and not when the same account comes back", async () => {
    for (const seed of [
      (s: StorageLike) => recordPass(s, "c1", { seconds: 10, bpm: 80, at: 1_000 }, () => 1_000),
      (s: StorageLike) => setFavourite(s, "c1", true, () => 1_000),
      (s: StorageLike) => saveSettings(s, "c1", { ...defaults, bpm: 100 }, () => 1_000),
    ]) {
      const h = harness();
      seed(h.storage);
      h.controller.start();
      expect(readDeviceAccount(h.storage)).toBeNull();
      const a = await h.signIn("a@example.com");
      // No account is remembered, so none is named; the question is the same.
      expect(h.state()).toMatchObject({ status: "signed_in", user: { id: a.id }, handover: { previousAccountId: null }, sync: "off" });
      expect(h.data.calls).toEqual([]);
      expect(readDeviceAccount(h.storage)).toBeNull();
      await h.keep();
      expect(h.state()).toMatchObject({ handover: null, sync: "idle" });
      expect(readDeviceAccount(h.storage)).toBe(a.id);
      expect(h.data.calls[0]).toBe("pullAll");
      // The same account again, with the data still here: nothing to ask.
      await h.controller.actions.signOut();
      h.data.calls.length = 0;
      await h.signIn("a@example.com");
      expect(h.state()).toMatchObject({ status: "signed_in", handover: null, sync: "idle" });
      expect(h.data.calls[0]).toBe("pullAll");
      h.controller.dispose();
    }
    // Start fresh works for that first account too: the data here was not theirs.
    const h = harness();
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, () => 1_000);
    h.controller.start();
    const a = await h.signIn("a@example.com");
    expect(h.state().handover).toEqual({ previousAccountId: null });
    await h.controller.actions.startFresh();
    await settle();
    expect(h.state()).toMatchObject({ handover: null, sync: "idle" });
    expect(listChartRecords(h.storage)).toEqual([]);
    expect(h.data.rowsFor(a.id).chartSettings).toEqual([]);
    expect(readDeviceAccount(h.storage)).toBe(a.id);
  });

  it("asks when a different account signs in, and until answered makes no backend call while playback and local saves go on", async () => {
    const h = harness();
    h.controller.start();
    const a = await h.signIn("a@example.com");
    await h.controller.actions.signOut();
    h.data.calls.length = 0;
    const b = await h.signIn("b@example.com");
    expect(h.state()).toMatchObject({ status: "signed_in", user: { id: b.id }, handover: { previousAccountId: a.id }, sync: "off" });
    expect(readDeviceAccount(h.storage)).toBe(a.id); // nothing recorded until the choice
    // Nothing moves: not on its own, not on the events, not on Sync now.
    await h.time.advance(10_000);
    h.windowEvents.fire("online");
    h.documentEvents.fire("visibilitychange");
    await h.controller.actions.syncNow();
    expect(h.data.calls).toEqual([]);
    expect(h.state().handover).toEqual({ previousAccountId: a.id });
    // The device still works: a pass is recorded and a setting saved, only the upload waits.
    recordPass(h.storage, "c1", { seconds: 10, bpm: 80, at: h.time.clock() }, h.time.clock);
    saveSettings(h.storage, "c1", { ...defaults, bpm: 88 }, h.time.clock);
    await h.time.advance(2_500);
    expect(h.data.calls).toEqual([]);
    expect(readPracticeDays(h.storage, "c1")[0]).toMatchObject({ passes: 1 });
    // Signing out drops the question; the device still remembers A.
    await h.controller.actions.signOut();
    expect(h.state()).toMatchObject({ status: "signed_out", handover: null });
    expect(readDeviceAccount(h.storage)).toBe(a.id);
  });

  it("Keep and upload sends what the device holds to the new account and records the account as this device's", async () => {
    const h = harness();
    h.controller.start();
    const a = await h.signIn("a@example.com");
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, () => 1_000);
    setFavourite(h.storage, "c1", true, () => 1_000);
    await h.time.advance(2_500);
    await h.controller.actions.signOut();
    const b = await h.signIn("b@example.com");
    expect(h.state().handover).toEqual({ previousAccountId: a.id });
    h.data.calls.length = 0;
    await h.controller.actions.keepLocalData();
    await settle();
    expect(h.state()).toMatchObject({ handover: null, sync: "idle" });
    expect(readDeviceAccount(h.storage)).toBe(b.id);
    expect(h.data.calls[0]).toBe("pullAll");
    expect(h.data.rowsFor(b.id).chartSettings).toEqual([expect.objectContaining({ chartId: "c1", bpm: 100 })]);
    expect(h.data.rowsFor(b.id).favourites).toEqual([{ chartId: "c1", favourite: true, updatedAt: 1_000 }]);
    expect(h.data.rowsFor(a.id).chartSettings).toEqual([expect.objectContaining({ chartId: "c1", bpm: 100 })]); // A's copy is untouched
    // Answering twice is harmless.
    await h.controller.actions.keepLocalData();
    expect(h.state().handover).toBeNull();
  });

  it("Start fresh clears the account records here, keeps the device-only settings, drops the new account's queued writes and pulls from the account", async () => {
    const h = harness();
    h.controller.start();
    const a = await h.signIn("a@example.com");
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100, labels: true }, () => 1_000);
    saveGlobalSettings(h.storage, { keepAwake: false, playSide: "left", guideLevel: 35, lastChartId: "c1", drumLevel: 100, voiceNudgeMs: 0, screenNudgeMs: 0, turnEarlyMs: 1000 }, () => 1_000);
    setFavourite(h.storage, "c1", true, () => 1_000);
    recordPass(h.storage, "c1", { seconds: 10, bpm: 80, at: h.time.clock() }, h.time.clock);
    const me = deviceId(h.storage);
    await h.time.advance(2_500);
    h.setOnline(false);
    saveSettings(h.storage, "c2", { ...defaults, bpm: 60 }, h.time.clock); // A's write, stuck in the queue
    await h.time.advance(2_500);
    await h.controller.actions.signOut();
    h.setOnline(true);

    // B's account holds its own settings.
    const b = await h.signIn("b@example.com");
    h.data.signIn(b);
    await h.data.pushChartSettings([{ chartId: "c9", bpm: 130, loop: { a: 0, b: 1 }, countMode: "counts", countIn: false, counts: true, barNumbers: true, updatedAt: 3_000 }], b.id);
    await h.data.pushPreferences({ guideLevel: 80, updatedAt: 3_000 }, b.id);
    expect(h.state().handover).toEqual({ previousAccountId: a.id });
    saveSettings(h.storage, "c3", { ...defaults, bpm: 70 }, h.time.clock); // a write during the question, queued under B
    expect(h.controller.outbox().map((e) => [e.type, e.userId])).toEqual([["chart", a.id], ["chart", b.id]]);
    const changes: SettingsChange[] = [];
    const unsub = subscribeSettings((c) => { changes.push(c); });
    h.data.calls.length = 0;
    try {
      await h.controller.actions.startFresh();
      await settle();
    } finally {
      unsub();
    }
    expect(h.state()).toMatchObject({ handover: null, sync: "idle" });
    expect(readDeviceAccount(h.storage)).toBe(b.id);
    // A's records are gone from the device and B's account was pulled; nothing of A's went up under B.
    expect(listChartRecords(h.storage).map((r) => r.chartId)).toEqual(["c9"]);
    expect(loadGlobalSettings(h.storage)).toMatchObject({ guideLevel: 80, lastChartId: null });
    expect(isFavourite(h.storage, "c1")).toBe(false);
    expect(listPracticeDays(h.storage)).toEqual([]);
    expect(h.data.rowsFor(b.id).chartSettings.map((r) => r.chartId)).toEqual(["c9"]);
    expect(h.data.rowsFor(b.id).favourites).toEqual([]);
    expect(h.data.rowsFor(b.id).practiceDays).toEqual([]);
    expect(h.data.calls).toEqual(["pullAll", "listCharts"]);
    // Device-only settings survive: the label toggle, play side, keep awake and the device id.
    expect(loadSettings(h.storage, "c1", defaults, bars).labels).toBe(true);
    expect(loadGlobalSettings(h.storage)).toMatchObject({ keepAwake: false, playSide: "left" });
    expect(deviceId(h.storage)).toBe(me);
    // B's queued write was dropped with the data; A's stays quarantined for A.
    expect(h.controller.outbox().map((e) => [e.type, e.userId])).toEqual([["chart", a.id]]);
    // Screens were told, as remote changes, so nothing was queued for the clearing itself.
    expect(changes.filter((c) => c.source !== "remote")).toEqual([]);
    expect(changes.slice(0, 2)).toEqual([{ kind: "global", source: "remote" }, { kind: "lastChart", source: "remote" }]);
    expect(changes).toContainEqual({ kind: "favourite", chartId: "c1", source: "remote" });
    expect(changes).toContainEqual({ kind: "chart", chartId: "c9", source: "remote" });
    expect(h.storage.data[FAVOURITES_KEY]).toBeUndefined();
    // A returning is asked in turn, and Keep uploads what is here now (B's data) under A: the drummer chose it.
    await h.controller.actions.signOut();
    await h.signIn("a@example.com");
    expect(h.state().handover).toEqual({ previousAccountId: b.id });
  });

  it("answers nothing when no question is open, signed in or out", async () => {
    const h = harness();
    h.controller.start();
    await h.controller.actions.startFresh();
    await h.controller.actions.keepLocalData();
    expect(h.state()).toMatchObject({ status: "signed_out", handover: null });
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, () => 1_000);
    await h.signIn();
    await h.keep();
    h.data.calls.length = 0;
    await h.controller.actions.startFresh(); // no question open: nothing is cleared, nothing pulled
    expect(h.settingsAt("c1")).toMatchObject({ bpm: 100 });
    expect(h.data.calls).toEqual([]);
  });
});

describe("importing a data file", () => {
  const file = (records: object) => JSON.stringify({ preferences: null, lastChart: null, chartSettings: [], favourites: [], practiceDays: [], ...records });

  it("signed in, queues the records the file changed and sends them; unchanged and older ones are left alone", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    saveSettings(h.storage, "same", { ...defaults, bpm: 100 }, () => 5_000);
    saveSettings(h.storage, "newer-here", { ...defaults, bpm: 100 }, () => 9_000);
    await h.time.advance(2_500);
    h.data.calls.length = 0;
    const result = importDataFile(h.storage, file({
      chartSettings: [
        { chartId: "same", loop: null, bpm: 100, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 5_000 },
        { chartId: "newer-here", loop: null, bpm: 60, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 6_000 },
        { chartId: "from-file", loop: { a: 0, b: 1 }, bpm: 72, countMode: "click", countIn: true, counts: false, barNumbers: true, updatedAt: 7_000 },
      ],
      favourites: [{ chartId: "from-file", favourite: true, updatedAt: 7_000 }],
      preferences: { guideLevel: 45, updatedAt: 7_000 },
    }), { clock: h.time.clock });
    expect(result).toEqual({ imported: 3, skipped: 2 });
    expect(h.controller.outbox().map((e) => e.type + ":" + ("chartId" in e.record ? e.record.chartId : "")).sort()).toEqual(["chart:from-file", "favourite:from-file", "preferences:"]);
    await h.time.advance(2_500);
    expect(h.controller.outbox()).toEqual([]);
    expect(h.data.calls).toEqual(["pushPreferences", "pushChartSettings", "pushFavourites", "pullAll", "listCharts"]); // in the file's order, then the pull
    const rows = h.data.rowsFor(user.id);
    expect(rows.chartSettings.find((r) => r.chartId === "from-file")).toMatchObject({ bpm: 72, updatedAt: 7_000 });
    expect(rows.chartSettings.find((r) => r.chartId === "newer-here")).toMatchObject({ bpm: 100, updatedAt: 9_000 });
    expect(rows.favourites).toEqual([{ chartId: "from-file", favourite: true, updatedAt: 7_000 }]);
    expect(rows.preferences).toEqual({ guideLevel: 45, updatedAt: 7_000 });
  });

  it("signed in, this device's practice rows from the file go up merged; another device's rows are shown in the sum and go up only when a full pull has shown the account's copies", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    const day = localDay(h.time.clock());
    recordPass(h.storage, "c1", { seconds: 10, bpm: 80, at: h.time.clock() }, h.time.clock);
    const me = deviceId(h.storage);
    await h.time.advance(2_500);
    await h.controller.actions.syncNow(); // this pull returns the pushed row and sets the practice cursor
    expect(h.data.rowsFor(user.id).practiceDays.map((r) => [r.deviceId, r.passes])).toEqual([[me, 1]]);
    h.data.calls.length = 0;
    const row = (deviceId: string, passes: number) => ({ chartId: "c1", day, deviceId, passes, seconds: passes * 10, bpmLow: 80, bpmHigh: 90, bpmLast: 90, lastAt: h.time.clock(), updatedAt: h.time.clock() });
    expect(importDataFile(h.storage, file({ practiceDays: [row(me, 4), row("some-other-device", 2)] }), { clock: h.time.clock })).toEqual({ imported: 2, skipped: 0 });
    // Only this device's row is queued by the import.
    expect(h.controller.outbox().map((e) => e.type === "practice" ? e.record.deviceId : e.type)).toEqual([me]);
    await h.time.advance(2_500);
    expect(h.controller.outbox()).toEqual([]);
    // A pull from the cursor cannot show whether the account holds more of the other device's row, so that row stays here.
    expect(h.data.rowsFor(user.id).practiceDays.map((r) => [r.deviceId, r.passes])).toEqual([[me, 4]]);
    expect(readPracticeDays(h.storage, "c1")[0]).toMatchObject({ passes: 6 });
    // The next full pull (the first after a sign-in) shows every row the account holds, and the other device's row goes up merged, as any local row would.
    await h.controller.actions.signOut();
    await h.signIn();
    expect(h.data.rowsFor(user.id).practiceDays.map((r) => [r.deviceId, r.passes]).sort()).toEqual([[me, 4], ["some-other-device", 2]]);
    expect(readPracticeDays(h.storage, "c1")[0]).toMatchObject({ passes: 6 });
  });

  it("signed out, imports and queues nothing", async () => {
    const h = harness();
    h.controller.start();
    await settle();
    expect(importDataFile(h.storage, file({ preferences: { guideLevel: 45, updatedAt: 7_000 } }))).toEqual({ imported: 1, skipped: 0 });
    await h.time.advance(2_500);
    expect(h.controller.outbox()).toEqual([]);
    expect(h.data.calls).toEqual([]);
    expect(loadGlobalSettings(h.storage).guideLevel).toBe(45);
  });
});

describe("the resend cooldown", () => {
  it("carries when the code was sent in the state, from the send and from the stored step after a reload, and drops it on cancel and sign-in", async () => {
    const h = harness();
    h.controller.start();
    expect(h.state().codeSentAt).toBeNull();
    h.controller.actions.setEmail(EMAIL);
    await h.controller.actions.requestCode();
    const sentAt = h.time.clock();
    expect(h.state()).toMatchObject({ status: "code_sent", codeSentAt: sentAt });
    h.controller.dispose();
    const again = harness({ initial: h.storage.data, clock: () => sentAt + 30_000 });
    again.controller.start();
    await settle();
    expect(again.state()).toMatchObject({ status: "code_sent", email: EMAIL, codeSentAt: sentAt }); // the stored stamp, not the reload time
    again.controller.actions.cancelCode();
    expect(again.state().codeSentAt).toBeNull();
    await again.controller.actions.requestCode();
    await again.controller.actions.verifyCode(again.auth.code);
    await settle();
    expect(again.state()).toMatchObject({ status: "signed_in", codeSentAt: null });
  });
});

describe("a pull that came back truncated", () => {
  it("reports a sync error and applies nothing, rather than treating a page of the account as the whole", async () => {
    const h = harness();
    h.data.signIn({ id: "u1", email: EMAIL });
    const many = Array.from({ length: 1_000 }, (_, i) => ({ chartId: `c${i}`, favourite: true, updatedAt: 1_000 }));
    await h.data.pushFavourites(many, "u1");
    await h.data.pushChartSettings([{ ...defaults, chartId: "c1", updatedAt: 1_000 }], "u1");
    h.data.signOut();
    h.data.calls.length = 0;
    h.controller.start();
    h.auth.setUser({ id: "u1", email: EMAIL });
    await settle();
    expect(h.state()).toMatchObject({ status: "signed_in", sync: "error", error: "Too much data to sync; contact support." });
    expect(h.data.calls).toEqual(["pullAll", "listCharts"]);
    expect(isFavourite(h.storage, "c0")).toBe(false); // nothing of the page was applied
    expect(listChartRecords(h.storage)).toEqual([]);
    expect(h.reports).toEqual(["sync: the account holds more rows than one pull returns; nothing was applied"]);
    expect(h.time.pending()).toEqual([]); // a retry would only fetch the same page again
    // A local write is still queued, and the next flush pulls again and stops the same way, without pushing over unseen rows.
    saveSettings(h.storage, "c9", { ...defaults, bpm: 100 }, h.time.clock);
    await h.time.advance(2_500);
    expect(h.data.calls).toEqual(["pullAll", "listCharts", "pullAll", "listCharts"]);
    expect(h.controller.outbox()).toHaveLength(1);
  });
});

describe("a refresh the server could not serve", () => {
  it("waits and retries on a 429 or a 500 instead of signing out, and signs in again once the refresh works", async () => {
    for (const status of [429, 500]) {
      const h = harness();
      h.controller.start();
      const user = await h.signIn();
      h.data.calls.length = 0;
      h.data.failWith(401, { times: 1 });
      h.auth.failRefreshWith(status);
      await h.controller.actions.syncNow();
      expect(h.state()).toMatchObject({ status: "signed_in", user: { id: user.id }, sync: "error", error: null });
      expect(h.auth.calls.filter((c) => c === "refresh")).toEqual(["refresh"]);
      expect(h.time.pending()).toHaveLength(1); // the backoff retry
      h.auth.failRefreshWith(null);
      await h.time.advance(60_000);
      expect(h.state()).toMatchObject({ status: "signed_in", sync: "idle" });
      h.controller.dispose();
    }
  });
});

describe("sign out and clear this device", () => {
  it("removes the account-synced stores and the user's queued writes, keeps the device record, and signs out", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100, labels: true }, h.time.clock);
    saveGlobalSettings(h.storage, { keepAwake: false, playSide: "left", guideLevel: 35, lastChartId: "c1", drumLevel: 100, voiceNudgeMs: 0, screenNudgeMs: 0, turnEarlyMs: 1000 }, h.time.clock);
    setFavourite(h.storage, "c1", true, h.time.clock);
    recordPass(h.storage, "c1", { seconds: 10, bpm: 80, at: h.time.clock() }, h.time.clock);
    const me = deviceId(h.storage);
    await h.time.advance(2_500);
    h.setOnline(false);
    saveSettings(h.storage, "c2", { ...defaults, bpm: 60 }, h.time.clock); // stuck in the queue
    await h.time.advance(2_500);
    expect(h.controller.outbox()).toHaveLength(1);
    const changes: SettingsChange[] = [];
    const unsub = subscribeSettings((c) => { changes.push(c); });
    try {
      await h.controller.actions.signOutAndClear();
    } finally {
      unsub();
    }
    expect(h.state()).toMatchObject({ status: "signed_out", user: null, sync: "off", error: null });
    expect(h.auth.calls[h.auth.calls.length - 1]).toBe("signOut");
    expect(listChartRecords(h.storage)).toEqual([]);
    expect(isFavourite(h.storage, "c1")).toBe(false);
    expect(listPracticeDays(h.storage)).toEqual([]);
    expect(loadGlobalSettings(h.storage)).toMatchObject({ guideLevel: DEFAULT_GLOBAL.guideLevel, lastChartId: null, keepAwake: false, playSide: "left" });
    expect(deviceId(h.storage)).toBe(me);
    expect(readDeviceAccount(h.storage)).toBe(user.id);
    expect(h.controller.outbox()).toEqual([]);
    expect(changes.filter((c) => c.source !== "remote")).toEqual([]); // screens re-read; nothing was queued for the clearing
    expect(h.data.rowsFor(user.id).chartSettings.map((r) => r.chartId)).toEqual(["c1"]); // the account keeps what was synced
    // The next drummer signs in to an empty device: no question, nothing of the last one uploaded.
    const b = await h.signIn("b@example.com");
    expect(h.state()).toMatchObject({ status: "signed_in", handover: { previousAccountId: user.id } });
    await h.keep();
    expect(h.data.rowsFor(b.id).chartSettings).toEqual([]);
    expect(h.data.rowsFor(b.id).favourites).toEqual([]);
    expect(h.data.rowsFor(b.id).practiceDays).toEqual([]);
  });
});

describe("my charts", () => {
  const C1 = "11111111-0000-0000-0000-000000000001";
  const C2 = "22222222-0000-0000-0000-000000000002";
  const write = (h: ReturnType<typeof harness>, id: string, title: string, at: number) =>
    saveMyChart(h.storage, { id, title, chart: newChartDocument(id, title) }, () => at);
  /** One record as the account would hold it. */
  const record = (id: string, title: string, updatedAt: number, deletedAt: number | null = null) =>
    ({ id, title, chart: newChartDocument(id, title), rightsSource: "original" as const, updatedAt, deletedAt });

  it("pushes a chart written here and a deletion after it, one call each, and pulls one written on another device", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    h.data.calls.length = 0;
    write(h, C1, "Lesson beat", h.time.clock());
    expect(h.controller.outbox().map((e) => e.type)).toEqual(["chartDoc"]);
    await h.time.advance(2_500);
    expect(h.data.calls).toEqual(["pushChart", "pullAll", "listCharts"]);
    expect(h.data.chartsFor(user.id).map((r) => [r.title, r.deletedAt])).toEqual([["Lesson beat", null]]);
    expect(h.controller.outbox()).toEqual([]);

    // A chart another device wrote arrives on the next pull and lands in the store here.
    await h.data.pushChart(record(C2, "From the laptop", h.time.clock()), fakeTokenFor(user.id));
    h.data.calls.length = 0;
    await h.controller.actions.syncNow();
    expect(listMyCharts(h.storage).map((r) => r.title)).toEqual(["From the laptop", "Lesson beat"]);
    expect(h.data.calls).toEqual(["pullAll", "listCharts"]);

    // Deleting one here goes up as a delete, and the row stays on the account with deletedAt set.
    deleteMyChart(h.storage, C1, h.time.clock);
    await h.time.advance(2_500);
    expect(h.data.calls).toContain("deleteChart");
    expect(h.data.chartsFor(user.id).find((r) => r.id === C1)!.deletedAt).not.toBeNull();
    expect(listMyCharts(h.storage).map((r) => r.id)).toEqual([C2]);
  });

  it("the API being down stops the charts and nothing else: settings and favourites still reach the account", async () => {
    // Charts go through the Bar Line API, everything else goes straight to the database, so one
    // being down says nothing about the other. A chart write used to throw out of the push before
    // the rest was sent, so a teacher's practice history stopped moving whenever the API did.
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    h.data.calls.length = 0;
    h.data.failWith(500, { methods: ["pushChart"] });
    write(h, C1, "Lesson beat", h.time.clock());
    saveSettings(h.storage, "c1", { ...defaults, bpm: 104 }, h.time.clock);
    setFavourite(h.storage, "c1", true, h.time.clock);
    await h.time.advance(2_500);

    expect(h.data.calls).toContain("pushChart");
    expect(h.data.rowsFor(user.id).chartSettings[0]).toMatchObject({ chartId: "c1", bpm: 104 });
    expect(h.data.rowsFor(user.id).favourites.map((r) => r.chartId)).toEqual(["c1"]);
    // The chart is still queued and the sync says so, so it goes up when the API returns.
    expect(h.controller.outbox().map((e) => e.type)).toEqual(["chartDoc"]);
    expect(h.state().sync).toBe("error");

    h.data.failWith(null);
    await h.controller.actions.syncNow();
    expect(h.data.chartsFor(user.id).map((r) => r.title)).toEqual(["Lesson beat"]);
    expect(h.controller.outbox()).toEqual([]);
  });

  it("two devices that both wrote the same chart, either order: the later write wins on both sides", async () => {
    // The phone wrote while it was offline and the laptop wrote to the account; whichever stamp is later is what both hold.
    for (const phoneLater of [true, false]) {
      const h = harness();
      const T = h.time.clock();
      write(h, C1, phoneLater ? "From the phone, later" : "From the phone", phoneLater ? T : T - 10_000);
      await h.data.pushChart(record(C1, phoneLater ? "From the laptop" : "From the laptop, later", phoneLater ? T - 10_000 : T), fakeTokenFor("user-1"));
      h.controller.start();
      await h.signIn();
      await h.keep(); // the device already held a chart, so the first sign-in asks and the test keeps it
      const winner = phoneLater ? "From the phone, later" : "From the laptop, later";
      expect(listMyCharts(h.storage).map((r) => r.title)).toEqual([winner]);
      expect(h.data.chartsFor("user-1").map((r) => r.title)).toEqual([winner]);
      expect(h.controller.outbox()).toEqual([]);
      // Nothing left to say: the next flush pushes nothing.
      h.data.calls.length = 0;
      await h.controller.actions.syncNow();
      expect(h.data.calls).toEqual(["pullAll", "listCharts"]);
      h.controller.dispose();
    }
  });

  it("a deletion beats an older edit, whichever side it came from", async () => {
    // Deleted on the other device after this one wrote it: the deletion wins here and the chart leaves the list.
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    write(h, C1, "Written here", h.time.clock());
    await h.time.advance(2_500);
    await h.data.deleteChart(C1, fakeTokenFor(user.id)); // the other device deleted it, which is a later write
    await h.controller.actions.syncNow();
    expect(listMyCharts(h.storage)).toEqual([]);
    expect(readMyChartRecord(h.storage, C1)!.deletedAt).not.toBeNull();
    expect(h.controller.outbox()).toEqual([]);
    // And the account's older copy of the edit cannot bring it back on the next pull.
    h.data.calls.length = 0;
    await h.controller.actions.syncNow();
    expect(listMyCharts(h.storage)).toEqual([]);
    expect(h.data.calls).toEqual(["pullAll", "listCharts"]);

    // The other way round: this device deletes after the account's edit, and the account ends up deleted too.
    const g = harness();
    g.controller.start();
    const other = await g.signIn();
    await g.data.pushChart(record(C2, "Written there", g.time.clock() - 10_000), fakeTokenFor(other.id));
    await g.controller.actions.syncNow();
    expect(listMyCharts(g.storage).map((r) => r.id)).toEqual([C2]);
    deleteMyChart(g.storage, C2, g.time.clock);
    await g.time.advance(2_500);
    expect(g.data.chartsFor(other.id)[0]!.deletedAt).not.toBeNull();
    expect(listMyCharts(g.storage)).toEqual([]);
  });

  it("drops a chart the API refuses with 422 and says so once, keeping the others", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    write(h, C1, "Lesson beat", h.time.clock());
    // The API refuses this one (a bug: the device validated before queueing). The fake answers 422 as its API does.
    h.data.failWith(422, { methods: ["pushChart"], times: 1 });
    await h.time.advance(2_500);
    expect(h.state().error).toBe("This chart could not be saved to your account. request failed with 422");
    expect(h.reports.some((m) => m.includes("dropped the chart write"))).toBe(true);
    expect(h.controller.outbox()).toEqual([]); // dropped, not retried for ever
    expect(h.data.chartsFor(user.id)).toEqual([]);
    // The chart stays on the device, and a later flush does not queue it again.
    expect(listMyCharts(h.storage).map((r) => r.title)).toEqual(["Lesson beat"]);
    h.data.calls.length = 0;
    await h.controller.actions.syncNow();
    expect(h.data.calls).toEqual(["pullAll", "listCharts"]);
    // A second chart still goes up.
    write(h, C2, "Another", h.time.clock());
    await h.time.advance(2_500);
    expect(h.data.chartsFor(user.id).map((r) => r.title)).toEqual(["Another"]);
  });

  it("refreshes on a 401 and sends the chart with the new token", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    h.auth.calls.length = 0;
    h.data.failWith(401, { methods: ["pushChart"], times: 1 });
    write(h, C1, "Lesson beat", h.time.clock());
    await h.time.advance(2_500);
    expect(h.auth.calls).toContain("refresh");
    expect(h.data.chartsFor(user.id).map((r) => r.title)).toEqual(["Lesson beat"]);
    expect(h.controller.outbox()).toEqual([]);
  });

  it("with chart sync off, makes no call for a chart and My charts still works on the device", async () => {
    const h = harness();
    h.data.setChartSync(false);
    h.controller.start();
    await h.signIn();
    h.data.calls.length = 0;
    write(h, C1, "Lesson beat", h.time.clock());
    deleteMyChart(h.storage, C1, h.time.clock);
    write(h, C2, "Another", h.time.clock());
    await h.time.advance(2_500);
    await h.controller.actions.syncNow();
    expect(h.controller.outbox()).toEqual([]); // nothing was ever queued
    expect(h.data.calls.filter((c) => c === "pushChart" || c === "deleteChart" || c === "listCharts")).toEqual([]);
    expect(listMyCharts(h.storage).map((r) => r.title)).toEqual(["Another"]);
  });

  it("asks the shared-device question for a device that holds only charts, and Start fresh takes them", async () => {
    const h = harness();
    write(h, C1, "Written before signing in", 1_000);
    h.controller.start();
    await h.signIn();
    expect(h.state().handover).toEqual({ previousAccountId: null });
    await h.controller.actions.startFresh();
    await settle();
    expect(listMyCharts(h.storage)).toEqual([]);
    expect(h.controller.outbox()).toEqual([]);
  });

  it("uploads the charts on this device when the first sign-in keeps them", async () => {
    const h = harness();
    write(h, C1, "Written before signing in", 1_000);
    h.controller.start();
    const user = await h.signIn();
    await h.keep();
    expect(h.data.chartsFor(user.id).map((r) => r.title)).toEqual(["Written before signing in"]);
  });

  it("puts the charts in the download and reads them back from an imported file", async () => {
    const h = harness();
    h.controller.start();
    await h.signIn();
    write(h, C1, "Lesson beat", h.time.clock());
    await h.time.advance(2_500);
    const file = await h.controller.actions.downloadData();
    expect(file.charts.map((r) => r.title)).toEqual(["Lesson beat"]);

    // The file lands on a second device, signed out: the chart appears there and nothing was sent.
    const g = harness();
    g.controller.start();
    expect(importDataFile(g.storage, JSON.stringify(file))).toMatchObject({ imported: 1 });
    expect(listMyCharts(g.storage).map((r) => r.title)).toEqual(["Lesson beat"]);
    expect(g.data.calls).toEqual([]);
    // Signed in, an imported chart is queued like a local write and goes up.
    const other = await g.signIn("second@example.com");
    await g.keep();
    write(g, C2, "From the file", h.time.clock());
    await g.time.advance(2_500);
    expect(g.data.chartsFor(other.id).map((r) => r.title).sort()).toEqual(["From the file", "Lesson beat"]);
  });
});

describe("the paid flag", () => {
  it("is asked once per sign-in by the screen that shows it, and is held in memory only", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    await h.keep();
    h.data.setPaid([user.id]);
    expect(h.state().paid).toBeUndefined();
    expect(await h.controller.actions.entitlement()).toBe(true);
    expect(h.state().paid).toBe(true);
    // A second screen asking costs no second call.
    await h.controller.actions.entitlement();
    expect(h.data.calls.filter((c) => c === "entitlement")).toHaveLength(1);
    // Nothing about money is written down: not in the stores, not in the queue.
    expect(JSON.stringify(h.storage.data)).not.toContain("paid");
  });

  it("is false for an account the table holds no row for, and goes back to unasked at sign-out", async () => {
    const h = harness();
    h.controller.start();
    await h.signIn();
    await h.keep();
    expect(await h.controller.actions.entitlement()).toBe(false);
    expect(h.state().paid).toBe(false);
    // Unasked rather than false, because signed out there is no account to make the claim about.
    await h.controller.actions.signOut();
    expect(h.state().paid).toBeUndefined();
    // The next account asks for itself. The device remembers the first, so the second is asked about it.
    const second = await h.signIn("second@example.com");
    await h.keep();
    h.data.setPaid([second.id]);
    expect(await h.controller.actions.entitlement()).toBe(true);
  });

  it("asks nothing signed out, on a build with no API, or while the shared-device question is pending", async () => {
    const h = harness();
    h.controller.start();
    expect(await h.controller.actions.entitlement()).toBeUndefined();
    expect(h.data.calls).toEqual([]);
    const user = await h.signIn();
    await h.keep();
    h.data.setPaid([user.id]);
    h.data.setChartSync(false);
    expect(await h.controller.actions.entitlement()).toBeUndefined();
    expect(h.data.calls.filter((c) => c === "entitlement")).toHaveLength(0);
  });

  it("makes no call while the device is waiting to be told whose it is, and asks once that is answered", async () => {
    // A device that already holds practice: the first sign-in ever asks what happens to it.
    const h = harness();
    h.controller.start();
    recordPass(h.storage, "c1", { seconds: 10, bpm: 80, at: h.time.clock() }, h.time.clock);
    const user = await h.signIn();
    expect(h.state().handover).toEqual({ previousAccountId: null });
    h.data.setPaid([user.id]);
    expect(await h.controller.actions.entitlement()).toBeUndefined();
    expect(h.data.calls).toEqual([]);
    await h.keep();
    expect(await h.controller.actions.entitlement()).toBe(true);
  });

  it("leaves the flag alone when the API could not be asked, rather than reading the failure as a free account", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    await h.keep();
    h.data.setPaid([user.id]);
    h.data.setOffline(true);
    // Not false: the account pays, and the only thing that failed was the asking.
    expect(await h.controller.actions.entitlement()).toBeUndefined();
    expect(h.state().paid).toBeUndefined();
    h.data.setOffline(false);
    expect(await h.controller.actions.entitlement()).toBe(true);
  });

  it("asks again when told to, so an account flagged while the app is open learns of it without a reload", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    await h.keep();
    expect(await h.controller.actions.entitlement()).toBe(false);
    h.data.setPaid([user.id]);
    // The cached answer stands until something asks for a fresh one, which is what Sync now does.
    expect(await h.controller.actions.entitlement()).toBe(false);
    expect(await h.controller.actions.entitlement(true)).toBe(true);
    expect(h.state().paid).toBe(true);
  });
});

describe("photo import", () => {
  const KICKS = ["x...x...", "x...xx.."];
  const reading = (): PhotoReading => ({
    grid: { meter: { num: 4, den: 4 }, twoVoices: false, bars: KICKS.map((kick, i) => ({ label: `Beat ${i + 1}`, resolution: "1/8" as const, rows: { hihat: "xxxxxxxx", snare: "..x...x.", kick }, marks: [] })) },
    title: "Six beats",
    bpm: 80,
    uncertainBars: [1],
    costCents: 4,
  });

  it("asks the API once per sign-in whether this account may photograph a sheet, and remembers the answer in memory only", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    await h.keep();
    h.data.setPhotoAllowed([user.id]);
    expect(h.state().photoImport).toBeUndefined();
    expect(await h.controller.actions.photoAccess()).toBe(true);
    expect(h.state().photoImport).toBe(true);
    // A second screen asking costs no second call.
    await h.controller.actions.photoAccess();
    expect(h.data.calls.filter((c) => c === "photoAccess")).toHaveLength(1);
    // Nothing about it is written down.
    expect(JSON.stringify(h.storage.data)).not.toContain("photo");
  });

  it("is false for an account the API has not listed, and forgotten at sign-out", async () => {
    const h = harness();
    h.controller.start();
    await h.signIn();
    await h.keep();
    expect(await h.controller.actions.photoAccess()).toBe(false);
    expect(h.state().photoImport).toBe(false);
    await h.controller.actions.signOut();
    expect(h.state().photoImport).toBe(false);
    // The next account asks for itself.
    const second = await h.signIn("second@example.com");
    expect(h.state().photoImport).toBeUndefined();
    h.data.setPhotoAllowed([second.id]);
    expect(await h.controller.actions.photoAccess()).toBe(true);
  });

  it("asks nothing signed out or on a build with no API", async () => {
    const h = harness();
    h.controller.start();
    expect(await h.controller.actions.photoAccess()).toBe(false);
    expect(h.data.calls).toEqual([]);
    const user = await h.signIn();
    await h.keep();
    h.data.setPhotoAllowed([user.id]);
    h.data.setChartSync(false);
    expect(await h.controller.actions.photoAccess()).toBe(false);
    expect(h.data.calls.filter((c) => c === "photoAccess")).toHaveLength(0);
  });

  it("a probe that could not be answered is forgotten, so the next screen may try again", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    await h.keep();
    h.data.setPhotoAllowed([user.id]);
    h.data.setOffline(true);
    expect(await h.controller.actions.photoAccess()).toBe(false);
    expect(h.state().photoImport).toBeUndefined();
    h.data.setOffline(false);
    expect(await h.controller.actions.photoAccess()).toBe(true);
  });

  it("reads a sheet, and hands back the API's own sentence when it will not", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    await h.keep();
    h.data.setPhotoAllowed([user.id]);
    h.data.setPhotoReading(reading());
    const read = await h.controller.actions.readSheet("Zm9v", "image/jpeg");
    expect(read).toMatchObject({ ok: true });
    expect(read.ok && read.reading.title).toBe("Six beats");
    expect(h.data.photos).toEqual([{ image: "Zm9v", mediaType: "image/jpeg", userId: user.id }]);

    h.data.setPhotoReading(null, "This sheet has triplets, which the editor cannot hold yet.");
    expect(await h.controller.actions.readSheet("Zm9v", "image/jpeg")).toEqual({ ok: false, line: "This sheet has triplets, which the editor cannot hold yet." });
  });

  it("shows the API's sentence only for the two answers that carry one, never raw HTTP wording", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    await h.keep();
    h.data.setPhotoAllowed([user.id]);
    h.data.setPhotoReading(reading());
    // A 404 after the probe was cached, or a 400: the message is ours, not a teacher's.
    for (const status of [400, 403, 404, 500]) {
      h.data.failWith(status, { methods: ["readPhoto"], times: 1 });
      const read = await h.controller.actions.readSheet("Zm9v", "image/jpeg");
      expect(read).toEqual({ ok: false, line: "The reader could not be reached. Try again in a minute." });
    }
    h.data.failWith(null);
  });

  it("says it needs the network only when the device says it has none", async () => {
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    await h.keep();
    h.data.setPhotoAllowed([user.id]);
    h.data.setPhotoReading(reading());
    h.data.setOffline(true);
    h.setOnline(false);
    expect(await h.controller.actions.readSheet("Zm9v", "image/jpeg")).toEqual({ ok: false, line: READ_SHEET_OFFLINE });
    h.data.setOffline(false);
    await h.controller.actions.signOut();
    expect(await h.controller.actions.readSheet("Zm9v", "image/jpeg")).toEqual({ ok: false, line: READ_SHEET_OFFLINE });
    expect(h.data.photos).toHaveLength(0);
  });

  it("does not blame the network for a reading that died on a device that is plainly online", async () => {
    // The photo is the one call that runs for a minute, so it is the one that dies mid-flight while
    // the catalogue is loading fine. Telling that drummer to check their wifi sends them nowhere.
    const h = harness();
    h.controller.start();
    const user = await h.signIn();
    await h.keep();
    h.data.setPhotoAllowed([user.id]);
    h.data.setPhotoReading(reading());
    h.data.setOffline(true);
    h.setOnline(true);
    const answer = await h.controller.actions.readSheet("Zm9v", "image/jpeg");
    expect(answer.ok).toBe(false);
    expect(answer.ok === false && answer.line).not.toBe(READ_SHEET_OFFLINE);
    expect(answer.ok === false && answer.line).toContain("did not come back");
  });

  it("checkChart answers what the API's validator said, and null when it could not be asked", async () => {
    const h = harness();
    h.controller.start();
    await h.signIn();
    await h.keep();
    const chart = newChartDocument("11111111-0000-0000-0000-000000000001", "Lesson beat");
    expect(await h.controller.actions.checkChart(chart)).toBe(true);
    h.data.setOffline(true);
    expect(await h.controller.actions.checkChart(chart)).toBeNull();
  });
});
