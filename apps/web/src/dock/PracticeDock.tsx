import type { PointerEvent as RPointerEvent } from "react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";
import { COUNT_MODES, type CountMode, type LoopRange } from "../playback";
import { BPM_MAX, BPM_MIN, type PlaySide } from "../settings";
import { loopLabel, loopShort } from "../chart/loop";
import { useHoldStep } from "./holdStep";
import { NumberField } from "../NumberField";
import { DRUM_LEVELS, DRUM_LEVEL_FULL, NUDGE_MAX_MS, NUDGE_STEP_MS, TURN_EARLY_MAX_MS, TURN_EARLY_STEP_MS, stepDrumLevel } from "../settings";
import { PlayIcon, StopIcon } from "../icons";
import { passWords } from "../timer";

export interface PracticeDockProps {
  playing: boolean;
  /** Count-in beats remaining; 0 when not counting. */
  countIn: number;
  /** Which time through the loop (or chart) is sounding; 0 while idle or counting in. */
  pass: number;
  /** The target in passes when that is the unit in play (M3-111), or null under minutes; the Loop button's second line counts against it. */
  passTarget?: number | null;
  onTogglePlay(): void;
  /** The dial's tempo, counted in the chart's own unit (the same unit `chartBpm` uses). */
  bpm: number;
  chartBpm: number;
  /** The chart's tempo unit as a note glyph ("♩", or "♩." for a dotted quarter) and in words ("quarter", "dotted quarter"). */
  tempoGlyph: string;
  tempoUnit: string;
  onBpm(bpm: number): void;
  /** Move the tempo by a step from wherever it is now, so a held button never works from a stale value. */
  onNudge(by: number): void;
  /** The tempo the running tap series has settled on, or null when no series is running. */
  tapBpm: number | null;
  /** One tap of the tap-tempo button (the T key taps too). */
  onTap(): void;
  loop: LoopRange | null;
  onToggleLoop(): void;
  onLoopWhole(): void;
  onLoopClear(): void;
  countMode: CountMode;
  onCountMode(mode: CountMode): void;
  /** Filled imperatively with the count word that just sounded; empty when idle. */
  countRef?: RefObject<HTMLSpanElement>;
  keepAwake: boolean;
  playSide: PlaySide;
  onPlaySide(side: PlaySide): void;
  onKeepAwake(on: boolean): void;
  /** Click and voice level, 0 to 100 percent. */
  guideLevel: number;
  onGuideLevel(level: number): void;
  /** Drum level, 0 to 100 percent; 0 is the click or the voice alone. */
  drumLevel: number;
  onDrumLevel(level: number): void;
  /** The timing nudges in milliseconds (M3-106): the counting words against the click, and the screen against the sound. */
  voiceNudgeMs: number;
  onVoiceNudge(ms: number): void;
  screenNudgeMs: number;
  onScreenNudge(ms: number): void;
  /** How early the chart turns to the next line, in milliseconds. */
  turnEarlyMs: number;
  onTurnEarly(ms: number): void;
  /** The drums this chart strikes, low to high as the key lists them, the hi-hat foot folded into the hi-hat. */
  drums: readonly { id: string; label: string }[];
  /** Level per drum id, 0 to 100; a drum not named is at full. */
  drumLevels: Readonly<Record<string, number>>;
  onDrumLevelFor(id: string, level: number): void;
  countInOn: boolean;
  onCountIn(on: boolean): void;
  counts: boolean;
  onCounts(on: boolean): void;
  labels: boolean;
  onLabels(on: boolean): void;
  barNumbers: boolean;
  onBarNumbers(on: boolean): void;
  expanded: boolean;
  onExpanded(open: boolean): void;
  /** Chart tools rendered at the end of the row; only the compact landscape layout shows them. */
  tools?: ReactNode;
  /** The same tools with their words, at the top of the sheet: portrait's one dock keeps them behind the handle (M3-73). Hidden in landscape, where the row carries them. */
  sheetTools?: ReactNode;
  /** The practice section (the tap and the timer), first in the sheet, from the chart screen. */
  practice?: ReactNode;
  /**
   * One line on the handle, from the chart screen: what would otherwise sit
   * above the notation and push the first system down (a pass that could not
   * be saved, the bar waiting for its loop partner, the timer's minutes). Read
   * out by the chart screen's own live region; here it is only shown.
   */
  statusLine?: string | null;
}

