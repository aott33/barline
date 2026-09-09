import { useEffect, useState } from "react";
import { addPracticeSeconds, safeStorage, type StorageLike } from "./settings";

/**
 * The practice timer (M3-49): set a target in minutes, start it on a chart,
 * and the minutes land on that day's row for that chart with Play never
 * pressed. The drum-coach's rulings, all of them:
 *
 * - Default 10 minutes, typed into a number field (the phone's number pad
 *   comes up) or stepped by one, the last choice kept on the device. The
 *   coach's list of five was the first cut; the owner asked for a number
 *   you type instead, so any whole minute from 1 to 120 is accepted.
 * - One chart per timer, the one it was started on. Opening another chart
 *   shows the running timer with the first chart's name; starting one there
 *   stops the first and writes its minutes.
 * - Time is counted from the start timestamp, never from ticks, so a phone
 *   asleep on the music stand still counts. Under a minute nothing is
 *   written (an accidental start is not a practice day); from one minute,
 *   each completed minute is written as it completes and the leftover
 *   seconds when stopped, so a closed tab loses under a minute, not the
 *   session.
 * - At the target, one short sound and a line on screen, and the timer keeps
 *   counting until Stop: at the kit you finish the phrase. A timer nobody
 *   stopped is another matter: past four hours it is a forgotten phone, not a
 *   session, so the timer stops itself there, writes the four hours and says
 *   so, rather than putting a day and a half on one row the account would
 *   refuse.
 * - The timer records no tempo. The dial shows the tempo they set, not the
 *   one they played at. While it runs for a chart, a pass on that chart still
 *   records the pass and its tempo but adds no seconds; the timer owns the
 *   minutes (the chart screen applies that rule).
 *
 * The state lives on the device only, under its own key, and never syncs:
 * what syncs is the practice row the minutes are written to.
 */

export const TIMER_KEY = "barline.timer.v1";
export const TIMER_DEFAULT_MINUTES = 10;
export const TIMER_MIN_MINUTES = 1;
export const TIMER_MAX_MINUTES = 120;
/** Nothing shorter than this is written: an accidental start is not a practice day. */
export const TIMER_MIN_SECONDS = 60;
/** Past this the timer was forgotten: it stops itself, writes up to here and says so. */
export const TIMER_MAX_SECONDS = 4 * 3600;

export interface RunningTimer {
  chartId: string;
  /** The chart's title when the timer started, for the line on another chart's screen. */
  chartTitle: string;
  startedAt: number;
  /** Seconds already written to the practice row. */
  written: number;
  /** The target sound has played. */
  chimed: boolean;
}

export interface TimerState {
  /** The target, in minutes. */
  target: number;
  running: RunningTimer | null;
  /** The last timer stopped itself after four hours; shown until the next start or OK. */
  forgotten?: boolean;
}

type Clock = () => number;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

const listeners = new Set<() => void>();
const notify = () => { for (const l of listeners) { try { l(); } catch { /* a listener's error is its own */ } } };

/** Subscribe to timer changes on this device. Returns the unsubscribe function. */
export function subscribeTimer(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const isTarget = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v >= TIMER_MIN_MINUTES && v <= TIMER_MAX_MINUTES;

/** The stored state, checked field by field; anything malformed reads as the default with no timer running. */
export function readTimer(storage: StorageLike | null | undefined): TimerState {
  const fallback: TimerState = { target: TIMER_DEFAULT_MINUTES, running: null };
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(TIMER_KEY);
    if (!raw) return fallback;
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object") return fallback;
    const { target, running, forgotten } = v as { target?: unknown; running?: unknown; forgotten?: unknown };
    const out: TimerState = { target: isTarget(target) ? target : TIMER_DEFAULT_MINUTES, running: null };
    if (forgotten === true) out.forgotten = true;
    if (running && typeof running === "object") {
      const r = running as Record<string, unknown>;
      if (typeof r.chartId === "string" && r.chartId && isNum(r.startedAt) && r.startedAt >= 0 && isNum(r.written) && r.written >= 0) {
        out.running = { chartId: r.chartId, chartTitle: typeof r.chartTitle === "string" ? r.chartTitle : "", startedAt: r.startedAt, written: r.written, chimed: r.chimed === true };
      }
    }
    return out;
  } catch {
    return fallback;
  }
}

