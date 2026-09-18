import type { Chart } from "@barline/chart-schema";
import taxonomy from "@barline/chart-schema/taxonomy";
import { FAVOURITES_FILTER, MINE_FILTER, PRACTICED_FILTER, kindLabel } from "./charts";
import { FINDER_QUESTIONS, GENRE_QUESTION } from "./finder";

/**
 * What the library's filter sheet holds, and what it does to a list (M3-140).
 *
 * The chips picked one of eight and the code took a single string, so nothing
 * could be combined: Grooves or Favourites, never a level and a kind at once.
 * A filter is three lists of chosen values now, and a chart passes when it
 * answers every list that has anything in it. The logic is the finder's, which
 * has always required a genre and a level and a kind together; what is new is
 * the library holding choices of its own rather than one word.
 *
 * Three rows and no more, on the drum-coach's ruling: Level, What it is and
 * Music. Not Focus, whose answers are several filters at once and whose Fills
 * and breaks would collide with What it is; not Tempo, since every chart has a
 * slider and the teaching is to play it slower; not Subdivision, a catalogue
 * word the search field already reaches.
 *
 * Where a chart lives (the catalogue, your own, favourites, practicing) is the
 * first row. It was a row of chips above the list until the owner asked why
 * there were two controls narrowing one list: the chips were older than the
 * sheet, and kept out of it only because Favourites was worth one tap. Two
 * surfaces doing one job is worse than three taps, so the places came in. One
 * row, one set of choices, one place a list is narrowed.
 */
export interface LibraryFilter {
  /** Where a chart lives: "all", or one of the three cuts. One at a time, unlike the rest. */
  place: string;
  /** Difficulty 1 to 5. Empty means any. */
  levels: number[];
  /** `tags.kind`, in the words the list on hand actually carries. Empty means any. */
  kinds: string[];
  /** Genre groups by their label, "Rock and pop". Empty means any. */
  music: string[];
}

export const NO_FILTER: LibraryFilter = { place: "all", levels: [], kinds: [], music: [] };

/** The four places a chart can be, with the line each one reads in the sheet's first row. */
export const PLACES: { value: string; label: string; line: string }[] = [
  { value: "all", label: "Catalogue", line: "Every chart we have written" },
  { value: MINE_FILTER, label: "Mine", line: "The ones you wrote or were sent" },
  { value: FAVOURITES_FILTER, label: "Favourites", line: "The ones you hearted" },
  { value: PRACTICED_FILTER, label: "Practicing", line: "The ones you have played to a metronome" },
];

/** What a place is called, for the shut row and for the head above the list. */
export const placeLabel = (place: string): string => PLACES.find((p) => p.value === place)?.label ?? "Catalogue";

/** One row of the sheet. `id` is the key in the filter, `label` the words on the row. */
export type FilterRow = "place" | "levels" | "kinds" | "music";

export interface Level {
  level: number;
  /** The stage, for the Drum words page and the finder. Never drawn in the sheet. */
  label: string;
  /** What a drummer can play at this level, for the sheet. Never drawn on the Drum words page. */
  line: string;
  summary: string;
}

export const LEVELS: Level[] = (taxonomy as { difficulty: Level[] }).difficulty;

/**
 * The music groups the sheet offers, taken from the finder's own genre
 * question so the two screens never drift apart. Anything is left out: that
 * answer means no filter at all, which the sheet says as Any.
 */
export const MUSIC_GROUPS: { label: string; genre: readonly string[] }[] = (
  FINDER_QUESTIONS.find((q) => q.id === GENRE_QUESTION)?.options ?? []
)
  .filter((o) => (o.genre?.length ?? 0) > 0)
  .map((o) => ({ label: o.label, genre: o.genre ?? [] }));

