import { describe, it, expect } from "vitest";
import { KEY } from "barline-engrave";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { CHOKE_RELEASE, KIT, ONSET_MAX, SAMPLE_BUS_GAIN, createSampleKit, createSampleStore, hitGain, hitOnset, layerFor, soundFor, type KitManifest } from "./sampleKit";
import { createNoopKit } from "./noopKit";
import type { VoiceAudioContext } from "./voiceKit";

/** Web Audio double whose decodeAudioData resolves only when the test says so, and which remembers every source started. */
function fakeAudioContext(currentTime = 0) {
  const started: { buffer: unknown; time: number; gain: number }[] = [];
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
        disconnect() {},
      };
      gains.push(g);
      return g as unknown as GainNode;
    },
    createBufferSource() {
      let gain = 1;
      const src = {
        buffer: null as unknown,
        onended: null as null | (() => void),
        connect(node: { gain?: { value: number } }) { if (node.gain) gain = node.gain.value; return node; },
        start(t: number) { started.push({ buffer: src.buffer, time: t, gain }); },
        stop(t?: number) { stops.push(t ?? -1); },
      };
      return src as unknown as AudioBufferSourceNode;
    },
    decodeAudioData(data: ArrayBuffer) {
      return new Promise<AudioBuffer>((resolve, reject) => { decodes.push({ data, resolve, reject }); });
    },
  } satisfies VoiceAudioContext;
  return { ctx, started, stops, ramps, decodes, gains, dest };
}

