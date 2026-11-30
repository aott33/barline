import { drumLevelFor, guideGain, type Kit } from "./kit";
import type { VoiceAudioContext } from "./voiceKit";
import manifest from "./nakedDrums.json";

/**
 * A sampled kit (M3-115): real drums, recorded, one short MP3 per drum per
 * velocity layer per round robin, under `<base>kit/`. The samples are
 * Naked Drums by Wilkinson Audio, CC BY 4.0, trimmed and mixed to mono by
 * `scripts/build_kit.py`, which also writes `nakedDrums.json`, the map this
 * file plays from. The credits screen says so, which is the licence's price.
 *
 * It wraps another kit, the synthesised one, and hands it everything it
 * cannot do itself: the click and the spoken counts, any drum the library
 * did not record (cowbell, tambourine, clap, the two aux voices), and every
 * hit that arrives before its sample has decoded, so a slow network never
 * silences a beat; it plays the placeholder until the real thing lands.
 * The chart screen prefetches the bytes when it opens, so by the time Play
 * is tapped only the decode is left and the first kick is the recording.
 *
 * Three things make samples sound like a drummer rather than a drum machine:
 * - Layers: a soft, a middle and a hard recording per drum, chosen by the
 *   note's velocity, so a ghost note is a different stroke, not a quieter one.
 * - Round robins: two recordings per layer, alternated, so a run of eighths
 *   on the hi-hat does not repeat one sample eight times.
 * - Chokes: a closed hi-hat or the pedal stops an open one that is ringing,
 *   and a choked crash stops the crash, the way a hand on the cymbal does.
 *
 * MP3 rather than Opus, which the plan said: a phone is where this app is
 * used, and `decodeAudioData` on an iPhone will not decode Opus in an Ogg
 * file. Every browser decodes MP3. The encoder pads the front of each file
 * with a few milliseconds of silence that decoders strip inconsistently, so
 * each sample's real onset is measured when it decodes and the hit starts
 * that far early, the way the counting voice already does for its clips.
 */

/** The map the build script writes: which files play for which drum, articulation and velocity. */
export interface KitManifest {
  /** The library and licence, shown on the credits screen. */
  credit: { name: string; by: string; licence: string; licenceUrl: string; source: string };
  drums: Record<string, DrumEntry>;
}

/** One sound: `layers` from soft to hard, each a list of round robin files (without `.mp3`). */
export interface DrumEntry {
  /** Articulation name to sound, `"hit"` being the plain stroke. */
  sounds: Record<string, string[][]>;
  /** Groups a sound stops when it plays, and the group it joins: how a closed hat stops an open one. */
  chokes?: Record<string, { stops: string[]; group?: string }>;
}

export const KIT: KitManifest = manifest as KitManifest;

/** Velocity below this is the soft layer, above `HARD_FROM` the hard one, so a normal stroke (0.85) is the middle recording. */
export const SOFT_BELOW = 0.45;
export const HARD_FROM = 0.95;

/** Seconds a choked sound takes to die, the library's own release for a hi-hat. */
export const CHOKE_RELEASE = 0.2;

/** The most a sample may start ahead of its hit, in seconds: the decoder's padding is milliseconds, and anything more is a file to fix. */
export const ONSET_MAX = 0.05;

/** Gain of the drum bus at full level, matching the synth kit so the drum slider means the same thing for both. */
export const SAMPLE_BUS_GAIN = 0.8;

/** Which recording, given a velocity: the layer index into a list of `n` layers, soft first. */
export function layerFor(velocity: number, n: number): number {
  if (n <= 1) return 0;
  if (n === 2) return velocity >= HARD_FROM ? 1 : 0;
  if (velocity < SOFT_BELOW) return 0;
  if (velocity >= HARD_FROM) return n - 1;
  return Math.min(n - 2, Math.max(1, Math.round(((velocity - SOFT_BELOW) / (HARD_FROM - SOFT_BELOW)) * (n - 2) + 0.5)));
}

/** Gain for a hit: the recording carries most of the dynamics, so this only shades within a layer. */
export const hitGain = (velocity: number): number => 0.55 + 0.45 * Math.min(1.2, Math.max(0, velocity)) / 1.2;

