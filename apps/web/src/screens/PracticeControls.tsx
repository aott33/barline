import { useEffect, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { deviceId, localDay, logPracticeDay, readPracticeDay, readPracticeDays, subscribeSettings, unlogPracticeDay, type StorageLike } from "../settings";
import { PASS_MAX_TARGET, PASS_MIN_TARGET, TIMER_MAX_MINUTES, TIMER_MIN_MINUTES, dismissForgotten, forgottenLine, pauseTimer, resetTimer, setPassTarget, setTimerTarget, setTimerUnit, startTimer, timerClock, timerLine, timerPaused, undoForgotten, type TimerState, type TimerUnit } from "../timer";
import { NumberField } from "../NumberField";
import { useHoldStep } from "../dock/holdStep";
import { CheckIcon, RestartIcon } from "../icons";

/**
 * The two ways to count practice with Play never pressed (docs/releases.md,
 * 1.1), in the dock sheet under one heading, as three rows of one width and
 * one height, the shape of a phone's own timer (the owner's call on 9
 * September 2026, after the coach, the product owner and the UI reviewer
 * had each asked for fewer controls rather than a fold):
 *
 * 1. I practiced today (M3-19): one tap and a claim. It marks the day and
 *    writes no pass, no minutes and no tempo, so the day reads "logged by
 *    hand" until something plays. Today only, since a claim about yesterday
 *    is memory. A second tap does nothing; Undo stands beside the mark all
 *    day, because with sticks in your hand a toast that vanishes is a laptop
 *    pattern. Undo takes the mark off this device's row, so a day marked on
 *    another device shows as logged here with no Undo to offer.
 * 2. The target: minus, the minutes you type, plus. While the timer runs the
 *    row is the clock instead, counting down to the target with the target
 *    as a small label, the way a phone's own timer reads.
 * 3. Start, which is Pause while the timer counts, with a small reset beside
 *    it. Reset writes what was played and clears the timer, so it is also how
 *    a session ends. On another chart the row is Start here, which closes the
 *    running timer and starts one on this chart.
 *
 * Above the target sits the unit, Minutes or Passes (M3-111): one target
 * with a unit, never two running at once. Under Passes the pill counts
 * passes, 1 to 100, and the Start row is not there, because Play owns the
 * count: passes only move while the chart plays, Stop then Play is the
 * reset, and a clock's buttons have nothing to do. The switch is not offered
 * while a timer runs, since the clock row has taken the pill's place and a
 * control that cannot act should not sit there refusing; it comes back when
 * the timer is reset. The dock's Loop button carries the count.
 *
 * Nothing here is amber: Play is the one filled button on the chart screen.
 */

const UNITS: readonly TimerUnit[] = ["minutes", "passes"];
const UNIT_NAME: Record<TimerUnit, string> = { minutes: "Minutes", passes: "Passes" };
/** The one line under the passes pill, where the clock's buttons would be. */
export const PASSES_LINE = "Passes count while the chart plays.";

/** How often the day is re-read: a chart left open on the stand crosses midnight, and the button then reads fresh for the new day. */
const DAY_CHECK_MS = 60_000;

interface TodayLog { today: string; logged: boolean; undoable: boolean }

/**
 * Today's mark for the chart: logged on any device, and whether this device's
 * own row is the one that says so. The day is read from the clock each time,
 * never kept from mount, so a screen open across midnight offers the new day.
 */
export function useTodayLog(chartId: string, storage: StorageLike | null, now: () => number = Date.now): TodayLog {
  const read = (): TodayLog => {
    const today = localDay(now());
    const day = readPracticeDays(storage, chartId).find((r) => r.day === today);
    const mine = storage ? readPracticeDay(storage, chartId, today, deviceId(storage)) : null;
    return { today, logged: day?.logged === true, undoable: mine?.logged === true };
  };
  const [state, setState] = useState(read);
  useEffect(() => {
    setState(read());
    const off = subscribeSettings((change) => { if (change.kind === "practice" && change.chartId === chartId) setState(read()); });
    const same = (a: TodayLog, b: TodayLog) => a.today === b.today && a.logged === b.logged && a.undoable === b.undoable;
    const id = setInterval(() => setState((prev) => { const next = read(); return same(prev, next) ? prev : next; }), DAY_CHECK_MS);
    return () => { off(); clearInterval(id); };
  }, [chartId, storage]);
  return state;
}

export const LOG_LABEL = "I practiced today";
export const LOGGED_LABEL = "Logged for today";
export const NO_STORAGE_LINE = "This browser is not keeping anything, so practice cannot be counted here.";

export function PracticeControls({ chart, storage, timer, now, focusable }: { chart: Chart; storage: StorageLike | null; timer: TimerState; now: number; focusable: boolean }) {
  const tab = focusable ? 0 : -1;
  const log = useTodayLog(chart.id, storage);
  const running = timer.running;
  const here = running?.chartId === chart.id;
  const paused = timerPaused(timer);
  const setTarget = (m: number) => setTimerTarget(storage, m);
  const shorter = useHoldStep((by) => setTarget(timer.target + by), -1);
  const longer = useHoldStep((by) => setTarget(timer.target + by), 1);
  const setPasses = (n: number) => setPassTarget(storage, n);
  const fewer = useHoldStep((by) => setPasses(timer.passTarget + by), -1);
  const more = useHoldStep((by) => setPasses(timer.passTarget + by), 1);
  const passes = timer.unit === "passes";

  /** The middle row while the timer runs: the clock counting down to the target, then up past it. */
  const clock = timerClock(timer, now);

  return (
    <section className="sheet-section sheet-section--wide sheet-section--practice" aria-labelledby="dock-practice-title">
      <div className="sheet-section__head">
        <h2 id="dock-practice-title" className="sheet-section__title">Practice</h2>
      </div>
      {storage === null && <p className="sheet-note">{NO_STORAGE_LINE}</p>}

      {log.logged
        ? <div className="practice-row practice-row--logged" role="status">
            <span className="practice-row__mark"><CheckIcon /><span>{LOGGED_LABEL}</span></span>
            {log.undoable && <button type="button" className="btn practice-row__undo" onClick={() => unlogPracticeDay(storage, chart.id, log.today)} tabIndex={tab}>Undo</button>}
          </div>
        : <button type="button" className="btn practice-row" onClick={() => logPracticeDay(storage, chart.id, Date.now())} tabIndex={tab}>{LOG_LABEL}</button>}

      {!running && (
        <div className="segmented segmented--fill practice-row practice-row--unit" role="group" aria-label="What the target counts">
          {UNITS.map((u) => (
            <button key={u} type="button" className="segmented__item" aria-pressed={timer.unit === u} onClick={() => setTimerUnit(storage, u)} tabIndex={tab}>{UNIT_NAME[u]}</button>
          ))}
        </div>
      )}

      {running && clock
        ? <div className="practice-row practice-row--clock" role="status" aria-live="off">
            {!here && <span className="practice-row__chart">{running.chartTitle}</span>}
            <span className="practice-row__clock">{clock.clock}</span>
            <span className="practice-row__clock-label">{clock.label}</span>
          </div>
        : passes
          ? <div className="practice-row practice-row--target" role="group" aria-label="Target passes">
              <button type="button" className="practice-row__step" aria-label="Fewer by 1 pass, hold for 5 at a time" disabled={timer.passTarget <= PASS_MIN_TARGET} tabIndex={tab} {...fewer}>−</button>
              <label className="practice-row__field" htmlFor="timer-passes">
                <NumberField id="timer-passes" value={timer.passTarget} min={PASS_MIN_TARGET} max={PASS_MAX_TARGET} onChange={setPasses} label="Target, type the passes" suffix="passes" tabIndex={tab} digits={3} />
              </label>
              <button type="button" className="practice-row__step" aria-label="More by 1 pass, hold for 5 at a time" disabled={timer.passTarget >= PASS_MAX_TARGET} tabIndex={tab} {...more}>+</button>
            </div>
          : <div className="practice-row practice-row--target" role="group" aria-label="Timer minutes">
              <button type="button" className="practice-row__step" aria-label="Shorter by 1 minute, hold for 5 at a time" disabled={timer.target <= TIMER_MIN_MINUTES} tabIndex={tab} {...shorter}>−</button>
              <label className="practice-row__field" htmlFor="timer-minutes">
                <NumberField id="timer-minutes" value={timer.target} min={TIMER_MIN_MINUTES} max={TIMER_MAX_MINUTES} onChange={setTarget} label="Timer, type the minutes" suffix="min" tabIndex={tab} digits={2} />
              </label>
              <button type="button" className="practice-row__step" aria-label="Longer by 1 minute, hold for 5 at a time" disabled={timer.target >= TIMER_MAX_MINUTES} tabIndex={tab} {...longer}>+</button>
            </div>}

      {passes && !running && <p className="sheet-note practice-row practice-row--note">{PASSES_LINE}</p>}

      {(running || !passes) && <div className="practice-row practice-row--actions">
        {!running && <button type="button" className="btn practice-row__main" onClick={() => startTimer(storage, chart.id, chart.title)} tabIndex={tab}>Start timer</button>}
        {running && here && (
          paused
            ? <button type="button" className="btn practice-row__main" onClick={() => startTimer(storage, chart.id, chart.title)} tabIndex={tab}>Start</button>
            : <button type="button" className="btn practice-row__main" onClick={() => pauseTimer(storage)} tabIndex={tab}>Pause</button>
        )}
        {running && !here && <button type="button" className="btn practice-row__main" onClick={() => startTimer(storage, chart.id, chart.title)} tabIndex={tab}>Start here</button>}
        {running && <button type="button" className="btn practice-row__reset" aria-label="Reset the timer" title="Reset the timer" onClick={() => resetTimer(storage)} tabIndex={tab}><RestartIcon /></button>}
      </div>}

      {timer.forgotten && !running && (
        <div className="practice-row practice-row--note" role="status">
          <p className="sheet-note">{forgottenLine(timer.forgotten)}</p>
          <div className="sheet-row">
            <button type="button" className="btn" onClick={() => undoForgotten(storage)} tabIndex={tab}>Take them off</button>
            <button type="button" className="btn" onClick={() => dismissForgotten(storage)} tabIndex={tab}>Keep them</button>
          </div>
        </div>
      )}
    </section>
  );
}

/** The timer's line for the dock's status strip and the landscape head: this chart's minutes, or another chart's timer by name. */
export function timerHeadLine(chartId: string, timer: TimerState, now: number): string | null {
  const line = timerLine(timer, now);
  if (!timer.running || !line) return null;
  return timer.running.chartId === chartId ? `Timer: ${line}` : `Timer: ${timer.running.chartTitle}, ${line}`;
}
