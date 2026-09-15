import { useEffect, useState } from "react";
import type { Chart } from "@barline/chart-schema";
import { chartMeta, libraryLine } from "../charts";
import { CHART_HOME_LINE, type ChartHome } from "./chartHome";
import { chartHref } from "../route";
import { relativeTime } from "./syncLine";
import { sentWords } from "../sent";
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
export function ChartRow({ chart, favourite, savedAt, home, sentAt }: { chart: Chart; favourite: boolean; savedAt?: number; home?: ChartHome; sentAt?: number }) {
  return (
    <li className="list__item">
      <a className="list__link" href={chartHref(chart.id)}>
        <span className="list__body">
          <span className="list__title">{chart.title}</span>
          <ChartMetaLine chart={chart} savedAt={savedAt} home={home} sentAt={sentAt} />
        </span>
      </a>
      <FavouriteButton chartId={chart.id} favourite={favourite} className="list__fav" />
      <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
    </li>
  );
}

/**
 * The muted line under a title: feel, subdivision, written tempo and
 * difficulty dots. A chart the drummer wrote reads how many bars, the meter
 * and the tempo instead, since it carries none of that. One list, one row,
 * two kinds of chart. Which kind is what the library said by passing the
 * saved time and the home, never the presence of tags: a chart of your own
 * carries the limbs it works from its first save, and reading that as a
 * catalogue chart left its row saying only the tempo.
 */
export function ChartMetaLine({ chart, savedAt, home, sentAt }: { chart: Chart; savedAt?: number; home?: ChartHome; sentAt?: number }) {
  const own = savedAt !== undefined || home !== undefined;
  const parts = own ? ownLine(chart, savedAt, home, sentAt) : libraryLine(chart);
  const difficulty = chart.tags?.difficulty;
  return (
    <span className="list__meta">
      {parts.map((p, i) => (
        // The level word and its dots are one unit, so the dots never wrap onto a line of their own.
        <span key={i} className={difficulty && i === parts.length - 1 ? "list__level" : undefined}>
          {p}
          {difficulty && i === parts.length - 1 && <> <Dots n={difficulty} /></>}
          {i < parts.length - 1 && <span className="list__sep" aria-hidden="true"> · </span>}
        </span>
      ))}
    </span>
  );
}

/**
 * The line for a chart with no tags: how many bars, the time signature, the
 * written tempo, and when it last saved. The saved time comes last because it
 * is the one part that changes on its own, and it is only ever on a drummer's
 * own chart: a catalogue chart has no saved time to speak of. It puts the fact
 * the editor now carries in the place a teacher goes looking for a chart a week
 * later (M3-57).
 */
function ownLine(chart: Chart, savedAt?: number, home?: ChartHome, sentAt?: number): string[] {
  const meta = chartMeta(chart);
  const parts = [`${meta.bars} ${meta.bars === 1 ? "bar" : "bars"}`, meta.ts, `${meta.tempoGlyph} ${meta.bpm}`];
  if (savedAt !== undefined) parts.push(`saved ${relativeTime(savedAt, Date.now())}`);
  // When it was last sent from this device (M3-128), after the saved time: the list is where "which ones have I not sent this week" is answered.
  if (sentAt !== undefined) parts.push(sentWords(sentAt, Date.now()));
  // Where the chart lives, said on the row: a chart on one phone only says so (M3-21).
  if (home) parts.push(CHART_HOME_LINE[home]);
  return parts;
}

function Dots({ n }: { n: number }) {
  return (
    <span className="dots" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((i) => <i key={i} className={i <= n ? "on" : undefined} />)}
    </span>
  );
}
