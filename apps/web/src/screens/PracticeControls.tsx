import { useEffect, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { deviceId, localDay, logPracticeDay, readPracticeDay, readPracticeDays, subscribeSettings, unlogPracticeDay, type StorageLike } from "../settings";
import { FORGOTTEN_LINE, TIMER_MAX_MINUTES, TIMER_MIN_MINUTES, dismissForgotten, setTimerTarget, startTimer, stopTimer, timerLine, type TimerState } from "../timer";
import { NumberField } from "../NumberField";
import { useHoldStep } from "../dock/holdStep";

/**
 * The two ways to count practice with Play never pressed (docs/releases.md,
 * 1.1), in the dock sheet under one heading:
 *
 * I practiced this today (M3-19) is one tap and a claim: it marks the day and
 * writes no pass, no minutes and no tempo, so the day reads "logged by hand"
 * until something plays. Today only, since a claim about yesterday is memory.
 * A second tap does nothing; Undo stands beside the mark all day, because
 * with sticks in your hand a toast that vanishes is a laptop pattern. Undo
 * takes the mark off this device's row, so a day marked on another device
 * shows as logged here with no Undo to offer.
 *
 * The timer (M3-49) counts minutes on this chart towards a target the
 * drummer types or steps, the same number field as the tempo (the owner's
 * call over a list of five). It keeps counting past the target, says so, and
 * belongs to the chart it was started on: on another chart it shows with that
 * chart's name, and Start here moves it, writing the first chart's minutes.
 */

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

export const LOG_LABEL = "I practiced this today";
export const LOGGED_LABEL = "Logged for today";

export function PracticeControls({ chart, storage, timer, now, focusable }: { chart: Chart; storage: StorageLike | null; timer: TimerState; now: number; focusable: boolean }) {
  const tab = focusable ? 0 : -1;
  const log = useTodayLog(chart.id, storage);
  const running = timer.running;
  const here = running?.chartId === chart.id;
  const line = timerLine(timer, now);
  const setTarget = (m: number) => setTimerTarget(storage, m);
  const shorter = useHoldStep((by) => setTarget(timer.target + by), -1);
  const longer = useHoldStep((by) => setTarget(timer.target + by), 1);

  return (
    <section className="sheet-section sheet-section--wide" aria-labelledby="dock-practice-title">
      <div className="sheet-section__head">
        <h2 id="dock-practice-title" className="sheet-section__title">Practice</h2>
      </div>
      <div className="sheet-row">
        {log.logged
          ? <>
              <span className="sheet-mark" role="status">{LOGGED_LABEL}</span>
              {log.undoable && <button type="button" className="btn" onClick={() => unlogPracticeDay(storage, chart.id, log.today)} tabIndex={tab}>Undo</button>}
            </>
          : <button type="button" className="btn" onClick={() => logPracticeDay(storage, chart.id, Date.now())} tabIndex={tab}>{LOG_LABEL}</button>}
      </div>
      <div className="sheet-row">
        <div className="tempo tempo--target" role="group" aria-label="Timer target">
          <button type="button" className="tempo__step" aria-label="Shorter by 1 minute, hold for 5 at a time" disabled={timer.target <= TIMER_MIN_MINUTES} tabIndex={tab} {...shorter}>−</button>
          <div className="tempo__readout">
            <NumberField className="tempo__target" value={timer.target} min={TIMER_MIN_MINUTES} max={TIMER_MAX_MINUTES} onChange={setTarget} label="Timer target, type the minutes" suffix="min" tabIndex={tab} />
            <span className="tempo__label">target</span>
          </div>
          <button type="button" className="tempo__step" aria-label="Longer by 1 minute, hold for 5 at a time" disabled={timer.target >= TIMER_MAX_MINUTES} tabIndex={tab} {...longer}>+</button>
        </div>
        {running && line && (
          <span className="sheet-timer" role="status">{here ? line : `Timer: ${running.chartTitle}, ${line}`}</span>
        )}
        {running && <button type="button" className="btn" onClick={() => stopTimer(storage)} tabIndex={tab}>Stop</button>}
        {!here && <button type="button" className="btn btn--primary" onClick={() => startTimer(storage, chart.id, chart.title)} tabIndex={tab}>{running ? "Start here" : "Start timer"}</button>}
      </div>
      {timer.forgotten && !running && (
        <p className="sheet-note sheet-note--forgotten" role="status">{FORGOTTEN_LINE} <button type="button" className="btn btn--quiet" onClick={() => dismissForgotten(storage)} tabIndex={tab}>OK</button></p>
      )}
      <p className="sheet-note">The tap counts the day with Play never pressed. The timer counts minutes on this chart, keeps going past the target, and a pass played while it runs adds its tempo but not its time.</p>
    </section>
  );
}

/** The line in the chart's head while a timer runs: this chart's minutes, or another chart's timer by name. */
export function timerHeadLine(chartId: string, timer: TimerState, now: number): string | null {
  const line = timerLine(timer, now);
  if (!timer.running || !line) return null;
  return timer.running.chartId === chartId ? `Timer: ${line}` : `Timer: ${timer.running.chartTitle}, ${line}`;
}
