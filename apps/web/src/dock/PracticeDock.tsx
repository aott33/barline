import type { PointerEvent as RPointerEvent } from "react";
import { useRef } from "react";
import type { ReactNode, RefObject } from "react";
import { COUNT_MODES, type CountMode, type LoopRange } from "../playback";
import { BPM_MAX, BPM_MIN, type PlaySide } from "../settings";
import { loopLabel, loopShort } from "../chart/loop";
import { PlayIcon, StopIcon } from "../icons";

export interface PracticeDockProps {
  playing: boolean;
  /** Count-in beats remaining; 0 when not counting. */
  countIn: number;
  /** Which time through the loop (or chart) is sounding; 0 while idle or counting in. */
  pass: number;
  onTogglePlay(): void;
  /** The dial's tempo, counted in the chart's own unit (the same unit `chartBpm` uses). */
  bpm: number;
  chartBpm: number;
  /** The chart's tempo unit as a note glyph ("♩", or "♩." for a dotted quarter) and in words ("quarter", "dotted quarter"). */
  tempoGlyph: string;
  tempoUnit: string;
  onBpm(bpm: number): void;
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
  /** Click and voice level against the drums, 0 to 100 percent. */
  guideLevel: number;
  onGuideLevel(level: number): void;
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
}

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
  // Spoken labels name the unit only when it is not the plain quarter: "64 dotted quarter beats per minute".
  const beats = p.tempoUnit === "quarter" ? "beats" : `${p.tempoUnit} beats`;
  const counting = p.countIn > 0;
  // During the count-in the big number carries the message; the label says what a tap does.
  const playLabel = counting || p.playing ? "Stop" : "Play";
  // While something sounds, the Loop button's second line counts the passes; at rest it names the range.
  const showPass = p.playing && p.pass > 0;
  const toggleSheet = () => p.onExpanded(!p.expanded);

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

  return (
    <div className={"dock" + (p.playSide === "right" ? " dock--play-right" : "")} data-dock role="region" aria-label="Practice controls"
      onPointerDown={onDockPointerDown} onPointerUp={onDockPointerUp} onPointerCancel={onDockPointerCancel}>
      <button type="button" className="dock__grab" aria-expanded={p.expanded} aria-controls="dock-sheet" onClick={toggleSheet}>
        <span className="dock__grab-bar" aria-hidden="true" />
        <span className="visually-hidden">{p.expanded ? "Hide practice settings" : "Show practice settings"}</span>
      </button>

      <div id="dock-sheet" className={"dock__sheet" + (p.expanded ? " is-open" : "")} aria-hidden={!p.expanded}>
        <div className="dock__sheet-inner">
          {p.sheetTools && <nav className="dock__sheet-tools" aria-label="Chart tools">{p.sheetTools}</nav>}
          <section className="sheet-section sheet-section--wide" aria-labelledby="dock-tempo-title">
            <div className="sheet-section__head">
              <h2 id="dock-tempo-title" className="sheet-section__title">Tempo</h2>
              <span className="sheet-section__value">{p.tempoGlyph} {p.bpm} · {pct}% of written</span>
            </div>
            <input className="slider" type="range" min={BPM_MIN} max={BPM_MAX} step={1} value={p.bpm}
              onChange={(e) => p.onBpm(Number(e.currentTarget.value))}
              aria-label={`Tempo in ${beats} per minute`} aria-valuetext={`${p.bpm} ${beats} per minute, ${pct} percent of the written tempo`}
              tabIndex={p.expanded ? 0 : -1} />
            <div className="sheet-row">
              <button type="button" className="btn" onClick={() => p.onBpm(p.chartBpm)} disabled={p.bpm === p.chartBpm} tabIndex={p.expanded ? 0 : -1}>Written {p.tempoGlyph} {p.chartBpm}</button>
              <button type="button" className="btn" onClick={() => p.onBpm(Math.round(p.chartBpm * 0.75))} tabIndex={p.expanded ? 0 : -1}>75%</button>
              <button type="button" className="btn" onClick={() => p.onBpm(Math.round(p.chartBpm * 0.5))} tabIndex={p.expanded ? 0 : -1}>50%</button>
              <button type="button" className={"btn btn--tap" + (p.tapBpm !== null ? " is-live" : "")} onClick={p.onTap} tabIndex={p.expanded ? 0 : -1}
                aria-label={p.tapBpm !== null ? `Tap tempo, ${p.tapBpm} ${beats} per minute so far. Tap again on the beat` : "Tap tempo. Tap three or more times on the beat"}>
                {p.tapBpm !== null ? <>Tap <span className="btn__sep" aria-hidden="true">·</span> <span className="btn__num">{p.tapBpm}</span></> : "Tap tempo"}
              </button>
            </div>
            <p className="sheet-note">Tap on the beat, three times or more, to set the tempo. Keys: T taps, the up and down arrows nudge by 1.</p>
          </section>

          <section className="sheet-section" aria-labelledby="dock-loop-title">
            <div className="sheet-section__head">
              <h2 id="dock-loop-title" className="sheet-section__title">Loop</h2>
              <span className="sheet-section__value">{p.loop ? capitalize(loopLabel(p.loop)) : "Off"}</span>
            </div>
            <div className="sheet-row">
              <button type="button" className="btn" onClick={p.onLoopWhole} tabIndex={p.expanded ? 0 : -1}>Whole chart</button>
              <button type="button" className="btn" onClick={p.onLoopClear} disabled={!p.loop} tabIndex={p.expanded ? 0 : -1}>Clear loop</button>
            </div>
            <p className="sheet-note">Tap a bar to start a loop and another to end it. Drag the amber handles to trim it to beats.</p>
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
            <div className="sheet-row">
              <SheetToggle label="Counts" on={p.counts} onChange={p.onCounts} enabled={p.expanded} />
              <SheetToggle label="Drum labels" on={p.labels} onChange={p.onLabels} enabled={p.expanded} />
              <SheetToggle label="Bar numbers" on={p.barNumbers} onChange={p.onBarNumbers} enabled={p.expanded} />
            </div>
          </section>

          <section className="sheet-section" aria-labelledby="dock-screen-title">
            <div className="sheet-section__head"><h2 id="dock-screen-title" className="sheet-section__title">Screen</h2></div>
            <div className="sheet-row">
              <SheetToggle label="Keep screen on while playing" on={p.keepAwake} onChange={p.onKeepAwake} enabled={p.expanded} />
              <SheetToggle label="Play button on the right" on={p.playSide === "right"} onChange={(on) => p.onPlaySide(on ? "right" : "left")} enabled={p.expanded} />
            </div>
            <p className="sheet-note">Space and Bluetooth page-turner pedals also start and stop playback.</p>
          </section>

          <section className="sheet-section sheet-section--wide" aria-labelledby="dock-kit-title">
            <div className="sheet-section__head">
              <h2 id="dock-kit-title" className="sheet-section__title">Sound</h2>
              <span className="sheet-section__value">Preview kit</span>
            </div>
            <div className="sheet-field">
              <label className="sheet-field__label" htmlFor="dock-guide-level">Click and voice level</label>
              <output className="sheet-field__value" htmlFor="dock-guide-level" aria-live="off">{p.guideLevel}%</output>
            </div>
            <input id="dock-guide-level" className="slider" type="range" min={0} max={100} step={1} value={p.guideLevel}
              onChange={(e) => p.onGuideLevel(Number(e.currentTarget.value))}
              aria-valuetext={`${p.guideLevel} percent`}
              tabIndex={p.expanded ? 0 : -1} />
            <p className="sheet-note">Turns the click and the counting voice up or down against the drums, while playing too. The drum sounds and click are made in the browser for now; the counting voice is a set of short clips.</p>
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
          <button type="button" className="tempo__step" aria-label="Slower by 5 bpm" onClick={() => p.onBpm(p.bpm - 5)} disabled={p.bpm <= BPM_MIN}>−</button>
          <button type="button" className="tempo__readout" onClick={toggleSheet} aria-expanded={p.expanded} aria-controls="dock-sheet"
            aria-label={`Tempo ${p.bpm} ${beats} per minute, ${pct} percent of written. ${p.expanded ? "Hide" : "Show"} tempo slider`}>
            <span className="tempo__bpm">{p.tempoGlyph} {p.bpm}</span>
            <span className="tempo__count" ref={p.countRef} aria-hidden="true" />
            <span className="tempo__label">{pct === 100 ? "tempo" : `${pct}%`}</span>
          </button>
          <button type="button" className="tempo__step" aria-label="Faster by 5 bpm" onClick={() => p.onBpm(p.bpm + 5)} disabled={p.bpm >= BPM_MAX}>+</button>
        </div>

        <div className="dock__toggles">
          <button type="button" className="toggle dock__toggle" aria-pressed={!!p.loop} onClick={p.onToggleLoop}
            aria-label={(showPass ? `Pass ${p.pass}. ` : "") + (p.loop ? `Loop on, ${loopLabel(p.loop)}. Turn loop off` : "Loop off. Turn loop on")}>
            <span>Loop</span>
            <span className="toggle__state">{showPass ? `pass ${p.pass}` : p.loop ? loopShort(p.loop) : "tap bar"}</span>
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
