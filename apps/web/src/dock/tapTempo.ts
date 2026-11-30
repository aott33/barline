import { BPM_MAX, BPM_MIN } from "../settings";

/**
 * Tap tempo: the bpm from the average gap between the last few taps.
 * Pure over a list of tap times in seconds, so the maths is testable with any clock.
 */

/** A gap longer than this (seconds) is not part of the same series: the series starts again. */
export const TAP_MAX_GAP = 2;
/** Taps needed before a tempo is set. */
export const TAP_MIN_TAPS = 3;
/** Only the most recent taps count, so the tempo follows a drift instead of averaging it away. */
export const TAP_WINDOW = 4;

export interface TapResult {
  /** The series after this tap: at most TAP_WINDOW times, oldest first. */
  taps: number[];
  /** The tempo set by this tap, or null when the series is still too short. Clamped to the app's range. */
  bpm: number | null;
}

/**
 * Add a tap at `now` (seconds) to `taps`. A gap over TAP_MAX_GAP since the last
 * tap resets the series to this tap alone. From TAP_MIN_TAPS taps on, the bpm
 * is 60 over the mean gap of the last TAP_WINDOW taps, rounded and clamped.
 */
export function tapTempo(taps: readonly number[], now: number): TapResult {
  const last = taps.length ? taps[taps.length - 1]! : null;
  const fresh = last === null || !(now - last <= TAP_MAX_GAP) || now < last;
  const next = fresh ? [now] : [...taps, now].slice(-TAP_WINDOW);
  if (next.length < TAP_MIN_TAPS) return { taps: next, bpm: null };
  const mean = (next[next.length - 1]! - next[0]!) / (next.length - 1);
  if (!(mean > 0)) return { taps: next, bpm: null };
  return { taps: next, bpm: Math.min(BPM_MAX, Math.max(BPM_MIN, Math.round(60 / mean))) };
}

/** Whether a series with its last tap at `last` is still running at `now`. */
export const tapSeriesLive = (taps: readonly number[], now: number) =>
  taps.length > 0 && now - taps[taps.length - 1]! <= TAP_MAX_GAP;
