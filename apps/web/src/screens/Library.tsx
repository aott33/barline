import { useEffect, useMemo, useRef, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { barContexts } from "barline-engrave";
import { FAVOURITES_FILTER, MINE_FILTER, chartMeta, filterCharts, findChart, kindLabel, kindsOf, sortByRecentPractice, type LastPractice } from "../charts";
import { FINDER_HREF, chartHref, editHref } from "../route";
import { loopLabel } from "../chart/loop";
import { MY_CHARTS_CAP, countMyCharts, createMyChart } from "../myCharts";
import { defaultSettings, latestPracticeByChart, loadGlobalSettings, loadSettings, safeStorage, subscribeSettings } from "../settings";
import { ChevronRightIcon, PlusIcon } from "../icons";
import { ChartMetaLine, ChartRow, useFavourites } from "./ChartRow";
import { MY_CHARTS_FULL, MY_CHARTS_NO_STORAGE, useMyCharts } from "./MyCharts";
import { AppBar } from "../nav/AppBar";

/** The chart opened last, with its saved loop and tempo, or null when there is none or it has left the library. */
export function continueFrom(charts: Chart[], storage = safeStorage()): { chart: Chart; summary: string } | null {
  const id = loadGlobalSettings(storage).lastChartId;
  const chart = id ? findChart(charts, id) : undefined;
  if (!chart) return null;
  const meta = chartMeta(chart);
  const s = loadSettings(storage, chart.id, defaultSettings(meta.bpm, false), barContexts(chart));
  return { chart, summary: `${s.loop ? loopLabel(s.loop) : "whole chart"} · ${meta.tempoGlyph} ${s.bpm}` };
}

/** The Continue card's chart, kept up to date: the account may change the last chart or its settings while this screen is open. */
function useContinueFrom(charts: Chart[]) {
  const [resume, setResume] = useState(() => continueFrom(charts));
  useEffect(() => {
    setResume(continueFrom(charts));
    return subscribeSettings((change) => {
      if (change.kind === "lastChart" || (change.kind === "chart" && change.chartId === loadGlobalSettings(safeStorage()).lastChartId)) setResume(continueFrom(charts));
    });
  }, [charts]);
  return resume;
}

/** When each chart was last practised, re-read on every practice change from this device or the account. */
function useLatestPractice(): Map<string, LastPractice> {
  const [latest, setLatest] = useState(() => latestPracticeByChart(safeStorage()));
  useEffect(() => {
    setLatest(latestPracticeByChart(safeStorage()));
    return subscribeSettings((change) => {
      if (change.kind === "practice") setLatest(latestPracticeByChart(safeStorage()));
    });
  }, []);
  return latest;
}

/** The library order: by level (the default) or by the latest practice day. */
export type LibrarySort = "level" | "recent";

/**
 * The library: the Continue card, the filter block, and one list.
 *
 * A drummer's own charts are a chip in that filter row rather than a second
 * list above it. Mine swaps the source of the list, as Favourites swaps it for
 * a set of ids; the kinds narrow whatever the source is. All three are the same
 * single-select row, which is what Mine needs: a chart the drummer wrote
 * carries no tags, so Mine with any kind would be empty by construction.
 *
 * `focus` is set by `#/my-charts` from the menu, which is this screen opened on
 * Mine. It only says where to look first, so the chip is what the drummer sees
 * and the hash is left alone when they tap another one.
 */
export function Library({ charts, focus }: { charts: Chart[]; focus?: "mine" }) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState(() => (focus === "mine" ? MINE_FILTER : "all"));
  const [sort, setSort] = useState<LibrarySort>("level");
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => { document.title = "Library · Barline"; }, []);
  // The library stays mounted across a hash change, so arriving on #/my-charts from the library
  // itself never re-runs the initial state above. Without this, that menu row does nothing at all.
  useEffect(() => { if (focus === "mine") setKind(MINE_FILTER); }, [focus]);
  const kinds = useMemo(() => kindsOf(charts), [charts]);
  const favourites = useFavourites();
  const latest = useLatestPractice();
  const mine = useMyCharts();
  const mineCharts = useMemo(() => mine.map((r) => r.chart), [mine]);
  const showingMine = kind === MINE_FILTER;
  // Everything that can be opened from here, in the order Mine then the catalogue.
  const openable = useMemo(() => [...mineCharts, ...charts], [mineCharts, charts]);
  const shown = useMemo(() => {
    // All and Mine are the two sources and Favourites is a cut across both of them. Mine swaps the
    // array rather than narrowing it, so the kind it passes on is "all"; the search field still works
    // over it, on the title, which is all an untagged chart carries.
    const source = showingMine ? mineCharts : kind === FAVOURITES_FILTER ? openable : charts;
    const filtered = filterCharts(source, query, showingMine ? "all" : kind, favourites);
    return sort === "recent" ? sortByRecentPractice(filtered, latest) : filtered;
  }, [charts, mineCharts, openable, showingMine, query, kind, favourites, sort, latest]);
  // The Continue card follows the last chart opened, whether it came from the catalogue or from Mine.
  const resume = useContinueFrom(openable);
  const noFavourites = kind === FAVOURITES_FILTER && favourites.size === 0;
  const noMine = showingMine && mineCharts.length === 0;
  // First run: nothing opened and nothing practised on this device yet, so the finder is offered before the filters.
  const firstRun = !resume && latest.size === 0;
  const showAll = () => { setQuery(""); setKind("all"); };

  /** New chart: a starting point saved and opened in the editor, or the line saying why it could not be. */
  const newChart = () => {
    const record = createMyChart(safeStorage());
    if (!record) {
      setNote(countMyCharts(safeStorage()) >= MY_CHARTS_CAP ? MY_CHARTS_FULL : MY_CHARTS_NO_STORAGE);
      return;
    }
    setNote(null);
    location.hash = editHref(record.id).slice(1);
  };

  return (
    <main className="screen library">
      <AppBar here={showingMine ? "myCharts" : "library"} />
      {resume && (
        <a className="continue" href={chartHref(resume.chart.id)} aria-label={`Continue ${resume.chart.title}, ${resume.summary}`}>
          <span className="continue__body">
            <span className="continue__kicker">Continue</span>
            <span className="continue__title">{resume.chart.title}</span>
            <ChartMetaLine chart={resume.chart} />
            <span className="continue__summary">{resume.summary}</span>
          </span>
          <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
        </a>
      )}
      {firstRun && (
        <div className="library__first-run">
          <p>New here? Answer three questions and get a short list to practise.</p>
          <FindLink />
        </div>
      )}
      <div className="library__filters">
        <div className="library__actions">
          {/* The first run card is offering the same button 60px up, so this row keeps New chart alone under it. */}
          {!firstRun && <FindLink />}
          <button type="button" className="btn library__new" onClick={newChart}>
            <PlusIcon />
            <span>New chart</span>
          </button>
        </div>
        {note && <p className="library__note" role="alert">{note}</p>}
        <input className="field" type="search" placeholder="Search by name or feel" aria-label="Search charts"
          value={query} onChange={(e) => setQuery(e.currentTarget.value)} autoComplete="off" />
        <KindChips kind={kind} kinds={kinds} onPick={setKind} />
        <div className="segmented library__sort" role="group" aria-label="Sort">
          {/* Nothing the drummer wrote carries a difficulty, so under Mine the default order is the store's own: newest first. */}
          <button type="button" className="segmented__item" aria-pressed={sort === "level"} onClick={() => setSort("level")}>{showingMine ? "Recently changed" : "By level"}</button>
          <button type="button" className="segmented__item" aria-pressed={sort === "recent"} onClick={() => setSort("recent")}>Recently practised</button>
        </div>
      </div>
      {shown.length ? (
        <ul className="list" aria-label="Charts">
          {shown.map((c) => <ChartRow key={c.id} chart={c} favourite={favourites.has(c.id)} />)}
        </ul>
      ) : noMine ? (
        <div className="empty">
          <p>Nothing here yet. Write your own beat and it lives in the library with the rest.</p>
          <div className="empty__actions">
            <button type="button" className="btn btn--primary" onClick={newChart}>New chart</button>
            <button type="button" className="btn" onClick={showAll}>Show all charts</button>
          </div>
        </div>
      ) : noFavourites ? (
        <div className="empty">
          <p>No favourites yet. Tap the heart on a chart to keep it here.</p>
          <div className="empty__actions">
            <button type="button" className="btn" onClick={showAll}>Show all charts</button>
            <FindLink />
          </div>
        </div>
      ) : (
        <div className="empty">
          <p>No charts match{query.trim() ? ` "${query.trim()}"` : ""}.</p>
          <div className="empty__actions">
            <button type="button" className="btn" onClick={showAll}>Show all charts</button>
            <FindLink />
          </div>
        </div>
      )}
    </main>
  );
}

