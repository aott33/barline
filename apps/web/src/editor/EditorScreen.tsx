import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Articulation, Chart } from "@barline/chart-schema";
import { ChartView, type FrameSink } from "../chart/ChartView";
import { NEW_CHART_TITLE, deleteMyChart, saveMyChart } from "../myCharts";
import { LIBRARY_HREF, chartHref } from "../route";
import { safeStorage } from "../settings";
import { useTransport, useWakeLock } from "../playback";
import { AppBar } from "../nav/AppBar";
import { PlayIcon, StopIcon, TrashIcon } from "../icons";
import { GridPad } from "./GridPad";
import { slotName } from "./GridPad";
import {
  MAX_BARS,
  addBar,
  chartFromGrid,
  deleteBar,
  gridFromChart,
  paletteFor,
  rowLabel,
  setBarLabel,
  setBarResolution,
  setCellArt,
  swapHatRow,
  toggleCell,
  type Grid,
  type GridMeta,
  type Resolution,
  type RowId,
} from "./grid";
import { canRedo, canUndo, push, redo, startHistory, undo, type History } from "./history";

/**
 * The editor, first cut: a 4/4 beat on a phone in a minute.
 *
 * The layout is the one the teacher asked for: the grid fills the upper two
 * thirds and scrolls sideways when a bar is in sixteenths; Undo, Redo, Play
 * and Save are pinned in the bottom third, under the thumb. The preview above
 * the grid is the same `ChartView` the chart screen draws, engraved by the
 * same engraver, so what a teacher sees while tapping is what the student
 * gets. Play is the same transport.
 *
 * The fastest path is six taps: New chart, kick on 1 and 3, snare on 2 and 4,
 * Save. Nothing on the way asks for a title, a tempo, a row or a sign-in.
 *
 * Deleting a chart lives here too, since the library's rows are the catalogue's
 * rows now and carry a heart and a chevron and nothing else. It asks first, in
 * the dock itself, so nothing covers the screen on a phone and a mis-tap costs
 * one tap.
 */

/** The document the editor holds: the grid, and everything about the chart that is not its bars. */
interface Doc { grid: Grid; meta: GridMeta }

/** Which cell's marks menu is open. */
interface OpenCell { bar: number; row: RowId; slot: number }

const TEMPO_STEP = 5;
const TEMPO_MIN = 30;
const TEMPO_MAX = 300;

/** How the marks read in the menu. */
const ART_LABEL: Record<string, string> = { accent: "Accent", open: "Open hi-hat", closed: "Closed hi-hat", ghost: "Ghost", flam: "Flam", crossStick: "Cross-stick" };

export interface EditorScreenProps {
  chart: Chart;
  /** One of the drummer's own charts. A catalogue chart is refused: Make a copy is the next story. */
  mine: boolean;
}

/**
 * The way in. A catalogue chart and a chart outside the editor's subset each
 * get a plain line and a way back, before any of the editor is built.
 */
export function EditorScreen({ chart, mine }: EditorScreenProps) {
  const read = useMemo(() => gridFromChart(chart), [chart]);
  useEffect(() => { document.title = `Editing ${chart.title} · Barline`; }, [chart.title]);
  if (!mine) return <Refused chart={chart} line="This is a catalogue chart, so it stays as it is. Making a copy of one to edit is coming next." />;
  if (!read.ok) return <Refused chart={chart} line={read.message} />;
  return <Editor key={chart.id} chart={chart} grid={read.grid} meta={read.meta} />;
}

function Refused({ chart, line }: { chart: Chart; line: string }) {
  return (
    <main className="screen editor editor--refused">
      <AppBar back={{ href: chartHref(chart.id), label: "Chart" }} />
      <h1 className="editor__title-static">{chart.title}</h1>
      <p className="editor__refusal" role="alert">{line}</p>
      <a className="btn" href={chartHref(chart.id)}>Back to the chart</a>
      <a className="btn btn--quiet" href={LIBRARY_HREF}>Library</a>
    </main>
  );
}

