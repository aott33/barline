import type { Chart } from "@barline/chart-schema";
import taxonomy from "@barline/chart-schema/taxonomy";
import { FAVOURITES_FILTER, MINE_FILTER, PRACTICED_FILTER } from "./charts";
import { FINDER_QUESTIONS, FOCUS_QUESTION, GENRE_QUESTION, LEVEL_QUESTION, PAD_ANSWER, finderAnswer, matchesAnswer, type FinderAnswer } from "./finder";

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
  /**
   * What a drummer wants to work on, by the finder's own answer labels, plus a
   * label for any kind on the shelf that none of those six names. Empty means any.
   */
  focus: string[];
  /** Genre groups by their label, "Rock and pop". Empty means any. */
  music: string[];
  /**
   * What is under the drummer's sticks: a kit, or a practice pad. The one row
   * read from the notation rather than from a tag, and the one filter written
   * to the device, on the drum-coach's ruling: wrong music is a good evening,
   * wrong kit is a chart you cannot play at all, and a drummer sat at a pad on
   * the train is sat there for the whole session.
   */
  pad: boolean;
}

export const NO_FILTER: LibraryFilter = { place: "all", levels: [], focus: [], music: [], pad: false };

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
export type FilterRow = "place" | "levels" | "focus" | "music" | "pad";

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

/**
 * What a drummer wants to work on, which is the finder's own question and its
 * own six answers: the same list, read from the same taxonomy, so the sheet and
 * the questions cannot drift. Each answer carries a kind, a set of techniques,
 * the limbs it wants or the notation it wants, and `matchesAnswer` reads all of
 * them; this row is the one place the library leans on the finder's engine
 * rather than on a tag it could read itself.
 */
export const FOCUS_OPTIONS: FinderAnswer[] = FINDER_QUESTIONS.find((q) => q.id === FOCUS_QUESTION)?.options ?? [];

/**
 * A kind of chart none of the six answers names, in the same register as them:
 * what a drummer would do with it rather than what a cataloguer calls it. Only
 * offered when the shelf on hand actually holds one, so the catalogue never
 * shows Drills and exercises and your own charts never show the etude.
 */
const UNNAMED_KINDS: Record<string, FinderAnswer> = {
  etude: { label: "Longer written studies", kind: ["etude"], hint: "a piece to read all the way through" },
  exercise: { label: "Drills and exercises", kind: ["exercise"], hint: "something you wrote to drill" },
  song: { label: "Whole songs", kind: ["song"], hint: "a chart from the first bar to the last" },
};

/** Every kind the six answers reach, so the ones they miss can be offered beside them. */
const NAMED_KINDS = new Set(FOCUS_OPTIONS.flatMap((o) => o.kind ?? []));

/**
 * The row's answers for a shelf: the six always, then one for each kind on that
 * shelf none of them names. The drum-coach's condition, and the M3-140 review's
 * lesson repeated: a chart you tagged an exercise was unreachable by the one row
 * that could reach it, and dropped out of every other answer with nothing saying why.
 */
export function workOnOptions(kinds: readonly string[]): FinderAnswer[] {
  const extra = kinds.filter((k) => !NAMED_KINDS.has(k) && UNNAMED_KINDS[k]).map((k) => UNNAMED_KINDS[k]!);
  return [...FOCUS_OPTIONS, ...extra];
}

/** The answer behind a label, whichever of the two lists it came from. */
export const workOnAnswer = (label: string): FinderAnswer | undefined =>
  FOCUS_OPTIONS.find((o) => o.label === label) ?? Object.values(UNNAMED_KINDS).find((o) => o.label === label);

/** The two answers of the Playing on row, in the words the row reads. */
export const PLAYING_ON = [
  { pad: false, label: "A kit", line: "Everything, the way it is written" },
  { pad: true, label: "A pad", line: "Hands only, nothing but the snare" },
];

/** Whether a chart answers every row that has anything chosen in it. */
export function matchesFilter(chart: Chart, filter: LibraryFilter): boolean {
  const t = chart.tags ?? {};
  // Read from the notation, not from a tag: what the chart asks the hands and feet to do.
  if (filter.pad && !matchesAnswer(chart, PAD_ANSWER)) return false;
  if (filter.levels.length && (t.difficulty === undefined || !filter.levels.includes(t.difficulty))) return false;
  // Any one of the chosen answers, the way every other row reads: several ticked widens, never narrows.
  if (filter.focus.length && !filter.focus.some((label) => {
    const answer = workOnAnswer(label);
    return answer ? matchesAnswer(chart, answer) : false;
  })) return false;
  if (filter.music.length) {
    const want = new Set(filter.music.flatMap((label) => MUSIC_GROUPS.find((g) => g.label === label)?.genre ?? []));
    const have = t.genre ?? [];
    /*
     * A chart with no genre of its own passes any music answer, which is the
     * finder's rule and is now this one too (M3-145). It read the other way
     * until the drum-coach measured it: the seven charts carrying no genre are
     * all rudiments, so Faster hands asked for in anything but rock returned
     * nothing at all, with five rudiments sitting at level 1 and 2. A
     * paradiddle is not rock and is not jazz, it is played in both, and Music
     * asks what a drummer wants to play rather than what a chart is a specimen
     * of. One rule, so the questions and the rows cannot disagree.
     */
    if (have.length > 0 && !have.some((g) => want.has(g))) return false;
  }
  return true;
}

