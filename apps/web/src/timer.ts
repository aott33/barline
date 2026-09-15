import { useEffect, useState } from "react";
import { addPracticeSeconds, removePracticeSeconds, safeStorage, type StorageLike } from "./settings";

/**
 * The practice timer (M3-49): set a target in minutes, start it on a chart,
 * and the minutes land on that day's row for that chart with Play never
 * pressed. The drum-coach's rulings and the owner's calls, together:
 *
 * - Default 10 minutes, typed into a number field (the phone's number pad
 *   comes up) or stepped by one, any whole minute from 1 to 60, the last
 *   choice kept on the device. The coach's list of five was the first cut;
 *   the owner asked for a number you type, and the product owner set the
 *   ceiling at an hour, the longest honest session on one chart.
 * - One chart per timer, the one it was started on. Opening another chart
 *   shows the running timer with the first chart's name; starting one there
 *   stops the first and writes its minutes.
 * - Start, Pause, Start again, and a reset: the shape of a phone's own
 *   timer. Paused time does not count. Reset writes what was played and
 *   clears the timer, so it is also how a session ends.
 * - Time is counted from timestamps, never from ticks, so a phone asleep on
 *   the music stand still counts. Under a minute nothing is written (an
 *   accidental start is not a practice day); from one minute, each completed
 *   minute is written as it completes and the leftover seconds on reset, so
 *   a closed tab loses under a minute, not the session.
 * - At the target, one short sound and a line on screen, and the timer keeps
 *   counting: at the kit you finish the phrase. At twice the target it was
 *   forgotten, not finished: the timer stops itself there, writes what it
 *   counted, says so, and offers to take those minutes back off the day.
 * - The timer records no tempo. The dial shows the tempo they set, not the
 *   one they played at. While it runs for a chart, a pass on that chart still
 *   records the pass and its tempo but adds no seconds; the timer owns the
 *   minutes (the chart screen applies that rule).
 *
 * The state lives on the device only, under its own key, and never syncs:
 * what syncs is the practice row the minutes are written to.
 *
 * A target in passes (M3-111) shares the record. The owner's call: one
 * target with a unit, minutes or passes, never two running at once, so
 * passes replace the timer rather than sit beside it. The coach's ruling:
 * the number is ten, what a teacher says out loud and writes as x10; the
 * switch is two words above the pill with Minutes the default, since
 * minutes count whether or not Play is pressed and passes only move while
 * the chart plays; each unit keeps its own number; the words are "pass 4
 * of 10", then "10 passes done", then "10 done, +2" as the loop keeps
 * going; and a tempo nudge carries the count, never resets it. Passes are
 * counted by the transport, so nothing here runs a clock for them: the
 * record holds the unit and the number, and `passWords` turns a count into
 * the two strings the dock shows and speaks.
 */

export const TIMER_KEY = "barline.timer.v1";
export const TIMER_DEFAULT_MINUTES = 10;
export const TIMER_MIN_MINUTES = 1;
export const TIMER_MAX_MINUTES = 60;
/** Nothing shorter than this is written: an accidental start is not a practice day. */
export const TIMER_MIN_SECONDS = 60;
export const PASS_DEFAULT_TARGET = 10;
export const PASS_MIN_TARGET = 1;
export const PASS_MAX_TARGET = 100;
/**
 * Characters the Loop button's second line holds at the narrowest phone
 * width before the counting form wraps: "pass 4 of 10" fits and "pass 10
 * of 12" drops its word. It governs the counting form only; the words at
 * and past the target are the coach's as ruled and are not shortened. A
 * working guess until M3-33 measures it on a real phone; the strings are a
 * pure function of this number, so the tests pin the strings and the
 * measurement changes one constant.
 */
export const PASS_LINE_BUDGET = 12;

/** What the target counts: minutes on the clock, or passes the chart plays. */
export type TimerUnit = "minutes" | "passes";

/** One write the timer made to a practice row: when, and how many seconds. Kept so a forgotten session can be taken back. */
export interface TimerWrite { at: number; seconds: number }

export interface RunningTimer {
  chartId: string;
  /** The chart's title when the timer started, for the line on another chart's screen. */
  chartTitle: string;
  /** Seconds counted in the segments before the current one: what Pause has banked. */
  banked: number;
  /** When the current segment began, or null while paused. */
  segmentStart: number | null;
  /** Seconds already written to the practice row, and the writes themselves. */
  written: number;
  writes: TimerWrite[];
  /** The target sound has played. */
  chimed: boolean;
}

/** The note left when a timer stopped itself at twice its target. */
export interface ForgottenTimer {
  chartId: string;
  chartTitle: string;
  /** The minutes it counted before it stopped itself. */
  minutes: number;
  /** What it wrote, so Undo can take exactly that back. */
  writes: TimerWrite[];
}