function writeTimer(storage: StorageLike, state: TimerState): void {
  try {
    storage.setItem(TIMER_KEY, JSON.stringify(state));
  } catch {
    /* a full device: the timer still shows, the minutes may not be kept */
  }
  notify();
}

/** Whole seconds since the timer started, never past the four hours a forgotten timer is cut at. */
export const timerElapsed = (running: RunningTimer, now: number): number => Math.min(TIMER_MAX_SECONDS, Math.max(0, Math.floor((now - running.startedAt) / 1000)));

/** Whether the timer has run past the point where it counts as forgotten. */
export const timerForgotten = (running: RunningTimer, now: number): boolean => now - running.startedAt >= TIMER_MAX_SECONDS * 1000;

/**
 * The seconds from one moment to another, split at local midnight so each
 * part lands on its own day: a phone asleep from 23:50 to 00:10 puts ten
 * minutes on each day rather than twenty on the new one. Each part carries
 * a moment inside its own day.
 */
export function splitByDay(fromMs: number, toMs: number): Array<{ at: number; seconds: number }> {
  const out: Array<{ at: number; seconds: number }> = [];
  let cursor = fromMs;
  while (cursor < toMs) {
    const d = new Date(cursor);
    const nextMidnight = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime();
    const end = Math.min(nextMidnight, toMs);
    const seconds = Math.round((end - cursor) / 1000);
    if (seconds > 0) out.push({ at: end === nextMidnight ? end - 1 : end, seconds });
    cursor = end;
  }
  return out;
}

/** Whether the target has been reached. */
export const timerDone = (state: TimerState, now: number): boolean => state.running !== null && timerElapsed(state.running, now) >= state.target * 60;

/** Remember the target, held to whole minutes between 1 and 120. */
export function setTimerTarget(storage: StorageLike | null | undefined, minutes: number): void {
  if (!storage || !isNum(minutes)) return;
  const target = Math.min(TIMER_MAX_MINUTES, Math.max(TIMER_MIN_MINUTES, Math.round(minutes)));
  const state = readTimer(storage);
  if (target === state.target) return;
  writeTimer(storage, { ...state, target });
}

/**
 * Writes what the running timer owes the practice row: every completed
 * minute not yet written, or, when `closing`, everything past a minute.
 * Returns the state with `written` moved on. Never writes under a minute.
 */
function settle(storage: StorageLike, state: TimerState, now: number, closing: boolean): TimerState {
  const r = state.running;
  if (!r) return state;
  const elapsed = timerElapsed(r, now);
  if (elapsed < TIMER_MIN_SECONDS) return state;
  const owed = (closing ? elapsed : Math.floor(elapsed / 60) * 60) - r.written;
  if (owed <= 0) return state;
  // The seconds owed ran from the last written moment onwards, split at midnight so each day gets its own.
  const from = r.startedAt + r.written * 1000;
  for (const part of splitByDay(from, from + owed * 1000)) addPracticeSeconds(storage, r.chartId, part.seconds, part.at);
  return { ...state, running: { ...r, written: r.written + owed } };
}

/** Starts the timer on a chart at the remembered target. A timer already running, on any chart, is stopped first and its minutes written. */
export function startTimer(storage: StorageLike | null | undefined, chartId: string, chartTitle: string, now: Clock = Date.now): void {
  if (!storage || !chartId) return;
  // Start is a tap, and a phone only lets a tap open the audio: the sound at the target is made ready here.
  primeChime();
  const t = now();
  const state = settle(storage, readTimer(storage), t, true);
  writeTimer(storage, { target: state.target, running: { chartId, chartTitle, startedAt: t, written: 0, chimed: false } });
}

/** Forgets the note that the last timer stopped itself. */
export function dismissForgotten(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  const state = readTimer(storage);
  if (state.forgotten) writeTimer(storage, { target: state.target, running: state.running });
}