/** Whether anything at all is chosen, the place included. */
export const isFiltered = (f: LibraryFilter): boolean =>
  f.place !== "all" || f.pad || narrowed(f);

/**
 * Whether the filter is a beginner asking for the beginning, and nothing else:
 * the first level answer on its own. The drum-coach's rule for the Your first
 * month card, which used to live on the finder's results and cannot live on
 * the library's first run card, since that card goes the moment a chart is
 * opened and a drummer who is just starting is still just starting in week two.
 */
export const justStarting = (f: LibraryFilter): boolean => {
  const first = finderAnswer(LEVEL_QUESTION, LEVEL_ANSWERS[0]?.label ?? "")?.difficulty ?? [];
  return f.place === "all" && !f.pad && f.focus.length === 0 && f.music.length === 0
    && first.length > 0 && first.length === f.levels.length && first.every((n) => f.levels.includes(n));
};

/**
 * Whether the three rows under the place have anything in them. The head above
 * the list says the place by name already, so "Practicing, filtered" over a
 * list narrowed by nothing but standing in Practicing would be saying it twice
 * and saying it wrong. The badge counts the place, because a funnel icon has no
 * other way to say the list is cut; this line does not, and nor does the pad,
 * which the head says beside it in its own words.
 */
export const narrowed = (f: LibraryFilter): boolean =>
  f.levels.length + f.focus.length + f.music.length > 0;

/**
 * How many rows have a choice in them, for the badge on the filter button. Rows
 * rather than values: a badge that climbs to 5 because three levels and two
 * kinds are ticked says nothing a drummer can act on, where "2" answers "how
 * much of this list is not the catalogue".
 */
export const filtersSet = (f: LibraryFilter): number =>
  (f.place === "all" ? 0 : 1) + (f.pad ? 1 : 0) + [f.levels, f.focus, f.music].filter((a) => a.length > 0).length;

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

/** Whether two filters hold the same choices, for telling a draft that would change something from one that would not. */
export const sameFilter = (a: LibraryFilter, b: LibraryFilter): boolean =>
  a.place === b.place && a.pad === b.pad && (["levels", "focus", "music"] as const).every((row) => {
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

/**
 * The three questions, as what they set on the filter (M3-145).
 *
 * Help me choose is not a second engine any more. Every answer it offers was
 * always a filter underneath: a level answer is a span of difficulty, a focus
 * answer is a kind and a set of techniques, a music answer is a genre group.
 * The questions are the same choices in a student's words, so answering them
 * writes the rows, and going back to the rows shows a drummer what they just
 * asked for, which is the part that teaches.
 *
 * The ladder that dropped your last answer rather than showing you nothing
 * went with the screen: it was there because an empty list on a page of its own
 * is a dead end, and in the sheet the row that emptied it is under your thumb.
 * Each answer carries its own count instead, so an empty one is read rather
 * than walked into.
 */
export const LEVEL_ANSWERS = FINDER_QUESTIONS.find((q) => q.id === LEVEL_QUESTION)?.options ?? [];

/** What one answer of one question sets, as a patch onto a draft. */
export function answerPatch(questionId: string, label: string): Partial<LibraryFilter> {
  if (questionId === LEVEL_QUESTION) return { levels: [...(finderAnswer(questionId, label)?.difficulty ?? [])] };
  if (questionId === FOCUS_QUESTION) return { focus: [label] };
  // Anything is the answer that asks for no genre at all, which the row says as Any.
  return { music: (finderAnswer(questionId, label)?.genre?.length ?? 0) > 0 ? [label] : [] };
}

/** Whether a draft already carries this answer, so the question can show which one is on. */
export function answerChosen(filter: LibraryFilter, questionId: string, label: string): boolean {
  if (questionId === LEVEL_QUESTION) {
    const want = finderAnswer(questionId, label)?.difficulty ?? [];
    return want.length > 0 && want.length === filter.levels.length && want.every((n) => filter.levels.includes(n));
  }
  if (questionId === FOCUS_QUESTION) return filter.focus.includes(label);
  const genre = finderAnswer(questionId, label)?.genre ?? [];
  return genre.length > 0 ? filter.music.includes(label) : filter.music.length === 0;
}

/** Tapping an answer that is already on takes it off, the way every row here works. */
export function answerToggle(filter: LibraryFilter, questionId: string, label: string): Partial<LibraryFilter> {
  if (!answerChosen(filter, questionId, label)) return answerPatch(questionId, label);
  if (questionId === LEVEL_QUESTION) return { levels: [] };
  if (questionId === FOCUS_QUESTION) return { focus: [] };
  return { music: [] };
}
