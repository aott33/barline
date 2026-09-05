import { describe, it, expect } from "vitest";
import { CLIP_WORDS, VOICE_GAIN, VOICE_GAIN_ACCENT, createClipStore, createVoiceKit, type VoiceAudioContext } from "./voiceKit";
import { createNoopKit } from "./noopKit";

/** Web Audio double whose decodeAudioData resolves only when the test says so. */
function fakeAudioContext() {
  const started: { buffer: unknown; time: number; gain: number }[] = [];
  const decodes: { data: ArrayBuffer; resolve(b: unknown): void; reject(e: unknown): void }[] = [];
  const dest = { kind: "destination" };
  const ctx = {
    destination: dest as unknown as AudioNode,
    createGain() {
      const g = { gain: { value: 1 }, connect() { return g; } };
      return g as unknown as GainNode;
    },
    createBufferSource() {
      let gain = 1;
      const src = {
        buffer: null as unknown,
        connect(node: { gain?: { value: number } }) { if (node.gain) gain = node.gain.value; return node; },
        start(t: number) { started.push({ buffer: src.buffer, time: t, gain }); },
      };
      return src as unknown as AudioBufferSourceNode;
    },
    decodeAudioData(data: ArrayBuffer) {
      return new Promise<AudioBuffer>((resolve, reject) => { decodes.push({ data, resolve, reject }); });
    },
  } satisfies VoiceAudioContext;
  return { ctx, started, decodes };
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
