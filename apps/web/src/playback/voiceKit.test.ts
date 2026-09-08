import { describe, it, expect } from "vitest";
import { CLIP_WORDS, VOICE_BUS_GAIN, VOICE_GAIN, VOICE_GAIN_ACCENT, clipLead, createClipStore, createVoiceKit, type VoiceAudioContext } from "./voiceKit";
import { createNoopKit } from "./noopKit";

/** Web Audio double whose decodeAudioData resolves only when the test says so. */
function fakeAudioContext() {
  const started: { buffer: unknown; time: number; gain: number; offset?: number }[] = [];
  const decodes: { data: ArrayBuffer; resolve(b: unknown): void; reject(e: unknown): void }[] = [];
  const dest = { kind: "destination" };
  const gains: { gain: { value: number }; target: unknown }[] = [];
  const ctx = {
    destination: dest as unknown as AudioNode,
    createGain() {
      const g = { gain: { value: 1 }, target: null as unknown, connect(t: unknown) { g.target = t; return g; } };
      gains.push(g);
      return g as unknown as GainNode;
    },
    createBufferSource() {
      let gain = 1;
      const src = {
        buffer: null as unknown,
        connect(node: { gain?: { value: number } }) { if (node.gain) gain = node.gain.value; return node; },
        start(t: number, offset?: number) { started.push({ buffer: src.buffer, time: t, gain, ...(offset ? { offset } : {}) }); },
      };
      return src as unknown as AudioBufferSourceNode;
    },
    decodeAudioData(data: ArrayBuffer) {
      return new Promise<AudioBuffer>((resolve, reject) => { decodes.push({ data, resolve, reject }); });
    },
  } satisfies VoiceAudioContext;
  return { ctx, started, decodes, gains, dest };
}

const tick = () => new Promise<void>((r) => setTimeout(r, 0));

function fakeFetch(fail: string[] = []) {
  const urls: string[] = [];
  const fetch = async (url: string) => {
    urls.push(url);
    const ok = !fail.some((f) => url.endsWith(f));
    return { ok, arrayBuffer: async () => new TextEncoder().encode(url).buffer as ArrayBuffer };
  };
  return { fetch, urls };
}

describe("createClipStore", () => {
  it("builds clip urls under the base and caches them", async () => {
    const f = fakeFetch();
    const store = createClipStore({ fetch: f.fetch, baseUrl: "/app/" });
    await store.bytes("+");
    await store.bytes("+");
    await store.bytes("1");
    expect(f.urls).toEqual(["/app/counts/and.wav", "/app/counts/1.wav"]);
    expect(await store.bytes("nope")).toBeNull();
    store.prefetch();
    await tick();
    expect(new Set(f.urls).size).toBe(Object.keys(CLIP_WORDS).length);
  });

  it("returns null for a failed fetch and a missing base slash still works", async () => {
    const f = fakeFetch(["e.wav"]);
    const store = createClipStore({ fetch: f.fetch, baseUrl: "/x" });
    expect(await store.bytes("e")).toBeNull();
    expect(f.urls).toEqual(["/x/counts/e.wav"]);
    const broken = createClipStore({ fetch: async () => { throw new Error("offline"); } });
    expect(await broken.bytes("1")).toBeNull();
  });
});

/** A one-channel buffer with `silent` seconds of near-nothing before a tone. */
function bufferWithLead(sampleRate: number, silent: number, seconds = 0.3) {
  const n = Math.round(sampleRate * seconds);
  const data = new Float32Array(n);
  const start = Math.round(sampleRate * silent);
  for (let i = 0; i < n; i++) data[i] = i < start ? 0.002 * Math.sin(i) : 0.6 * Math.sin(i / 3);
  return { sampleRate, numberOfChannels: 1, length: n, duration: seconds, getChannelData: () => data } as unknown as AudioBuffer;
}

describe("clipLead", () => {
  it("measures the room tone before the word, and reads a buffer it cannot scan as no lead", () => {
    expect(clipLead(bufferWithLead(10000, 0.045))).toBeCloseTo(0.045, 3);
    expect(clipLead(bufferWithLead(10000, 0))).toBeLessThan(0.001); // the word starts at once
    expect(clipLead({ kind: "decoded" } as unknown as AudioBuffer)).toBe(0);
    expect(clipLead(bufferWithLead(10000, 0.3))).toBeLessThan(0.001); // all one level: the peak is that level, so it starts at once
  });
});

