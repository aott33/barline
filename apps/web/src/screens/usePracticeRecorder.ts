import { useEffect, useMemo, useRef, useState } from "react";
import type { TransportState } from "../playback";
import { recordPass, safeStorage, type CompletedPass, type StorageLike } from "../settings";

/**
 * Turns the transport's pass counter into practice history. The transport
 * reports `pass` as 1 when the first pass begins after the count-in and one
 * more at every wrap; this watches those reports and records a pass each time
 * the number goes up, with the wall-clock seconds since the pass began and
 * the tempo the dial showed when it began.
 *
 * A pass that is cut short never counts: Stop takes the counter back to 0
 * and the pass in flight is forgotten; a loop change mid-play takes it back
 * to 1 and starts a fresh pass. Nothing here touches playback code; it only
 * reads the state the transport already publishes.
 */

export interface PassRecorderDeps {
  /** Milliseconds since the epoch; Date.now in the app. */
  now(): number;
  record(pass: CompletedPass): void;
}

export interface PassRecorder {
  /** Look at the transport state after it changed, with the tempo the dial shows now. */
  observe(state: Pick<TransportState, "playing" | "pass">, bpm: number): void;
}

export function createPassRecorder(deps: PassRecorderDeps): PassRecorder {
  let current: { pass: number; startedAt: number; bpm: number } | null = null;
  return {
    observe(state, bpm) {
      if (!state.playing || state.pass < 1) {
        // Stopped, or counting in: whatever pass was in flight did not play through.
        current = null;
        return;
      }
      const t = deps.now();
      if (!current || state.pass < current.pass) {
        // The first pass of a play, or of a new loop after a mid-play loop change.
        current = { pass: state.pass, startedAt: t, bpm };
        return;
      }
      if (state.pass === current.pass) return;
      // One pass completed, or several when a hidden tab's frames arrived together: they share the time.
      const n = state.pass - current.pass;
      const seconds = (t - current.startedAt) / 1000 / n;
      for (let i = 0; i < n; i++) deps.record({ seconds, bpm: current.bpm, at: t });
      current = { pass: state.pass, startedAt: t, bpm };
    },
  };
}

/** Records completed passes of `chartId` into the practice store as the transport state changes. */
/**
 * Records every completed pass, and says whether one could not be kept: a
 * full device used to swallow the pass in silence and the row then never
 * reached the account either, so a student practicing for a week saw nothing
 * and was told nothing. True once a pass has been lost on this screen.
 */
/**
 * `timerOwnsSeconds` is true while the practice timer runs for this chart:
 * the pass and its tempo are still recorded, its seconds are not, because
 * they are already inside the timer's minute (the drum-coach's rule against
 * counting the same time twice).
 */
export function usePracticeRecorder(chartId: string, state: TransportState, bpm: number, storage: StorageLike | null = safeStorage(), timerOwnsSeconds = false): boolean {
  const [lost, setLost] = useState(false);
  const timerRef = useRef(timerOwnsSeconds);
  timerRef.current = timerOwnsSeconds;
  const recorder = useMemo(() => createPassRecorder({ now: Date.now, record: (pass) => { if (!recordPass(storage, chartId, timerRef.current ? { ...pass, seconds: 0 } : pass)) setLost(true); } }), [chartId, storage]);
  // The tempo is read when a pass begins, not re-observed when the dial moves mid-pass.
  const bpmRef = useRef(bpm);
  bpmRef.current = bpm;
  useEffect(() => {
    recorder.observe(state, bpmRef.current);
  }, [recorder, state.playing, state.pass]);
  return lost;
}