function Editor({ chart: source, grid, meta }: { chart: Chart; grid: Grid; meta: GridMeta }) {
  const id = source.id;
  const [history, setHistory] = useState<History<Doc>>(() => startHistory({ grid, meta }));
  const doc = history.present;
  // Runs of typing in one field are one step back, not one per letter.
  const tag = useRef<string | null>(null);
  const [counts, setCounts] = useState(true);
  const [open, setOpen] = useState<OpenCell | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const frameSink: FrameSink = useRef(null);

  const chart = useMemo(() => chartFromGrid(doc.grid, doc.meta), [doc]);
  const transport = useTransport(chart, { bpm: doc.meta.tempo?.bpm ?? 80, loop: null, countMode: "off", countIn: false, onFrame: (f) => frameSink.current?.(f) });
  useWakeLock(transport.state.playing);

  useEffect(() => () => { if (noteTimer.current) clearTimeout(noteTimer.current); }, []);

  const say = useCallback((line: string) => {
    setNote(line);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), 2500);
  }, []);

  /** Records a change. A `run` name coalesces a burst of typing into one step back. */
  const apply = useCallback((next: Doc, run?: string) => {
    setHistory((h) => (run && run === tag.current ? { ...h, present: next } : push(h, next)));
    tag.current = run ?? null;
  }, []);
  const onGrid = useCallback((next: Grid, run?: string) => apply({ grid: next, meta: doc.meta }, run), [apply, doc.meta]);
  const onMeta = useCallback((next: GridMeta, run?: string) => apply({ grid: doc.grid, meta: next }, run), [apply, doc.grid]);

  const stepTempo = (by: number) => {
    const bpm = Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, (doc.meta.tempo?.bpm ?? 80) + by));
    onMeta({ ...doc.meta, tempo: { ...(doc.meta.tempo ?? {}), bpm } });
  };

  const save = () => {
    const title = doc.meta.title.trim() || NEW_CHART_TITLE;
    const meta2: GridMeta = { ...doc.meta, id, title, rights: { ...(doc.meta.rights ?? {}), source: "original", status: "private" } };
    const result = saveMyChart(safeStorage(), { id, title, chart: chartFromGrid(doc.grid, meta2), rightsSource: "original" });
    if (result === "saved" || result === "unchanged") { say("Saved"); if (title !== doc.meta.title) onMeta(meta2); return; }
    say(result === "full" ? "There is no room for another chart. Delete one first." : result === "invalid" ? "That chart could not be saved." : "This browser will not let Barline save anything.");
  };

  /** Soft delete, as the row did: the chart leaves every list and the deletion travels to the account. */
  const remove = () => {
    deleteMyChart(safeStorage(), id);
    location.hash = LIBRARY_HREF.slice(1);
  };

  const onLongPress = (bar: number, row: RowId, slot: number) => {
    if (!doc.grid.bars[bar]?.cells[row]?.[slot]?.on) onGrid(toggleCell(doc.grid, bar, row, slot));
    setOpen({ bar, row, slot });
  };

  const cell = open ? doc.grid.bars[open.bar]?.cells[open.row]?.[open.slot] : undefined;
  const barCount = doc.grid.bars.length;

  return (
    <div className="screen editor">
      <AppBar back={{ href: chartHref(id), label: "Chart" }} sticky={false} />
      <header className="editor__head">
        <input
          className="editor__title"
          type="text"
          value={doc.meta.title}
          aria-label="Chart title"
          maxLength={120}
          placeholder={NEW_CHART_TITLE}
          onChange={(e) => onMeta({ ...doc.meta, title: e.target.value }, "title")}
        />
        <div className="editor__row">
          <div className="editor__tempo" role="group" aria-label="Tempo">
            <button type="button" className="editor__step" aria-label="Slower by 5 bpm" onClick={() => stepTempo(-TEMPO_STEP)}>-</button>
            <span className="editor__bpm" aria-live="polite">{"♩"} {doc.meta.tempo?.bpm ?? 80}</span>
            <button type="button" className="editor__step" aria-label="Faster by 5 bpm" onClick={() => stepTempo(TEMPO_STEP)}>+</button>
          </div>
          <button type="button" className={"btn editor__counts" + (counts ? " is-on" : "")} aria-pressed={counts} onClick={() => setCounts((c) => !c)}>
            Counts {counts ? "on" : "off"}
          </button>
        </div>
      </header>

      <section className="editor__preview" aria-label="Preview">
        <ChartView
          chart={chart}
          counts={counts}
          labels
          barNumbers={false}
          loop={null}
          selected={null}
          currentBar={transport.state.bar}
          playing={transport.state.playing}
          onTapBar={() => undefined}
          onLoopChange={() => undefined}
          frameSink={frameSink}
        />
      </section>

      <GridPad
        grid={doc.grid}
        open={open}
        canAddBar={barCount < MAX_BARS}
        onSwapHatRow={() => { setOpen(null); onGrid(swapHatRow(doc.grid)); }}
        onToggle={(bar, row, slot) => { setOpen(null); onGrid(toggleCell(doc.grid, bar, row, slot)); }}
        onLongPress={onLongPress}
        onLabel={(bar, label) => onGrid(setBarLabel(doc.grid, bar, label), `label:${bar}`)}
        onResolution={(bar, res: Resolution) => { setOpen(null); onGrid(setBarResolution(doc.grid, bar, res)); }}
        onAddBar={(after) => { setOpen(null); onGrid(addBar(doc.grid, after)); }}
        onDeleteBar={(bar) => { setOpen(null); onGrid(deleteBar(doc.grid, bar)); }}
      />

      {open && cell && (
        <MarkMenu
          row={open.row}
          where={`${rowLabel(open.row)}, bar ${open.bar + 1}, ${slotName(doc.grid.bars[open.bar]!.resolution, open.slot)}`}
          art={cell.art}
          onSet={(mark, on) => onGrid(setCellArt(doc.grid, open.bar, open.row, open.slot, mark, on))}
          onClose={() => setOpen(null)}
        />
      )}

      <nav className={"editor__dock" + (confirming ? " editor__dock--confirm" : "")} data-dock aria-label="Editor controls">
        {confirming ? (
          <>
            <p className="editor__confirm">Delete {doc.meta.title.trim() || NEW_CHART_TITLE}? It goes from this device and from every device you are signed in on.</p>
            <button type="button" className="btn btn--danger" onClick={remove}>Delete</button>
            <button type="button" className="btn" onClick={() => setConfirming(false)}>Keep</button>
          </>
        ) : (
          <>
            <button type="button" className="editor__tool" disabled={!canUndo(history)} onClick={() => { setOpen(null); tag.current = null; setHistory(undo); }}>Undo</button>
            <button type="button" className="editor__tool" disabled={!canRedo(history)} onClick={() => { setOpen(null); tag.current = null; setHistory(redo); }}>Redo</button>
            {/* Between Redo and Play: in the dock with Save, as a chart's own actions should be, but never under the thumb that is aiming for Save. */}
            <button type="button" className="editor__tool" aria-label="Delete chart" title="Delete chart" onClick={() => { setOpen(null); setConfirming(true); }}>
              <TrashIcon />
            </button>
            <button type="button" className="editor__play" aria-label={transport.state.playing ? "Stop" : "Play"} onClick={transport.toggle}>
              {transport.state.playing ? <StopIcon /> : <PlayIcon />}
              <span>{transport.state.playing ? "Stop" : "Play"}</span>
            </button>
            <button type="button" className="editor__save btn btn--primary" onClick={save}>Save</button>
          </>
        )}
      </nav>
      <p className="editor__note" role="status" aria-live="polite">{note}</p>
    </div>
  );
}

/** The marks for one cell: three in the palette, and a line naming any the chart already carries that the palette does not offer. */
function MarkMenu({ row, where, art, onSet, onClose }: { row: RowId; where: string; art: Articulation[]; onSet(mark: Articulation, on: boolean): void; onClose(): void }) {
  const offered = paletteFor(row);
  const kept = art.filter((a) => !offered.includes(a));
  return (
    <div className="marks" role="dialog" aria-label={`Marks for ${where}`}>
      <p className="marks__where">{where}</p>
      <div className="marks__row">
        {offered.map((mark) => (
          <button key={mark} type="button" className={"btn marks__btn" + (art.includes(mark) ? " is-on" : "")} aria-pressed={art.includes(mark)}
            onClick={() => onSet(mark, !art.includes(mark))}>
            {ART_LABEL[mark] ?? mark}
          </button>
        ))}
      </div>
      {kept.length > 0 && <p className="marks__kept">Also on this note: {kept.map((a) => (ART_LABEL[a] ?? a).toLowerCase()).join(", ")}. The editor keeps it as it is.</p>}
      <button type="button" className="btn btn--quiet marks__done" onClick={onClose}>Done</button>
    </div>
  );
}