/**
 * Where a decoded drum sample actually starts: the first sample above one
 * percent of its peak, held under `ONSET_MAX`. Zero for a buffer that cannot
 * be read. Drum onsets are sharp, so a percent of peak is the front edge.
 */
export function hitOnset(buf: AudioBuffer): number {
  try {
    const data = buf.getChannelData(0);
    const rate = buf.sampleRate;
    if (!data || !(rate > 0) || data.length === 0) return 0;
    let top = 0;
    for (let i = 0; i < data.length; i++) { const v = Math.abs(data[i]!); if (v > top) top = v; }
    if (!(top > 0)) return 0;
    const gate = top * 0.01;
    let i = 0;
    while (i < data.length && Math.abs(data[i]!) < gate) i++;
    return Math.min(ONSET_MAX, i / rate);
  } catch {
    return 0;
  }
}

/** The sound an articulation list selects for a drum, falling back to the plain hit. */
export function soundFor(entry: DrumEntry, art: readonly string[]): string {
  for (const a of art) if (a in entry.sounds && a !== "hit") return a;
  return "hit";
}

type FetchLike = (url: string) => Promise<{ ok: boolean; arrayBuffer(): Promise<ArrayBuffer> }>;

export interface SampleStore {
  /** Encoded bytes for a file (without `.mp3`), or null when it is unknown or the fetch failed. Cached. */
  bytes(file: string): Promise<ArrayBuffer | null>;
  /** Every file the manifest names. */
  files(): string[];
  /** Start fetching every sample. Safe to call any number of times. */
  prefetch(): void;
}

/** Fetches and caches the encoded samples. Needs no AudioContext, so it can start before the first tap. */
export function createSampleStore(opts: { fetch?: FetchLike; baseUrl?: string; manifest?: KitManifest } = {}): SampleStore {
  const base = opts.baseUrl ?? "/";
  const m = opts.manifest ?? KIT;
  const known = new Set<string>();
  for (const d of Object.values(m.drums)) for (const layers of Object.values(d.sounds)) for (const rr of layers) for (const f of rr) known.add(f);
  const cache = new Map<string, Promise<ArrayBuffer | null>>();
  const doFetch: FetchLike | undefined = opts.fetch
    ?? (typeof globalThis.fetch === "function" ? (url) => globalThis.fetch(url) : undefined);
  const bytes = (file: string): Promise<ArrayBuffer | null> => {
    if (!known.has(file) || !doFetch) return Promise.resolve(null);
    let p = cache.get(file);
    if (!p) {
      const url = `${base.endsWith("/") ? base : base + "/"}kit/${file}.mp3`;
      p = (async () => {
        try {
          const res = await doFetch(url);
          if (!res.ok) return null;
          return await res.arrayBuffer();
        } catch {
          return null;
        }
      })();
      cache.set(file, p);
    }
    return p;
  };
  return { bytes, files: () => [...known], prefetch() { for (const f of known) void bytes(f); } };
}

let shared: SampleStore | null = null;
/** The page-wide sample store, rooted at Vite's base URL so a non-root deploy still finds `/kit/`. */
export function sharedSampleStore(): SampleStore {
  if (!shared) shared = createSampleStore({ baseUrl: import.meta.env.BASE_URL ?? "/" });
  return shared;
}

export interface SampleKit extends Kit {
  /** Fetch and decode every sample now, so the first bar is the real kit. */
  preload(): void;
  /** Files whose samples are decoded and ready. */
  ready(): string[];
}

interface Ringing { src: AudioBufferSourceNode; g: GainNode; group: string }

