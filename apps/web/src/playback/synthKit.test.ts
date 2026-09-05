import { describe, it, expect } from "vitest";
import { KEY } from "barline-engrave";
import { createSynthKit } from "./synthKit";

/** Minimal Web Audio double: counts nodes, accepts params, never throws. */
function fakeAudioContext() {
  let created = 0;
  const param = () => ({ value: 0, setValueAtTime() { return this; }, exponentialRampToValueAtTime() { return this; } });
  const node = (extra: Record<string, unknown> = {}) => {
    created++;
    return { connect() { return this; }, disconnect() {}, start() {}, stop() {}, ...extra };
  };
  const ctx = {
    sampleRate: 48000,
    currentTime: 0,
    destination: node(),
    createGain: () => node({ gain: param() }),
    createOscillator: () => node({ type: "sine", frequency: param() }),
    createBufferSource: () => node({ buffer: null }),
    createBiquadFilter: () => node({ type: "lowpass", frequency: param(), Q: param() }),
    createBuffer: (_ch: number, len: number) => ({ getChannelData: () => new Float32Array(len) }),
    count: () => created,
  };
  return ctx;
}

describe("createSynthKit", () => {
  it("creates nodes for every drum in the key without throwing", () => {
    const ctx = fakeAudioContext();
    const kit = createSynthKit(ctx as unknown as AudioContext);
    const base = ctx.count();
    let last = base;
    for (const id of Object.keys(KEY)) {
      kit.hit(id, 1, 0.85, []);
      expect(ctx.count(), id).toBeGreaterThan(last);
      last = ctx.count();
    }
    kit.hit("hihat", 2, 0.85, ["open"]);
    kit.hit("snare", 2, 0.85, ["rimshot"]);
    kit.hit("snare", 2, 0.85, ["crossStick"]);
    kit.hit("crash", 2, 1.2, ["choke"]);
    kit.hit("ride", 2, 0.85, ["bell"]);
    kit.hit("mystery", 2, 0.85, []);
    expect(ctx.count()).toBeGreaterThan(last);
    last = ctx.count();
    kit.click(3, true);
    kit.click(3.5, false);
    expect(ctx.count()).toBeGreaterThan(last);
    kit.dispose();
    kit.dispose();
    const afterDispose = ctx.count();
    kit.hit("kick", 4, 0.85, []);
    expect(ctx.count()).toBe(afterDispose);
  });
});