/** How far a finger pulls the sheet down before letting go closes it. Under that, a wobble. */
const SHEET_PULL_PX = 40;

/** Plain words for each count mode: the dock button's second line and the sheet's segmented control. */
export const COUNT_MODE_NAME: Record<CountMode, string> = { off: "Off", click: "Click", beats: "Beats", counts: "As written" };
/** Shorter names for the dock button, where "As written" wraps to three lines on a phone. */
const COUNT_MODE_SHORT: Record<CountMode, string> = { ...COUNT_MODE_NAME, counts: "Written" };
export const COUNT_MODE_HELP: Record<CountMode, string> = {
  off: "Nothing on the beat. The count-in still clicks.",
  click: "A metronome click on every beat, louder on beat one.",
  beats: "A voice counts the beats: 1 2 3 4.",
  counts: "A voice speaks the counts written above the staff: 1 e + a, 2 trip let.",
};

/** The mode after `mode` in the dock button's cycle: Off, Click, Beats, As written, then round again. */
export const nextCountMode = (mode: CountMode): CountMode => COUNT_MODES[(COUNT_MODES.indexOf(mode) + 1) % COUNT_MODES.length]!;

/**
 * The always-visible bottom dock: Play/Stop, tempo stepper, Loop, Count and
 * Count-in, with a grab bar that opens the settings sheet above the row.
 * Every control carries a text label; icons only ever accompany text.
 */