export function createSampleKit(ctx: VoiceAudioContext, base: Kit, store: SampleStore = sharedSampleStore(), manifest: KitManifest = KIT): SampleKit {
  const decoded = new Map<string, { buf: AudioBuffer; onset: number }>();
  const pending = new Set<string>();
  let disposed = false;
  /** Which round robin plays next, per layer list. */
  const turn = new Map<string[], number>();
  /** Sounds still ringing that a choke could stop, by group. */
  const ringing: Ringing[] = [];

  let levels: Readonly<Record<string, number>> = {};
  const bus = ctx.createGain();
  bus.gain.value = SAMPLE_BUS_GAIN;
  bus.connect(ctx.destination);

  const decode = (data: ArrayBuffer): Promise<AudioBuffer> => new Promise((resolve, reject) => {
    try {
      const r = ctx.decodeAudioData(data, resolve, reject);
      if (r && typeof (r as Promise<AudioBuffer>).then === "function") (r as Promise<AudioBuffer>).then(resolve, reject);
    } catch (e) {
      reject(e);
    }
  });

  const load = (file: string) => {
    if (disposed || decoded.has(file) || pending.has(file)) return;
    pending.add(file);
    void (async () => {
      try {
        const data = await store.bytes(file);
        if (!data || disposed) return;
        // decodeAudioData detaches the buffer it is given; decode a copy so the store's cache survives.
        const buf = await decode(data.slice(0));
        if (!disposed) decoded.set(file, { buf, onset: hitOnset(buf) });
      } catch {
        /* this file stays with the placeholder kit */
      } finally {
        pending.delete(file);
      }
    })();
  };

  const preload = () => { for (const f of store.files()) load(f); };

  /** Stop every ringing sound in these groups, with the library's short release. */
  const choke = (groups: readonly string[], t: number) => {
    for (let i = ringing.length - 1; i >= 0; i--) {
      const r = ringing[i]!;
      if (!groups.includes(r.group)) continue;
      try {
        r.g.gain.setValueAtTime(r.g.gain.value, t);
        r.g.gain.linearRampToValueAtTime(0, t + CHOKE_RELEASE);
        r.src.stop(t + CHOKE_RELEASE);
      } catch { /* already stopped */ }
      ringing.splice(i, 1);
    }
  };

  const hit = (drum: string, time: number, velocity: number, art: readonly string[]) => {
    if (disposed) return;
    // A drum turned off is silent whichever kit would have played it.
    const level = drumLevelFor(levels, drum);
    if (!(level > 0)) return;
    const entry = manifest.drums[drum];
    if (!entry) { base.hit(drum, time, velocity, art); return; }
    const sound = soundFor(entry, art);
    const layers = entry.sounds[sound]!;
    const rr = layers[layerFor(velocity, layers.length)]!;
    const n = turn.get(rr) ?? 0;
    turn.set(rr, n + 1);
    const file = rr[n % rr.length]!;
    const ready = decoded.get(file);
    if (!ready) {
      load(file);
      base.hit(drum, time, velocity, art);
      return;
    }
    const rule = entry.chokes?.[sound];
    if (rule) choke(rule.stops, time);
    try {
      const g = ctx.createGain();
      g.gain.value = hitGain(velocity) * level;
      g.connect(bus);
      const src = ctx.createBufferSource();
      src.buffer = ready.buf;
      src.connect(g);
      // The hit lands where the drum was struck, not where the file starts.
      const at = Math.max(ctx.currentTime ?? 0, time - ready.onset);
      src.start(at);
      if (rule?.group) {
        const r: Ringing = { src, g, group: rule.group };
        ringing.push(r);
        src.onended = () => { const i = ringing.indexOf(r); if (i >= 0) ringing.splice(i, 1); };
        // A cymbal with no choke recording of its own is choked the way a hand does it: it sounds, then it is stopped.
        if (art.includes("choke") && sound === "hit") choke([rule.group], time + 0.15);
      }
    } catch {
      base.hit(drum, time, velocity, art);
    }
  };

  const setDrumLevel = (level: number) => {
    if (disposed) return;
    try { bus.gain.value = SAMPLE_BUS_GAIN * guideGain(level); } catch { /* a detached node */ }
    base.setDrumLevel(level);
  };

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const r of ringing) { try { r.src.stop(); } catch { /* already gone */ } }
    ringing.length = 0;
    try { bus.disconnect(); } catch { /* already gone */ }
    base.dispose();
  };

  return {
    hit,
    click: (t, accent) => base.click(t, accent),
    say: (word, t, accent) => base.say(word, t, accent),
    setGuideLevel: (level) => base.setGuideLevel(level),
    setDrumLevel,
    setDrumLevels: (next) => { levels = next ?? {}; base.setDrumLevels(next); },
    dispose,
    preload,
    ready: () => [...decoded.keys()],
  };
}
