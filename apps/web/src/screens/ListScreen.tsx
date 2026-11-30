import { useEffect, useMemo, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { barContexts } from "barline-engrave";
import { chartMeta, findChart } from "../charts";
import { LIBRARY_HREF, chartHref } from "../route";
import { ChevronRightIcon } from "../icons";
import { defaultSettings, latestPracticeByChart, loadSettings, safeStorage, subscribeSettings, type StorageLike } from "../settings";
import { AppBar } from "../nav/AppBar";
import { findList, listHere, type ChartList } from "../lists";

/**
 * One list of charts as a page (M3-135): the name, the coach's sentence under
 * it, the charts in order, and on a sequence the chart that comes after. Built
 * once for every list the app will hold, the month first. The rows are what a
 * teacher writes at the top of a page: the number, the chart, and one line on
 * what is new in it. Nothing is ticked, counted or scored: the coach ruled
 * that a list is a place you are in, not a report. "here" marks the chart of
 * a sequence opened last on this device (chart 1 before any), and a row that
 * has practice behind it carries the tempo it was left at, in muted type, so
 * the plan and the record meet on the rows without either becoming the other.
 * Back reads Library, the page's parent, whichever chart it was opened from.
 */
export const LIST_GONE = "A list no longer here";
export const LIST_GONE_LINE = "The link named a list this device does not have.";

export function ListScreen({ id, charts, storage: given }: { id: string; charts: readonly Chart[]; storage?: StorageLike | null }) {
  const storage = useMemo(() => (given === undefined ? safeStorage() : given), [given]);
  const list = findList(id);
  useEffect(() => { document.title = `${list?.name ?? LIST_GONE} · Bar Line`; }, [list]);
  if (!list) {
    return (
      <main className="screen chart-list">
        <AppBar back={{ href: LIBRARY_HREF, label: "Library" }} />
        <section className="chart-list__card" aria-labelledby="list-title">
          <h1 id="list-title" className="chart-list__title">{LIST_GONE}</h1>
          <p className="chart-list__intro">{LIST_GONE_LINE}</p>
          <p><a className="btn" href={LIBRARY_HREF}>Go to the library</a></p>
        </section>
      </main>
    );
  }
  return <ListPage list={list} charts={charts} storage={storage} />;
}

/** The chart of a sequence opened last, re-read when a chart screen records a new place. */
function useHere(storage: StorageLike | null, list: ChartList): string | null {
  const [here, setHere] = useState(() => listHere(storage, list));
  useEffect(() => {
    setHere(listHere(storage, list));
    return subscribeSettings((change) => {
      if (change.kind === "list" || change.kind === "lastChart") setHere(listHere(storage, list));
    });
  }, [storage, list]);
  return here;
}

/**
 * The tempo each practiced chart in the list was left at, by chart id, for
 * the muted trace on its row. The same number the Continue card shows: the
 * chart's saved tempo, which is where the slider was when the drummer left.
 * A chart with no practice behind it has no entry and its row says nothing.
 */
function traces(storage: StorageLike | null, list: ChartList, charts: readonly Chart[]): Map<string, number> {
  const latest = latestPracticeByChart(storage);
  const out = new Map<string, number>();
  for (const id of list.ids) {
    const chart = findChart(charts, id);
    if (!chart || !latest.has(id)) continue;
    out.set(id, loadSettings(storage, id, defaultSettings(chartMeta(chart).bpm, false), barContexts(chart)).bpm);
  }
  return out;
}

function useTraces(storage: StorageLike | null, list: ChartList, charts: readonly Chart[]): Map<string, number> {
  const [map, setMap] = useState(() => traces(storage, list, charts));
  useEffect(() => {
    setMap(traces(storage, list, charts));
    return subscribeSettings((change) => {
      if (change.kind === "practice" || change.kind === "chart") setMap(traces(storage, list, charts));
    });
  }, [storage, list, charts]);
  return map;
}

function ListPage({ list, charts, storage }: { list: ChartList; charts: readonly Chart[]; storage: StorageLike | null }) {
  const here = useHere(storage, list);
  const trace = useTraces(storage, list, charts);
  const after = list.after && findChart(charts, list.after.id);
  return (
    <main className="screen chart-list">
      <AppBar back={{ href: LIBRARY_HREF, label: "Library" }} />
      <section className="chart-list__card" aria-labelledby="list-title">
        <p className="chart-list__kicker">Your lists</p>
        <h1 id="list-title" className="chart-list__title">{list.name}</h1>
        {list.intro && <p className="chart-list__intro">{list.intro}</p>}
        <ol className="chart-list__rows" aria-label={`${list.name}, in order`}>
          {list.ids.map((chartId, i) => (
            <Row key={chartId} chartId={chartId} number={i + 1} chart={findChart(charts, chartId)} line={list.lines?.[chartId]} here={chartId === here} bpm={trace.get(chartId)} />
          ))}
        </ol>
        {list.after && after && (
          <>
            <h2 className="chart-list__after-head">{list.after.heading}</h2>
            <ol className="chart-list__rows chart-list__rows--after" aria-label={list.after.heading}>
              <Row chartId={after.id} chart={after} line={list.after.line} here={false} bpm={trace.get(after.id)} />
            </ol>
          </>
        )}
      </section>
    </main>
  );
}

/**
 * One row: the number (none on the after row), the title, the coach's line,
 * the trace, and the word "here" on the chart you are on. The whole row is
 * the link, the way a library row is. A chart missing from the charts on
 * hand keeps its place and its number, named as missing, so the numbers the
 * lines refer to ("Chart 8 with two more notes") never shift.
 */
function Row({ chartId, number, chart, line, here, bpm }: { chartId: string; number?: number; chart: Chart | undefined; line: string | undefined; here: boolean; bpm: number | undefined }) {
  return (
    <li className={here ? "chart-list__row is-here" : "chart-list__row"}>
      <a className="chart-list__link" href={chartHref(chartId)} aria-current={here ? "step" : undefined}>
        {number !== undefined && <span className="chart-list__num" aria-hidden="true">{number}</span>}
        <span className="chart-list__body">
          <span className="chart-list__name">{chart?.title ?? "A chart no longer here"}</span>
          {line && <span className="chart-list__line">{line}</span>}
          {bpm !== undefined && <span className="chart-list__trace">last at {bpm} bpm</span>}
        </span>
        {here && <span className="chart-list__here">here</span>}
        <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
      </a>
    </li>
  );
}