export function PracticeDock(p: PracticeDockProps) {
  const pct = p.chartBpm > 0 ? Math.round((p.bpm / p.chartBpm) * 100) : 100;
  // The drums not at full, named in the section head so a kick left off is not forgotten a week later.
  const turnedDown = p.drums.filter((d) => (p.drumLevels[d.id] ?? 100) !== 100).map((d) => `${d.label} ${drumLevelLabel(p.drumLevels[d.id] ?? 100)}`);
  // Spoken labels name the unit only when it is not the plain quarter: "64 dotted quarter beats per minute".
  const beats = p.tempoUnit === "quarter" ? "beats" : `${p.tempoUnit} beats`;
  const counting = p.countIn > 0;
  // During the count-in the big number carries the message; the label says what a tap does.
  const playLabel = counting || p.playing ? "Stop" : "Play";
  // While something sounds, the Loop button's second line counts the passes; at rest it names the range.
  const showPass = p.playing && p.pass > 0;
  // With a target in passes the line counts against it, in the coach's words (M3-111); without one it is the bare count.
  const passLine = p.passTarget ? passWords(p.pass, p.passTarget) : { short: `pass ${p.pass}`, long: `Pass ${p.pass}` };
  const toggleSheet = () => p.onExpanded(!p.expanded);
  // Tap for one, hold for five at a time (holdStep.ts): the reviewer's ask from the kit.
  const slower = useHoldStep(p.onNudge, -1);
  const faster = useHoldStep(p.onNudge, 1);
  // While the tempo is being typed the chart is covered: the reflex tap that puts the number pad away must not select a bar.
  const [typing, setTyping] = useState(false);

  // Swipe up on the dock row opens the settings, swipe down closes them, in
  // both orientations, so the portrait grab-bar gesture keeps working where
  // the bar itself is hidden. Gestures that start inside the sheet are
  // ignored so scrolling its content never closes it.
  const swipe = useRef<{ id: number; x: number; y: number } | null>(null);
  const onDockPointerDown = (ev: RPointerEvent<HTMLDivElement>) => {
    if ((ev.target as Element).closest(".dock__sheet")) return;
    swipe.current = { id: ev.pointerId, x: ev.clientX, y: ev.clientY };
  };
  const onDockPointerUp = (ev: RPointerEvent<HTMLDivElement>) => {
    const s = swipe.current;
    swipe.current = null;
    if (!s || s.id !== ev.pointerId) return;
    const dx = ev.clientX - s.x, dy = ev.clientY - s.y;
    if (Math.abs(dx) > 80 || Math.abs(dy) < 40) return;
    if (dy < 0 && !p.expanded) p.onExpanded(true);
    else if (dy > 0 && p.expanded) p.onExpanded(false);
  };
  const onDockPointerCancel = () => { swipe.current = null; };

  /**
   * A swipe down on the sheet itself closes it too, the way every bottom sheet
   * on a phone does, but only when the sheet is scrolled to the top: a pull
   * through the settings stays a scroll. Touch events rather than pointer
   * events, because the browser turns a pan into a scroll and cancels the
   * pointer, and because the one pull the browser must not see is the one at
   * the top, which it would otherwise take as pull-to-refresh and reload the
   * page. So a downward pull at the top is claimed here with preventDefault,
   * which needs a non-passive listener, which needs a ref. A touch that starts
   * on a slider or a field is left alone, so a level slider can be dragged
   * without the sheet reading it as a pull.
   */
  const sheetEl = useRef<HTMLDivElement>(null);
  const onExpanded = useRef(p.onExpanded);
  onExpanded.current = p.onExpanded;
  useEffect(() => {
    const el = sheetEl.current;
    if (!el) return;
    let start: { y: number } | null = null;
    let pulled = false;
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      const onControl = (e.target as Element | null)?.closest?.("input, select, textarea");
      start = t && !onControl && el.scrollTop <= 0 ? { y: t.clientY } : null;
      pulled = false;
    };
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!start || !t) return;
      const dy = t.clientY - start.y;
      // Moving up is a scroll through the settings: hand the gesture back to the browser for good.
      if (dy < 0) { start = null; pulled = false; return; }
      if (el.scrollTop > 0) return;
      if (e.cancelable) e.preventDefault();
      pulled = dy > SHEET_PULL_PX;
    };
    const onEnd = () => {
      if (pulled) onExpanded.current(false);
      start = null;
      pulled = false;
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  return (
    <>
      {/* Tapping anywhere outside the open sheet closes it and does nothing else, so a stray tap on
          the chart never moves a loop. Transparent rather than dimmed: the chart above the sheet
          is what a drummer reads while choosing a tempo (the coach's ruling). The dock row stays
          above it, so Play is never behind it. */}
      {p.expanded && <div className="dock__scrim" data-testid="dock-scrim" aria-hidden="true" onClick={() => p.onExpanded(false)} />}
    <div className={"dock" + (p.playSide === "right" ? " dock--play-right" : "")} data-dock role="region" aria-label="Practice controls"
      onPointerDown={onDockPointerDown} onPointerUp={onDockPointerUp} onPointerCancel={onDockPointerCancel}>
      {typing && <div className="dock__scrim dock__scrim--typing" data-testid="typing-scrim" aria-hidden="true" onPointerDown={(e) => { e.preventDefault(); (document.activeElement as HTMLElement | null)?.blur(); }} />}
      <button type="button" className={"dock__grab" + (p.statusLine ? " dock__grab--status" : "")} aria-expanded={p.expanded} aria-controls="dock-sheet" onClick={toggleSheet}>
        <span className="dock__grab-bar" aria-hidden="true" />
        {p.statusLine && <span className="dock__status" aria-hidden="true">{p.statusLine}</span>}
        <span className="visually-hidden">{p.expanded ? "Hide practice settings" : "Show practice settings"}</span>
      </button>

      <div id="dock-sheet" ref={sheetEl} className={"dock__sheet" + (p.expanded ? " is-open" : "")} aria-hidden={!p.expanded}>
        <div className="dock__sheet-inner">
          {p.sheetTools && <nav className="dock__sheet-tools" aria-label="Chart tools">{p.sheetTools}</nav>}
          {p.practice}
          <section className="sheet-section sheet-section--wide" aria-labelledby="dock-tempo-title">
            <div className="sheet-section__head">
              <h2 id="dock-tempo-title" className="sheet-section__title">Tempo</h2>
              <span className="sheet-section__value">{p.tempoGlyph} {p.bpm} · {pct}% of written</span>
            </div>
            {/* The timer's shape rather than a slider (M3-118): a slider under a thumb scrolling through the
                sheet changed the tempo by accident; a row of minus, a typed number and plus cannot be brushed. */}
            <div className="practice-row practice-row--target" role="group" aria-label="Tempo">
              <button type="button" className="practice-row__step" aria-label="Tempo slower by 1 bpm, hold for 5 at a time" disabled={p.bpm <= BPM_MIN} tabIndex={p.expanded ? 0 : -1} {...slower}>−</button>
              <label className="practice-row__field" htmlFor="sheet-bpm">
                <NumberField id="sheet-bpm" value={p.bpm} min={BPM_MIN} max={BPM_MAX} onChange={p.onBpm} label={`Tempo in ${beats} per minute`} prefix={p.tempoGlyph} tabIndex={p.expanded ? 0 : -1} onFocusChange={setTyping} />
              </label>
              <button type="button" className="practice-row__step" aria-label="Tempo faster by 1 bpm, hold for 5 at a time" disabled={p.bpm >= BPM_MAX} tabIndex={p.expanded ? 0 : -1} {...faster}>+</button>
            </div>
            {/* One row edge to edge: Written and Tap the same width, the two fractions half that, slowest first. */}
            <div className="sheet-row sheet-row--grid">
              <button type="button" className="btn btn--wide" onClick={() => p.onBpm(p.chartBpm)} disabled={p.bpm === p.chartBpm} tabIndex={p.expanded ? 0 : -1}>Written {p.tempoGlyph} {p.chartBpm}</button>
              <button type="button" className="btn" onClick={() => p.onBpm(Math.round(p.chartBpm * 0.5))} tabIndex={p.expanded ? 0 : -1}>50%</button>
              <button type="button" className="btn" onClick={() => p.onBpm(Math.round(p.chartBpm * 0.75))} tabIndex={p.expanded ? 0 : -1}>75%</button>
              <button type="button" className={"btn btn--wide btn--tap" + (p.tapBpm !== null ? " is-live" : "")} onClick={p.onTap} tabIndex={p.expanded ? 0 : -1}
                aria-label={p.tapBpm !== null ? `Tap tempo, ${p.tapBpm} ${beats} per minute so far. Tap again on the beat` : "Tap tempo. Tap three or more times on the beat"}>
                {p.tapBpm !== null ? <>Tap <span className="btn__sep" aria-hidden="true">·</span> <span className="btn__num">{p.tapBpm}</span></> : "Tap tempo"}
              </button>
            </div>
            <p className="sheet-note">Tap three or more times on the beat to set the tempo. Hold − or + to move by 5.</p>
          </section>

          <section className="sheet-section" aria-labelledby="dock-loop-title">
            <div className="sheet-section__head">
              <h2 id="dock-loop-title" className="sheet-section__title">Loop</h2>
              <span className="sheet-section__value">{p.loop ? capitalize(loopLabel(p.loop)) : "Off"}</span>
            </div>
            <div className="sheet-row sheet-row--grid">
              <button type="button" className="btn" onClick={p.onLoopWhole} tabIndex={p.expanded ? 0 : -1}>Whole chart</button>
              <button type="button" className="btn" onClick={p.onLoopClear} disabled={!p.loop} tabIndex={p.expanded ? 0 : -1}>Clear loop</button>
            </div>
            <p className="sheet-note">Tap a bar to start a loop and another to end it. Drag the amber handles to trim it to beats.</p>
          </section>

          <section className="sheet-section" aria-labelledby="dock-turn-title">
            <div className="sheet-section__head">
              <h2 id="dock-turn-title" className="sheet-section__title">Next line</h2>
              <span className="sheet-section__value">{turnEarlyLabel(p.turnEarlyMs)}</span>
            </div>
            <TurnEarlyRow value={p.turnEarlyMs} onChange={p.onTurnEarly} focusable={p.expanded} />
            <p className="sheet-note">How early the page turns to the next line. Zero turns as the bar starts.</p>
          </section>

          <section className="sheet-section sheet-section--wide" aria-labelledby="dock-count-title">
            <div className="sheet-section__head">
              <h2 id="dock-count-title" className="sheet-section__title">Metronome</h2>
              <span className="sheet-section__value">{COUNT_MODE_NAME[p.countMode]}</span>
            </div>
            <div className="segmented segmented--fill" role="group" aria-label="What sounds on the beat">
              {COUNT_MODES.map((m) => (
                <button key={m} type="button" className="segmented__item" aria-pressed={p.countMode === m}
                  onClick={() => p.onCountMode(m)} tabIndex={p.expanded ? 0 : -1}>{COUNT_MODE_NAME[m]}</button>
              ))}
            </div>
            <p className="sheet-note">{COUNT_MODE_HELP[p.countMode]}</p>
          </section>

          <section className="sheet-section" aria-labelledby="dock-view-title">
            <div className="sheet-section__head"><h2 id="dock-view-title" className="sheet-section__title">View</h2></div>
            <div className="sheet-row sheet-row--grid">
              <SheetToggle label="Counts" on={p.counts} onChange={p.onCounts} enabled={p.expanded} />
              <SheetToggle label="Drum labels" on={p.labels} onChange={p.onLabels} enabled={p.expanded} />
              <SheetToggle label="Bar numbers" on={p.barNumbers} onChange={p.onBarNumbers} enabled={p.expanded} />
            </div>
          </section>

          <section className="sheet-section" aria-labelledby="dock-screen-title">
            <div className="sheet-section__head"><h2 id="dock-screen-title" className="sheet-section__title">Screen</h2></div>
            <div className="sheet-row sheet-row--grid">
              <SheetToggle label="Keep screen on" on={p.keepAwake} onChange={p.onKeepAwake} enabled={p.expanded} />
              <SheetToggle label="Play on the right" on={p.playSide === "right"} onChange={(on) => p.onPlaySide(on ? "right" : "left")} enabled={p.expanded} />
            </div>
            <p className="sheet-note">Space or a Bluetooth page pedal starts and stops. T taps the tempo, the arrows nudge it.</p>
          </section>

          <section className="sheet-section sheet-section--wide" aria-labelledby="dock-kit-title">
            <div className="sheet-section__head">
              <h2 id="dock-kit-title" className="sheet-section__title">Sound</h2>
              {turnedDown.length > 0 && <span className="sheet-section__value">{turnedDown.join(" · ")}</span>}
            </div>
            <div className="sheet-field">
              <label className="sheet-field__label" htmlFor="dock-drum-level">Kit</label>
              <output className="sheet-field__value" htmlFor="dock-drum-level" aria-live="off">{p.drumLevel}%</output>
            </div>
            <input id="dock-drum-level" className="slider" type="range" min={0} max={100} step={1} value={p.drumLevel}
              onChange={(e) => p.onDrumLevel(Number(e.currentTarget.value))}
              aria-valuetext={`${p.drumLevel} percent`}
              tabIndex={p.expanded ? 0 : -1} />
            <div className="sheet-field">
              <label className="sheet-field__label" htmlFor="dock-guide-level">Click and voice</label>
              <output className="sheet-field__value" htmlFor="dock-guide-level" aria-live="off">{p.guideLevel}%</output>
            </div>
            <input id="dock-guide-level" className="slider" type="range" min={0} max={100} step={1} value={p.guideLevel}
              onChange={(e) => p.onGuideLevel(Number(e.currentTarget.value))}
              aria-valuetext={`${p.guideLevel} percent`}
              tabIndex={p.expanded ? 0 : -1} />
            {/* Each drum on its own (M3-119), in the timer's shape: down to nothing to play that part yourself. */}
            {p.drums.length > 0 && (
              <>
                <div className="sheet-field"><span className="sheet-field__label">Drums</span></div>
                {p.drums.map((d) => <DrumRow key={d.id} id={d.id} label={d.label} value={p.drumLevels[d.id] ?? 100} onChange={p.onDrumLevelFor} focusable={p.expanded} />)}
                <p className="sheet-note">Turn a drum down to play that part yourself. Above Full is a boost.</p>
              </>
            )}
            {/* Tune the timing by ear (M3-106): two pills in the timer's shape, minus, the value, plus, with no number pad. */}
            <div className="sheet-field"><span className="sheet-field__label">Timing</span></div>
            <NudgeRow label="Voice" value={p.voiceNudgeMs} onChange={p.onVoiceNudge} focusable={p.expanded} />
            <NudgeRow label="Screen" value={p.screenNudgeMs} onChange={p.onScreenNudge} focusable={p.expanded} />
            <p className="sheet-note">Voice moves the counting words against the click. Screen moves the playhead against the sound, for headphones that run late.</p>
          </section>
        </div>
      </div>

      <div className="dock__row">
        <button type="button" className="dock__play" aria-pressed={p.playing} onClick={p.onTogglePlay}
          aria-label={counting ? `Counting in, ${p.countIn}. Stop` : p.playing ? "Stop playback" : "Play"}>
          {counting ? <span className="dock__play-count" aria-hidden="true">{p.countIn}</span> : p.playing ? <StopIcon /> : <PlayIcon />}
          <span>{playLabel}</span>
        </button>

        <div className="tempo" role="group" aria-label="Tempo">
          <button type="button" className="tempo__step" aria-label="Slower by 1 bpm, hold for 5 at a time" disabled={p.bpm <= BPM_MIN} {...slower}>−</button>
          {/* The number is a field: tap it and the phone's number pad comes up, so 80 to 140 is typed rather than held for.
              The whole readout is its label, so a tap anywhere on it reaches the field. */}
          <label className="tempo__readout" htmlFor="dock-bpm">
            <NumberField id="dock-bpm" className="tempo__bpm" value={p.bpm} min={BPM_MIN} max={BPM_MAX} onChange={p.onBpm} label={`Tempo, type the ${beats} per minute`} prefix={p.tempoGlyph} onFocusChange={setTyping} />
            <span className="tempo__count" ref={p.countRef} aria-hidden="true" />
            <span className="tempo__label">{pct === 100 ? "tempo" : `${pct}%`}</span>
          </label>
          <button type="button" className="tempo__step" aria-label="Faster by 1 bpm, hold for 5 at a time" disabled={p.bpm >= BPM_MAX} {...faster}>+</button>
        </div>

        <div className="dock__toggles">
          <button type="button" className="toggle dock__toggle" aria-pressed={!!p.loop} onClick={p.onToggleLoop}
            aria-label={(showPass ? `${passLine.long}. ` : "") + (p.loop ? `Loop on, ${loopLabel(p.loop)}. Turn loop off` : "Loop off. Turn loop on")}>
            <span>Loop</span>
            <span className="toggle__state">{showPass ? passLine.short : p.loop ? loopShort(p.loop) : "tap bar"}</span>
          </button>
          <button type="button" className="toggle dock__toggle" aria-pressed={p.countMode !== "off"} onClick={() => p.onCountMode(nextCountMode(p.countMode))}
            aria-label={`Metronome: ${COUNT_MODE_NAME[p.countMode]}. Change to ${COUNT_MODE_NAME[nextCountMode(p.countMode)]}`}>
            <span>Metronome</span>
            <span className="toggle__state">{COUNT_MODE_SHORT[p.countMode]}</span>
          </button>
          <button type="button" className="toggle dock__toggle" aria-pressed={p.countInOn} onClick={() => p.onCountIn(!p.countInOn)} aria-label={`Count-in ${p.countInOn ? "on" : "off"}`}>
            <span>Count-in</span>
            <span className="toggle__state">{p.countInOn ? "on" : "off"}</span>
          </button>
        </div>

        {p.tools}
      </div>
    </div>
    </>
  );
}

