import type { Note } from "@barline/chart-schema";

/**
 * Something that can make drum sounds at scheduled audio-clock times.
 * `synthKit.ts` is the placeholder implementation; a sampled kit is a
 * drop-in replacement. `noopKit.ts` records calls for tests and for
 * environments without audio.
 */
export interface Kit {
  /** Strike `drum` at audio time `time` (seconds) with `velocity` (0..~1.2). */
  hit(drum: string, time: number, velocity: number, art: readonly string[]): void;
  /** Metronome click at audio time `time`; `accent` marks beat one. */
  click(time: number, accent: boolean): void;
  /**
   * Speak a count word at audio time `time`: a beat number ("1".."12") or a
   * syllable ("+", "e", "a", "trip", "let"); `accent` marks beat one. A kit
   * with no voice falls back to a click. Must never throw.
   */
  say(word: string, time: number, accent: boolean): void;
  /**
   * Level of the guide sounds (click and spoken counts) against the drums,
   * 0 to 1. Takes effect at once, including mid-play. Must never throw.
   */
  setGuideLevel(level: number): void;
  /**
   * Level of the drums, 0 to 1, so a drummer can turn them down to nothing
   * and play along to the click or the voice alone. Takes effect at once,
   * mid-play included. Must never throw.
   */
  setDrumLevel(level: number): void;
  /** Release audio resources. Further calls must not throw. */
  dispose(): void;
}

/** A guide level in 0..1 as a gain value; anything odd becomes silence rather than a shriek. */
export const guideGain = (level: number) => (Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0);

/** Playback gain for a note: explicit MIDI velocity wins, then articulation. */
export function velocityFor(note: Note): number {
  if (typeof note.velocity === "number" && Number.isFinite(note.velocity)) {
    return Math.max(0, Math.min(127, note.velocity)) / 127;
  }
  const art = note.art ?? [];
  if (art.includes("ghost")) return 0.3;
  if (art.includes("accent") || art.includes("marcato")) return 1.2;
  return 0.85;
}
