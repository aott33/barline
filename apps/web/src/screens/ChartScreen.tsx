import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { barContexts, drumDef } from "barline-engrave";
import { usedDrums } from "../key/legend";
import { CHARTS, chartDefaults, chartMeta, isBeginner } from "../charts";
import { firstMonthCard, firstMonthLine } from "../firstMonth";
import { listOf } from "../lists";
import { copyMyChart, deleteMyChart, duplicateMyChart } from "../myCharts";
import { gridFromChart } from "../editor/grid";
import { MY_CHARTS_FULL, MY_CHARTS_NO_STORAGE } from "./MyCharts";
import { LIBRARY_HREF, MY_CHARTS_HREF, editHref, listHref, navigate, practiceHref, printHref, sharedHref } from "../route";
import { encodeShare } from "../share";
import { ChartView, type FrameSink } from "../chart/ChartView";
import { loopFromTap, loopLabel, normalizeLoop, setLoopEnd } from "../chart/loop";
import { PracticeDock, nextCountMode } from "../dock/PracticeDock";
import { TAP_MAX_GAP, tapTempo } from "../dock/tapTempo";
import { NotationHelp } from "../key/NotationHelp";
import { drumLevelKey, useTransport, useWakeLock, type LoopRange } from "../playback";
import { clampBpm, clampDrumLevel, clampLevel, clampNudge, clampTurnEarly, isFavourite, loadGlobalSettings, loadSettings, logPracticeDay, noteListOpened, safeStorage, saveGlobalSettings, saveSettings, subscribeSettings, type ChartSettings, type GlobalSettings } from "../settings";
import { CalendarCheckIcon, CalendarIcon, ChevronLeftIcon, ChevronRightIcon, HelpIcon, PrinterIcon, SkipStartIcon, SlidersIcon } from "../icons";
import { AppBar } from "../nav/AppBar";
import { FavouriteButton } from "./FavouriteButton";
import { useRemoteSettings } from "./useRemoteSettings";
import { useAccount } from "../sync/useAccount";
import { CHART_HOME_LINE, chartHome } from "./chartHome";
import { usePracticeRecorder } from "./usePracticeRecorder";
import { chimeDue, playChime, primeChime, useTimer } from "../timer";
import { markSent, sentLine, useSent } from "../sent";
import { OwnTags } from "./OwnTags";
import { LOGGED_LABEL, LOG_LABEL, PracticeControls, timerHeadLine, useTodayLog } from "./PracticeControls";
import type { NextCard } from "../firstMonth";

type Sheet = "none" | "settings" | "help";

/** Said when a pass could not be written: a full device used to swallow it in silence. */
const PASS_LOST_LINE = "A pass could not be saved: this device is out of room, so practice here is not being kept.";

const isWide = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(min-width: 768px)").matches;
/** Seconds on a monotonic clock, for tap tempo. */
const nowSeconds = () => (typeof performance !== "undefined" ? performance.now() : Date.now()) / 1000;