/** A decoded hit: `lead` seconds of silence, then a sharp front edge, at 1000 samples a second. */
function sample(lead: number, duration = 0.5) {
  const data = new Float32Array(Math.round(duration * 1000));
  data.fill(0.8, Math.round(lead * 1000));
  return { sampleRate: 1000, duration, getChannelData: () => data } as unknown as AudioBuffer;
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

/** A small kit: a snare with three layers and two round robins, a hi-hat that chokes, a crash with a choke sample. */
const SMALL: KitManifest = {
  credit: { name: "Test kit", by: "Nobody", licence: "CC0", licenceUrl: "https://example.test/cc0", source: "https://example.test" },
  drums: {
    snare: { sounds: { hit: [["s1a", "s1b"], ["s2a", "s2b"], ["s3a", "s3b"]], crossStick: [["sx"]] } },
    hihat: {
      sounds: { hit: [["hc"]], open: [["ho"]] },
      chokes: { hit: { stops: ["hihat"] }, open: { stops: ["hihat"], group: "hihat" } },
    },
    crash: { sounds: { hit: [["cr"]], choke: [["crk"]] }, chokes: { hit: { group: "crash", stops: [] }, choke: { stops: ["crash"] } } },
    ride: { sounds: { hit: [["rd"]] }, chokes: { hit: { group: "ride", stops: [] } } },
  },
};

/** Fetch and decode every file the store knows, so the kit is fully ready. */
async function readyAll(f: ReturnType<typeof fakeAudioContext>, kit: ReturnType<typeof createSampleKit>, lead = 0) {
  kit.preload();
  await tick(); await tick();
  for (const d of f.decodes) d.resolve(sample(lead));
  await tick(); await tick();
}

describe("layerFor", () => {
  it("puts a ghost in the soft layer, a normal stroke in the middle and an accent in the hard one", () => {
    expect(layerFor(0.3, 3)).toBe(0);
    expect(layerFor(0.85, 3)).toBe(1);
    expect(layerFor(1.2, 3)).toBe(2);
    expect(layerFor(0.85, 1)).toBe(0);
    expect(layerFor(0.85, 2)).toBe(0);
    expect(layerFor(1.0, 2)).toBe(1);
  });
});

describe("hitOnset", () => {
  it("finds the front edge of a hit and never looks further than the cap", () => {
    expect(hitOnset(sample(0.02))).toBeCloseTo(0.02, 3);
    expect(hitOnset(sample(0.2))).toBe(ONSET_MAX);
    expect(hitOnset(sample(0))).toBe(0);
    expect(hitOnset({ sampleRate: 1000, duration: 0, getChannelData: () => new Float32Array(0) } as unknown as AudioBuffer)).toBe(0);
  });
});

describe("soundFor and hitGain", () => {
  it("picks the articulation the drum has a recording for, else the plain hit, and shades gain within a layer", () => {
    expect(soundFor(SMALL.drums.snare!, ["accent"])).toBe("hit");
    expect(soundFor(SMALL.drums.snare!, ["crossStick"])).toBe("crossStick");
    expect(soundFor(SMALL.drums.hihat!, ["open"])).toBe("open");
    expect(hitGain(0)).toBeCloseTo(0.55);
    expect(hitGain(1.2)).toBeCloseTo(1.0);
    expect(hitGain(5)).toBeCloseTo(1.0);
  });
});

describe("createSampleStore", () => {
  it("fetches only files the manifest names, from <base>kit/, once each, and answers null for the rest", async () => {
    const { fetch, urls } = fakeFetch(["cr.mp3"]);
    const store = createSampleStore({ fetch, baseUrl: "/app", manifest: SMALL });
    expect(store.files().sort()).toEqual(["cr", "crk", "hc", "ho", "rd", "s1a", "s1b", "s2a", "s2b", "s3a", "s3b", "sx"]);
    expect(await store.bytes("s1a")).not.toBeNull();
    expect(await store.bytes("s1a")).not.toBeNull();
    expect(urls).toEqual(["/app/kit/s1a.mp3"]);
    expect(await store.bytes("cr")).toBeNull();
    expect(await store.bytes("nothing")).toBeNull();
  });

  it("prefetches every file the manifest names, once, so the first bar does not wait on the network", async () => {
    const { fetch, urls } = fakeFetch();
    const store = createSampleStore({ fetch, baseUrl: "/", manifest: SMALL });
    store.prefetch();
    store.prefetch();
    await tick(); await tick();
    expect(urls.length).toBe(store.files().length);
    expect(new Set(urls).size).toBe(urls.length);
    expect(urls.every((u) => u.startsWith("/kit/") && u.endsWith(".mp3"))).toBe(true);
  });
});

describe("createSampleKit", () => {
  it("plays the placeholder for a hit whose sample has not arrived, and every drum the library does not have", async () => {
    const f = fakeAudioContext();
    const base = createNoopKit();
    const store = createSampleStore({ fetch: fakeFetch().fetch, manifest: SMALL });
    const kit = createSampleKit(f.ctx, base, store, SMALL);
    kit.hit("snare", 1, 0.85, []);
    kit.hit("cowbell", 1, 0.85, []);
    expect(base.calls.filter((c) => c.type === "hit").map((c) => c.drum)).toEqual(["snare", "cowbell"]);
    expect(f.started).toEqual([]);
    // The first miss started the fetch, so the sample is ready for the next bar.
    await tick(); await tick();
    expect(f.decodes.length).toBe(1);
  });

  it("plays the decoded sample at the hit, early by its onset, on the drum bus, and hands the click and the counts down", async () => {
    const f = fakeAudioContext();
    const base = createNoopKit();
    const kit = createSampleKit(f.ctx, base, createSampleStore({ fetch: fakeFetch().fetch, manifest: SMALL }), SMALL);
    await readyAll(f, kit, 0.02);
    expect(kit.ready().length).toBe(12);
    kit.hit("snare", 2, 0.85, []);
    expect(f.started.length).toBe(1);
    expect(f.started[0]!.time).toBeCloseTo(2 - 0.02, 4);
    expect(f.started[0]!.gain).toBeCloseTo(hitGain(0.85));
    expect(f.gains[0]!.gain.value).toBe(SAMPLE_BUS_GAIN);
    expect(f.gains[0]!.target).toBe(f.dest);
    kit.click(3, true);
    kit.say("1", 3, true);
    expect(base.calls.filter((c) => c.type !== "hit").map((c) => c.type)).toEqual(["click", "say"]);
    expect(base.calls.filter((c) => c.type === "hit")).toEqual([]);
  });

  it("scales one drum's hit by its own level, hands the map to the base kit, and plays nothing for a drum turned off", async () => {
    const f = fakeAudioContext();
    const base = createNoopKit();
    const kit = createSampleKit(f.ctx, base, createSampleStore({ fetch: fakeFetch().fetch, manifest: SMALL }), SMALL);
    await readyAll(f, kit, 0.02);
    kit.setDrumLevels({ snare: 0.5, kick: 0 });
    expect(base.calls.at(-1)).toEqual({ type: "drumLevels", levels: { snare: 0.5, kick: 0 } });
    kit.hit("snare", 1, 0.85, []);
    expect(f.started.length).toBe(1);
    expect(f.started[0]!.gain).toBeCloseTo(hitGain(0.85) * 0.5);
    kit.hit("kick", 2, 0.85, []);
    expect(f.started.length).toBe(1);
    expect(base.hits()).toEqual([]); // off is off, not handed to the placeholder either
    kit.hit("hihat", 3, 0.85, []);
    expect(f.started.length).toBe(2);
    expect(f.started[1]!.gain).toBeCloseTo(hitGain(0.85));
  });

  it("chooses the layer by velocity and alternates the round robins", async () => {
    const f = fakeAudioContext();
    const kit = createSampleKit(f.ctx, createNoopKit(), createSampleStore({ fetch: fakeFetch().fetch, manifest: SMALL }), SMALL);
    await readyAll(f, kit);
    const which = () => new TextDecoder().decode(new Uint8Array((f.started.at(-1)!.buffer as { data?: ArrayBuffer }).data ?? new ArrayBuffer(0)));
    void which;
    kit.hit("snare", 1, 0.3, []);
    kit.hit("snare", 1.5, 0.3, []);
    kit.hit("snare", 2, 0.3, []);
    kit.hit("snare", 2.5, 1.2, []);
    kit.hit("snare", 3, 0.85, ["crossStick"]);
    const buffers = f.started.map((s) => s.buffer);
    expect(buffers[0]).not.toBe(buffers[1]);
    expect(buffers[0]).toBe(buffers[2]);
    expect(buffers[3]).not.toBe(buffers[0]);
    expect(buffers[3]).not.toBe(buffers[1]);
    expect(new Set(buffers).size).toBe(4);
  });

  it("stops an open hi-hat when a closed one plays, with the library's release, and a crash when it is choked", async () => {
    const f = fakeAudioContext();
    const kit = createSampleKit(f.ctx, createNoopKit(), createSampleStore({ fetch: fakeFetch().fetch, manifest: SMALL }), SMALL);
    await readyAll(f, kit);
    kit.hit("hihat", 1, 0.85, ["open"]);
    expect(f.stops).toEqual([]);
    kit.hit("hihat", 1.5, 0.85, []);
    expect(f.stops).toEqual([1.5 + CHOKE_RELEASE]);
    expect(f.ramps.at(-1)).toEqual({ value: 0, at: 1.5 + CHOKE_RELEASE });
    // A closed hat that follows a closed hat stops nothing: nothing is ringing.
    kit.hit("hihat", 2, 0.85, []);
    expect(f.stops.length).toBe(1);
    kit.hit("crash", 3, 1.2, []);
    kit.hit("crash", 3.5, 0.85, ["choke"]);
    expect(f.stops.at(-1)).toBeCloseTo(3.5 + CHOKE_RELEASE);
    // A cymbal with no choke recording is choked by stopping it shortly after it sounds.
    kit.hit("ride", 4, 0.85, ["choke"]);
    expect(f.stops.at(-1)).toBeCloseTo(4 + 0.15 + CHOKE_RELEASE);
  });

  it("scales the drum bus with the level, keeps the base kit in step, and is quiet after dispose", async () => {
    const f = fakeAudioContext();
    const base = createNoopKit();
    const kit = createSampleKit(f.ctx, base, createSampleStore({ fetch: fakeFetch().fetch, manifest: SMALL }), SMALL);
    await readyAll(f, kit);
    kit.setDrumLevel(0.5);
    expect(f.gains[0]!.gain.value).toBeCloseTo(SAMPLE_BUS_GAIN * 0.5);
    expect(base.calls.some((c) => c.type === "drums" && c.level === 0.5)).toBe(true);
    kit.setGuideLevel(0.25);
    expect(base.calls.some((c) => c.type === "guide" && c.level === 0.25)).toBe(true);
    kit.dispose();
    kit.dispose();
    kit.hit("snare", 5, 0.85, []);
    expect(f.started.length).toBe(0);
    expect(base.calls.filter((c) => c.type === "hit")).toEqual([]);
  });
});

describe("the shipped manifest", () => {
  it("covers every drum in the key except the ones the library does not have, and every file it names is in the bundle", () => {
    const missing = Object.keys(KEY).filter((d) => !(d in KIT.drums));
    expect(missing.sort()).toEqual(["aux1", "aux2", "clap", "cowbell", "tambourine"]);
    const files = createSampleStore({ fetch: fakeFetch().fetch }).files();
    expect(files.length).toBeGreaterThan(80);
    const dir = resolve(__dirname, "..", "..", "public", "kit");
    for (const file of files) expect(existsSync(resolve(dir, `${file}.mp3`)), file).toBe(true);
    // Three layers on a drum with dynamics, two round robins each, and articulations a chart can write.
    expect(KIT.drums.snare!.sounds.hit!.length).toBe(3);
    expect(KIT.drums.snare!.sounds.hit!.every((rr) => rr.length === 2)).toBe(true);
    expect(Object.keys(KIT.drums.hihat!.sounds).sort()).toEqual(["halfOpen", "hit", "open"]);
    expect(Object.keys(KIT.drums.snare!.sounds).sort()).toEqual(["crossStick", "hit", "rimshot"]);
    expect(KIT.credit.by).toBe("Wilkinson Audio");
    expect(KIT.credit.licenceUrl).toContain("creativecommons.org/licenses/by/4.0");
  });
});
