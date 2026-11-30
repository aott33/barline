import { describe, it, expect } from "vitest";
import { CHOKE, CLIP_WORDS, ONSET_MAX, VOICE_BUS_GAIN, VOICE_GAIN, VOICE_GAIN_ACCENT, createClipStore, createVoiceKit, wordOnset, type VoiceAudioContext } from "./voiceKit";
import { createNoopKit } from "./noopKit";

/** Web Audio double whose decodeAudioData resolves only when the test says so. */
function fakeAudioContext(currentTime?: number) {
  const started: { buffer: unknown; time: number; gain: number; offset?: number }[] = [];
  const stops: number[] = [];
  const ramps: { value: number; at: number }[] = [];
  const decodes: { data: ArrayBuffer; resolve(b: unknown): void; reject(e: unknown): void }[] = [];
  const dest = { kind: "destination" };
  const gains: { gain: { value: number }; target: unknown }[] = [];
  const ctx = {
    destination: dest as unknown as AudioNode,
    currentTime,
    createGain() {
      const g = {
        gain: { value: 1, setValueAtTime(v: number, t: number) { ramps.push({ value: v, at: t }); }, linearRampToValueAtTime(v: number, t: number) { ramps.push({ value: v, at: t }); } },
        target: null as unknown,
        connect(t: unknown) { g.target = t; return g; },
      };
      gains.push(g);
      return g as unknown as GainNode;
    },
    createBufferSource() {
      let gain = 1;
      const src = {
        buffer: null as unknown,
        connect(node: { gain?: { value: number } }) { if (node.gain) gain = node.gain.value; return node; },
        start(t: number, offset?: number) { started.push(offset === undefined ? { buffer: src.buffer, time: t, gain } : { buffer: src.buffer, time: t, gain, offset }); },
        stop(t: number) { stops.push(t); },
      };
      return src as unknown as AudioBufferSourceNode;
    },
    decodeAudioData(data: ArrayBuffer) {
      return new Promise<AudioBuffer>((resolve, reject) => { decodes.push({ data, resolve, reject }); });
    },
  } satisfies VoiceAudioContext;
  return { ctx, started, stops, ramps, decodes, gains, dest };
}

/** A decoded clip: `lead` seconds of silence, then full level, at 1000 samples a second. */
function clip(lead: number, duration: number) {
  const data = new Float32Array(Math.round(duration * 1000));
  data.fill(1, Math.round(lead * 1000));
  return { sampleRate: 1000, duration, getChannelData: () => data };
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

describe("createVoiceKit", () => {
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
    // The drum level is the base kit's business and passes straight through.
    kit.setDrumLevel(0.4);
    expect(base.drumLevel()).toBe(0.4);
    kit.dispose();
    expect(() => kit.setGuideLevel(0.5)).not.toThrow();
    expect(base.guideLevel()).toBe(0.5);
  });

  it("measures where a word opens and starts the clip that far ahead of its beat", async () => {
    expect(wordOnset(clip(0.05, 0.3) as unknown as AudioBuffer)).toBeCloseTo(0.05);
    expect(wordOnset(clip(0, 0.3) as unknown as AudioBuffer)).toBe(0);
    // Mostly silence is a clip to trim, so the lead is bounded.
    expect(wordOnset(clip(0.4, 0.6) as unknown as AudioBuffer)).toBe(ONSET_MAX);
    // A buffer that cannot be read is a word on its file start.
    expect(wordOnset({ kind: "decoded" } as unknown as AudioBuffer)).toBe(0);
    expect(wordOnset({ sampleRate: 1000, getChannelData: () => new Float32Array(0) } as unknown as AudioBuffer)).toBe(0);
    const { ctx, started, decodes } = fakeAudioContext();
    const kit = createVoiceKit(ctx, createNoopKit(), createClipStore({ fetch: fakeFetch().fetch }));
    kit.say("1", 1, true);
    await tick();
    decodes[0]!.resolve(clip(0.05, 0.3));
    await tick();
    kit.say("1", 2, false);
    expect(started).toHaveLength(1);
    expect(started[0]!.time).toBeCloseTo(1.95);
  });

  it("moves every word by the drummer's nudge, held to half a second, from the next word on", async () => {
    const { ctx, started, decodes } = fakeAudioContext();
    const kit = createVoiceKit(ctx, createNoopKit(), createClipStore({ fetch: fakeFetch().fetch }));
    kit.say("1", 1, true);
    await tick();
    decodes[0]!.resolve(clip(0.05, 0.3));
    await tick();
    kit.setVoiceNudge(0.02);
    kit.say("1", 2, false);
    expect(started[0]!.time).toBeCloseTo(1.97);
    kit.setVoiceNudge(-0.03);
    kit.say("1", 3, false);
    expect(started[1]!.time).toBeCloseTo(2.92);
    kit.setVoiceNudge(9);
    kit.say("1", 4, false);
    expect(started[2]!.time).toBeCloseTo(4.45);
    kit.setVoiceNudge(Number.NaN);
    kit.say("1", 5, false);
    expect(started[3]!.time).toBeCloseTo(4.95);
  });

  it("starts a word part way in when its beat is too close to now to start it early", async () => {
    const { ctx, started, decodes } = fakeAudioContext(1.98);
    const kit = createVoiceKit(ctx, createNoopKit(), createClipStore({ fetch: fakeFetch().fetch }));
    kit.say("2", 1, false);
    await tick();
    decodes[0]!.resolve(clip(0.05, 0.3));
    await tick();
    kit.say("2", 2, false);
    expect(started[0]!.time).toBeCloseTo(1.98);
    expect(started[0]!.offset).toBeCloseTo(0.03);
    // With room to spare it starts early and whole.
    kit.say("2", 3, false);
    expect(started[1]!.time).toBeCloseTo(2.95);
    expect(started[1]!.offset).toBeUndefined();
  });

  it("fades the sounding word out the moment the next one starts, and leaves a word that has ended alone", async () => {
    const { ctx, stops, ramps, decodes } = fakeAudioContext();
    const kit = createVoiceKit(ctx, createNoopKit(), createClipStore({ fetch: fakeFetch().fetch }));
    kit.say("1", 1, true);
    await tick();
    decodes[0]!.resolve(clip(0, 0.3));
    await tick();
    // Two words 0.1 s apart: the first is still sounding, so it stops as the second begins.
    kit.say("1", 2, false);
    kit.say("1", 2.1, false);
    expect(stops).toEqual([2.1 + CHOKE]);
    expect(ramps).toEqual([{ value: VOICE_GAIN, at: 2.1 }, { value: 0, at: 2.1 + CHOKE }]);
    // A word 0.5 s later finds the previous one already over: nothing to stop.
    kit.say("1", 2.6, false);
    expect(stops).toHaveLength(1);
    // Fewer than the clip's length later, it is choked again.
    kit.say("1", 2.8, false);
    expect(stops).toEqual([2.1 + CHOKE, 2.8 + CHOKE]);
    // And the click path never chokes anything.
    kit.say("banana", 2.85, false);
    expect(stops).toHaveLength(2);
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
