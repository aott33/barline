import { describe, expect, it, vi } from "vitest";
import { CHECK_EVERY_MS, RELOAD_FALLBACK_MS, createUpdateWatcher, fetchDeployedVersion, updateLabel, type RegistrationLike, type UpdateDeps, type WorkerLike } from "./update";

/** A worker that can change state and remembers what it was told. */
function fakeWorker(state = "installing"): WorkerLike & { messages: unknown[]; setState(s: string): void } {
  const listeners: Array<() => void> = [];
  const w = {
    state,
    messages: [] as unknown[],
    postMessage(m: unknown) { w.messages.push(m); },
    addEventListener: (_: "statechange", l: () => void) => { listeners.push(l); },
    setState(s: string) { w.state = s; for (const l of listeners) l(); },
  };
  return w;
}

/** A registration with a hand-driven update lifecycle. */
function fakeRegistration(waiting: WorkerLike | null = null) {
  const found: Array<() => void> = [];
  const reg = {
    waiting,
    installing: null as WorkerLike | null,
    update: vi.fn(() => Promise.resolve()),
    addEventListener: (_: "updatefound", l: () => void) => { found.push(l); },
    /** A new build arrives: it installs, then waits. */
    arrive(worker: WorkerLike) { reg.installing = worker; for (const l of found) l(); },
  };
  return reg;
}

function harness(reg: RegistrationLike | null, version: string | null = "1.0.9") {
  const control: Array<() => void> = [];
  const timers: Array<{ fn: () => void; ms: number }> = [];
  const visibility: Array<() => void> = [];
  let visible = true;
  const deps: UpdateDeps = {
    workers: reg ? {
      ready: Promise.resolve(reg),
      addEventListener: (_: "controllerchange", l: () => void) => { control.push(l); },
      removeEventListener: () => undefined,
    } : null,
    reload: vi.fn(),
    fetchVersion: vi.fn(() => Promise.resolve(version)),
    visible: () => visible,
    visibilityTarget: { addEventListener: (_: "visibilitychange", l: () => void) => { visibility.push(l); } },
    setInterval: (fn, ms) => { timers.push({ fn, ms }); return 1; },
  };
  const watcher = createUpdateWatcher(deps);
  return {
    watcher, deps, timers,
    controllerChange: () => { for (const l of control) l(); },
    visibility: (v: boolean) => { visible = v; for (const l of visibility) l(); },
  };
}

const settle = () => new Promise((r) => setTimeout(r, 0));

