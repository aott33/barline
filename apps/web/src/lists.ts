import type { Chart } from "@barline/chart-schema";
import { AFTER_FIRST_MONTH_ID, FIRST_MONTH, FIRST_MONTH_NAME } from "./firstMonth";
import { latestPracticeByChart, listPlaces, loadGlobalSettings, type StorageLike } from "./settings";

/**
 * The lists a drummer holds (M3-135). A list is the sheet on the stand: which
 * charts, in what order. It is not the shelf (the library, chosen by chips and
 * search) and not the diary (Practice). Every list the app will hold is one of
 * two kinds, and nobody is asked to choose:
 *
 * - a sequence is moved along one chart at a time over weeks, so it has a
 *   "here", the chart of it opened last, and a foot row naming what comes
 *   after it. Your first month is one, and month two will be another.
 * - a routine is played from the top every sitting, so it has no "here". The
 *   lists a drummer names and fills (M3-127) are routines.
 *
 * The bundled lists live here as data; the page that draws any of them is
 * ListScreen, and the library shows a row of doors to the ones opened. The
 * coach's rulings of 17 September 2026 are in `docs/briefs/M3-135.md`.
 */
export interface ChartList {
  /** A word for a bundled list (`first-month`), so its address reads. The lists a drummer makes get generated ids. */
  id: string;
  name: string;
  kind: "sequence" | "routine";
  /** The charts, in order, by id. */
  ids: readonly string[];
  /** What the page says under the name. */
  intro?: string;
  /** One line per chart id, in the coach's words, on what is new on that chart against the one before. */
  lines?: Readonly<Record<string, string>>;
  /** The first thing after a sequence: a heading, the chart, and the coach's line on it. */
  after?: { heading: string; id: string; line: string };
}

export const FIRST_MONTH_LIST_ID = "first-month";

/** Your first month as a list: the twelve from `firstMonth.ts`, with the coach's line on each (written 17 September 2026). */
export const FIRST_MONTH_LIST: ChartList = {
  id: FIRST_MONTH_LIST_ID,
  name: FIRST_MONTH_NAME,
  kind: "sequence",
  ids: FIRST_MONTH,
  intro: "The twelve charts a teacher hands a beginner, in order. The order is advice: go back or skip ahead as you need.",
  lines: {
    "01J9YC0AQ4HATS1KCK13SNR24X": "Your first beat: kick on 1 and 3, snare on 2 and 4",
    "01J9YG0M0NEYBEAT8THHATS1X0": "The hi-hat plays the ands too; kick and snare stay put",
    "01J9YGPAD8T0NAHAND1ST1CK00": "Sticks on a pad, no kit: your warm-up from here on",
    "01J9YC0C40NTHEF100RQTRHAT0": "The kick goes on every beat; hi-hat back to one per beat",
    "01J9YC0BE8THKCK1AND2SNR240": "Eighth hi-hat again, and the kick moves to the and of 2",
    "01J9YB2G7QZ4N8S5T1KX3M9VWE": "Six beats in a row; only the kick changes between them",
    "01J9YC0ECRASH0N1TW0BARPHR0": "The crash comes in: hit it on 1 and get back to the hi-hat",
    "01J9YF1BEATSNRF11L1BEAT4X0": "Your first fill: two snare notes on 4, then back on 1",
    "01J9YGHA1FBARSNRF1LL3AND4X": "Chart 8 with two more notes: the fill now starts on 3",
    "01J9YG08BARPHRASEF1LL4AND8": "Eight bars in a row: both fills, a crash on each half",
    "01J9YG4S1XTNSNRF11L2BEAT4X": "The fill gets faster: four notes on beat 4, 4 e and a",
    "01J9YC0JHA1FT1MESNARE0N3W0": "One snare per bar, on 3, and the beat feels twice as slow",
  },
  after: { heading: "After the month", id: AFTER_FIRST_MONTH_ID, line: "Same beat on the ride; the left foot steps on 2 and 4" },
};

/** Every list shipped in the bundle. Month two joins here when the coach writes it. */
export const LISTS: readonly ChartList[] = [FIRST_MONTH_LIST];

/** A bundled list by id, or undefined. */
export function findList(id: string): ChartList | undefined {
  return LISTS.find((l) => l.id === id);
}

/** The bundled list that holds a chart, or undefined. */
export function listOf(chartId: string): ChartList | undefined {
  return LISTS.find((l) => l.ids.includes(chartId));
}

/**
 * Where you are in a sequence: the chart of it opened last on this device,
 * else the chart opened last anywhere if it is in the list (a device from
 * before lists were kept), else chart 1. Never derived from practice, so it
 * never says you are past something. A routine has no place; null.
 */
export function listHere(storage: StorageLike | null | undefined, list: ChartList): string | null {
  if (list.kind !== "sequence" || list.ids.length === 0) return null;
  const place = listPlaces(storage)[list.id];
  if (place && list.ids.includes(place.chartId)) return place.chartId;
  const last = loadGlobalSettings(storage).lastChartId;
  if (last && list.ids.includes(last)) return last;
  return list.ids[0]!;
}

/**
 * The lists the library shows doors to, newest opened first: a bundled list
 * counts once a chart in it has been opened here (its place is recorded on
 * the chart screen), or, for a device from before lists were kept, once a
 * chart in it was opened last or practiced. A drummer who never starts the
 * month never sees a row for it.
 */
export function shownLists(storage: StorageLike | null | undefined): ChartList[] {
  const places = listPlaces(storage);
  const latest = latestPracticeByChart(storage);
  const last = loadGlobalSettings(storage).lastChartId;
  const touched = (l: ChartList) => l.id in places || l.ids.some((id) => id === last || latest.has(id));
  const at = (l: ChartList) => places[l.id]?.at ?? 0;
  return LISTS.filter(touched).sort((a, b) => at(b) - at(a));
}

/** "12 charts", or "1 chart". */
export const listLength = (list: ChartList): string => `${list.ids.length} chart${list.ids.length === 1 ? "" : "s"}`;

/** A chart by id from the charts on hand. */
export const chartIn = (charts: readonly Chart[], id: string): Chart | undefined => charts.find((c) => c.id === id);