function SheetToggle({ label, on, onChange, enabled }: { label: string; on: boolean; onChange(on: boolean): void; enabled: boolean }) {
  return (
    <button type="button" className="toggle" aria-pressed={on} onClick={() => onChange(!on)} tabIndex={enabled ? 0 : -1}>
      <span>{label}</span>
      <span className="toggle__state">{on ? "on" : "off"}</span>
    </button>
  );
}

const capitalize = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** "+20 ms", "0 ms", "−20 ms". */
export const nudgeLabel = (ms: number): string => (ms > 0 ? `+${ms} ms` : ms < 0 ? `\u2212${-ms} ms` : "0 ms");

/** A drum's level as the drummer reads it: Off, Quiet and Full by name, a boost above full as a percentage. */
export const drumLevelLabel = (level: number): string => (level <= 0 ? "Off" : level < DRUM_LEVEL_FULL ? "Quiet" : level === DRUM_LEVEL_FULL ? "Full" : `${level}%`);

/** One drum's level in the nudges' shape: minus, the name and the value, plus, one step of the scale a tap, held or not. */
function DrumRow({ id, label, value, onChange, focusable }: { id: string; label: string; value: number; onChange(id: string, level: number): void; focusable: boolean }) {
  const softer = useHoldStep((by) => onChange(id, stepDrumLevel(value, by)), -1);
  const louder = useHoldStep((by) => onChange(id, stepDrumLevel(value, by)), 1);
  const tab = focusable ? 0 : -1;
  const top = DRUM_LEVELS[DRUM_LEVELS.length - 1]!;
  return (
    <div className="practice-row practice-row--target nudge-row" role="group" aria-label={`${label} level`}>
      <button type="button" className="practice-row__step" aria-label={`${label} softer`} disabled={value <= 0} tabIndex={tab} {...softer}>−</button>
      <div className="practice-row__field nudge-row__field" aria-live="off">
        <span className="nudge-row__label">{label}</span>
        <span className="nudge-row__value">{drumLevelLabel(value)}</span>
      </div>
      <button type="button" className="practice-row__step" aria-label={`${label} louder`} disabled={value >= top} tabIndex={tab} {...louder}>+</button>
    </div>
  );
}

