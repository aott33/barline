import { useHoldStep } from "../dock/holdStep";
import { NumberField } from "../NumberField";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Articulation, Chart } from "@barline/chart-schema";
import { tempoMarkOf } from "barline-engrave";
import { ChartView, type FrameSink } from "../chart/ChartView";
import { tempoGlyph } from "../charts";
import { MY_CHARTS_CAP, isAutoTitle, readMyChartRecord, saveMyChart, takeCopied } from "../myCharts";
import { takeDraft } from "../photo/draft";
import { isFromPhoto, uncertainBarsOf, withUncertainBars } from "../photo/reading";
import { relativeTime } from "../screens/syncLine";
import { CHART_TITLE_MAX, samePrivateChartContent } from "../sync/records";
import type { PrivateChartRecord } from "../sync/backend";
import { LIBRARY_HREF, chartHref, navigate } from "../route";
import { safeStorage } from "../settings";
import { useTransport, useWakeLock } from "../playback";
import { AppBar } from "../nav/AppBar";
import { PlayIcon, StopIcon } from "../icons";
import { GridPad } from "./GridPad";
import { slotName } from "./GridPad";
import {
  MAX_BARS,
  addBar,
  chartFromGrid,
  withDerivedTags,
  deleteBar,
  gridFromChart,
  paletteFor,
  type Sticking,
  rowLabel,
  setBarLabel,
  setBarResolution,
  setPassage,
  addPassage,
  passages,
  REPEAT_MAX,
  REPEAT_MIN,
  setTimeSignature,
  METER_OPTIONS,
  meterLabel,
  sameMeter,
  STICKING,
  setCellArt,
  setVoicing,
  wantsTwoVoices,
  setCellSticking,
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

/** How many cells are struck across the grid, which is what a meter change can lose. */
const struck = (grid: Grid): number => grid.bars.reduce((n, bar) => n + Object.values(bar.cells).reduce((m, cells) => m + cells.filter((c) => c.on).length, 0), 0);

/**
 * The teacher's line for the whole chart, which the format carries as
 * `chart.notes` and the chart screen shows under the notation as "How to
 * practice this", the same heading the catalogue's paragraphs get (M3-14). The
 * drum-coach's ruling: a whole-sheet line is on nearly every sheet a teacher
 * hands out and is read once at setup, so it is one field under the grid; a
 * direction over one bar is what the bar's Label already writes, so it gets no
 * control of its own. An empty line is no line: the key is dropped, so a chart
 * with nothing written gets no card, exactly as one written before this field.
 */
const NOTES_PLACEHOLDER = "Count out loud. Five minutes a day, hi-hat first, then add the kick.";
/** The most characters the field takes: a line read once at setup, two lines growing to three on a phone. A cap on writing, not on reading: a catalogue paragraph arrives by link untouched. */
export const CHART_NOTES_MAX = 200;

function withNotes(meta: GridMeta, notes: string): GridMeta {
  if (notes) return { ...meta, notes };
  const { notes: _dropped, ...rest } = meta;
  return rest;
}

/** Which cell's marks menu is open. */
interface OpenCell { bar: number; row: RowId; slot: number }

/**
 * The lines under the saved line for a chart read from a photo (M3-121), the
 * coach's words: check every bar against the paper, the marked ones first.
 */
export const PHOTO_LINE = "Read from a photo of your sheet. Check each bar against the paper before Save. Marked bars are the doubtful ones.";
/** The reader marked nothing at all. */
export const PHOTO_LINE_CLEAR = "Read from your photo. Nothing marked unsure, but check each bar against the paper before Save.";
/** The reader marked bars and the teacher has now been through every one of them, which is not the same thing. */
export const PHOTO_LINE_DONE = "Read from a photo of your sheet. You have looked at every marked bar. Check the rest against the paper before Save.";
export const stillToCheck = (n: number): string => `${n} ${n === 1 ? "bar" : "bars"} still to check`;

// The tempo buttons move by 1 on a tap and by 5 at a time while held (dock/holdStep.ts), as on the chart screen.
const TEMPO_MIN = 30;
const TEMPO_MAX = 300;

/** How the marks read in the menu. */
const ART_LABEL: Record<string, string> = { accent: "Accent", open: "Open hi-hat", closed: "Closed hi-hat", ghost: "Ghost", flam: "Flam", crossStick: "Cross-stick" };

export interface EditorScreenProps {
  chart: Chart;
  /** One of the drummer's own charts. A catalogue chart is refused here and offered as a copy on its own screen. */
  mine: boolean;
}

/**
 * The way in. A catalogue chart and a chart outside the editor's subset each
 * get a plain line and a way back, before any of the editor is built.
 */
export function EditorScreen({ chart, mine }: EditorScreenProps) {
  const read = useMemo(() => gridFromChart(chart), [chart]);
  useEffect(() => { document.title = `Editing ${chart.title} · Bar Line`; }, [chart.title]);
  if (!mine) return <Refused chart={chart} line="This is a catalogue chart, so it stays as it is. Open it and tap Edit a copy to start your own." />;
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
  /**
   * A chart read from a photo carries the bars the reader doubted (M3-121.5).
   * They are editor state outside the undo history, seeded from the chart,
   * re-indexed when a bar is added or deleted, and what Save writes back: a
   * mark stays while its bar is open and clears when the teacher leaves it,
   * edits it or saves, so opening the draft on its first doubted bar shows
   * the mark there. The coach's ruling, with the notation expert's timing.
   */
  const photo = useMemo(() => isFromPhoto(source), [source]);
  const doubted = useMemo(() => uncertainBarsOf(source), [source]);
  const [marked, setMarked] = useState<number[]>(() => doubted);
  /** The one bar whose grid is open (M3-72): a tap on a bar in the preview or on a collapsed bar's header opens it, and a new bar opens as it is added. A draft opens on the first bar the reader doubted. */
  const [openBar, setOpenBarState] = useState(() => doubted[0] ?? 0);
  /** Which bar is open, for the handler below to read without depending on the render it was made in. */
  const openBarRef = useRef(doubted[0] ?? 0);
  /** Moves to a bar. Leaving a bar is the teacher having looked at it, so its mark goes. */
  const setOpenBar = useCallback((bar: number) => {
    const leaving = openBarRef.current;
    if (bar !== leaving) setMarked((m) => (m.includes(leaving) ? m.filter((i) => i !== leaving) : m));
    openBarRef.current = bar;
    setOpenBarState(bar);
  }, []);
  /** The count line is the navigation: the next marked bar after this one, wrapping, and the last one simply clears. */
  const goToNextMark = useCallback(() => {
    setOpen(null);
    const from = openBarRef.current;
    const next = marked.find((i) => i > from) ?? marked.find((i) => i !== from);
    if (next === undefined) setMarked((m) => m.filter((i) => i !== from));
    else setOpenBar(next);
  }, [marked, setOpenBar]);
  /** An edit to a bar clears its mark too. */
  const touched = useCallback((bar: number) => setMarked((m) => (m.includes(bar) ? m.filter((i) => i !== bar) : m)), []);
  const preview = useRef<HTMLElement>(null);
  // The preview keeps to a phone's worth of height and follows the open bar, so the grid is never a screen from its notation.
  useEffect(() => {
    const box = preview.current?.querySelector<SVGElement>(".bar-selected");
    if (box && typeof box.scrollIntoView === "function") box.scrollIntoView({ block: "nearest", inline: "nearest" });
    // The preview is pinned, so the open bar's grid comes up to sit under it: the note appears where the tap was.
    const bar = document.querySelector<HTMLElement>(".pad__bar.is-open");
    if (bar && typeof bar.scrollIntoView === "function") bar.scrollIntoView({ block: "nearest" });
  }, [openBar]);
  /** The record as the device holds it. What the save line speaks from, so it can never describe a save the store did not take. */
  const [stored, setStored] = useState(() => readMyChartRecord(safeStorage(), id));
  /** The one line for a save that did not happen. It stays until the next successful save rather than fading. */
  const [problem, setProblem] = useState<string | null>(null);
  /** Set once the chart has been asked to be named, so a second Save press never asks again. */
  const asked = useRef(false);
  /**
   * A chart that was just copied from the catalogue opens asking for a name, the
   * way a first save does, with the title selected so one tap replaces it: the
   * coach's ruling is that the copy keeps the original's title rather than
   * "Copy of", and the teacher renames it to what changed. Taken once, so a
   * reload opens the chart as an ordinary saved one.
   */
  const [copied] = useState(() => takeCopied(id));
  const [asking, setAsking] = useState(copied);
  const titleField = useRef<HTMLInputElement>(null);
  // Selecting scrolls a long title to its tail, which reads as cut off; the start is what a teacher recognises.
  useEffect(() => { if (copied) { const f = titleField.current; if (f) { f.focus(); f.select(); f.scrollLeft = 0; } } }, [copied]);
  /** Spoken on a save press only, never as the clock ticks, so a screen reader hears the save and not the minutes passing. */
  const [announced, setAnnounced] = useState<string | null>(null);
  const frameSink: FrameSink = useRef(null);

  const chart = useMemo(() => chartFromGrid(doc.grid, doc.meta), [doc]);
  const transport = useTransport(chart, { bpm: doc.meta.tempo?.bpm ?? 80, loop: null, countMode: "off", countIn: false, onFrame: (f) => frameSink.current?.(f) });
  useWakeLock(transport.state.playing);

  // ChartRoute hands a fresh chart object down whenever the store changes, so this
  // re-reads the record after a save and after a change that arrived from elsewhere.
  useEffect(() => { setStored(readMyChartRecord(safeStorage(), id)); }, [chart, id]);

  /** Records a change. A `run` name coalesces a burst of typing into one step back. */
  const apply = useCallback((next: Doc, run?: string) => {
    setHistory((h) => (run && run === tag.current ? { ...h, present: next } : push(h, next)));
    tag.current = run ?? null;
    // Touching anything answers the naming nudge and clears a problem the next save will re-report.
    setAsking(false);
    setProblem(null);
    setAnnounced(null);
    setNotice(null);
  }, []);
  const onGrid = useCallback((next: Grid, run?: string) => apply({ grid: next, meta: doc.meta }, run), [apply, doc.meta]);
  const onMeta = useCallback((next: GridMeta, run?: string) => apply({ grid: doc.grid, meta: next }, run), [apply, doc.grid]);

  const slower = useHoldStep((by) => stepTempo(by), -1);
  const faster = useHoldStep((by) => stepTempo(by), 1);
  const stepTempo = (by: number) => {
    const bpm = Math.min(TEMPO_MAX, Math.max(TEMPO_MIN, (doc.meta.tempo?.bpm ?? 80) + by));
    onMeta({ ...doc.meta, tempo: { ...(doc.meta.tempo ?? {}), bpm } });
  };

  /**
   * The title the chart is stored under. Empty means the drummer has not named
   * it, not that they want it blank, so the stored name stands. Never
   * re-invented, so re-saving an unnamed chart a week later does not rename it
   * to that day's date.
   */
  const savedTitle = doc.meta.title.trim() || stored?.title || chart.title;
  /** Kept from the record, or from the chart itself for a draft not yet stored. Forcing "original" here rewrote the rights of an imported chart, and left it reading as unsaved for ever. */
  const rightsSource = stored?.rightsSource ?? (source.rights?.source === "imported" ? "imported" : "original");

  /**
   * There is something to save when what is on screen differs from what the
   * device holds, compared the same way `saveMyChart` compares it, so the
   * button and the store can never disagree. `samePrivateChartContent` ignores
   * the stamp, and the chart is the one already built for the preview.
   */
  const dirty = useMemo(() => {
    if (!stored) return true;
    const candidate = { id, title: savedTitle, chart, rightsSource, updatedAt: 0, deletedAt: null } as PrivateChartRecord;
    // A chart saved before the app worked out its limbs differs from what a save would write by that tag
    // alone. Nobody changed anything, so there is nothing to save: the stored chart is compared as the
    // same derivation would leave it. Without this every chart written before today opens already unsaved,
    // and the question about leaving fires on a chart the drummer has not touched.
    const settled = { ...stored, chart: withDerivedTags(stored.chart) };
    return !samePrivateChartContent(settled, candidate);
  }, [stored, id, savedTitle, chart, rightsSource]);

  useEffect(() => {
    if (!dirty) return;
    // Closing the tab or reloading is the one exit the app cannot draw its own question over.
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, [dirty]);

  /**
   * Where a tap was trying to take us, while there is work here nobody has
   * saved. A photographed sheet lives in memory until Save, so one stray tap
   * on the way back used to end a good read; a chart that was already saved
   * loses only what has changed since. Both are worth one question.
   */
  const [leaving, setLeaving] = useState<string | null>(null);
  const leaveGuard = (href: string) => {
    if (!dirty) return true;
    setLeaving(href);
    return false;
  };

  const save = (): boolean => {
    const meta2: GridMeta = { ...doc.meta, id, title: savedTitle, rights: { ...(doc.meta.rights ?? {}), source: rightsSource, status: "private" } };
    // Saving the open bar is looking at it: what is written back is every mark still standing elsewhere.
    const kept = marked.filter((i) => i !== openBar);
    const built = photo ? withUncertainBars(chartFromGrid(doc.grid, meta2), kept) : chartFromGrid(doc.grid, meta2);
    // With nothing of the drummer's changed, the stored chart is written back as it stands. The only
    // difference could be a tag the app works out for itself, and that is not worth moving the saved
    // stamp and sending every chart written before today up to the account again. They gain it on the
    // next real edit. The same rule decides `dirty`, so the button and the write cannot disagree.
    const written = !dirty && stored ? stored.chart : built;
    const result = saveMyChart(safeStorage(), { id, title: savedTitle, chart: written, rightsSource });
    if (result === "saved" || result === "unchanged") {
      setMarked(kept);
      takeDraft(id);
      // The document on screen becomes the one that was written, marks and all, or the saved line would
      // compare the stored chart against a stale list and read "Changes not saved" for ever. Replaces the
      // present rather than pushing, so Undo still goes back to before the save.
      if (photo) setHistory((h) => ({ ...h, present: { ...h.present, meta: { ...h.present.meta, x: written.x } } }));
      setProblem(null);
      setStored(readMyChartRecord(safeStorage(), id));
      // Asked once per chart per visit to the editor, and never when the drummer has already named it.
      // No focus move and no keyboard: a save happens mid-sentence, with a student waiting.
      if (!asked.current && isAutoTitle(savedTitle)) {
        asked.current = true;
        setAsking(true);
        setAnnounced("Saved. Now give it a name.");
      } else {
        setAnnounced("Saved");
      }
      return true;
    }
    setAsking(false);
    setAnnounced(null);
    setProblem(
      result === "no_room" ? "There is no room left in this browser. Delete a chart and try again."
      : result === "full" ? `You have ${MY_CHARTS_CAP} charts, which is as many as one account holds. Delete one and save again.`
      : result === "invalid" ? "Something in this chart is wrong, so it was not saved. Undo your last change and try again."
      : "This browser will not let Bar Line keep anything. The chart is safe while this page is open, so copy it onto paper before you close it.",
    );
    return false;
  };

  const twoVoices = (doc.grid.voicing ?? "one") === "hands-feet";
  const ts = doc.meta.timeSignature ?? { num: 4, den: 4 };
  /** A line under the saved line for something the last change did that the teacher should know, cleared by the next change. */
  const [notice, setNotice] = useState<string | null>(null);
  const onMeter = (label: string) => {
    const pick = METER_OPTIONS.find((m) => meterLabel(m) === label);
    if (!pick || sameMeter(pick, ts)) return;
    setOpen(null);
    const next = setTimeSignature(doc.grid, doc.meta, pick);
    apply(next);
    // A shorter bar drops the notes past its end, silently otherwise: say so, and say the way back.
    const lost = struck(doc.grid) - struck(next.grid);
    setNotice(lost > 0 ? `${label}: ${lost} ${lost === 1 ? "note" : "notes"} past the end of the shorter bar ${lost === 1 ? "was" : "were"} dropped. Undo to get ${lost === 1 ? "it" : "them"} back.` : null);
  };
  /**
   * Offered, never thrown. The single voice starts telling a lie the moment a
   * foot plays where no hand does, because the beam says a hand played it. What
   * is stored has to be what the teacher chose rather than what the notes imply,
   * so this is a line beside the control and not an automatic switch.
   */
  const offerTwoVoices = useMemo(() => wantsTwoVoices(doc.grid), [doc.grid]);

  /** What the header says about this device: a state that stays, rather than a word that fades. */
  const savedLine = asking ? (copied && !asked.current ? "Copied to My charts. Now give it a name." : "Saved. Now give it a name.") : dirty ? "Changes not saved" : stored ? `Saved ${relativeTime(stored.updatedAt, Date.now())}` : "Not saved yet";

  const onLongPress = (bar: number, row: RowId, slot: number) => {
    if (!doc.grid.bars[bar]?.cells[row]?.[slot]?.on) onGrid(toggleCell(doc.grid, bar, row, slot));
    touched(bar);
    setOpen({ bar, row, slot });
  };

  const cell = open ? doc.grid.bars[open.bar]?.cells[open.row]?.[open.slot] : undefined;
  const barCount = doc.grid.bars.length;

  return (
    <div className="screen editor">
      <AppBar back={{ href: chartHref(id), label: "Chart", confirm: () => leaveGuard(chartHref(id)) }} sticky={false} />
      <header className="editor__head">
        <input
          ref={titleField}
          className="editor__title"
          type="text"
          value={isAutoTitle(doc.meta.title) ? "" : doc.meta.title}
          aria-label="Chart title"
          maxLength={CHART_TITLE_MAX}
          placeholder="Name this chart"
          aria-describedby={asking ? "editor-saved" : undefined}
          data-asking={asking ? "true" : undefined}
          onChange={(e) => onMeta({ ...doc.meta, title: e.target.value }, "title")}
          onBlur={(e) => { const t = e.target.value.trim(); if (t !== e.target.value) onMeta({ ...doc.meta, title: t }, "title"); }}
        />
        <p id="editor-saved" className={"editor__saved" + (asking ? " editor__saved--ask" : "")}>{savedLine}</p>
        {problem && <p className="editor__problem" role="alert">{problem}</p>}
        {photo && <p className="editor__photo">{marked.length ? PHOTO_LINE : doubted.length ? PHOTO_LINE_DONE : PHOTO_LINE_CLEAR}</p>}
        {notice && <p className="editor__notice" role="status">{notice}</p>}
        <p className="visually-hidden" role="status" aria-live="polite" aria-atomic="true">{announced}</p>
        <div className="editor__row">
          <select className="editor__meter" aria-label="Time signature" value={meterLabel(ts)} onChange={(e) => onMeter(e.target.value)}>
            {/* A meter the editor reads but does not offer (2/4) shows as itself rather than as the first option. */}
            {!METER_OPTIONS.some((m) => sameMeter(m, ts)) && <option value={meterLabel(ts)} disabled>{meterLabel(ts)}</option>}
            {METER_OPTIONS.map((m) => <option key={meterLabel(m)} value={meterLabel(m)}>{meterLabel(m)}</option>)}
          </select>
          <button type="button" className={"btn editor__counts" + (counts ? " is-on" : "")} aria-pressed={counts} onClick={() => setCounts((c) => !c)}>
            Counts {counts ? "on" : "off"}
          </button>
          <button type="button" className={"btn editor__voicing" + (twoVoices ? " is-on" : "")} aria-pressed={twoVoices} aria-label="Feet on their own stems"
            onClick={() => onGrid(setVoicing(doc.grid, twoVoices ? "one" : "hands-feet"))}>
            Feet on their own stems {twoVoices ? "on" : "off"}
          </button>
        </div>
        {offerTwoVoices && (
          <p className="editor__offer" role="status">
            A foot plays where no hand does. Feet on their own stems writes that the way a teacher would.
          </p>
        )}
      </header>

      {/* The preview and the count line are pinned together: the count is the progress meter, and it is
          useless the moment it scrolls away under the bar the teacher is working on. */}
      <div className="editor__pinned">
      <section className="editor__preview" aria-label="Preview" ref={preview}>
        <ChartView
          chart={chart}
          counts={counts}
          labels
          barNumbers
          loop={null}
          selected={openBar}
          currentBar={transport.state.bar}
          playing={transport.state.playing}
          onTapBar={(bar) => { setOpen(null); setOpenBar(bar); }}
          onLoopChange={() => undefined}
          frameSink={frameSink}
          marked={marked}
        />
      </section>
      {photo && marked.length > 0 && (
        <button type="button" className="editor__photo-count" onClick={goToNextMark} aria-label={`${stillToCheck(marked.length)}. Go to the next one.`}>
          {stillToCheck(marked.length)}
        </button>
      )}
      </div>

      <RepeatLine grid={doc.grid} onChange={(next) => { setOpen(null); onGrid(next); }} />

      <GridPad
        grid={doc.grid}
        ts={ts}
        open={open}
        canAddBar={barCount < MAX_BARS}
        onSwapHatRow={() => { setOpen(null); onGrid(swapHatRow(doc.grid)); }}
        onToggle={(bar, row, slot) => { setOpen(null); touched(bar); onGrid(toggleCell(doc.grid, bar, row, slot)); }}
        onLongPress={onLongPress}
        onLabel={(bar, label) => { touched(bar); onGrid(setBarLabel(doc.grid, bar, label), `label:${bar}`); }}
        onResolution={(bar, res: Resolution) => { setOpen(null); touched(bar); onGrid(setBarResolution(doc.grid, bar, res)); }}
        onAddBar={(after) => {
          setOpen(null);
          onGrid(addBar(doc.grid, after, ts));
          // The marks keep their bars: everything after the new bar moves along by one.
          setMarked((m) => m.map((i) => (i > after ? i + 1 : i)));
          setOpenBar(Math.min(after, doc.grid.bars.length - 1) + 1);
        }}
        onDeleteBar={(bar) => {
          setOpen(null);
          onGrid(deleteBar(doc.grid, bar));
          setMarked((m) => m.filter((i) => i !== bar).map((i) => (i > bar ? i - 1 : i)));
          setOpenBar(Math.max(0, Math.min(bar, doc.grid.bars.length - 2)));
        }}
        openBar={Math.min(openBar, doc.grid.bars.length - 1)}
        onOpenBar={(bar) => { setOpen(null); setOpenBar(bar); }}
        marked={marked}
      />

      <section className="editor__notes">
        <label htmlFor="editor-notes" className="editor__notes-title">How to practice this</label>
        <textarea
          id="editor-notes"
          className="editor__notes-field"
          value={doc.meta.notes ?? ""}
          rows={(doc.meta.notes ?? "").length > 100 || (doc.meta.notes ?? "").includes("\n") ? 3 : 2}
          maxLength={CHART_NOTES_MAX}
          placeholder={NOTES_PLACEHOLDER}
          onChange={(e) => onMeta(withNotes(doc.meta, e.target.value), "notes")}
          onBlur={(e) => { const t = e.target.value.trim(); if (t !== e.target.value) onMeta(withNotes(doc.meta, t), "notes"); }}
        />
      </section>

      {open && cell && (
        <MarkMenu
          row={open.row}
          where={`${rowLabel(open.row)}, bar ${open.bar + 1}, ${slotName(ts, doc.grid.bars[open.bar]!.resolution, open.slot)}`}
          art={cell.art}
          onSet={(mark, on) => { touched(open.bar); onGrid(setCellArt(doc.grid, open.bar, open.row, open.slot, mark, on)); }}
          sticking={cell.sticking}
          onSticking={(hand) => { touched(open.bar); onGrid(setCellSticking(doc.grid, open.bar, open.row, open.slot, hand)); }}
          onClose={() => setOpen(null)}
        />
      )}

      <nav className={"editor__dock" + (leaving !== null ? " editor__dock--asking" : "")} data-dock aria-label="Editor controls">
        {leaving !== null ? (
          /* The question in the row's own place, the way Delete asks on the chart screen: it replaces the
             controls rather than covering them, so nothing is half hidden behind the dock and a mis-tap
             costs one tap. Save and leave is first because it is what somebody who has just corrected a
             sheet against the paper almost always means. */
          <div className="editor__leaving" role="group" aria-label="Leave without saving">
            <p className="editor__leaving-ask">
              {stored ? "Leave without saving? What you have changed here is not kept." : "Leave without saving? This sheet is not kept anywhere yet."}
            </p>
            <span className="editor__leaving-ways">
              <button type="button" className="btn btn--primary" onClick={() => { if (save()) navigate(leaving); }}>Save and leave</button>
              <button type="button" className="btn" onClick={() => setLeaving(null)}>Stay</button>
              <button type="button" className="btn btn--quiet editor__leaving-go" onClick={() => navigate(leaving)}>Leave without saving</button>
            </span>
          </div>
        ) : (
          <>
            <button type="button" className="editor__tool" disabled={!canUndo(history)} onClick={() => { setOpen(null); tag.current = null; setNotice(null); setHistory(undo); }}>Undo</button>
            <button type="button" className="editor__tool" disabled={!canRedo(history)} onClick={() => { setOpen(null); tag.current = null; setNotice(null); setHistory(redo); }}>Redo</button>
            {/* The tempo lives here, where the chart screen has it, so bar 8 is never four thousand pixels from it. Delete is on the chart screen, in the row with Edit and Send: a thumb aiming for Play never passes over it. */}
            <div className="editor__tempo" role="group" aria-label="Tempo">
              <button type="button" className="editor__step" aria-label="Slower by 1 bpm, hold for 5 at a time" {...slower}>-</button>
              <NumberField className="editor__bpm" value={doc.meta.tempo?.bpm ?? 80} min={TEMPO_MIN} max={TEMPO_MAX} onChange={(bpm) => stepTempo(bpm - (doc.meta.tempo?.bpm ?? 80))} label="Tempo, type the beats per minute" prefix={tempoGlyph(tempoMarkOf(doc.meta.tempo))} />
              <button type="button" className="editor__step" aria-label="Faster by 1 bpm, hold for 5 at a time" {...faster}>+</button>
            </div>
            <button type="button" className="editor__play" aria-label={transport.state.playing ? "Stop" : "Play"} onClick={transport.toggle}>
              {transport.state.playing ? <StopIcon /> : <PlayIcon />}
              <span>{transport.state.playing ? "Stop" : "Play"}</span>
            </button>
            <button type="button" className={"editor__save btn " + (dirty ? "btn--primary" : "btn--quiet")} onClick={() => void save()}>{dirty ? "Save" : "Saved"}</button>
          </>
        )}
      </nav>
    </div>
  );
}

/**
 * The repeat marks as lines a teacher reads (M3-72): "Repeat bars 1 to 8, play 2 times",
 * one per passage, with steppers on the two bar numbers and the count, and a way to
 * add one over the bars not yet in a passage. Replaces a mark under each bar, which
 * cost eight rows of greyed buttons and a scroll from bar 8 to bar 4 to move an end.
 */
function RepeatLine({ grid, onChange }: { grid: Grid; onChange(next: Grid): void }) {
  const all = passages(grid);
  const last = all[all.length - 1];
  const free = (last ? (last.end ?? last.start) + 1 : 0) <= grid.bars.length - 1;
  const step = (label: string, value: number, min: number, max: number, set: (v: number) => void) => (
    <span className="repeat__step" role="group" aria-label={label}>
      <button type="button" className="pad__step" aria-label={`${label}: one less`} disabled={value <= min} onClick={() => set(value - 1)}>-</button>
      <span aria-live="polite">{value}</span>
      <button type="button" className="pad__step" aria-label={`${label}: one more`} disabled={value >= max} onClick={() => set(value + 1)}>+</button>
    </span>
  );
  return (
    <section className="repeats" aria-label="Repeats">
      {all.map((p, i) => {
        const end = p.end ?? p.start;
        const write = (next: { start: number; end: number; count: number }) => onChange(setPassage(grid, i, next));
        return (
          <p key={i} className="repeats__line">
            <span>Repeat bars</span>
            {step(`Passage ${i + 1} from bar`, p.start + 1, 1, end + 1, (v) => write({ start: v - 1, end, count: p.count }))}
            <span>to</span>
            {step(`Passage ${i + 1} to bar`, end + 1, p.start + 1, grid.bars.length, (v) => write({ start: p.start, end: v - 1, count: p.count }))}
            <span className="repeats__play"><span>play</span>
            {step(`Passage ${i + 1} times`, p.count, REPEAT_MIN, REPEAT_MAX, (v) => write({ start: p.start, end, count: v }))}
            <span>times</span></span>
            <button type="button" className="repeats__remove" aria-label={`Remove passage ${i + 1}`} onClick={() => onChange(setPassage(grid, i, null))}>Remove</button>
          </p>
        );
      })}
      {free && <button type="button" className="btn repeats__add" onClick={() => onChange(addPassage(grid))}>{all.length ? "Add another repeat" : "Add a repeat"}</button>}
    </section>
  );
}

/**
 * The marks for one cell: the palette for that row, which hand plays it, and a
 * line naming anything the chart already carries that the palette does not
 * offer. Sticking is its own row because it is one choice rather than a mark:
 * a note is played with a hand or with neither, never with both.
 */
function MarkMenu({ row, where, art, onSet, sticking, onSticking, onClose }: {
  row: RowId; where: string; art: Articulation[]; onSet(mark: Articulation, on: boolean): void;
  sticking?: Sticking; onSticking(hand: Sticking): void; onClose(): void;
}) {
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
      <div className="marks__row" role="group" aria-label="Which hand">
        {STICKING.map((hand) => (
          <button key={hand} type="button" className={"btn marks__btn" + (sticking === hand ? " is-on" : "")} aria-pressed={sticking === hand}
            onClick={() => onSticking(hand)}>
            {hand === "R" ? "Right hand" : "Left hand"}
          </button>
        ))}
      </div>
      {kept.length > 0 && <p className="marks__kept">Also on this note: {kept.map((a) => (ART_LABEL[a] ?? a).toLowerCase()).join(", ")}. The editor keeps it as it is.</p>}
      <button type="button" className="btn btn--quiet marks__done" onClick={onClose}>Done</button>
    </div>
  );
}