/** Whether a chart answers every row that has anything chosen in it. */
export function matchesFilter(chart: Chart, filter: LibraryFilter): boolean {
  const t = chart.tags ?? {};
  if (filter.levels.length && (t.difficulty === undefined || !filter.levels.includes(t.difficulty))) return false;
  if (filter.kinds.length && (!t.kind || !filter.kinds.includes(t.kind))) return false;
  if (filter.music.length) {
    const want = new Set(filter.music.flatMap((label) => MUSIC_GROUPS.find((g) => g.label === label)?.genre ?? []));
    // A chart with no genre of its own is not in any of them, which is the honest answer to a music filter.
    if (!(t.genre ?? []).some((g) => want.has(g))) return false;
  }
  return true;
}

/** Whether anything at all is chosen, the place included. */
export const isFiltered = (f: LibraryFilter): boolean =>
  f.place !== "all" || narrowed(f);

/**
 * Whether the three rows under the place have anything in them. The head above
 * the list says the place by name already, so "Practicing, filtered" over a
 * list narrowed by nothing but standing in Practicing would be saying it twice
 * and saying it wrong. The badge counts the place, because a funnel icon has no
 * other way to say the list is cut; this line does not.
 */
export const narrowed = (f: LibraryFilter): boolean =>
  f.levels.length + f.kinds.length + f.music.length > 0;

/**
 * How many rows have a choice in them, for the badge on the filter button. Rows
 * rather than values: a badge that climbs to 5 because three levels and two
 * kinds are ticked says nothing a drummer can act on, where "2" answers "how
 * much of this list is not the catalogue".
 */
export const filtersSet = (f: LibraryFilter): number =>
  (f.place === "all" ? 0 : 1) + [f.levels, f.kinds, f.music].filter((a) => a.length > 0).length;

/** The value on a shut row, in the sheet: "Any", "Level 2", "Levels 1 and 2", "Levels 1, 3 and 4". */
export function levelValue(levels: readonly number[]): string {
  if (levels.length === 0) return "Any";
  const sorted = [...levels].sort((a, b) => a - b);
  return `${sorted.length === 1 ? "Level" : "Levels"} ${listWords(sorted.map(String))}`;
}

/** The value on a shut row for a list of labels: "Any", "Fills", "Fills and grooves". */
export const labelsValue = (labels: readonly string[]): string =>
  labels.length === 0 ? "Any" : listWords([...labels]);

/** "one", "one and two", "one, two and three": the app writes a list the way a person says it. */
export function listWords(parts: readonly string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;
}

/** The kinds a list of charts actually holds, with the words the chips used to carry. */
export const kindOptions = (kinds: readonly string[]): { value: string; label: string }[] =>
  kinds.map((k) => ({ value: k, label: kindLabel(k) }));

/** Whether two filters hold the same choices, for telling a draft that would change something from one that would not. */
export const sameFilter = (a: LibraryFilter, b: LibraryFilter): boolean =>
  a.place === b.place && (["levels", "kinds", "music"] as const).every((row) => {
    const [x, y] = [a[row], b[row]];
    return x.length === y.length && x.every((v) => (y as readonly unknown[]).includes(v));
  });

/** A value added or taken away, the way a checkbox works. */
export function toggle<T>(values: readonly T[], value: T): T[] {
  return values.includes(value) ? values.filter((v) => v !== value) : [...values, value];
}

/**
 * A chart a drummer writes carries what it is and what music, from the two
 * questions the editor asks, but never a level: a level is a judgement the
 * catalogue's author makes. So the Level row cannot apply to your own charts,
 * and rather than going quiet or clearing itself behind your back it says so
 * and sits inert. The count on the sheet's button stays true either way.
 */
export const LEVELS_NOT_HERE = "Not on your charts";

/** The row is inert while the place chosen cannot answer it. */
export const rowApplies = (row: FilterRow, place: string): boolean => !(row === "levels" && place === MINE_FILTER);

/** The filter as it applies: a row the chosen place cannot answer contributes nothing. */
export const filterIn = (filter: LibraryFilter): LibraryFilter =>
  rowApplies("levels", filter.place) ? filter : { ...filter, levels: [] };