/** How early the next line turns, as the drummer reads it: one decimal, "early" so the value says which way. */
export const turnEarlyLabel = (ms: number): string => `${(ms / 1000).toFixed(1)} s early`;

/** The Next line control in the nudges' shape: minus, the value, plus, a tenth of a second a tap, half a second held. */
function TurnEarlyRow({ value, onChange, focusable }: { value: number; onChange(ms: number): void; focusable: boolean }) {
  const less = useHoldStep((by) => onChange(value + by * TURN_EARLY_STEP_MS), -1);
  const more = useHoldStep((by) => onChange(value + by * TURN_EARLY_STEP_MS), 1);
  const tab = focusable ? 0 : -1;
  return (
    <div className="practice-row practice-row--target nudge-row" role="group" aria-label="Next line, how early it turns">
      <button type="button" className="practice-row__step" aria-label="Turn later by a tenth of a second, hold for half a second at a time" disabled={value <= 0} tabIndex={tab} {...less}>−</button>
      <div className="practice-row__field nudge-row__field" aria-live="off">
        <span className="nudge-row__label">Turn</span>
        <span className="nudge-row__value">{turnEarlyLabel(value)}</span>
      </div>
      <button type="button" className="practice-row__step" aria-label="Turn earlier by a tenth of a second, hold for half a second at a time" disabled={value >= TURN_EARLY_MAX_MS} tabIndex={tab} {...more}>+</button>
    </div>
  );
}

