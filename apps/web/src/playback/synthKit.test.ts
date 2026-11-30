import { describe, it, expect } from "vitest";
import { KEY } from "barline-engrave";
import { KIT_GAIN, createSynthKit } from "./synthKit";

interface FakeNode { connect(target: FakeNode): FakeNode; disconnect(): void; start(): void; stop(): void; target: FakeNode | null; gain?: { value: number } }

/** Minimal Web Audio double: counts nodes, remembers what each connects to, accepts params, never throws. */
function fakeAudioContext() {
  let created = 0;
  const gains: FakeNode[] = [];
  const param = () => ({ value: 0, setValueAtTime() { return this; }, exponentialRampToValueAtTime() { return this; } });
  const node = (extra: Record<string, unknown> = {}): FakeNode => {
    created++;
    const n: FakeNode = { target: null, connect(t) { n.target = t; return t; }, disconnect() {}, start() {}, stop() {}, ...extra };
    return n;
  };
  const ctx = {
    sampleRate: 48000,
    currentTime: 0,
    destination: node(),
    createGain: () => { const g = node({ gain: param() }); gains.push(g); return g; },
    /** Gain nodes wired straight to the destination, in creation order: the drum bus, then the guide bus. */
    buses: () => gains.filter((g) => g.target === ctx.destination),
    /** The bus a node ends up on, following gain envelopes. */
    busOf: (n: FakeNode) => { let x = n; while (x.target && x.target !== ctx.destination && !ctx.buses().includes(x.target)) x = x.target; return x.target; },
    gains,
    createOscillator: () => node({ type: "sine", frequency: param() }),
    createBufferSource: () => node({ buffer: null }),
    createBiquadFilter: () => node({ type: "lowpass", frequency: param(), Q: param() }),
    createBuffer: (_ch: number, len: number) => ({ getChannelData: () => new Float32Array(len) }),
    count: () => created,
  };
  return ctx;
}

describe("createSynthKit", () => {
  it("leaves a drum turned off silent, the hi-hat foot with the hi-hat, and the rest as they were", () => {
    const ctx = fakeAudioContext();
    const kit = createSynthKit(ctx as unknown as AudioContext);
    kit.setDrumLevels({ kick: 0, hihat: 0 });
    const before = ctx.count();
    kit.hit("kick", 0, 0.85, []);
    kit.hit("hhfoot", 0.5, 0.85, []);
    expect(ctx.count()).toBe(before); // nothing made for a silent drum
    kit.hit("snare", 1, 0.85, []);
    expect(ctx.count()).toBeGreaterThan(before);
    kit.setDrumLevels({});
    const full = ctx.count();
    kit.hit("kick", 2, 0.85, []);
    expect(ctx.count()).toBeGreaterThan(full);
  });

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

  it("sends the click through its own guide bus whose gain follows the level, and the drums through the master", () => {
    const ctx = fakeAudioContext();
    const kit = createSynthKit(ctx as unknown as AudioContext);
    const [master, guide] = ctx.buses();
    expect(ctx.buses()).toHaveLength(2);
    expect(master!.gain!.value).toBe(KIT_GAIN);
    expect(guide!.gain!.value).toBe(KIT_GAIN);
    // Envelopes made by a click land on the guide bus; a hit's envelopes land on the master.
    const before = ctx.gains.length;
    kit.click(1, true);
    const clickEnv = ctx.gains.slice(before);
    expect(clickEnv.length).toBeGreaterThan(0);
    for (const g of clickEnv) expect(ctx.busOf(g)).toBe(guide);
    const mid = ctx.gains.length;
    kit.hit("snare", 1, 0.85, []);
    const hitEnv = ctx.gains.slice(mid);
    expect(hitEnv.length).toBeGreaterThan(0);
    for (const g of hitEnv) expect(ctx.busOf(g)).toBe(master);
    // The level maps straight onto the guide gain, clamped, and leaves the drums alone.
    kit.setGuideLevel(0.35);
    expect(guide!.gain!.value).toBeCloseTo(0.35);
    // The drum level scales the master from its full 0.8 and leaves the guide alone; nonsense is silence.
    kit.setDrumLevel(0.5);
    expect(master!.gain!.value).toBeCloseTo(KIT_GAIN * 0.5);
    expect(guide!.gain!.value).toBeCloseTo(0.35);
    kit.setDrumLevel(0);
    expect(master!.gain!.value).toBe(0);
    kit.setDrumLevel(Number.NaN);
    expect(master!.gain!.value).toBe(0);
    kit.setDrumLevel(1);
    expect(master!.gain!.value).toBeCloseTo(KIT_GAIN);
    expect(master!.gain!.value).toBe(KIT_GAIN);
    kit.setGuideLevel(1);
    expect(guide!.gain!.value).toBe(1);
    kit.setGuideLevel(0);
    expect(guide!.gain!.value).toBe(0);
    kit.setGuideLevel(7);
    expect(guide!.gain!.value).toBe(1);
    kit.setGuideLevel(Number.NaN);
    expect(guide!.gain!.value).toBe(0);
    kit.dispose();
    expect(() => kit.setGuideLevel(0.5)).not.toThrow();
  });
});