/**
 * The filter row: All and Mine are the two sources, Favourites is a cut across
 * both, and the kinds are the catalogue's own words. It is wider than a phone
 * and scrolls sideways, so the pressed chip is brought into view whenever it
 * changes. Arriving at `#/my-charts` otherwise shows a row reading All beside
 * a list of the drummer's own charts, which is the state the whole design is
 * meant to make visible.
 */
function KindChips({ kind, kinds, onPick }: { kind: string; kinds: string[]; onPick(next: string): void }) {
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const pressed = strip.current?.querySelector<HTMLElement>('[aria-pressed="true"]');
    // The guard is for jsdom, which has no scrolling of its own.
    if (pressed && typeof pressed.scrollIntoView === "function") pressed.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [kind, kinds]);
  return (
    <div className="segmented" role="group" aria-label="Which charts" ref={strip}>
      <Chip value="all" label="Catalogue" kind={kind} onPick={onPick} />
      <Chip value={MINE_FILTER} label="Mine" kind={kind} onPick={onPick} />
      <Chip value={FAVOURITES_FILTER} label="Favourites" kind={kind} onPick={onPick} />
      {kinds.map((k) => <Chip key={k} value={k} label={kindLabel(k)} kind={kind} onPick={onPick} />)}
    </div>
  );
}

function Chip({ value, label, kind, onPick }: { value: string; label: string; kind: string; onPick(next: string): void }) {
  return <button type="button" className="segmented__item" aria-pressed={kind === value} onClick={() => onPick(value)}>{label}</button>;
}

/** The way into the practice finder: the filter block, the first run card and both empty states. */
function FindLink() {
  return <a className="btn" href={FINDER_HREF}>Help me choose</a>;
}
