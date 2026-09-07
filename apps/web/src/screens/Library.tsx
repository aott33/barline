import { useEffect, useMemo, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { barContexts } from "barline-engrave";
import { FAVOURITES_FILTER, chartMeta, filterCharts, findChart, kindLabel, kindsOf, sortByRecentPractice, type LastPractice } from "../charts";
import { FINDER_HREF, chartHref } from "../route";
import { loopLabel } from "../chart/loop";
import { defaultSettings, latestPracticeByChart, loadGlobalSettings, loadSettings, safeStorage, subscribeSettings } from "../settings";
import { ChevronRightIcon } from "../icons";
import { ChartMetaLine, ChartRow, useFavourites } from "./ChartRow";
import { MyCharts, useMyCharts } from "./MyCharts";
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
 * The library: the drummer's own charts first, then the catalogue with its
 * filters. `focus` is set by `#/my-charts` from the menu, which is the same
 * screen opened on My charts.
 */
export function Library({ charts, focus }: { charts: Chart[]; focus?: "mine" }) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [sort, setSort] = useState<LibrarySort>("level");
  useEffect(() => { document.title = "Library · Barline"; }, []);
  const kinds = useMemo(() => kindsOf(charts), [charts]);
  const favourites = useFavourites();
  const latest = useLatestPractice();
  const mine = useMyCharts();
  const shown = useMemo(() => {
    const filtered = filterCharts(charts, query, kind, favourites);
    return sort === "recent" ? sortByRecentPractice(filtered, latest) : filtered;
  }, [charts, query, kind, favourites, sort, latest]);
  // The Continue card follows the last chart opened, whether it came from the catalogue or from My charts.
  const openable = useMemo(() => [...mine.map((r) => r.chart), ...charts], [mine, charts]);
  const resume = useContinueFrom(openable);
  const noFavourites = kind === FAVOURITES_FILTER && favourites.size === 0;
  // First run: nothing opened and nothing practised on this device yet, so the finder is offered before the filters.
  const firstRun = !resume && latest.size === 0;

  return (
    <main className="screen library">
      <AppBar here={focus === "mine" ? "myCharts" : "library"} />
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
      <MyCharts charts={mine} focus={focus === "mine"} />
      {firstRun && (
        <div className="library__first-run">
          <p>New here? Answer three questions and get a short list to practise.</p>
          <FindLink />
        </div>
      )}
      <div className="library__filters">
        <FindLink className="library__find" />
        <input className="field" type="search" placeholder="Filter charts" aria-label="Filter charts"
          value={query} onChange={(e) => setQuery(e.currentTarget.value)} autoComplete="off" />
        <div className="segmented" role="group" aria-label="Kind of chart">
          <button type="button" className="segmented__item" aria-pressed={kind === "all"} onClick={() => setKind("all")}>All</button>
          <button type="button" className="segmented__item" aria-pressed={kind === FAVOURITES_FILTER} onClick={() => setKind(FAVOURITES_FILTER)}>Favourites</button>
          {kinds.map((k) => (
            <button key={k} type="button" className="segmented__item" aria-pressed={kind === k} onClick={() => setKind(k)}>{kindLabel(k)}</button>
          ))}
        </div>
        <div className="library__sort">
          <span className="library__sort-label" id="library-sort-label">Sort</span>
          <div className="segmented" role="group" aria-labelledby="library-sort-label">
            <button type="button" className="segmented__item" aria-pressed={sort === "level"} onClick={() => setSort("level")}>By level</button>
            <button type="button" className="segmented__item" aria-pressed={sort === "recent"} onClick={() => setSort("recent")}>Recently practised</button>
          </div>
        </div>
      </div>
      {shown.length ? (
        <ul className="list" aria-label="Charts">
          {shown.map((c) => <ChartRow key={c.id} chart={c} favourite={favourites.has(c.id)} />)}
        </ul>
      ) : noFavourites ? (
        <div className="empty">
          <p>No favourites yet. Tap the heart on a chart to keep it here.</p>
          <div className="empty__actions">
            <button type="button" className="btn" onClick={() => { setQuery(""); setKind("all"); }}>Show all charts</button>
            <FindLink />
          </div>
        </div>
      ) : (
        <div className="empty">
          <p>No charts match{query.trim() ? ` "${query.trim()}"` : ""}.</p>
          <div className="empty__actions">
            <button type="button" className="btn" onClick={() => { setQuery(""); setKind("all"); }}>Show all charts</button>
            <FindLink />
          </div>
        </div>
      )}
    </main>
  );
}

/** The way into the practice finder: the filter block, the first run card and both empty states. */
function FindLink({ className }: { className?: string }) {
  return <a className={className ? `btn ${className}` : "btn"} href={FINDER_HREF}>Help me choose</a>;
}