/** Stops the timer, writing the seconds past the last whole minute. Nothing is running afterwards. */
export function stopTimer(storage: StorageLike | null | undefined, now: Clock = Date.now): void {
  if (!storage) return;
  const state = readTimer(storage);
  if (!state.running) return;
  settle(storage, state, now(), true);
  writeTimer(storage, { target: state.target, running: null });
}

/**
 * One look at the clock while the timer runs: writes any minute that has
 * completed since the last look, plays the target sound the first time the
 * target is reached, and stops a timer that has run four hours, writing the
 * four hours and leaving a note. Called every second by the hook, and
 * harmless to call more often or less.
 */
export function tickTimer(storage: StorageLike | null | undefined, now: Clock = Date.now, chime: () => void = playChime): void {
  if (!storage) return;
  const before = readTimer(storage);
  if (!before.running) return;
  const t = now();
  if (timerForgotten(before.running, t)) {
    settle(storage, before, t, true);
    writeTimer(storage, { target: before.target, running: null, forgotten: true });
    return;
  }
  let state = settle(storage, before, t, false);
  if (!state.running!.chimed && timerDone(state, t)) {
    chime();
    state = { ...state, running: { ...state.running!, chimed: true } };
  }
  if (state !== before) writeTimer(storage, state);
}

/** The line shown when the last timer stopped itself. */
export const FORGOTTEN_LINE = "The timer was left running and stopped itself after four hours; four hours went on that day.";

let chimeContext: AudioContext | null = null;

/**
 * Opens the audio on a tap, since a phone will not let a timer tick open it
 * later: a context made outside a gesture starts suspended on an iPhone, and
 * a tone through it is silence. Kept for the target sound. Nothing happens
 * where there is no audio.
 */
export function primeChime(): void {
  try {
    const Ctx = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
    if (!Ctx) return;
    if (!chimeContext || chimeContext.state === "closed") chimeContext = new Ctx();
    if (chimeContext.state === "suspended") void chimeContext.resume().catch(() => undefined);
  } catch {
    chimeContext = null;
  }
}

/**
 * One short two-note sound, once, when the target is reached: distinct from
 * the click and the counting voice, and quiet enough not to be an alarm. It
 * plays even while the transport is playing, on its own context so nothing
 * in the playback code knows about it. Silent where there is no audio.
 */
export function playChime(): void {
  try {
    if (!chimeContext) primeChime();
    const ctx = chimeContext;
    if (!ctx) return;
    if (ctx.state === "suspended") void ctx.resume().catch(() => undefined);
    const t0 = ctx.currentTime;
    for (const [i, hz] of [880, 1320].entries()) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = hz;
      const at = t0 + i * 0.16;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.25, at + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.14);
      osc.connect(gain).connect(ctx.destination);
      osc.start(at);
      osc.stop(at + 0.15);
    }
  } catch {
    /* no audio here */
  }
}

/** "4 of 10 min", the timer's running line; "10 minutes done." once the target is reached. */
export function timerLine(state: TimerState, now: number): string | null {
  if (!state.running) return null;
  if (timerDone(state, now)) return `${state.target} minutes done.`;
  return `${Math.floor(timerElapsed(state.running, now) / 60)} of ${state.target} min`;
}

/**
 * The timer as a screen sees it, re-read on every change on this device and
 * once a second while it runs. The tick is here too, so any screen that shows
 * the timer keeps its minutes written. Two screens in one tab tick in turn
 * and each reads what the other wrote, so a minute is written once; two tabs
 * of the app open on the same timer can each write the same minute, which is
 * rare enough on a phone to be accepted rather than locked against.
 */
export function useTimer(storage: StorageLike | null = safeStorage(), now: Clock = Date.now): { state: TimerState; now: number } {
  const [state, setState] = useState(() => readTimer(storage));
  const [at, setAt] = useState(now);
  useEffect(() => {
    setState(readTimer(storage));
    return subscribeTimer(() => setState(readTimer(storage)));
  }, [storage]);
  const running = state.running !== null;
  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => { tickTimer(storage, now); setAt(now()); }, 1000);
    return () => clearInterval(id);
  }, [running, storage, now]);
  return { state, now: at };
}
