import { describe, it, expect, afterEach } from "vitest";
import { OUTBOX_KEY } from "./engine";
import { PREFS_KEY, STORAGE_KEY, applyRemoteChartSettings, defaultSettings, isFavourite, readFavouriteRecord, saveGlobalSettings, saveSettings, setFavourite, subscribeSettings, DEFAULT_GLOBAL, type SettingsChange, type StorageLike } from "../settings";
import { FakeAuthBackend, FakeSyncBackend } from "./fakeBackend";
import { CODE_TTL_MS, SIGNIN_KEY, createAccountController, type AccountController, type ControllerDeps, type EventsLike } from "./controller";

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

function harness(overrides: Partial<ControllerDeps> & { initial?: Record<string, string> } = {}) {
  const data = new FakeSyncBackend();
  const auth = new FakeAuthBackend(data);
  const storage = fakeStorage(overrides.initial);
  const time = fakeTime();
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
  return {
    data, auth, storage, time, windowEvents, documentEvents, controller, reports, signIn,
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
    const user = h.state().user!;
    expect(h.state()).toMatchObject({ status: "signed_in", sync: "idle", lastSyncedAt: h.time.clock(), error: null });
    expect(user.email).toBe(EMAIL);

    // A brand-new account: pull found nothing, so the local store went up.
    const rows = h.data.rowsFor(user.id);
    expect(rows.preferences).toEqual({ guideLevel: 40, lastChartId: "c1", updatedAt: 6_000 });
    expect(rows.chartSettings).toEqual([{ chartId: "c1", loop: { a: 1, b: 2 }, bpm: 100, countMode: "off", countIn: true, counts: false, barNumbers: true, updatedAt: 5_000 }]);
    expect(h.data.calls).toEqual(["pullAll", "pushPreferences", "pushChartSettings"]);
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
      await h.data.pushPreferences({ guideLevel: 70, lastChartId: "remote-only", updatedAt: 2_000 }, "u1");
      h.data.signOut();
      h.data.calls.length = 0;
      changes.length = 0;

      h.controller.start();
      h.auth.setUser({ id: "u1", email: EMAIL });
      await settle();

      expect(h.settingsAt("older-here")).toMatchObject({ bpm: 60, countMode: "counts", updatedAt: 2_000 });
      expect(h.settingsAt("newer-here")).toMatchObject({ bpm: 100, updatedAt: 9_000 });
      expect(h.settingsAt("remote-only")).toMatchObject({ bpm: 120, loop: { a: 0, b: 3 }, updatedAt: 3_000 });
      expect(JSON.parse(h.storage.data[PREFS_KEY]!)).toEqual({ guideLevel: 70, lastChartId: "remote-only", updatedAt: 2_000 });
      expect(changes).toEqual([
        { kind: "global", source: "remote" },
        { kind: "chart", chartId: "older-here", source: "remote" },
        { kind: "chart", chartId: "remote-only", source: "remote" },
      ]);
      expect(h.data.rowsFor("u1").chartSettings.find((r) => r.chartId === "newer-here")).toMatchObject({ bpm: 100, updatedAt: 9_000 });
      expect(h.data.calls).toEqual(["pullAll", "pushChartSettings"]);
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
    expect(h.data.calls).toEqual(["pushChartSettings", "pushPreferences", "pullAll"]); // push, then pull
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
    expect(h.data.calls).toEqual(["pullAll", "pullAll"]); // and nothing is pushed again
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
    expect(h.data.calls).toEqual(["pushChartSettings", "pullAll"]);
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
    expect(h.data.calls).toEqual(["pushChartSettings", "pullAll"]);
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
    expect(h.data.calls).toEqual(["pushChartSettings", "pushChartSettings", "pullAll"]);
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
    expect(h.data.calls).toEqual(["pullAll"]);
    h.data.calls.length = 0;
    const first = h.controller.actions.syncNow();
    const second = h.controller.actions.syncNow();
    await Promise.all([first, second]);
    await settle();
    expect(h.data.calls).toEqual(["pullAll", "pullAll"]);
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
    // B's first sync uploaded the local store (this device's settings) under B; A's queued entry stayed put and was never sent.
    expect(h.data.rowsFor(a.id).chartSettings).toEqual([]);
    expect(h.controller.outbox().map((e) => e.userId)).toEqual([a.id]);
    saveSettings(h.storage, "c2", { ...defaults, bpm: 70 }, h.time.clock);
    await h.time.advance(2_500);
    expect(h.controller.outbox().map((e) => e.userId)).toEqual([a.id]);
    expect(h.data.rowsFor(b.id).chartSettings.map((r) => r.chartId).sort()).toEqual(["c1", "c2"]);
    await h.controller.actions.signOut();

    await h.signIn("a@example.com");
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
    expect(h.data.rowsFor(user.id)).toEqual({ preferences: null, chartSettings: [], favourites: [], practiceSessions: [] });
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

  it("downloadData returns everything the account holds and syncNow never throws", async () => {
    const h = harness();
    h.controller.start();
    await expect(h.controller.actions.downloadData()).rejects.toMatchObject({ kind: "signed_out" });
    await h.signIn();
    saveSettings(h.storage, "c1", { ...defaults, bpm: 100 }, h.time.clock);
    await h.time.advance(2_500);
    const snapshot = await h.controller.actions.downloadData();
    expect(snapshot.chartSettings.map((r) => r.chartId)).toEqual(["c1"]);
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
    expect(h.data.calls).toEqual(["pushFavourites", "pullAll"]);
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
    expect(h.data.calls).toEqual(["pullAll"]);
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

      expect(readFavouriteRecord(h.storage, "c1")).toEqual({ chartId: "c1", favourite: false, updatedAt: 9_000 });
      expect(h.data.rowsFor("u1").favourites).toEqual([{ chartId: "c1", favourite: false, updatedAt: 9_000 }]);
      expect(h.data.calls).toEqual(["pullAll", "pushFavourites"]);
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

      expect(readFavouriteRecord(h.storage, "c1")).toEqual({ chartId: "c1", favourite: false, updatedAt: 5_000 });
      expect(isFavourite(h.storage, "c2")).toBe(true);
      expect(changes).toEqual([
        { kind: "favourite", chartId: "c1", source: "remote" },
        { kind: "favourite", chartId: "c2", source: "remote" },
      ]);
      expect(h.data.calls).toEqual(["pullAll"]);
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
    expect(h.data.rowsFor(user.id).favourites).toEqual([
      { chartId: "c1", favourite: true, updatedAt: 1_000 },
      { chartId: "c2", favourite: false, updatedAt: 3_000 },
    ]);
    expect(h.data.calls).toEqual(["pullAll", "pushFavourites"]);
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
    expect(h.data.calls).toEqual(["pullAll"]);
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
    expect(h.controller.outbox()).toEqual([]);
    expect(h.data.rowsFor(a.id).favourites).toEqual([{ chartId: "c1", favourite: false, updatedAt: 2_000 }]);
    expect(isFavourite(h.storage, "c1")).toBe(false); // and the device took the later copy
  });
});
