import { useEffect, useState } from "react";
import type { PrivateChartRecord } from "../sync/backend";
import { chartMeta } from "../charts";
import { chartHref, editHref } from "../route";
import { MY_CHARTS_CAP, countMyCharts, createMyChart, deleteMyChart, listMyCharts } from "../myCharts";
import { loadFavourites, safeStorage, subscribeSettings } from "../settings";
import { ChevronRightIcon, PencilIcon, PlusIcon, TrashIcon } from "../icons";
import { FavouriteButton } from "./FavouriteButton";

/**
 * My charts: the charts the drummer wrote, above the catalogue in the
 * library. They open at `#/chart/<id>` like any other chart, so the dock,
 * the loop, the tempo, the heart and the practice history all work on them
 * by id.
 *
 * New chart makes a starting point (one bar of 4/4 with hi-hat eighths) and
 * opens it in the editor, so the fastest beat is six taps: New chart, kick on
 * 1 and 3, snare on 2 and 4, Save. Every row has an Edit action back into the
 * editor. Delete asks first, in the row itself, so a mis-tap on a phone costs
 * nothing.
 */

/** The charts on this device, re-read whenever one is written here or arrives from the account. */
export function useMyCharts(): PrivateChartRecord[] {
  const [charts, setCharts] = useState(() => listMyCharts(safeStorage()));
  useEffect(() => {
    setCharts(listMyCharts(safeStorage()));
    return subscribeSettings((change) => {
      if (change.kind === "chart_doc") setCharts(listMyCharts(safeStorage()));
    });
  }, []);
  return charts;
}

/** The favourited chart ids, for the hearts on these rows. Kept here so the section stands on its own. */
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

/** The line the library shows when a new chart cannot be made. */
export const MY_CHARTS_FULL = `You have ${MY_CHARTS_CAP} charts, which is as many as one account holds. Delete one to make another.`;
export const MY_CHARTS_NO_STORAGE = "This browser will not let Barline save anything, so a new chart cannot be kept.";

export function MyCharts({ charts, focus = false }: { charts: PrivateChartRecord[]; focus?: boolean }) {
  const favourites = useFavourites();
  const [confirming, setConfirming] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  // Arriving from the menu, the section is what the drummer came for; bring it into view without moving anyone else's page.
  useEffect(() => {
    if (!focus) return;
    const el = document.getElementById("my-charts");
    // The guard is for jsdom, which has no scrolling of its own.
    if (el && typeof el.scrollIntoView === "function") el.scrollIntoView({ block: "start" });
  }, [focus]);

  const create = () => {
    const record = createMyChart(safeStorage());
    if (!record) {
      setNote(countMyCharts(safeStorage()) >= MY_CHARTS_CAP ? MY_CHARTS_FULL : MY_CHARTS_NO_STORAGE);
      return;
    }
    setNote(null);
    location.hash = editHref(record.id).slice(1);
  };
  const remove = (id: string) => {
    deleteMyChart(safeStorage(), id);
    setConfirming(null);
  };

  return (
    <section id="my-charts" className="mycharts" aria-label="My charts">
      <div className="mycharts__head">
        <h2 className="mycharts__title">My charts</h2>
        <button type="button" className="btn mycharts__new" onClick={create}>
          <PlusIcon />
          <span>New chart</span>
        </button>
      </div>
      {note && <p className="mycharts__note" role="alert">{note}</p>}
      {charts.length === 0 ? (
        <p className="mycharts__note">No charts of your own yet. New chart starts one.</p>
      ) : (
        <ul className="list" aria-label="Charts you wrote">
          {charts.map((record) =>
            confirming === record.id ? (
              <li key={record.id} className="list__item mycharts__confirm">
                <span className="list__body">
                  <span className="list__title">Delete {record.title}?</span>
                  <span className="list__meta">It goes from this device and from every device you are signed in on.</span>
                </span>
                <button type="button" className="btn btn--danger" onClick={() => remove(record.id)}>Delete</button>
                <button type="button" className="btn" onClick={() => setConfirming(null)}>Keep</button>
              </li>
            ) : (
              <li key={record.id} className="list__item">
                <a className="list__link" href={chartHref(record.id)}>
                  <span className="list__body">
                    <span className="list__title">{record.title}</span>
                    <Meta record={record} />
                  </span>
                </a>
                <a className="list__fav" href={editHref(record.id)} aria-label={`Edit ${record.title}`} title="Edit">
                  <PencilIcon />
                </a>
                <FavouriteButton chartId={record.id} favourite={favourites.has(record.id)} className="list__fav" />
                <button type="button" className="list__fav" aria-label={`Delete ${record.title}`} title="Delete" onClick={() => setConfirming(record.id)}>
                  <TrashIcon />
                </button>
                <span className="list__chevron" aria-hidden="true"><ChevronRightIcon /></span>
              </li>
            ))}
        </ul>
      )}
    </section>
  );
}

/** The muted line under the title: how many bars, the time signature and the written tempo. */
function Meta({ record }: { record: PrivateChartRecord }) {
  const meta = chartMeta(record.chart);
  const parts = [`${meta.bars} ${meta.bars === 1 ? "bar" : "bars"}`, meta.ts, `${meta.tempoGlyph} ${meta.bpm}`];
  return (
    <span className="list__meta">
      {parts.map((p, i) => (
        <span key={i}>{i > 0 && <span className="list__sep" aria-hidden="true">· </span>}{p}</span>
      ))}
    </span>
  );
}
