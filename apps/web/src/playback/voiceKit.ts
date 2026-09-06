import { guideGain, type Kit } from "./kit";

/**
 * Spoken counts on top of another kit. The count words are short WAV clips
 * under `<base>counts/` ("1".."12", "and", "e", "a", "trip", "let"), fetched
 * and decoded on first use and cached for the life of the page. Until a clip
 * has arrived the word is a click, so a slow network never silences a beat.
 * Nothing here throws: a failed fetch or decode leaves that word as a click.
 */

/** The words `say` understands, mapped to clip file names (without `.wav`). */
export const CLIP_WORDS: Record<string, string> = {
  "+": "and", e: "e", a: "a", trip: "trip", let: "let",
  ...Object.fromEntries(Array.from({ length: 12 }, (_, i) => [String(i + 1), String(i + 1)])),
};

/** Gain for a spoken count; beat one is a touch louder. */
export const VOICE_GAIN = 0.9;
export const VOICE_GAIN_ACCENT = 1.0;
/** Starting level of the voice bus, matching the synth kit's guide bus so the slider's default is the old balance. */
export const VOICE_BUS_GAIN = 0.8;

type FetchLike = (url: string) => Promise<{ ok: boolean; arrayBuffer(): Promise<ArrayBuffer> }>;

export interface ClipStore {
  /** Encoded bytes for a word, or null when the word is unknown or the fetch failed. Cached. */
  bytes(word: string): Promise<ArrayBuffer | null>;
  /** Start fetching every clip. Safe to call any number of times. */
  prefetch(): void;
}

/** Fetches and caches the encoded clips. Needs no AudioContext, so it can run before the first user gesture. */
export function createClipStore(opts: { fetch?: FetchLike; baseUrl?: string } = {}): ClipStore {
  const base = opts.baseUrl ?? "/";
  const cache = new Map<string, Promise<ArrayBuffer | null>>();
  const doFetch: FetchLike | undefined = opts.fetch
    ?? (typeof globalThis.fetch === "function" ? (url) => globalThis.fetch(url) : undefined);
  const bytes = (word: string): Promise<ArrayBuffer | null> => {
    const file = CLIP_WORDS[word];
    if (!file || !doFetch) return Promise.resolve(null);
    let p = cache.get(file);
    if (!p) {
      const url = `${base.endsWith("/") ? base : base + "/"}counts/${file}.wav`;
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
  return { bytes, prefetch() { for (const w of Object.keys(CLIP_WORDS)) void bytes(w); } };
}

let shared: ClipStore | null = null;
/** The page-wide clip store, rooted at Vite's base URL so a non-root deploy still finds `/counts/`. */
export function sharedClipStore(): ClipStore {
  if (!shared) {
    shared = createClipStore({ baseUrl: import.meta.env.BASE_URL ?? "/" });
  }
  return shared;
}

export interface VoiceKit extends Kit {
  /** Fetch and decode every clip now, so the first spoken beat is not a click. */
  preload(): void;
  /** Words whose clips are decoded and ready. */
  ready(): string[];
}

/** Minimal AudioContext surface the voice kit needs; the real one satisfies it. */
export interface VoiceAudioContext {
  destination: AudioNode;
  createGain(): GainNode;
  createBufferSource(): AudioBufferSourceNode;
  decodeAudioData(data: ArrayBuffer, ok?: (b: AudioBuffer) => void, fail?: (e: unknown) => void): Promise<AudioBuffer> | void;
}

export function createVoiceKit(ctx: VoiceAudioContext, base: Kit, clips: ClipStore = sharedClipStore()): VoiceKit {
  const decoded = new Map<string, AudioBuffer>();
  const pending = new Set<string>();
  let disposed = false;
  // Every clip plays through this bus, so one gain change scales the whole voice at once, mid-play included.
  const bus = ctx.createGain();
  bus.gain.value = VOICE_BUS_GAIN;
  bus.connect(ctx.destination);

  const decode = (data: ArrayBuffer): Promise<AudioBuffer> => new Promise((resolve, reject) => {
    try {
      // Promise form where it exists, callback form for older WebKit; resolving twice is harmless.
      const r = ctx.decodeAudioData(data, resolve, reject);
      if (r && typeof (r as Promise<AudioBuffer>).then === "function") (r as Promise<AudioBuffer>).then(resolve, reject);
    } catch (e) {
      reject(e);
    }
  });

  const load = (word: string) => {
    const file = CLIP_WORDS[word];
    if (!file || decoded.has(file) || pending.has(file)) return;
    pending.add(file);
    void (async () => {
      try {
        const data = await clips.bytes(word);
        if (!data || disposed) return;
        // decodeAudioData detaches the buffer it is given; decode a copy so the store's cache survives.
        const buf = await decode(data.slice(0));
        if (!disposed) decoded.set(file, buf);
      } catch {
        /* this word stays a click */
      } finally {
        pending.delete(file);
      }
    })();
  };

  const say = (word: string, time: number, accent: boolean) => {
    if (disposed) return;
    const file = CLIP_WORDS[word];
    const buf = file ? decoded.get(file) : undefined;
    if (!buf) {
      if (file) load(word);
      base.click(time, accent);
      return;
    }
    try {
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const g = ctx.createGain();
      g.gain.value = accent ? VOICE_GAIN_ACCENT : VOICE_GAIN;
      src.connect(g);
      g.connect(bus);
      src.start(time);
    } catch {
      base.click(time, accent);
    }
  };

  return {
    hit: (drum, time, velocity, art) => base.hit(drum, time, velocity, art),
    click: (time, accent) => base.click(time, accent),
    say,
    setGuideLevel(level) {
      if (!disposed) { try { bus.gain.value = guideGain(level); } catch { /* detached node */ } }
      base.setGuideLevel(level);
    },
    preload() { if (!disposed) for (const w of Object.keys(CLIP_WORDS)) load(w); },
    ready() { return Object.keys(CLIP_WORDS).filter((w) => decoded.has(CLIP_WORDS[w]!)); },
    dispose() {
      disposed = true;
      decoded.clear();
      try { (bus as { disconnect?(): void }).disconnect?.(); } catch { /* already gone */ }
      base.dispose();
    },
  };
}