describe("createVoiceKit", () => {
  it("starts a clip past its leading silence, so the word lands on the beat", async () => {
    const { ctx, started, decodes } = fakeAudioContext();
    const f = fakeFetch();
    const kit = createVoiceKit(ctx, createNoopKit(), createClipStore({ fetch: f.fetch }));
    kit.say("3", 0, false);
    await tick();
    const buf = bufferWithLead(48000, 0.041);
    decodes[0]!.resolve(buf);
    await tick();
    kit.say("3", 2, false);
    expect(started).toHaveLength(1);
    expect(started[0]!.time).toBe(2);
    expect(started[0]!.offset).toBeCloseTo(0.041, 3);
  });

  it("clicks until a clip has decoded, then plays the buffer with the voice gain", async () => {
    const { ctx, started, decodes } = fakeAudioContext();
    const base = createNoopKit();
    const f = fakeFetch();
    const kit = createVoiceKit(ctx, base, createClipStore({ fetch: f.fetch }));
    kit.say("1", 1, true);
    expect(base.clicks()).toEqual([{ type: "click", time: 1, accent: true }]);
    expect(started).toHaveLength(0);
    await tick();
    // The fetch happened once and the decode is pending.
    expect(f.urls).toEqual(["/counts/1.wav"]);
    kit.say("1", 1.5, false);
    expect(base.clicks()).toHaveLength(2);
    expect(decodes).toHaveLength(1);
    const buf = { kind: "decoded" };
    decodes[0]!.resolve(buf);
    await tick();
    expect(kit.ready()).toEqual(["1"]);
    kit.say("1", 2, false);
    kit.say("1", 2.75, true);
    expect(started).toEqual([{ buffer: buf, time: 2, gain: VOICE_GAIN }, { buffer: buf, time: 2.75, gain: VOICE_GAIN_ACCENT }]);
    expect(base.clicks()).toHaveLength(2);
  });

  it("plays clips through one voice bus whose level the guide setting scales, and forwards the level to the base kit", async () => {
    const { ctx, decodes, gains, dest } = fakeAudioContext();
    const base = createNoopKit();
    const kit = createVoiceKit(ctx, base, createClipStore({ fetch: fakeFetch().fetch }));
    // The bus is the one gain wired to the destination, at the default level.
    const bus = gains.find((g) => g.target === dest)!;
    expect(bus).toBeDefined();
    expect(bus.gain.value).toBe(VOICE_BUS_GAIN);
    kit.say("2", 1, false);
    await tick();
    decodes[0]!.resolve({ kind: "decoded" });
    await tick();
    const before = gains.length;
    kit.say("2", 2, false);
    // The clip's own gain connects to the bus, not to the destination.
    const clipGain = gains.slice(before);
    expect(clipGain).toHaveLength(1);
    expect(clipGain[0]!.target).toBe(bus);
    expect(gains.filter((g) => g.target === dest)).toHaveLength(1);
    kit.setGuideLevel(0.25);
    expect(bus.gain.value).toBe(0.25);
    expect(base.guideLevel()).toBe(0.25);
    kit.setGuideLevel(3);
    expect(bus.gain.value).toBe(1);
    expect(base.guideLevel()).toBe(3); // the wrapped kit clamps for itself
    kit.dispose();
    expect(() => kit.setGuideLevel(0.5)).not.toThrow();
    expect(base.guideLevel()).toBe(0.5);
  });

  it("preloads every clip once and maps + to the and clip", async () => {
    const { ctx, decodes } = fakeAudioContext();
    const f = fakeFetch();
    const kit = createVoiceKit(ctx, createNoopKit(), createClipStore({ fetch: f.fetch }));
    kit.preload();
    kit.preload();
    await tick();
    expect(f.urls).toHaveLength(17);
    expect(f.urls).toContain("/counts/and.wav");
    expect(f.urls).toContain("/counts/trip.wav");
    expect(decodes).toHaveLength(17);
  });

  it("never throws: unknown words, failed fetches, failed decodes and disposal all end as clicks or silence", async () => {
    const { ctx, started, decodes } = fakeAudioContext();
    const base = createNoopKit();
    const f = fakeFetch(["a.wav"]);
    const kit = createVoiceKit(ctx, base, createClipStore({ fetch: f.fetch }));
    kit.say("banana", 1, false);
    kit.say("a", 1, false);
    kit.say("e", 1, false);
    await tick();
    expect(base.clicks()).toHaveLength(3);
    expect(decodes).toHaveLength(1); // only "e" got bytes to decode
    decodes[0]!.reject(new Error("bad wav"));
    await tick();
    kit.say("e", 2, false);
    expect(base.clicks()).toHaveLength(4);
    expect(kit.ready()).toEqual([]);
    // Hits and clicks pass straight through; dispose reaches the base kit and silences the voice.
    kit.hit("snare", 3, 0.85, ["accent"]);
    kit.click(3, true);
    expect(base.hits()).toHaveLength(1);
    kit.dispose();
    kit.say("1", 4, true);
    expect(started).toHaveLength(0);
    expect(base.calls.filter((c) => c.type === "dispose")).toHaveLength(1);
  });
});