/** `mine` marks one of the drummer's own charts, which has no author to name; everything else on the screen is the same. */
export function ChartScreen({ chart, mine = false }: { chart: Chart; mine?: boolean }) {
  const meta = useMemo(() => chartMeta(chart), [chart]);
  // The two fields the chart carries for the drummer and the app has never drawn. Blank is the same as absent:
  // a chart written in the editor has neither, and an empty heading would be worse than no heading.
  const subtitle = chart.subtitle?.trim();
  const notes = chart.notes?.trim();
  // Where this chart sits in Your first month, on the twelve charts that are in it (firstMonth.ts).
  const monthLine = firstMonthLine(chart.id);
  // The bundled list this chart is in, if any (M3-135): its page is the door above the title, and opening the chart is the place in it.
  const list = listOf(chart.id);
  const nextCard = useMemo(() => firstMonthCard(chart, CHARTS), [chart]);
  const barCount = chart.bars.length;
  const ctx = useMemo(() => barContexts(chart), [chart]);
  const storage = useMemo(() => safeStorage(), []);
  const [account] = useAccount();
  const beginner = isBeginner(chart);
  // The teacher's paragraph is open on a beginner chart and folded to its heading on the rest, the
  // same rule the counts and the drum names follow (M3-18): the drummer who needs it most never has
  // to find it, and a level 4 chart on a PC is not half a screen of prose. Per visit, not remembered.
  const [notesOpen, setNotesOpen] = useState(beginner);
  const [settings, setSettings] = useState<ChartSettings>(() => loadSettings(storage, chart.id, chartDefaults(chart, isWide()), ctx));
  const [prefs, setPrefs] = useState<GlobalSettings>(() => loadGlobalSettings(storage));
  /** Delete asked and not yet answered: the row's three buttons give way to the question and Delete or Keep. */
  const [confirming, setConfirming] = useState(false);
  const [selected, setSelected] = useState<number | null>(null);
  const [sheet, setSheet] = useState<Sheet>("none");
  const lastLoop = useRef<LoopRange | null>(settings.loop);
  const [sent, setSent] = useState<string | null>(null);
  /**
   * A catalogue chart the editor can hold is offered as the start of a copy
   * (M3-5); one it cannot shows the editor's own refusal line in the button's
   * place, so a teacher learns why before tapping and no useless copy is made.
   * Read once per chart: the check walks every bar.
   */
  const editable = useMemo(() => (mine ? null : gridFromChart(chart)), [chart, mine]);
  /**
   * A copy that opens in the editor asking for a name: a catalogue chart as the
   * start of the teacher's own (M3-5), or the teacher's own chart duplicated
   * to change one thing (M3-126), which keeps its paragraph and tags. The
   * copy is saved first so it exists even if the teacher backs out of the
   * editor, and a copy that cannot be kept is never made: the cap's own line
   * shows in the row instead.
   */
  const copyToEditor = (copy: typeof copyMyChart) => {
    const { result, record } = copy(safeStorage(), chart);
    if (!record) {
      setSent(result === "full" ? MY_CHARTS_FULL : result === "no_room" ? "This device is out of room, so the copy could not be kept." : MY_CHARTS_NO_STORAGE);
      return;
    }
    navigate(editHref(record.id));
  };
  const editCopy = () => copyToEditor(copyMyChart);
  const duplicate = () => copyToEditor(duplicateMyChart);

  /** Soft delete, as the editor did: the chart leaves every list, the deletion travels to the account, and the screen goes to My charts. */
  const remove = () => {
    deleteMyChart(storage, chart.id);
    navigate(MY_CHARTS_HREF);
  };

  // A send in flight: a second tap while the sheet is open would be refused by the phone as a share in
  // progress, fall to the clipboard behind the sheet, fail, and print the link. One send at a time.
  const sharing = useRef(false);
  /**
   * The chart, the tempo and the loop as one link (M3-6, M3-16). The whole chart
   * is in the link, so a student needs no account and nothing is stored anywhere
   * to make this work. The share sheet is offered where the phone has one,
   * because that is how a teacher actually sends things; the clipboard is the
   * fallback, and the link itself is shown when neither is allowed, so the
   * teacher is never left with nothing to send.
   */
  const share = async () => {
    if (sharing.current) return;
    sharing.current = true;
    try {
      const link = `${location.origin}${location.pathname}${sharedHref(await encodeShare({ chart, bpm: settings.bpm, loop: settings.loop ?? undefined }))}`;
      const nav = navigator as Navigator & { share?: (d: { title?: string; url?: string }) => Promise<void> };
      if (typeof nav.share === "function") {
        try {
          await nav.share({ title: chart.title, url: link });
          if (mine) markSent(storage, chart.id);
          return;
        } catch (e) {
          // The sheet was closed without picking anything: nothing left the phone, so nothing happens, no fallback
          // and no date. The owner closed the sheet and found the whole link printed and "Sent today" under it.
          // Checked by name, never by instanceof: a DOMException is not an Error everywhere.
          if ((e as { name?: unknown } | null)?.name === "AbortError") return;
          /* the phone refused the sheet: fall through to the clipboard */
        }
      }
      try {
        await navigator.clipboard.writeText(link);
        setSent("Link copied. Paste it to your student.");
        // Copied is a real result, so the moment is kept for a chart of your own (M3-128).
        if (mine) markSent(storage, chart.id);
      } catch {
        // No sheet and no clipboard: the link on the screen is the last way to hand it over, and it is not a send.
        setSent(link);
      }
    } finally {
      sharing.current = false;
    }
  };
  // When this chart was last sent from this device, for the line under the row.
  const sentAtMs = useSent(storage)[chart.id];
  const frameSink: FrameSink = useRef(null);
  // The count readout is written straight into the DOM on every beat, like the playhead, to keep React out of the hot path.
  const countEl = useRef<HTMLSpanElement>(null);

  useEffect(() => { document.title = `${chart.title} · Bar Line`; }, [chart.title]);
  useEffect(() => { saveSettings(storage, chart.id, settings); }, [storage, chart.id, settings]);
  useEffect(() => { saveGlobalSettings(storage, prefs); }, [storage, prefs]);
  // Remember this chart so the library can offer to continue it.
  useEffect(() => { setPrefs((q) => (q.lastChartId === chart.id ? q : { ...q, lastChartId: chart.id })); }, [chart.id]);
  // Opening a chart in a list is where you are in it (M3-135): the list page marks this chart "here" until the next one opens.
  useEffect(() => { if (list) noteListOpened(storage, list.id, chart.id); }, [storage, chart.id, list]);

  const update = useCallback((patch: Partial<ChartSettings>) => setSettings((s) => ({ ...s, ...patch })), []);
  // The drums this chart strikes, low to high as the key lists them, the hi-hat foot folded into the hi-hat (M3-119).
  const drums = useMemo(() => {
    const ids = [...new Set(usedDrums(chart).map(drumLevelKey))];
    return ids.map((id) => ({ id, def: drumDef(chart, id) })).sort((p, q) => q.def.staffPosition - p.def.staffPosition).map((d) => ({ id: d.id, label: d.def.label }));
  }, [chart]);
  const setDrumLevel = useCallback((id: string, level: number) => setSettings((s) => {
    const next = { ...s.drumLevels };
    const v = clampDrumLevel(level);
    if (v === 100) delete next[id]; else next[id] = v;
    return { ...s, drumLevels: next };
  }), []);
  // The kit takes 0..1; the same object while nothing changed, so the hook applies it only on a change.
  const drumLevels = useMemo(() => Object.fromEntries(Object.entries(settings.drumLevels).map(([d, v]) => [d, v / 100])), [settings.drumLevels]);
  // Every loop is stored in normal form, so whole-bar and beat loops compare and persist consistently.
  const setLoop = useCallback((next: LoopRange | null) => {
    const loop = next ? normalizeLoop(next, ctx) : null;
    if (loop) lastLoop.current = loop;
    update({ loop });
  }, [update, ctx]);
  const setBpm = useCallback((bpm: number) => update({ bpm: clampBpm(bpm) }), [update]);
  // A step from the current value, read inside the state update, so five quick steps from a held button are five.
  const nudgeBpm = useCallback((by: number) => setSettings((s) => ({ ...s, bpm: clampBpm(s.bpm + by) })), []);

  // Tap tempo: the series lives in a ref, the settled bpm in state for the button; both clear after two seconds of silence.
  const taps = useRef<number[]>([]);
  const [tapBpm, setTapBpm] = useState<number | null>(null);
  const tapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (tapTimer.current) clearTimeout(tapTimer.current); }, []);
  const tap = useCallback(() => {
    const r = tapTempo(taps.current, nowSeconds());
    taps.current = r.taps;
    if (r.bpm !== null) setBpm(r.bpm);
    setTapBpm(r.bpm);
    if (tapTimer.current) clearTimeout(tapTimer.current);
    tapTimer.current = setTimeout(() => { taps.current = []; setTapBpm(null); }, TAP_MAX_GAP * 1000);
  }, [setBpm]);

  const transport = useTransport(chart, {
    bpm: settings.bpm,
    loop: settings.loop,
    countMode: settings.countMode,
    countIn: settings.countIn,
    guideLevel: prefs.guideLevel / 100,
    drumLevel: prefs.drumLevel / 100,
    drumLevels,
    voiceNudge: prefs.voiceNudgeMs / 1000,
    screenNudge: prefs.screenNudgeMs / 1000,
    onFrame: (f) => frameSink.current?.(f),
    onCount: (label) => { if (countEl.current) countEl.current.textContent = label ?? ""; },
  });
  // The chart is the music stand: the screen stays on while it is open, playing or not, since a drummer often plays from it to their own metronome.
  useWakeLock(prefs.keepAwake);
  // Every pass the chart or the loop plays through to the end goes into this device's practice row for the chart and day.
  // The practice timer (M3-49): while it runs for this chart it owns the minutes, so a pass adds its tempo and no seconds.
  const timer = useTimer(storage);
  const timerHere = timer.state.running?.chartId === chart.id;
  // A target in passes (M3-111): the transport counts the passes, this says when they reach the target. The sound plays
  // once per run, the first time the count gets there, and a run is one Play; a tempo nudge mid-run carries the count.
  const passTarget = timer.state.unit === "passes" ? timer.state.passTarget : null;
  const prevPass = useRef(0);
  useEffect(() => {
    const pass = transport.state.playing ? transport.state.pass : 0;
    const prev = prevPass.current;
    prevPass.current = pass;
    if (passTarget !== null && chimeDue(prev, pass, passTarget)) playChime();
  }, [transport.state.playing, transport.state.pass, passTarget]);
  // Play is a tap, and a phone only lets a tap open the audio: under passes the sound at the target is made ready here.
  const togglePlay = useCallback(() => { if (passTarget !== null) primeChime(); transport.toggle(); }, [passTarget, transport.toggle]);
  const passLost = usePracticeRecorder(chart.id, transport.state, settings.bpm, storage, timerHere);
  const timerHead = timerHeadLine(chart.id, timer.state, timer.now);
  // I practiced this today (M3-19), for the landscape icon row; the sheet carries the words.
  const todayLog = useTodayLog(chart.id, storage);

  // Settings that arrive from the account never touch a running loop: a remote change to this chart waits
  // until playback stops. Global preferences (guide level, last chart) apply at once, as a local change would.
  const rereadChart = useCallback(() => setSettings(loadSettings(storage, chart.id, chartDefaults(chart, isWide()), ctx)), [storage, chart, ctx]);
  const rereadGlobal = useCallback(() => setPrefs(loadGlobalSettings(storage)), [storage]);
  useRemoteSettings(chart.id, transport.state.playing, rereadChart, rereadGlobal);
  // The favourite flag is not a playback setting: a change from any source shows at once, playing or not.
  const [favourite, setFavouriteState] = useState(() => isFavourite(storage, chart.id));
  useEffect(() => {
    setFavouriteState(isFavourite(storage, chart.id));
    return subscribeSettings((change) => {
      if (change.kind === "favourite" && change.chartId === chart.id) setFavouriteState(isFavourite(storage, chart.id));
    });
  }, [storage, chart.id]);

  const onTapBar = (bar: number) => {
    const next = loopFromTap({ loop: settings.loop, selected }, bar);
    setSelected(next.selected);
    if (next.loop !== settings.loop) setLoop(next.loop);
  };
  const toggleLoop = () => {
    if (settings.loop) setLoop(null);
    else setLoop(lastLoop.current ?? { a: 0, b: barCount - 1 });
  };
  const loopWhole = () => setLoop({ a: 0, b: barCount - 1 });
  const loopClear = () => { lastLoop.current = null; setSelected(null); update({ loop: null }); };
  const jumpToStart = () => {
    const wasPlaying = transport.state.playing;
    transport.stop();
    const reduce = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
    if (wasPlaying) transport.play();
  };

  // Keyboard: Space plays, arrows nudge tempo, T taps the tempo, [ ] set loop ends at the selected (or sounding) bar, C cycles the count mode, Escape closes sheets.
  const live = useRef({ settings, selected, transport, togglePlay, setLoop, setBpm, update, tap });
  live.current = { settings, selected, transport, togglePlay, setLoop, setBpm, update, tap };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      const tag = t?.tagName;
      if (e.key === "Escape") { setSheet("none"); return; }
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t?.isContentEditable) return;
      const { settings: s, selected: sel, transport: tr } = live.current;
      if (e.key === " " || e.code === "Space") {
        if (tag === "BUTTON") return; // the focused button handles its own activation
        e.preventDefault();
        live.current.togglePlay(); // the same as a tap on Play, so under passes the sound is made ready here too
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        live.current.setBpm(s.bpm + (e.key === "ArrowUp" ? 1 : -1) * (e.shiftKey ? 5 : 1));
      } else if (e.key === "c" || e.key === "C") {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        live.current.update({ countMode: nextCountMode(s.countMode) });
      } else if (e.key === "t" || e.key === "T") {
        if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
        e.preventDefault();
        live.current.tap();
      } else if (e.key === "[" || e.key === "]") {
        const bar = sel ?? (tr.state.bar >= 0 ? tr.state.bar : null);
        if (bar === null) return;
        e.preventDefault();
        live.current.setLoop(setLoopEnd(s.loop, e.key === "[" ? "a" : "b", bar));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const status = settings.loop
    ? `Looping ${loopLabel(settings.loop)}. Drag a handle to trim the loop to beats.`
    : selected !== null
      ? `Bar ${selected + 1} selected. Tap another bar to end the loop, or the same bar to loop it alone.`
      : "";
  // The one line on the dock's handle (the coach's ruling, 9 September: nothing above the notation but the
  // chart's own head). A lost pass first, then the bar waiting for its loop partner, then the timer. The loop
  // at rest is not repeated here: the Loop button's second line already says it.
  const statusLine = passLost ? PASS_LOST_LINE : selected !== null ? `Bar ${selected + 1} selected. Tap another bar, or the same one, to set the loop.` : timerHead;

  return (
    <div className="screen chart-screen">
      {/* The bar scrolls away with the title block, so the notation keeps the height; the pill carries Back from there on. */}
      <AppBar back={{ href: LIBRARY_HREF, label: "Library" }} sticky={false} />
      <header className="chart-head">
        <div className="title-block">
          {/* The line is the door to the list page (M3-135), so a drummer on chart 8 wanting chart 7 is one tap from it. */}
          {monthLine && list && <a className="title-block__month" href={listHref(list.id)}>{monthLine}</a>}
          <h1 className="title-block__title">{chart.title}</h1>
          {/* One line saying what the chart is, under the title where a subtitle belongs. Measured at 390
              wide it moves the first system down 23 to 61px, usually 42: 36 of the 39 library charts still
              show the same systems at rest, and the three that do not are four-system charts that already
              needed a scroll. The paragraph in `notes` is far too long for that spot and goes under the
              chart instead. */}
          {subtitle && <p className="title-block__subtitle">{subtitle}</p>}
          <p className="title-block__meta">
            <span>{mine ? CHART_HOME_LINE[chartHome(storage, account, chart.id)] : meta.author}</span>
            <span className="title-block__sep" aria-hidden="true">·</span>
            <span>{meta.bars} {meta.bars === 1 ? "bar" : "bars"}</span>
            <span className="title-block__sep" aria-hidden="true">·</span>
            <span>{meta.ts}</span>
            <span className="title-block__sep" aria-hidden="true">·</span>
            <span>{meta.tempoGlyph} {meta.bpm}</span>
          </p>
          {/* Landscape only (styles.css): the timer's line ends the one-row head, where there is no handle to carry it. */}
          {timerHead && <p className="title-block__timer" aria-hidden="true">{timerHead}</p>}
          {/* Screen readers hear the loop and a lost pass from here; the words show on the dock's handle. */}
          <p className="title-block__hint visually-hidden" aria-live="polite">{status}</p>
          {passLost && <p className="visually-hidden" role="alert">{PASS_LOST_LINE}</p>}
        </div>
      </header>

      <section className="chart-surface" aria-label="Chart">
        <ChartView
          chart={chart}
          counts={settings.counts}
          labels={settings.labels}
          barNumbers={settings.barNumbers}
          loop={settings.loop}
          selected={selected}
          currentBar={transport.state.bar}
          playing={transport.state.playing}
          turnEarly={prefs.turnEarlyMs / 1000}
          onTapBar={onTapBar}
          onLoopChange={setLoop}
          frameSink={frameSink}
        />
      </section>

      {/* The chart's own teaching, under the notation. Every catalogue chart carries a paragraph of practice
          advice and none of it was ever shown. It sits after the chart because it is a paragraph: above the
          staff it would push the first system down the phone, and it is read once before playing, not while
          playing. A chart with no notes, which is every chart written in the editor, gets no card at all. */}
      {/* The teacher's controls, under the notation rather than above it: Edit a copy was the first control
          a student saw on a catalogue chart, above the staff, and it is a teacher's control. Here it sits
          beside the paragraph the teacher reads anyway, and the first system comes up the phone by the
          height of a button row. A chart the editor cannot hold says so in the button's place. */}
      {(mine || editable) && (
        <section className="chart-actions" aria-label="Chart actions">
          {mine && !confirming && (
            <span className="title-block__own title-block__own--mine">
              {/* Edit on its own row, the most used, and the three others under it, three across at any phone width.
                  Four in one wrapping row put Delete alone on a second line stretched across the page on the owner's
                  phone, the most dangerous button as the biggest thing on the screen. Duplicate sits first of the three
                  on the coach's ruling: it is the teacher's move, made right after looking at the chart, and nearly
                  every sheet a teacher writes is last week's with one note moved. Delete keeps its red at the row's
                  size, on the owner's call: red text alone was too quiet. */}
              <a className="btn title-block__edit" href={editHref(chart.id)}>Edit</a>
              <button type="button" className="btn title-block__duplicate" onClick={duplicate}>Duplicate</button>
              <button type="button" className="btn title-block__share" onClick={() => void share()}>Send</button>
              <button type="button" className="btn btn--danger title-block__delete" onClick={() => setConfirming(true)}>Delete</button>
            </span>
          )}
          {mine && confirming && (
            <div className="chart-actions__confirm" role="group" aria-label="Delete this chart">
              {/* The same question the editor asked, in the row's own place: nothing covers the screen and a mis-tap costs one tap. */}
              <p className="chart-actions__ask">Delete {chart.title}? It goes from this device and from every device you are signed in on.</p>
              <span className="title-block__own">
                <button type="button" className="btn btn--danger" onClick={remove}>Delete</button>
                <button type="button" className="btn" onClick={() => setConfirming(false)}>Keep</button>
              </span>
            </div>
          )}
          {editable?.ok && (
            <span className="title-block__own">
              <button type="button" className="btn title-block__edit" onClick={editCopy}>Edit a copy</button>
            </span>
          )}
          {editable && !editable.ok && <p className="title-block__refusal">Edit a copy is not available: {editable.why}.</p>}
          {/* What it is and what music, under the row and above the Sent line, which is a receipt about the past and reads last (M3-9.3). */}
          {mine && !confirming && <OwnTags key={chart.id} chart={chart} storage={storage} />}
          {sent && <p className="title-block__sent" role="status">{sent}</p>}
          {/* "Sent 12 September": you sent it, not that it arrived. Nothing at all when it never was. */}
          {mine && sentAtMs !== undefined && <p className="title-block__sent-at">{sentLine(sentAtMs, Date.now())}</p>}
        </section>
      )}

      {notes && (
        <section className={"chart-notes" + (notesOpen ? " is-open" : "")} aria-labelledby="chart-notes-title">
          <h2 id="chart-notes-title" className="chart-notes__title">
            <button type="button" className="chart-notes__toggle" aria-expanded={notesOpen} aria-controls="chart-notes-body" onClick={() => setNotesOpen((o) => !o)}>
              <span>How to practice this</span>
              <span className="chart-notes__chevron" aria-hidden="true"><ChevronRightIcon /></span>
            </button>
          </h2>
          <p id="chart-notes-body" className="chart-notes__body" hidden={!notesOpen}>{notes}</p>
          {nextCard && <NextInMonth card={nextCard} />}
        </section>
      )}
      {/* A chart in the month with no teacher's paragraph (none today) still gets its next step, in a card of its own. */}
      {!notes && nextCard && <section className="chart-notes" aria-label="Your first month"><NextInMonth card={nextCard} /></section>}

      {/* One dock in portrait (M3-73): the tools that were a floating pill above the transport, costing forty percent
          of a phone with the dock, sit behind the handle at the top of the sheet, with their words. Settings is
          not among them because the sheet is the settings. Landscape keeps its own row of icons. */}
      <PracticeDock
        statusLine={statusLine}
        practice={<PracticeControls chart={chart} storage={storage} timer={timer.state} now={timer.now} focusable={sheet === "settings"} />}
        sheetTools={
          <>
            <a className="sheet-tool" href={LIBRARY_HREF} aria-label="Back to library" tabIndex={sheet === "settings" ? 0 : -1}><ChevronLeftIcon /><span>Back</span></a>
            <FavouriteButton chartId={chart.id} favourite={favourite} className="sheet-tool" label tabIndex={sheet === "settings" ? 0 : -1} />
            <a className="sheet-tool" href={practiceHref(chart.id)} aria-label="Practice history" tabIndex={sheet === "settings" ? 0 : -1}><CalendarIcon /><span>History</span></a>
            <button type="button" className="sheet-tool" aria-label="Notation help" aria-haspopup="dialog" aria-pressed={false} tabIndex={sheet === "settings" ? 0 : -1}
              onClick={() => setSheet("help")}><HelpIcon /><span>Key</span></button>
            <button type="button" className="sheet-tool" aria-label="Jump to start" tabIndex={sheet === "settings" ? 0 : -1} onClick={jumpToStart}><SkipStartIcon /><span>Rewind</span></button>
            {/* Print (M3-125) lives here and only here, on the coach's ruling: a teacher prints catalogue charts as often as their own, and the Edit, Send, Delete row is only on a chart they own. */}
            <a className="sheet-tool" href={printHref(chart.id)} aria-label="Print this chart" tabIndex={sheet === "settings" ? 0 : -1}><PrinterIcon /><span>Print</span></a>
          </>
        }
        playing={transport.state.playing}
        countIn={transport.state.countIn}
        pass={transport.state.pass}
        passTarget={passTarget}
        onTogglePlay={togglePlay}
        bpm={settings.bpm}
        chartBpm={meta.bpm}
        tempoGlyph={meta.tempoGlyph}
        tempoUnit={meta.tempoUnit}
        onBpm={setBpm}
        onNudge={nudgeBpm}
        tapBpm={tapBpm}
        onTap={tap}
        loop={settings.loop}
        onToggleLoop={toggleLoop}
        onLoopWhole={loopWhole}
        onLoopClear={loopClear}
        countMode={settings.countMode}
        onCountMode={(m) => update({ countMode: m })}
        countRef={countEl}
        keepAwake={prefs.keepAwake}
        onKeepAwake={(v) => setPrefs((q) => ({ ...q, keepAwake: v }))}
        playSide={prefs.playSide}
        onPlaySide={(side) => setPrefs((q) => ({ ...q, playSide: side }))}
        guideLevel={prefs.guideLevel}
        onGuideLevel={(level) => setPrefs((q) => ({ ...q, guideLevel: clampLevel(level) }))}
        drumLevel={prefs.drumLevel}
        onDrumLevel={(level) => setPrefs((q) => ({ ...q, drumLevel: clampLevel(level) }))}
        voiceNudgeMs={prefs.voiceNudgeMs}
        onVoiceNudge={(ms) => setPrefs((q) => ({ ...q, voiceNudgeMs: clampNudge(ms) }))}
        screenNudgeMs={prefs.screenNudgeMs}
        onScreenNudge={(ms) => setPrefs((q) => ({ ...q, screenNudgeMs: clampNudge(ms) }))}
        turnEarlyMs={prefs.turnEarlyMs}
        onTurnEarly={(ms) => setPrefs((q) => ({ ...q, turnEarlyMs: clampTurnEarly(ms) }))}
        drums={drums}
        drumLevels={settings.drumLevels}
        onDrumLevelFor={setDrumLevel}
        countInOn={settings.countIn}
        onCountIn={(v) => update({ countIn: v })}
        counts={settings.counts}
        onCounts={(v) => update({ counts: v })}
        labels={settings.labels}
        onLabels={(v) => update({ labels: v })}
        barNumbers={settings.barNumbers}
        onBarNumbers={(v) => update({ barNumbers: v })}
        expanded={sheet === "settings"}
        onExpanded={(open) => setSheet(open ? "settings" : "none")}
        tools={
          <nav className="dock__tools" aria-label="Chart tools">
            <a className="dock__tool" href={LIBRARY_HREF} aria-label="Back to library" title="Back to library"><ChevronLeftIcon /></a>
            <FavouriteButton chartId={chart.id} favourite={favourite} className="dock__tool" />
            <a className="dock__tool" href={practiceHref(chart.id)} aria-label="Practice history" title="Practice history"><CalendarIcon /></a>
            {/* One tap logs the day; once logged, a tap opens the sheet, where the mark and its Undo are. The tap itself never un-logs. */}
            <button type="button" className="dock__tool" aria-label={todayLog.logged ? LOGGED_LABEL : LOG_LABEL} title={todayLog.logged ? LOGGED_LABEL : LOG_LABEL} aria-pressed={todayLog.logged}
              onClick={() => { if (todayLog.logged) setSheet("settings"); else logPracticeDay(storage, chart.id, Date.now()); }}><CalendarCheckIcon /></button>
            <button type="button" className="dock__tool" aria-label="Notation help" title="Notation help" aria-haspopup="dialog" aria-pressed={sheet === "help"}
              onClick={() => setSheet(sheet === "help" ? "none" : "help")}><span className="dock__tool-word">Key</span></button>
            <button type="button" className="dock__tool" aria-label="Practice settings" title="Practice settings" aria-expanded={sheet === "settings"} aria-controls="dock-sheet" aria-pressed={sheet === "settings"}
              onClick={() => setSheet(sheet === "settings" ? "none" : "settings")}><SlidersIcon /></button>
            <button type="button" className="dock__tool" aria-label="Jump to start" title="Jump to start" onClick={jumpToStart}><SkipStartIcon /></button>
          </nav>
        }
      />

      {sheet === "help" && <NotationHelp chart={chart} onClose={() => setSheet("none")} />}
    </div>
  );
}

/**
 * What comes next in Your first month, as the last part of the teacher's card:
 * a small label, the coach's one sentence saying when to move on and to what,
 * and a plain button. It stays visible when the paragraph above is folded,
 * and it is never amber: the card states the condition and does not check it,
 * and a filled button under Play would say go now.
 */
function NextInMonth({ card }: { card: NextCard }) {
  return (
    <div className="chart-notes__next">
      <p className="chart-notes__next-label">{card.heading}</p>
      <p className="chart-notes__next-body">{card.body}</p>
      <a className="btn" href={card.button.href}>{card.button.label}</a>
    </div>
  );
}
