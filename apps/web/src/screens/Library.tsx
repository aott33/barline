import { useEffect, useMemo, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { filterCharts, kindLabel, kindsOf, libraryLine } from "../charts";
import { chartHref } from "../route";
import { ChevronRightIcon } from "../icons";

export function Library({ charts }: { charts: Chart[] }) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("all");
  useEffect(() => { document.title = "Barline"; }, []);
  const kinds = useMemo(() => kindsOf(charts), [charts]);
  const shown = useMemo(() => filterCharts(charts, query, kind), [charts, query, kind]);

  return (
    <main className="screen library">
      <header className="library__head">
        <h1 className="library__title">Barline</h1>
        <p className="muted">Drum charts to read, loop and practise.</p>
      </header>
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

function Row({ chart }: { chart: Chart }) {
  const parts = libraryLine(chart);
  const difficulty = chart.tags?.difficulty;
  return (
    <li className="list__item">
      <a className="list__link" href={chartHref(chart.id)}>
        <span className="list__body">
          <span className="list__title">{chart.title}</span>
          <span className="list__meta">
            {parts.map((p, i) => (
              <span key={i}>{i > 0 && <span className="list__sep" aria-hidden="true">· </span>}{p}</span>
            ))}
            {difficulty && (
              <span><span className="list__sep" aria-hidden="true">· </span><Dots n={difficulty} /></span>
            )}
          </span>
        </span>
        <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
      </a>
    </li>
  );
}

function Dots({ n }: { n: number }) {
  return (
    <span className="dots" role="img" aria-label={`Difficulty ${n} of 5`}>
      {[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= n ? "on" : undefined} />)}
    </span>
  );
}
