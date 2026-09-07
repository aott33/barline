import { useEffect, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { chartMeta, libraryLine } from "../charts";
import { chartHref } from "../route";
import { loadFavourites, safeStorage, subscribeSettings } from "../settings";
import { ChevronRightIcon } from "../icons";
import { FavouriteButton } from "./FavouriteButton";

/** The favourited chart ids, re-read on every favourite change from this screen, another screen or the account. */
export function useFavourites(): Set<string> {
  const [favourites, setFavourites] = useState(() => loadFavourites(safeStorage()));
  useEffect(() => {
    setFavourites(loadFavourites(safeStorage()));
    return subscribeSettings((change) => {
      if (change.kind === "favourite") setFavourites(loadFavourites(safeStorage()));
    });
  }, []);
  return favourites;
}

/**
 * One library card, shared by the library and the practice finder's results
 * so a chart opens the same way from both: the link is stretched over the
 * whole row (see .list__link in styles.css), so tapping the title, the meta
 * line or the chevron opens the chart; the heart sits above the stretched
 * link and only toggles the favourite. It is a sibling of the link, never
 * inside it, so a tap on it cannot navigate.
 */
export function ChartRow({ chart, favourite }: { chart: Chart; favourite: boolean }) {
  return (
    <li className="list__item">
      <a className="list__link" href={chartHref(chart.id)}>
        <span className="list__body">
          <span className="list__title">{chart.title}</span>
          <ChartMetaLine chart={chart} />
        </span>
      </a>
      <FavouriteButton chartId={chart.id} favourite={favourite} className="list__fav" />
      <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
    </li>
  );
}

/**
 * The muted line under a title: feel, subdivision, written tempo and
 * difficulty dots. A chart the drummer wrote carries no tags, which would
 * leave that line reading only the tempo, so it reads how many bars, the
 * meter and the tempo instead. One list, one row, two kinds of chart.
 */
export function ChartMetaLine({ chart }: { chart: Chart }) {
  const parts = chart.tags ? libraryLine(chart) : ownLine(chart);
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

/** The line for a chart with no tags: how many bars, the time signature and the written tempo. */
function ownLine(chart: Chart): string[] {
  const meta = chartMeta(chart);
  return [`${meta.bars} ${meta.bars === 1 ? "bar" : "bars"}`, meta.ts, `${meta.tempoGlyph} ${meta.bpm}`];
}

function Dots({ n }: { n: number }) {
  return (
    <span className="dots" role="img" aria-label={`Difficulty ${n} of 5`}>
      {[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= n ? "on" : undefined} />)}
    </span>
  );
}
