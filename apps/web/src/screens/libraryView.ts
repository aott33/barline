import { NO_FILTER, PLACES, workOnAnswer, type LibraryFilter } from "../libraryFilter";
import { MUSIC_GROUPS } from "../libraryFilter";
import type { LevelOrder } from "../charts";
import { readFinderPad } from "../settings";
import type { StorageLike } from "../settings";

/**
 * What the library is showing, kept across a trip into a chart and back (M3-150).
 *
 * The filter was screen state, and the library unmounts the moment a chart
 * opens, so a drummer who set three rows, opened the wrong chart and pressed
 * back had to set them again. The owner, reporting it: "I'll select filters,
 * click a chart, realize it's not the right one, go back and have to put in the
 * filters again."
 *
 * It lives in `sessionStorage`, which is the line the drum-coach's ruling on
 * M3-140 actually draws. That ruling was against writing filters to the device,
 * because "a filter they cannot remember setting looks like missing charts";
 * a filter set ten seconds ago in the same tab is not that. Session storage
 * survives the navigation and dies with the tab, so the next time the app is
 * opened the catalogue is the catalogue again.
 *
 * The pad is the exception in the other direction and stays on the device, on
 * the same ruling: a drummer sat at a pad is sat there for the whole session
 * and beyond it, and the cost of getting that one wrong is a chart they cannot
 * play a note of.
 */
const VIEW_KEY = "barline.libraryview.v1";

export interface LibraryView {
  filter: LibraryFilter;
  query: string;
  order: LevelOrder;
}

/** `sessionStorage`, or nothing where it is blocked, which the whole module treats as a first visit. */
export function sessionStore(): StorageLike | null {
  try {
    const s = (globalThis as { sessionStorage?: StorageLike }).sessionStorage;
    if (!s) return null;
    const probe = "__barline_probe__";
    s.setItem(probe, "1");
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

const strings = (v: unknown, allowed: (s: string) => boolean): string[] =>
  Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && allowed(x)))] : [];

/**
 * A stored view, read the way everything stored is read here: every field
 * checked against what the app offers today rather than trusted. A build that
 * renames a music group or drops an answer must not leave a drummer with a row
 * that filters on a word nothing carries, and a hand-edited value must not
 * reach `matchesFilter` at all.
 */
export function readView(storage: StorageLike | null, pad: boolean): LibraryView {
  const blank: LibraryView = { filter: { ...NO_FILTER, pad }, query: "", order: "easiest" };
  if (!storage) return blank;
  try {
    const raw: unknown = JSON.parse(storage.getItem(VIEW_KEY) ?? "null");
    if (!raw || typeof raw !== "object") return blank;
    const v = raw as Record<string, unknown>;
    const f = (v.filter ?? {}) as Record<string, unknown>;
    const place = typeof f.place === "string" && PLACES.some((p) => p.value === f.place) ? f.place : "all";
    const levels = Array.isArray(f.levels)
      ? [...new Set(f.levels.filter((n): n is number => typeof n === "number" && n >= 1 && n <= 5))]
      : [];
    return {
      // The pad comes from the device either way: this record never decides it.
      filter: {
        place,
        levels,
        focus: strings(f.focus, (s) => workOnAnswer(s) !== undefined),
        music: strings(f.music, (s) => MUSIC_GROUPS.some((g) => g.label === s)),
        pad,
      },
      query: typeof v.query === "string" ? v.query.slice(0, 200) : "",
      order: v.order === "hardest" ? "hardest" : "easiest",
    };
  } catch {
    return blank;
  }
}

/** Never throws: a full or blocked session store means this visit simply does not remember. */
export function writeView(storage: StorageLike | null, view: LibraryView): void {
  if (!storage) return;
  try {
    const { pad: _pad, ...filter } = view.filter;
    storage.setItem(VIEW_KEY, JSON.stringify({ filter, query: view.query, order: view.order }));
  } catch {
    /* full or disabled storage: the filters live until the screen unmounts, as they used to */
  }
}

/** The view to open the library on: the session's, with the pad read from the device. */
export const openingView = (session: StorageLike | null, device: StorageLike | null): LibraryView =>
  readView(session, readFinderPad(device));
