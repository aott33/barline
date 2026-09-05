import type { LoopRange } from "../playback";
import { BPM_MAX, BPM_MIN } from "../settings";
import { loopLabel, loopShort } from "../chart/loop";
import { PlayIcon, StopIcon } from "../icons";

export interface PracticeDockProps {
  playing: boolean;
  /** Count-in beats remaining; 0 when not counting. */
  countIn: number;
  onTogglePlay(): void;
  bpm: number;
  chartBpm: number;
  onBpm(bpm: number): void;
  loop: LoopRange | null;
  onToggleLoop(): void;
  onLoopWhole(): void;
  onLoopClear(): void;
  click: boolean;
  onClick(on: boolean): void;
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
}

/**
 * The always-visible bottom dock: Play/Stop, tempo stepper, Loop, Click and
 * Count-in, with a grab bar that opens the settings sheet above the row.
 * Every control carries a text label; icons only ever accompany text.
 */
export function PracticeDock(p: PracticeDockProps) {
  const pct = p.chartBpm > 0 ? Math.round((p.bpm / p.chartBpm) * 100) : 100;
  const counting = p.countIn > 0;
  // During the count-in the big number carries the message; the label says what a tap does.
  const playLabel = counting || p.playing ? "Stop" : "Play";
  const toggleSheet = () => p.onExpanded(!p.expanded);

  return (
    <div className="dock" data-dock role="region" aria-label="Practice controls">
      <button type="button" className="dock__grab" aria-expanded={p.expanded} aria-controls="dock-sheet" onClick={toggleSheet}>
        <span className="dock__grab-bar" aria-hidden="true" />
        <span className="visually-hidden">{p.expanded ? "Hide practice settings" : "Show practice settings"}</span>
      </button>

      <div id="dock-sheet" className={"dock__sheet" + (p.expanded ? " is-open" : "")} aria-hidden={!p.expanded}>
        <div className="dock__sheet-inner">
          <section className="sheet-section sheet-section--wide" aria-labelledby="dock-tempo-title">
            <div className="sheet-section__head">
              <h2 id="dock-tempo-title" className="sheet-section__title">Tempo</h2>
              <span className="sheet-section__value">♩ {p.bpm} · {pct}% of written</span>
            </div>
            <input className="slider" type="range" min={BPM_MIN} max={BPM_MAX} step={1} value={p.bpm}
              onChange={(e) => p.onBpm(Number(e.currentTarget.value))}
              aria-label="Tempo in beats per minute" aria-valuetext={`${p.bpm} beats per minute, ${pct} percent of the written tempo`}
              tabIndex={p.expanded ? 0 : -1} />
            <div className="sheet-row">
              <button type="button" className="btn" onClick={() => p.onBpm(p.chartBpm)} disabled={p.bpm === p.chartBpm} tabIndex={p.expanded ? 0 : -1}>Written ♩ {p.chartBpm}</button>
              <button type="button" className="btn" onClick={() => p.onBpm(Math.round(p.chartBpm * 0.75))} tabIndex={p.expanded ? 0 : -1}>75%</button>
              <button type="button" className="btn" onClick={() => p.onBpm(Math.round(p.chartBpm * 0.5))} tabIndex={p.expanded ? 0 : -1}>50%</button>
            </div>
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

          <section className="sheet-section" aria-labelledby="dock-view-title">
            <div className="sheet-section__head"><h2 id="dock-view-title" className="sheet-section__title">View</h2></div>
            <div className="sheet-row">
              <SheetToggle label="Counts" on={p.counts} onChange={p.onCounts} enabled={p.expanded} />
              <SheetToggle label="Drum labels" on={p.labels} onChange={p.onLabels} enabled={p.expanded} />
              <SheetToggle label="Bar numbers" on={p.barNumbers} onChange={p.onBarNumbers} enabled={p.expanded} />
            </div>
          </section>

          <section className="sheet-section sheet-section--wide" aria-labelledby="dock-kit-title">
            <div className="sheet-section__head">
              <h2 id="dock-kit-title" className="sheet-section__title">Sound</h2>
              <span className="sheet-section__value">Preview kit</span>
            </div>
            <p className="sheet-note">The drum sounds and click are made in the browser for now. Sampled kits come in a later release.</p>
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
            aria-label={`Tempo ${p.bpm} beats per minute, ${pct} percent of written. ${p.expanded ? "Hide" : "Show"} tempo slider`}>
            <span className="tempo__bpm">♩ {p.bpm}</span>
            <span className="tempo__label">{pct === 100 ? "tempo" : `${pct}%`}</span>
          </button>
          <button type="button" className="tempo__step" aria-label="Faster by 5 bpm" onClick={() => p.onBpm(p.bpm + 5)} disabled={p.bpm >= BPM_MAX}>+</button>
        </div>

        <div className="dock__toggles">
          <button type="button" className="toggle dock__toggle" aria-pressed={!!p.loop} onClick={p.onToggleLoop}
            aria-label={p.loop ? `Loop on, ${loopLabel(p.loop)}. Turn loop off` : "Loop off. Turn loop on"}>
            <span>Loop</span>
            <span className="toggle__state">{p.loop ? loopShort(p.loop) : "off"}</span>
          </button>
          <button type="button" className="toggle dock__toggle" aria-pressed={p.click} onClick={() => p.onClick(!p.click)} aria-label={`Click ${p.click ? "on" : "off"}`}>
            <span>Click</span>
            <span className="toggle__state">{p.click ? "on" : "off"}</span>
          </button>
          <button type="button" className="toggle dock__toggle" aria-pressed={p.countInOn} onClick={() => p.onCountIn(!p.countInOn)} aria-label={`Count-in ${p.countInOn ? "on" : "off"}`}>
            <span>Count-in</span>
            <span className="toggle__state">{p.countInOn ? "on" : "off"}</span>
          </button>
        </div>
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
