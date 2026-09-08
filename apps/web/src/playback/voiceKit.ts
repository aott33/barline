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

/**
 * How far into a clip the word actually starts. The recordings carry 35 to
 * 47 ms of room tone before the voice (106 ms on "trip"), and a clip started
 * on the beat then speaks that much late: at 76 bpm that is a tenth of an
 * eighth note, and a drummer hears the count trailing the drum it names. So
 * the lead is measured once at decode and the clip starts that far in. The
 * threshold is a tenth of the clip's own peak, which steps over room tone and
 * lands on the consonant. A buffer this cannot read (no channel data) plays
 * from the start, as before.
 */
export const LEAD_THRESHOLD = 0.1;
export function clipLead(buf: AudioBuffer): number {
  try {
    if (typeof buf.getChannelData !== "function" || !buf.sampleRate) return 0;
    const data = buf.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < data.length; i++) { const a = Math.abs(data[i]!); if (a > peak) peak = a; }
    if (peak === 0) return 0;
    const thr = peak * LEAD_THRESHOLD;
    for (let i = 0; i < data.length; i++) if (Math.abs(data[i]!) > thr) return i / buf.sampleRate;
    return 0;
  } catch {
    return 0;
  }
}

export function createVoiceKit(ctx: VoiceAudioContext, base: Kit, clips: ClipStore = sharedClipStore()): VoiceKit {
  const decoded = new Map<string, { buf: AudioBuffer; lead: number }>();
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
        if (!disposed) decoded.set(file, { buf, lead: clipLead(buf) });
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
    const clip = file ? decoded.get(file) : undefined;
    if (!clip) {
      if (file) load(word);
      base.click(time, accent);
      return;
    }
    try {
      const src = ctx.createBufferSource();
      src.buffer = clip.buf;
      const g = ctx.createGain();
      g.gain.value = accent ? VOICE_GAIN_ACCENT : VOICE_GAIN;
      src.connect(g);
      g.connect(bus);
      // Skip the clip's leading silence, so the word lands on the beat and not a few hundredths after it.
      src.start(time, clip.lead);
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
