import { useEffect, useMemo, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { barContexts } from "barline-engrave";
import { chartMeta, filterCharts, findChart, kindLabel, kindsOf, libraryLine } from "../charts";
import { ACCOUNT_HREF, chartHref } from "../route";
import { loopLabel } from "../chart/loop";
import { defaultSettings, loadGlobalSettings, loadSettings, safeStorage, subscribeSettings } from "../settings";
import { ChevronRightIcon, PersonIcon } from "../icons";
import { useAccount, type AccountState } from "../sync/useAccount";

/** The chart opened last, with its saved loop and tempo, or null when there is none or it has left the library. */
export function continueFrom(charts: Chart[], storage = safeStorage()): { chart: Chart; summary: string } | null {
  const id = loadGlobalSettings(storage).lastChartId;
  const chart = id ? findChart(charts, id) : undefined;
  if (!chart) return null;
  const s = loadSettings(storage, chart.id, defaultSettings(chartMeta(chart).bpm, false), barContexts(chart));
  return { chart, summary: `${s.loop ? loopLabel(s.loop) : "whole chart"} · ♩ ${s.bpm}` };
}

/** The Continue card's chart, kept up to date: the account may change the last chart or its settings while this screen is open. */
function useContinueFrom(charts: Chart[]) {
  const [resume, setResume] = useState(() => continueFrom(charts));
  useEffect(() => {
    setResume(continueFrom(charts));
    return subscribeSettings((change) => {
      if (change.kind === "global" || change.chartId === loadGlobalSettings(safeStorage()).lastChartId) setResume(continueFrom(charts));
    });
  }, [charts]);
  return resume;
}

export function Library({ charts }: { charts: Chart[] }) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  useEffect(() => { document.title = "Barline"; }, []);
  const kinds = useMemo(() => kindsOf(charts), [charts]);
  const shown = useMemo(() => filterCharts(charts, query, kind), [charts, query, kind]);
  const resume = useContinueFrom(charts);
  const [account] = useAccount();

  return (
    <main className="screen library">
      <header className="library__head">
        <div className="library__head-text">
          <h1 className="library__title">Barline</h1>
          <p className="muted">Drum charts to read, loop and practise.</p>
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
          {kinds.map((k) => (
            <button key={k} type="button" className="segmented__item" aria-pressed={kind === k} onClick={() => setKind(k)}>{kindLabel(k)}</button>
          ))}
        </div>
      </div>
      {shown.length ? (
        <ul className="list" aria-label="Charts">
          {shown.map((c) => <Row key={c.id} chart={c} />)}
        </ul>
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

function Row({ chart }: { chart: Chart }) {
  return (
    <li className="list__item">
      <a className="list__link" href={chartHref(chart.id)}>
        <span className="list__body">
          <span className="list__title">{chart.title}</span>
          <Meta chart={chart} />
        </span>
        <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
      </a>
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