describe("update from the menu", () => {
  it("offers nothing while no build waits, and nothing at all without a service worker", async () => {
    const { watcher } = harness(fakeRegistration());
    await settle();
    expect(watcher.offer()).toEqual({ waiting: false, version: null, applying: false });
    const none = harness(null);
    await settle();
    expect(none.watcher.offer().waiting).toBe(false);
    none.watcher.apply();
    expect(none.deps.reload).not.toHaveBeenCalled();
  });

  it("sees a build that was already waiting when the app opened, and reads its version", async () => {
    const { watcher } = harness(fakeRegistration(fakeWorker("installed")));
    await settle();
    expect(watcher.offer()).toEqual({ waiting: true, version: "1.0.9", applying: false });
  });

  it("sees a build that arrives while the app is open, once it has installed", async () => {
    const reg = fakeRegistration();
    const { watcher } = harness(reg);
    const seen: Array<{ waiting: boolean; version: string | null }> = [];
    watcher.subscribe((o) => seen.push({ waiting: o.waiting, version: o.version }));
    await settle();
    const fresh = fakeWorker();
    reg.arrive(fresh);
    expect(watcher.offer().waiting).toBe(false);
    fresh.setState("installed");
    await settle();
    expect(watcher.offer().waiting).toBe(true);
    // Told once when the build is seen and once more when its version is read.
    expect(seen).toEqual([{ waiting: true, version: null }, { waiting: true, version: "1.0.9" }]);
  });

  it("withdraws the offer when the waiting worker is discarded before it is taken", async () => {
    const reg = fakeRegistration();
    const { watcher } = harness(reg);
    await settle();
    const fresh = fakeWorker();
    reg.arrive(fresh);
    fresh.setState("installed");
    await settle();
    expect(watcher.offer().waiting).toBe(true);
    reg.installing = null;
    fresh.setState("redundant");
    expect(watcher.offer()).toEqual({ waiting: false, version: null, applying: false });
  });

  it("still offers the update when the version cannot be read", async () => {
    const { watcher } = harness(fakeRegistration(fakeWorker("installed")), null);
    await settle();
    expect(watcher.offer()).toEqual({ waiting: true, version: null, applying: false });
    expect(updateLabel(watcher.offer(), "1.0.8")).toBe("Update Bar Line");
  });

  it("asks for a new build every hour and when the app comes back to the front", async () => {
    const reg = fakeRegistration();
    const h = harness(reg);
    await settle();
    expect(h.timers).toEqual([{ fn: expect.any(Function), ms: CHECK_EVERY_MS }]);
    h.timers[0]!.fn();
    expect(reg.update).toHaveBeenCalledTimes(1);
    h.visibility(false);
    expect(reg.update).toHaveBeenCalledTimes(1);
    h.visibility(true);
    expect(reg.update).toHaveBeenCalledTimes(2);
    h.watcher.check();
    expect(reg.update).toHaveBeenCalledTimes(3);
  });

  it("tells the waiting worker to take over and reloads once it has", async () => {
    vi.useFakeTimers();
    try {
      const waiting = fakeWorker("installed");
      const h = harness(fakeRegistration(waiting));
      await vi.runAllTimersAsync();
      h.watcher.apply();
      expect(waiting.messages).toEqual([{ type: "SKIP_WAITING" }]);
      expect(h.watcher.offer().applying).toBe(true);
      expect(updateLabel(h.watcher.offer(), "1.0.8")).toBe("Updating");
      // A second tap does not send a second message.
      h.watcher.apply();
      expect(waiting.messages).toHaveLength(1);
      expect(h.deps.reload).not.toHaveBeenCalled();
      h.controllerChange();
      expect(h.deps.reload).toHaveBeenCalledTimes(1);
      // The fallback does not reload a second time.
      vi.advanceTimersByTime(RELOAD_FALLBACK_MS);
      expect(h.deps.reload).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the offer when the new build activates without waiting, and the tap is a plain reload", async () => {
    // A page no worker controls does not hold a new build back: it installs and activates at once.
    const reg = fakeRegistration();
    const { watcher, deps } = harness(reg);
    await settle();
    const worker = fakeWorker();
    reg.arrive(worker);
    worker.setState("installed");
    reg.installing = null;
    worker.setState("activating");
    worker.setState("activated");
    await settle();
    expect(watcher.offer()).toMatchObject({ waiting: true, version: "1.0.9" });
    watcher.apply();
    expect(watcher.offer().applying).toBe(true);
    expect(deps.reload).toHaveBeenCalledTimes(1);
    expect(worker.messages).toEqual([]); // nothing to tell a worker that is already active
  });

  it("reloads anyway when the new worker has not taken over in time", async () => {
    vi.useFakeTimers();
    try {
      const h = harness(fakeRegistration(fakeWorker("installed")));
      await vi.runAllTimersAsync();
      h.watcher.apply();
      vi.advanceTimersByTime(RELOAD_FALLBACK_MS);
      expect(h.deps.reload).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("words the row with the version when it is known and is not the one running", () => {
    expect(updateLabel({ waiting: true, version: "1.0.9", applying: false }, "1.0.8")).toBe("Update to 1.0.9");
    expect(updateLabel({ waiting: true, version: "1.0.8", applying: false }, "1.0.8")).toBe("Update Bar Line");
  });
});

describe("the deployed version", () => {
  it("reads version.json past every cache, and answers null for anything but a version string", async () => {
    const calls: Array<[string, RequestInit | undefined]> = [];
    const answer = (status: number, body: unknown) => vi.fn((url: string, init?: RequestInit) => { calls.push([url, init]); return Promise.resolve(new Response(JSON.stringify(body), { status })); });
    vi.stubGlobal("fetch", answer(200, { version: "1.0.9" }));
    expect(await fetchDeployedVersion()).toBe("1.0.9");
    expect(calls[0]![0].endsWith("version.json")).toBe(true);
    expect(calls[0]![1]).toEqual({ cache: "no-store" });
    vi.stubGlobal("fetch", answer(404, {}));
    expect(await fetchDeployedVersion()).toBeNull();
    vi.stubGlobal("fetch", answer(200, { version: 9 }));
    expect(await fetchDeployedVersion()).toBeNull();
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("offline"))));
    expect(await fetchDeployedVersion()).toBeNull();
    vi.unstubAllGlobals();
  });
});
