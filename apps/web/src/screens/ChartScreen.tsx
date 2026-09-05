import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { barContexts } from "barline-engrave";
import { chartMeta } from "../charts";
import { LIBRARY_HREF } from "../route";
import { ChartView, type FrameSink } from "../chart/ChartView";
import { loopFromTap, loopLabel, normalizeLoop, setLoopEnd } from "../chart/loop";
import { PracticeDock, nextCountMode } from "../dock/PracticeDock";
import { NotationHelp } from "../key/NotationHelp";
import { useTransport, useWakeLock, type LoopRange } from "../playback";
import { clampBpm, defaultSettings, loadGlobalSettings, loadSettings, safeStorage, saveGlobalSettings, saveSettings, type ChartSettings, type GlobalSettings } from "../settings";
import { ChevronLeftIcon, HelpIcon, SkipStartIcon, SlidersIcon } from "../icons";

type Sheet = "none" | "settings" | "help";

const isWide = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(min-width: 768px)").matches;

export function ChartScreen({ chart }: { chart: Chart }) {
  const meta = useMemo(() => chartMeta(chart), [chart]);
  const barCount = chart.bars.length;
  const ctx = useMemo(() => barContexts(chart), [chart]);
  const storage = useMemo(() => safeStorage(), []);
  const [settings, setSettings] = useState<ChartSettings>(() => loadSettings(storage, chart.id, defaultSettings(meta.bpm, isWide()), ctx));
  const [prefs, setPrefs] = useState<GlobalSettings>(() => loadGlobalSettings(storage));
  const [selected, setSelected] = useState<number | null>(null);
  const [sheet, setSheet] = useState<Sheet>("none");
  const lastLoop = useRef<LoopRange | null>(settings.loop);
  const frameSink: FrameSink = useRef(null);
  // The count readout is written straight into the DOM on every beat, like the playhead, to keep React out of the hot path.
  const countEl = useRef<HTMLSpanElement>(null);

  useEffect(() => { document.title = `${chart.title} · Barline`; }, [chart.title]);
  useEffect(() => { saveSettings(storage, chart.id, settings); }, [storage, chart.id, settings]);
  useEffect(() => { saveGlobalSettings(storage, prefs); }, [storage, prefs]);

  const update = useCallback((patch: Partial<ChartSettings>) => setSettings((s) => ({ ...s, ...patch })), []);
  // Every loop is stored in normal form, so whole-bar and beat loops compare and persist consistently.
  const setLoop = useCallback((next: LoopRange | null) => {
    const loop = next ? normalizeLoop(next, ctx) : null;
    if (loop) lastLoop.current = loop;
    update({ loop });
  }, [update, ctx]);
  const setBpm = useCallback((bpm: number) => update({ bpm: clampBpm(bpm) }), [update]);

  const transport = useTransport(chart, {
    bpm: settings.bpm,
    loop: settings.loop,
    countMode: settings.countMode,
    countIn: settings.countIn,
    onFrame: (f) => frameSink.current?.(f),
    onCount: (label) => { if (countEl.current) countEl.current.textContent = label ?? ""; },
  });
  useWakeLock(prefs.keepAwake && transport.state.playing);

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

  // Keyboard: Space plays, arrows nudge tempo, [ ] set loop ends at the selected (or sounding) bar, C cycles the count mode, Escape closes sheets.
  const live = useRef({ settings, selected, transport, setLoop, setBpm, update });
  live.current = { settings, selected, transport, setLoop, setBpm, update };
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
        tr.toggle();
      } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
        e.preventDefault();
        live.current.setBpm(s.bpm + (e.key === "ArrowUp" ? 1 : -1));
      } else if (e.key === "c" || e.key === "C") {
        if (e.metaKey || e.ctrlKey || e.altKey) return;
        e.preventDefault();
        live.current.update({ countMode: nextCountMode(s.countMode) });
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
      : "Tap a bar to start a loop.";

  return (
    <div className="screen chart-screen">
      <header className="chart-head">
        <div className="title-block">
          <h1 className="title-block__title">{chart.title}</h1>
          <p className="title-block__meta">
            <span>{meta.author}</span>
            <span className="title-block__sep" aria-hidden="true">·</span>
            <span>{meta.bars} bars</span>
            <span className="title-block__sep" aria-hidden="true">·</span>
            <span>{meta.ts}</span>
            <span className="title-block__sep" aria-hidden="true">·</span>
            <span>♩ {meta.bpm}</span>
          </p>
          <p className="title-block__hint" aria-live="polite">{status}</p>
        </div>
        <nav className="toolbar" data-toolbar aria-label="Chart tools">
          <a className="toolbar__btn" href={LIBRARY_HREF} aria-label="Back to library"><ChevronLeftIcon /><span>Back</span></a>
          <button type="button" className="toolbar__btn" aria-label="Notation help" aria-haspopup="dialog" aria-pressed={sheet === "help"}
            onClick={() => setSheet(sheet === "help" ? "none" : "help")}><HelpIcon /><span>Notation</span></button>
          <button type="button" className="toolbar__btn" aria-label="Practice settings" aria-expanded={sheet === "settings"} aria-controls="dock-sheet" aria-pressed={sheet === "settings"}
            onClick={() => setSheet(sheet === "settings" ? "none" : "settings")}><SlidersIcon /><span>Settings</span></button>
          <button type="button" className="toolbar__btn" aria-label="Jump to start" onClick={jumpToStart}><SkipStartIcon /><span>Start</span></button>
        </nav>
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
          onTapBar={onTapBar}
          onLoopChange={setLoop}
          frameSink={frameSink}
        />
      </section>

      <PracticeDock
        playing={transport.state.playing}
        countIn={transport.state.countIn}
        onTogglePlay={transport.toggle}
        bpm={settings.bpm}
        chartBpm={meta.bpm}
        onBpm={setBpm}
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
            <button type="button" className="dock__tool" aria-label="Notation help" title="Notation help" aria-haspopup="dialog" aria-pressed={sheet === "help"}
              onClick={() => setSheet(sheet === "help" ? "none" : "help")}><HelpIcon /></button>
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