export interface TimerState {
  /** The target, in minutes. */
  target: number;
  /** Which target is in play. Minutes unless the drummer chose passes. */
  unit: TimerUnit;
  /** The target in passes, kept whether or not passes is the unit in play, so switching back finds it. */
  passTarget: number;
  running: RunningTimer | null;
  /** The last timer stopped itself; shown until Undo, OK or the next start. */
  forgotten?: ForgottenTimer;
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
const isPassTarget = (v: unknown): v is number => isNum(v) && Number.isInteger(v) && v >= PASS_MIN_TARGET && v <= PASS_MAX_TARGET;
const isUnit = (v: unknown): v is TimerUnit => v === "minutes" || v === "passes";

/** The fields every write carries forward, whatever else it sets: the targets and the unit. */
const kept = (state: TimerState): Pick<TimerState, "target" | "unit" | "passTarget"> => ({ target: state.target, unit: state.unit, passTarget: state.passTarget });

const readWrites = (v: unknown): TimerWrite[] =>
  Array.isArray(v) ? v.flatMap((w) => (w && typeof w === "object" && isNum((w as TimerWrite).at) && isNum((w as TimerWrite).seconds) ? [{ at: (w as TimerWrite).at, seconds: (w as TimerWrite).seconds }] : [])) : [];

/** The stored state, checked field by field; anything malformed reads as the default with no timer running. */
export function readTimer(storage: StorageLike | null | undefined): TimerState {
  const fallback: TimerState = { target: TIMER_DEFAULT_MINUTES, unit: "minutes", passTarget: PASS_DEFAULT_TARGET, running: null };
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(TIMER_KEY);
    if (!raw) return fallback;
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== "object") return fallback;
    const { target, unit, passTarget, running, forgotten } = v as { target?: unknown; unit?: unknown; passTarget?: unknown; running?: unknown; forgotten?: unknown };
    // A record written by 1.1 has neither unit nor pass target: it reads as minutes with a target of ten passes it has never used.
    const out: TimerState = { target: isTarget(target) ? target : TIMER_DEFAULT_MINUTES, unit: isUnit(unit) ? unit : "minutes", passTarget: isPassTarget(passTarget) ? passTarget : PASS_DEFAULT_TARGET, running: null };
    if (running && typeof running === "object") {
      const r = running as Record<string, unknown>;
      if (typeof r.chartId === "string" && r.chartId && isNum(r.written) && r.written >= 0) {
        const banked = isNum(r.banked) && r.banked >= 0 ? r.banked : 0;
        const segmentStart = isNum(r.segmentStart) && r.segmentStart >= 0 ? r.segmentStart : null;
        // A row written before pausing existed: the segment start was called startedAt.
        const legacyStart = isNum(r.startedAt) && r.startedAt >= 0 ? r.startedAt : null;
        out.running = { chartId: r.chartId, chartTitle: typeof r.chartTitle === "string" ? r.chartTitle : "", banked, segmentStart: segmentStart ?? legacyStart, written: r.written, writes: readWrites(r.writes), chimed: r.chimed === true };
        if (out.running.segmentStart === null && banked === 0) out.running = null;
      }
    }
    if (forgotten && typeof forgotten === "object") {
      const f = forgotten as Record<string, unknown>;
      if (typeof f.chartId === "string" && f.chartId && isNum(f.minutes)) out.forgotten = { chartId: f.chartId, chartTitle: typeof f.chartTitle === "string" ? f.chartTitle : "", minutes: f.minutes, writes: readWrites(f.writes) };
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

/** Whole seconds the timer has counted: what Pause banked plus the current segment. Never past the point it stops itself. */
export function timerElapsed(running: RunningTimer, now: number, target = TIMER_MAX_MINUTES): number {
  const live = running.segmentStart === null ? 0 : Math.max(0, (now - running.segmentStart) / 1000);
  return Math.min(forgottenAt(target), Math.floor(running.banked + live));
}

/** Twice the target: where a timer nobody stopped counts as forgotten. */
export const forgottenAt = (target: number): number => 2 * target * 60;

/** Whether the timer has counted its way to the point where it stops itself. */
export const timerForgotten = (state: TimerState, now: number): boolean =>
  state.running !== null && state.running.segmentStart !== null && state.running.banked + (now - state.running.segmentStart) / 1000 >= forgottenAt(state.target);

/** Whether the target has been reached. */
export const timerDone = (state: TimerState, now: number): boolean => state.running !== null && timerElapsed(state.running, now, state.target) >= state.target * 60;

export const timerPaused = (state: TimerState): boolean => state.running !== null && state.running.segmentStart === null;

/**
 * The seconds from one moment to another, split at local midnight so each
 * part lands on its own day: a phone asleep from 23:50 to 00:10 puts ten
 * minutes on each day rather than twenty on the new one. Each part carries
 * a moment inside its own day.
 */
export function splitByDay(fromMs: number, toMs: number): TimerWrite[] {
  const out: TimerWrite[] = [];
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

/** Remember the target, held to whole minutes between 1 and 60. */
export function setTimerTarget(storage: StorageLike | null | undefined, minutes: number): void {
  if (!storage || !isNum(minutes)) return;
  const target = Math.min(TIMER_MAX_MINUTES, Math.max(TIMER_MIN_MINUTES, Math.round(minutes)));
  const state = readTimer(storage);
  if (target === state.target) return;
  writeTimer(storage, { ...state, target });
}

/** Remember which target is in play. Choosing passes is a tap, so the sound at the target is made ready here. */
export function setTimerUnit(storage: StorageLike | null | undefined, unit: TimerUnit): void {
  if (!storage || !isUnit(unit)) return;
  if (unit === "passes") primeChime();
  const state = readTimer(storage);
  if (unit === state.unit) return;
  writeTimer(storage, { ...state, unit });
}

/** Remember the target in passes, held to whole passes between 1 and 100. */
export function setPassTarget(storage: StorageLike | null | undefined, passes: number): void {
  if (!storage || !isNum(passes)) return;
  const passTarget = Math.min(PASS_MAX_TARGET, Math.max(PASS_MIN_TARGET, Math.round(passes)));
  const state = readTimer(storage);
  if (passTarget === state.passTarget) return;
  writeTimer(storage, { ...state, passTarget });
}

/**
 * The count against the target, in the coach's words. `short` is the Loop
 * button's second line: "pass 4 of 10", or "4 of 10" where the word would
 * wrap; "10 passes done" at the target; "10 done, +2" past it, the timer's
 * own overtime shape. `long` is what a screen reader says: "Pass 4 of 10",
 * "10 passes done", "10 passes done, 2 more". Nothing is called clean: the
 * app cannot hear whether a pass was.
 */
export function passWords(pass: number, target: number): { short: string; long: string } {
  if (pass < target) {
    const full = `pass ${pass} of ${target}`;
    return { short: full.length <= PASS_LINE_BUDGET ? full : `${pass} of ${target}`, long: `Pass ${pass} of ${target}` };
  }
  const done = `${target} ${target === 1 ? "pass" : "passes"} done`;
  if (pass === target) return { short: done, long: done };
  const over = pass - target;
  return { short: `${target} done, +${over}`, long: `${done}, ${over} more` };
}

/**
 * Whether the count has just reached the target, so the sound plays: once
 * per run, the first time the count gets there. A run is one Play, or one
 * loop, since a new loop starts its own count without stopping: the count
 * dropping back to 1 is a new run, and reaching the target again on it
 * sounds again. Past the target nothing sounds, and a target changed under
 * a count that already stands past it does not sound either, because the
 * count did not reach anything.
 */
export function chimeDue(prev: number, next: number, target: number): boolean {
  return next !== prev && next >= target && (prev < target || next <= 1);
}

/**
 * Writes what the running timer owes the practice row: every completed
 * minute not yet written, or, when `closing`, everything past a minute.
 * The seconds owed are taken to have ended now and are split at midnight.
 * Returns the state with `written` and `writes` moved on. Never writes under
 * a minute.
 */
function settle(storage: StorageLike, state: TimerState, now: number, closing: boolean): TimerState {
  const r = state.running;
  if (!r) return state;
  const elapsed = timerElapsed(r, now, state.target);
  if (elapsed < TIMER_MIN_SECONDS) return state;
  const owed = (closing ? elapsed : Math.floor(elapsed / 60) * 60) - r.written;
  if (owed <= 0) return state;
  const parts = splitByDay(now - owed * 1000, now);
  for (const part of parts) addPracticeSeconds(storage, r.chartId, part.seconds, part.at);
  return { ...state, running: { ...r, written: r.written + owed, writes: [...r.writes, ...parts] } };
}

/** Starts the timer on a chart at the remembered target, or resumes it when it is paused on this chart. A timer running on another chart is closed first and its minutes written. */
export function startTimer(storage: StorageLike | null | undefined, chartId: string, chartTitle: string, now: Clock = Date.now): void {
  if (!storage || !chartId) return;
  // Start is a tap, and a phone only lets a tap open the audio: the sound at the target is made ready here.
  primeChime();
  const t = now();
  const state = readTimer(storage);
  if (state.running && state.running.chartId === chartId && state.running.segmentStart === null) {
    writeTimer(storage, { ...kept(state), running: { ...state.running, segmentStart: t } });
    return;
  }
  const settled = settle(storage, state, t, true);
  writeTimer(storage, { ...kept(settled), running: { chartId, chartTitle, banked: 0, segmentStart: t, written: 0, writes: [], chimed: false } });
}

/** Pauses the timer: the seconds so far are banked and the clock stops. Nothing is written until a minute completes or the timer is reset. */
export function pauseTimer(storage: StorageLike | null | undefined, now: Clock = Date.now): void {
  if (!storage) return;
  const state = readTimer(storage);
  const r = state.running;
  if (!r || r.segmentStart === null) return;
  const t = now();
  const banked = r.banked + Math.max(0, (t - r.segmentStart) / 1000);
  writeTimer(storage, { ...state, running: { ...r, banked, segmentStart: null } });
}

/** Resets the timer, writing the seconds past the last whole minute. Nothing is running afterwards; this is how a session ends. */
export function resetTimer(storage: StorageLike | null | undefined, now: Clock = Date.now): void {
  if (!storage) return;
  const state = readTimer(storage);
  if (!state.running) return;
  settle(storage, state, now(), true);
  writeTimer(storage, { ...kept(state), running: null });
}

/**
 * One look at the clock while the timer runs: writes any minute that has
 * completed since the last look, plays the target sound the first time the
 * target is reached, and at twice the target stops the timer as forgotten,
 * writing what it counted and leaving a note with an Undo. Called every
 * second by the hook, and harmless to call more often or less.
 */
export function tickTimer(storage: StorageLike | null | undefined, now: Clock = Date.now, chime: () => void = playChime): void {
  if (!storage) return;
  const before = readTimer(storage);
  if (!before.running || before.running.segmentStart === null) return;
  const t = now();
  if (timerForgotten(before, t)) {
    const closed = settle(storage, before, t, true);
    const r = closed.running!;
    writeTimer(storage, { ...kept(before), running: null, forgotten: { chartId: r.chartId, chartTitle: r.chartTitle, minutes: Math.round(forgottenAt(before.target) / 60), writes: r.writes } });
    return;
  }
  let state = settle(storage, before, t, false);
  if (!state.running!.chimed && timerDone(state, t)) {
    chime();
    state = { ...state, running: { ...state.running!, chimed: true } };
  }
  if (state !== before) writeTimer(storage, state);
}

/** Takes the forgotten session's minutes back off the day, and clears the note. */
export function undoForgotten(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  const state = readTimer(storage);
  const f = state.forgotten;
  if (!f) return;
  for (const w of f.writes) removePracticeSeconds(storage, f.chartId, w.seconds, w.at);
  writeTimer(storage, { ...kept(state), running: state.running });
}

/** Keeps the forgotten session's minutes and clears the note. */
export function dismissForgotten(storage: StorageLike | null | undefined): void {
  if (!storage) return;
  const state = readTimer(storage);
  if (state.forgotten) writeTimer(storage, { ...kept(state), running: state.running });
}

/** The note when the last timer stopped itself: "The timer was left running and stopped itself at 20 minutes, twice its target. Those minutes went on the day." */
export function forgottenLine(f: ForgottenTimer): string {
  return `The timer was left running and stopped itself at ${f.minutes} minutes, twice its target. Those minutes went on the day.`;
}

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

/** "4:12" from seconds. */
export const clockLabel = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/**
 * The timer as a clock, the way a phone's own timer reads: counting down to
 * the target, "9:59", then, past it, counting up what is over, "+0:12", with
 * a small label saying the target, "10 min", or "10 min done". Paused is
 * said in the label.
 */
export function timerClock(state: TimerState, now: number): { clock: string; label: string } | null {
  const r = state.running;
  if (!r) return null;
  const elapsed = timerElapsed(r, now, state.target);
  const left = state.target * 60 - elapsed;
  const paused = timerPaused(state) ? ", paused" : "";
  return left > 0
    ? { clock: clockLabel(left), label: `${state.target} min${paused}` }
    : { clock: `+${clockLabel(-left)}`, label: `${state.target} min done${paused}` };
}

/** The timer in one line, for the dock's handle: "9:59 left", or "10 min done, +0:12", with ", paused" while it waits. */
export function timerLine(state: TimerState, now: number): string | null {
  const c = timerClock(state, now);
  if (!c) return null;
  const paused = timerPaused(state) ? ", paused" : "";
  return timerDone(state, now) ? `${state.target} min done, ${c.clock}${paused}` : `${c.clock} left${paused}`;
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
    return subscribeTimer(() => { setState(readTimer(storage)); setAt(now()); });
  }, [storage, now]);
  const counting = state.running !== null && state.running.segmentStart !== null;
  useEffect(() => {
    if (!counting) return;
    const id = setInterval(() => { tickTimer(storage, now); setAt(now()); }, 1000);
    return () => clearInterval(id);
  }, [counting, storage, now]);
  return { state, now: at };
}