/**
 * One timing nudge: minus, the name and the value, plus, in the shape of the
 * timer's target with no number pad, since a tenth of a second is set by ear
 * and not typed. A tap moves it by 10 ms, a hold by 50 at a time.
 */
function NudgeRow({ label, value, onChange, focusable }: { label: string; value: number; onChange(ms: number): void; focusable: boolean }) {
  const earlier = useHoldStep((by) => onChange(value + by * NUDGE_STEP_MS), -1);
  const later = useHoldStep((by) => onChange(value + by * NUDGE_STEP_MS), 1);
  const tab = focusable ? 0 : -1;
  return (
    <div className="practice-row practice-row--target nudge-row" role="group" aria-label={`${label} timing`}>
      <button type="button" className="practice-row__step" aria-label={`${label} earlier by 10 milliseconds, hold for 50 at a time`} disabled={value <= -NUDGE_MAX_MS} tabIndex={tab} {...earlier}>−</button>
      <div className="practice-row__field nudge-row__field" aria-live="off">
        <span className="nudge-row__label">{label}</span>
        <span className="nudge-row__value">{nudgeLabel(value)}</span>
      </div>
      <button type="button" className="practice-row__step" aria-label={`${label} later by 10 milliseconds, hold for 50 at a time`} disabled={value >= NUDGE_MAX_MS} tabIndex={tab} {...later}>+</button>
    </div>
  );
}
