import { useEffect, useMemo, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { barContexts } from "barline-engrave";
import { FAVOURITES_FILTER, chartMeta, filterCharts, findChart, kindLabel, kindsOf, libraryLine, sortByRecentPractice, type LastPractice } from "../charts";
import { ABOUT_HREF, ACCOUNT_HREF, chartHref } from "../route";
import { loopLabel } from "../chart/loop";
import { defaultSettings, latestPracticeByChart, loadFavourites, loadGlobalSettings, loadSettings, safeStorage, subscribeSettings } from "../settings";
import { ChevronRightIcon, PersonIcon } from "../icons";
import { FavouriteButton } from "./FavouriteButton";
import { useAccount, type AccountState } from "../sync/useAccount";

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

/** The favourited chart ids, re-read on every favourite change from this screen, another screen or the account. */
function useFavourites(): Set<string> {
  const [favourites, setFavourites] = useState(() => loadFavourites(safeStorage()));
  useEffect(() => {
    setFavourites(loadFavourites(safeStorage()));
    return subscribeSettings((change) => {
      if (change.kind === "favourite") setFavourites(loadFavourites(safeStorage()));
    });
  }, []);
  return favourites;
}

export function Library({ charts }: { charts: Chart[] }) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  const [sort, setSort] = useState<LibrarySort>("level");
  useEffect(() => { document.title = "Library · Barline"; }, []);
  const kinds = useMemo(() => kindsOf(charts), [charts]);
  const favourites = useFavourites();
  const latest = useLatestPractice();
  const shown = useMemo(() => {
    const filtered = filterCharts(charts, query, kind, favourites);
    return sort === "recent" ? sortByRecentPractice(filtered, latest) : filtered;
  }, [charts, query, kind, favourites, sort, latest]);
  const resume = useContinueFrom(charts);
  const [account] = useAccount();
  const noFavourites = kind === FAVOURITES_FILTER && favourites.size === 0;

  return (
    <main className="screen library">
      <header className="library__head">
        <div className="library__head-text">
          <h1 className="library__title">Barline</h1>
          <p className="muted">Drum charts to read, loop and practise.</p>
          <a className="library__about" href={ABOUT_HREF}>About</a>
        </div>
        <AccountLink account={account} />
      </header>
      {resume && (
        <a className="continue" href={chartHref(resume.chart.id)} aria-label={`Continue ${resume.chart.title}, ${resume.summary}`}>
          <span className="continue__body">
            <span className="continue__kicker">Continue</span>
            <span className="continue__title">{resume.chart.title}</span>
            <Meta chart={resume.chart} />
            <span className="continue__summary">{resume.summary}</span>
          </span>
          <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
        </a>
      )}
      <div className="library__filters">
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
          {shown.map((c) => <Row key={c.id} chart={c} favourite={favourites.has(c.id)} />)}
        </ul>
      ) : noFavourites ? (
        <div className="empty">
          <p>No favourites yet. Tap the heart on a chart to keep it here.</p>
          <button type="button" className="btn" onClick={() => { setQuery(""); setKind("all"); }}>Show all charts</button>
        </div>
      ) : (
        <div className="empty">
          <p>No charts match{query.trim() ? ` "${query.trim()}"` : ""}.</p>
          <button type="button" className="btn" onClick={() => { setQuery(""); setKind("all"); }}>Show all charts</button>
        </div>
      )}
    </main>
  );
}

/** The way to the account screen. Absent on a build without sign-in; signed in, it carries a small sync mark. */
function AccountLink({ account }: { account: AccountState }) {
  if (account.status === "unavailable") return null;
  const signedIn = account.status === "signed_in";
  const synced = signedIn && account.sync === "idle";
  const mark = signedIn ? (synced ? "Synced" : "Not synced") : null;
  return (
    <a className="account-link" href={ACCOUNT_HREF} aria-label={mark ? `Account, ${mark.toLowerCase()}` : "Account"}>
      <PersonIcon />
      {mark && <span className={"account-link__mark" + (synced ? " is-synced" : "")} aria-hidden="true">{mark}</span>}
    </a>
  );
}

/**
 * One library card. The link is stretched over the whole row (see .list__link
 * in styles.css), so tapping the title, the meta line or the chevron opens the
 * chart; the heart sits above the stretched link and only toggles the
 * favourite. It is a sibling of the link, never inside it, so a tap on it
 * cannot navigate.
 */
function Row({ chart, favourite }: { chart: Chart; favourite: boolean }) {
  return (
    <li className="list__item">
      <a className="list__link" href={chartHref(chart.id)}>
        <span className="list__body">
          <span className="list__title">{chart.title}</span>
          <Meta chart={chart} />
        </span>
      </a>
      <FavouriteButton chartId={chart.id} favourite={favourite} className="list__fav" />
      <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
    </li>
  );
}

/** The muted line under a title: feel, subdivision, written tempo and difficulty dots. */
function Meta({ chart }: { chart: Chart }) {
  const parts = libraryLine(chart);
  const difficulty = chart.tags?.difficulty;
  return (
    <span className="list__meta">
      {parts.map((p, i) => (
        <span key={i}>{i > 0 && <span className="list__sep" aria-hidden="true">· </span>}{p}</span>
      ))}
      {difficulty && (
        <span><span className="list__sep" aria-hidden="true">· </span><Dots n={difficulty} /></span>
      )}
    </span>
  );
}

function Dots({ n }: { n: number }) {
  return (
    <span className="dots" role="img" aria-label={`Difficulty ${n} of 5`}>
      {[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= n ? "on" : undefined} />)}
    </span>
  );
}
