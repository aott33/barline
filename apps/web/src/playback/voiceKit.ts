import { guideGain, type Kit } from "./kit";

/**
 * Spoken counts on top of another kit. The count words are short WAV clips
 * under `<base>counts/` ("1".."12", "and", "e", "a", "trip", "let"), fetched
 * and decoded on first use and cached for the life of the page. Until a clip
 * has arrived the word is a click, so a slow network never silences a beat.
 * Nothing here throws: a failed fetch or decode leaves that word as a click.
 *
 * Two things make a spoken count sit on the beat the way a click does. A
 * click is heard at its first sample; a word is heard where its vowel opens,
 * 10 to 80 ms into these recordings, so each clip starts that far ahead of
 * its beat (`wordOnset`, measured when the clip decodes). And a word is
 * longer than a sixteenth at any real tempo, so the word before it is faded
 * out the moment the next begins, the way "one-ee-and-a" is actually said.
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
/** The most a word may start ahead of its beat, in seconds: a clip that is mostly silence is a clip to trim, not to fling ahead. */
export const ONSET_MAX = 0.1;
/** Seconds the sounding word takes to fade once the next one starts. */
export const CHOKE = 0.02;

/**
 * Where a spoken word lands on the ear, in seconds from the start of its
 * clip: the first 10 ms window whose peak reaches half the clip's, which is
 * where the vowel opens. Zero for a buffer that cannot be read.
 */
export function wordOnset(buf: AudioBuffer): number {
  try {
    const data = buf.getChannelData(0);
    const rate = buf.sampleRate;
    if (!data || !(rate > 0) || data.length === 0) return 0;
    const win = Math.max(1, Math.round(rate * 0.01));
    const peaks: number[] = [];
    for (let i = 0; i < data.length; i += win) {
      let m = 0;
      const end = Math.min(i + win, data.length);
      for (let j = i; j < end; j++) { const v = Math.abs(data[j]!); if (v > m) m = v; }
      peaks.push(m);
    }
    let top = 0;
    for (const p of peaks) if (p > top) top = p;
    if (!(top > 0)) return 0;
    const idx = peaks.findIndex((p) => p >= top * 0.5);
    return Math.min(ONSET_MAX, Math.max(0, (idx * win) / rate));
  } catch {
    return 0;
  }
}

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
  /**
   * Move every word against the click by this many seconds, positive later:
   * the drummer's own ear over the measured onset (M3-106). Held to half a
   * second either way. Takes effect from the next word. Must never throw.
   */
  setVoiceNudge(seconds: number): void;
  /** Words whose clips are decoded and ready. */
  ready(): string[];
}

/** Minimal AudioContext surface the voice kit needs; the real one satisfies it. */
export interface VoiceAudioContext {
  destination: AudioNode;
  /** The audio clock; absent in a double, and then a word never has to start part way through. */
  currentTime?: number;
  createGain(): GainNode;
  createBufferSource(): AudioBufferSourceNode;
  decodeAudioData(data: ArrayBuffer, ok?: (b: AudioBuffer) => void, fail?: (e: unknown) => void): Promise<AudioBuffer> | void;
}

export function createVoiceKit(ctx: VoiceAudioContext, base: Kit, clips: ClipStore = sharedClipStore()): VoiceKit {
  const decoded = new Map<string, { buf: AudioBuffer; onset: number }>();
  const pending = new Set<string>();
  let disposed = false;
  /** Seconds every word is moved by, from the sheet's Voice nudge. */
  let nudge = 0;
  /** The word sounding now, so the next word can stop it. */
  let sounding: { src: AudioBufferSourceNode; g: GainNode; until: number } | null = null;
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
        if (!disposed) decoded.set(file, { buf, onset: wordOnset(buf) });
      } catch {
        /* this word stays a click */
      } finally {
        pending.delete(file);
      }
    })();
  };

  /** Fade the sounding word out at `at` when it would still be running, so two words never overlap. */
  const choke = (at: number) => {
    const s = sounding;
    sounding = null;
    if (!s || at >= s.until) return;
    try {
      s.g.gain.setValueAtTime(s.g.gain.value, at);
      s.g.gain.linearRampToValueAtTime(0, at + CHOKE);
      s.src.stop(at + CHOKE);
    } catch {
      /* a double without automation, or a source already ended */
    }
  };

  const say = (word: string, time: number, accent: boolean) => {
    if (disposed) return;
    const file = CLIP_WORDS[word];
    const entry = file ? decoded.get(file) : undefined;
    if (!entry) {
      if (file) load(word);
      base.click(time, accent);
      return;
    }
    try {
      const src = ctx.createBufferSource();
      src.buffer = entry.buf;
      const g = ctx.createGain();
      g.gain.value = accent ? VOICE_GAIN_ACCENT : VOICE_GAIN;
      src.connect(g);
      g.connect(bus);
      // The vowel on the beat, so the clip starts its onset early, moved by the drummer's own nudge; a beat too close to
      // now starts the clip part way in instead.
      const at = time - entry.onset + nudge;
      const now = ctx.currentTime;
      choke(at);
      if (typeof now === "number" && at < now) src.start(now, now - at);
      else src.start(at);
      const dur = entry.buf.duration;
      sounding = { src, g, until: at + (Number.isFinite(dur) ? dur : 0) };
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
    setDrumLevel(level) { base.setDrumLevel(level); },
    setDrumLevels(levels) { base.setDrumLevels(levels); },
    setVoiceNudge(seconds) { nudge = Number.isFinite(seconds) ? Math.min(0.5, Math.max(-0.5, seconds)) : 0; },
    preload() { if (!disposed) for (const w of Object.keys(CLIP_WORDS)) load(w); },
    ready() { return Object.keys(CLIP_WORDS).filter((w) => decoded.has(CLIP_WORDS[w]!)); },
    dispose() {
      disposed = true;
      decoded.clear();
      sounding = null;
      try { (bus as { disconnect?(): void }).disconnect?.(); } catch { /* already gone */ }
      base.dispose();
    },
  };
}
