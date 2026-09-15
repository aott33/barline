import { isTuplet, type Chart, type VoiceItem } from "@barline/chart-schema";
import taxonomy from "@barline/chart-schema/taxonomy";
import { barContexts } from "barline-engrave";
import { sortCharts } from "./charts";
import { termFor } from "./words";

/**
 * The practice finder's matching rules. The questions and their answers come
 * from `taxonomy.json` under `finder` (docs/barline-catalogue-schema.md), so
 * tuning an answer is a content change. Each answer is a set of filters; a
 * chart is a result when it passes every filter of every answer given.
 *
 * Genre is the one soft filter. "Anything" carries no genres and matches
 * everything, and a chart with no genre (a pad rudiment, a reading exercise)
 * matches every genre answer, so the hands-only rudiments come back for
 * "Faster hands" whatever the player said they like to play. On the results
 * genre does not even exclude: `rankCharts` puts the genre matches first and
 * shows the rest under them.
 */
export interface FinderAnswer {
  label: string;
  /** A line under the label, in the learner's words. The level answers carry one. */
  hint?: string;
  genre?: string[];
  difficulty?: number[];
  kind?: string[];
  techniques?: string[];
  /** Overlap: the chart uses at least one of these limbs. "My feet" is this rule. */
  limbs?: string[];
  /** Subset: every limb the chart is tagged with is in this set. The pad toggle is this rule. */
  limbsWithin?: string[];
  /** Subset: every drum sounded anywhere in the document is in this set. Read from the chart, not from a tag. */
  drumsWithin?: string[];
  notationStyle?: string;
}

/**
 * One question. `short` is the one word a collapsed question is labelled with
 * on the finder ("Level", "Focus", "Music"); it is content, so it belongs in
 * `taxonomy.json` beside `text`, and the screen falls back without it.
 */
export interface FinderQuestion { id: string; text: string; short?: string; multi?: boolean; options: FinderAnswer[] }

/** The three question ids, in the order they are asked. Genre is last, and ranks rather than excludes. */
export const LEVEL_QUESTION = "level";
export const FOCUS_QUESTION = "focus";
export const GENRE_QUESTION = "genre";

export const FINDER_QUESTIONS: FinderQuestion[] = (taxonomy as { finder: { questions: FinderQuestion[] } }).finder.questions;

/** The answer with this label on the question with this id, or undefined. */
export const finderAnswer = (questionId: string, label: string): FinderAnswer | undefined =>
  FINDER_QUESTIONS.find((q) => q.id === questionId)?.options.find((o) => o.label === label);

const overlaps = (want: readonly string[] | undefined, have: readonly string[] | undefined): boolean =>
  !want || want.length === 0 || (have ?? []).some((h) => want.includes(h));

/** True when the chart passes every filter the answer carries. */
export function matchesAnswer(chart: Chart, answer: FinderAnswer): boolean {
  const t = chart.tags ?? {};
  // Genre: an empty answer means any genre, and a chart with no genre suits any answer.
  if (answer.genre && answer.genre.length > 0 && (t.genre?.length ?? 0) > 0 && !overlaps(answer.genre, t.genre)) return false;
  if (answer.difficulty && answer.difficulty.length > 0) {
    const [lo, hi] = [Math.min(...answer.difficulty), Math.max(...answer.difficulty)];
    if (t.difficulty === undefined || t.difficulty < lo || t.difficulty > hi) return false;
  }
  if (answer.kind && answer.kind.length > 0 && (!t.kind || !answer.kind.includes(t.kind))) return false;
  if (!overlaps(answer.techniques, t.techniques)) return false;
  return matchesNotes(chart, answer);
}

/** The filters read from the notation rather than from a tag the catalogue's author wrote. */
function matchesNotes(chart: Chart, answer: FinderAnswer): boolean {
  const t = chart.tags ?? {};
  if (!overlaps(answer.limbs, t.limbs)) return false;
  if (answer.limbsWithin && (t.limbs ?? []).some((l) => !answer.limbsWithin!.includes(l))) return false;
  if (answer.drumsWithin && [...chartDrums(chart)].some((d) => !answer.drumsWithin!.includes(d))) return false;
  if (answer.notationStyle) {
    const single = chart.bars.every((b) => b.voices.length <= 1);
    if ((answer.notationStyle === "single") !== single) return false;
  }
  return true;
}

/**
 * Whether a chart the drummer wrote answers this answer, from what the chart
 * itself can say (M3-9.2, M3-9.3): its notes (the limbs written on save, the
 * drums sounded, one voice or two) and the two tags a drummer sets on the
 * chart screen, what it is and what music it belongs to. A filter the chart
 * can never carry, a technique or a level, is left out of the reckoning
 * rather than failed, so "My feet" (a technique, or a foot) is answered by
 * the foot, and "Faster hands" (a rudiment, or a technique) by the kind. An
 * answer that asks only for what the chart cannot say is not passed: the app
 * does not know which of your charts is a fill until you say so. Genre never
 * filters here, as it never does; `ownResults` ranks on it.
 */
export function matchesOwn(chart: Chart, answer: FinderAnswer): boolean {
  const t = chart.tags ?? {};
  const asked: boolean[] = [];
  if (answer.kind && answer.kind.length > 0) asked.push(t.kind !== undefined && answer.kind.includes(t.kind));
  if (answer.limbs && answer.limbs.length > 0) asked.push(overlaps(answer.limbs, t.limbs));
  if (answer.limbsWithin) asked.push(!(t.limbs ?? []).some((l) => !answer.limbsWithin!.includes(l)));
  if (answer.drumsWithin) asked.push(![...chartDrums(chart)].some((d) => !answer.drumsWithin!.includes(d)));
  if (answer.notationStyle) asked.push((answer.notationStyle === "single") === chart.bars.every((b) => b.voices.length <= 1));
  return asked.length > 0 && asked.every(Boolean);
}

/** A chart's opening tempo in quarter notes per minute, so a dotted quarter 64 sorts as the 96 it plays at. */
/** The finder's order is the library's: the first chart, then easiest, slowest, shortest, title. */
const finderOrder = (charts: readonly Chart[]): Chart[] => sortCharts([...charts]);

/**
 * The charts that pass every answer, easiest and slowest first (the finder's
 * default sort: difficulty, then tempo in quarters, then title). Every answer
 * has to pass, so this is the strict reading of a set of answers; the results
 * screen uses `rankCharts`, which ranks on genre and relaxes rather than
 * showing nothing.
 */
export function findCharts(charts: readonly Chart[], answers: readonly FinderAnswer[]): Chart[] {
  return finderOrder(charts.filter((c) => answers.every((a) => matchesAnswer(c, a))));
}

/**
 * Every drum sounded anywhere in the document: every bar, every voice, every
 * event (tuplets included) and every note. Read from the chart rather than
 * from a tag, because a hands-only tom fill is tagged RH and LH and still
 * needs three drums.
 */
export function chartDrums(chart: Chart): Set<string> {
  const drums = new Set<string>();
  const walk = (items: readonly VoiceItem[]): void => {
    for (const item of items) {
      if (isTuplet(item)) walk(item.events);
      else for (const note of item.notes ?? []) drums.add(note.drum);
    }
  };
  for (const bar of chart.bars) for (const voice of bar.voices) walk(voice.events);
  return drums;
}

/**
 * The toggle on the results, for someone practicing on a rubber pad: hands
 * only, and nothing but the snare sounds. No `kind`, because a hands-only
 * reading study is fine on a pad and is not a rudiment. Cross-stick and
 * rimshot are articulations on the snare, so they pass.
 */
export const PAD_ANSWER: FinderAnswer = { label: "Pad only, no kit", limbsWithin: ["RH", "LH"], drumsWithin: ["snare"] };

/** What the learner tapped, as it is stored on the device: question id to the labels chosen on it. */
export type FinderChoices = Readonly<Record<string, readonly string[]>>;

/** The answers chosen on one question, dropping any label the taxonomy no longer carries. */
export function chosenAnswers(choices: FinderChoices, questionId: string): FinderAnswer[] {
  return (choices[questionId] ?? [])
    .map((label) => finderAnswer(questionId, label))
    .filter((a): a is FinderAnswer => a !== undefined);
}

export interface FinderRanking {
  /** The charts to show: the genre matches first, then the rest, each group in the finder's order. */
  charts: Chart[];
  /** How many charts at the head of the list matched the genre answer, so the screen knows where the divider goes. 0 when no genre was chosen or none matched. */
  genreMatches: number;
  /** The question ids set aside to leave something to practice, in the order they were dropped: genre first, then focus, then level. */
  dropped: string[];
}

/**
 * The results list. Level and focus filter; genre only ranks, because on a
 * small catalogue a hard genre filter empties most answer combinations and
 * nobody was ever harmed by being shown a good beat in the wrong style. An
 * empty list is never returned for a set of answers: answers are dropped in
 * a fixed order, genre first, then focus, then level, until charts are left,
 * and `dropped` says what went so the screen can say it too.
 *
 * `extra` is the pad toggle, which the learner set on this screen and which
 * is never relaxed.
 */
export function rankCharts(charts: readonly Chart[], choices: FinderChoices, extra: readonly FinderAnswer[] = []): FinderRanking {
  const chosen = new Map(FINDER_QUESTIONS.map((q) => [q.id, chosenAnswers(choices, q.id)] as const));
  const asked = FINDER_QUESTIONS.map((q) => q.id).filter((id) => chosen.get(id)!.length > 0);
  // Genre never excludes, so keeping it or dropping it leaves the same pool.
  const passes = (chart: Chart, ids: readonly string[]): boolean =>
    extra.every((a) => matchesAnswer(chart, a))
    && ids.every((id) => id === GENRE_QUESTION || chosen.get(id)!.some((a) => matchesAnswer(chart, a)));

  let kept = asked;
  let pool = charts.filter((c) => passes(c, kept));
  while (pool.length === 0 && kept.length > 0) {
    kept = kept.slice(0, -1);
    pool = charts.filter((c) => passes(c, kept));
  }
  const dropped = asked.slice(kept.length).reverse();

  const genre = kept.includes(GENRE_QUESTION) ? chosen.get(GENRE_QUESTION)! : [];
  if (genre.length === 0) return { charts: finderOrder(pool), genreMatches: 0, dropped };
  const matched = pool.filter((c) => genre.some((a) => matchesAnswer(c, a)));
  if (matched.length === 0) return { charts: finderOrder(pool), genreMatches: 0, dropped: [GENRE_QUESTION, ...dropped] };
  const rest = pool.filter((c) => !matched.includes(c));
  return { charts: [...finderOrder(matched), ...finderOrder(rest)], genreMatches: matched.length, dropped };
}

/**
 * The charts a drummer wrote, against the same answers (M3-9.2). They pass
 * every answered focus by what they can say (`matchesOwn`): the notes, and
 * the kind and music set on the chart screen (M3-9.3). They are exempt from
 * the level question, because a chart you wrote has no level and never will
 * (no self-rated difficulty, by the brief). Genre ranks rather than excludes,
 * as it does for the catalogue: the ones you said are in the music asked for
 * come first, then the rest, each group in the order given, which is the
 * caller's newest change first; one with no music set is never in the first
 * group, since that would make the ranking say nothing.
 * The catalogue's ladder does not reach this list either way: it sets a
 * focus aside when the level emptied the catalogue, and these carry no
 * level, so an answered focus is always applied and the section goes quiet
 * when none pass.
 */
export function ownResults(charts: readonly Chart[], choices: FinderChoices, extra: readonly FinderAnswer[] = []): Chart[] {
  const asked = FINDER_QUESTIONS.map((q) => q.id)
    .filter((id) => id !== LEVEL_QUESTION && id !== GENRE_QUESTION && chosenAnswers(choices, id).length > 0);
  const pool = charts.filter((c) => extra.every((a) => matchesOwn(c, a)) && asked.every((id) => chosenAnswers(choices, id).some((a) => matchesOwn(c, a))));
  // "Anything" carries no genres and asks for no order, so it leaves the list as it came.
  const genre = chosenAnswers(choices, GENRE_QUESTION).filter((a) => (a.genre?.length ?? 0) > 0);
  if (genre.length === 0) return pool;
  // Unlike the catalogue's rule, where a chart with no genre suits any answer, a chart of yours with no music
  // set is not put in the top group: it would make the ranking a no-op on most of them.
  const inMusic = (c: Chart) => (c.tags?.genre?.length ?? 0) > 0 && genre.some((a) => matchesAnswer(c, a));
  return [...pool.filter(inMusic), ...pool.filter((c) => !inMusic(c))];
}

/** The finder's music groups, as chips on a chart of your own (M3-9.3): the label and the genres it writes. "Anything" writes none and is not one. */
export const GENRE_GROUPS: readonly { label: string; genre: readonly string[] }[] =
  (FINDER_QUESTIONS.find((q) => q.id === GENRE_QUESTION)?.options ?? []).filter((o) => (o.genre?.length ?? 0) > 0).map((o) => ({ label: o.label, genre: o.genre! }));

/**
 * The line under "Your charts" (M3-9.2), in the coach's words: the count
 * first, in the catalogue's own words, then, when a level was answered and
 * kept, that a chart you wrote has no level and so shows at every one, and
 * the order, since the list above just said easiest first and a second list
 * in another order that stays quiet would be read as the same. One chart
 * needs no order.
 */
export function ownCountLine(count: number, levelKept: boolean): string {
  const n = count === 1 ? "1 chart" : `${count} charts`;
  if (count === 1) return levelKept ? `${n}. No level on a chart you wrote, so it shows at every level.` : `${n}.`;
  return levelKept ? `${n}. No level on a chart you wrote, so they show at every level. Newest first.` : `${n}, newest first.`;
}

/** The bar's and the announcement's count when some of your charts are shown too: "12 charts and 3 of yours". */
export const withOwnCount = (countLabel: string, own: number): string => (own > 0 ? `${countLabel} and ${own} of yours` : countLabel);

/**
 * The plain gloss for what an answer looks for: the first tag it names with a
 * word written for it (`terms` in the taxonomy, the same words the chart
 * screen taps open), cut at the first comma so the line above the results
 * stays short enough to read at arm's length. The coach writes every line to
 * stand alone before its first comma for exactly this. It reads inside a
 * sentence here and opens one on the chart screen, so the first letter comes
 * down to join the line it sits in.
 */
export function answerGloss(answer: FinderAnswer): string | null {
  const terms = [...(answer.techniques ?? []), ...(answer.kind ?? [])];
  if (answer.notationStyle === "single") terms.push("single-voice");
  for (const term of terms) {
    const written = termFor(term);
    if (written) {
      const first = written.line.split(",")[0]!.replace(/\.$/, "").trim();
      return first ? first[0]!.toLowerCase() + first.slice(1) : null;
    }
  }
  return null;
}

const capitalize = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** The chosen labels of one question, in the learner's own words: "funk and soul or jazz and blues". */
const chosenWords = (choices: FinderChoices, questionId: string): string =>
  chosenAnswers(choices, questionId).map((a) => a.label.toLowerCase()).join(" or ");

/**
 * The line above the results, which says what the list is and, when the
 * ladder had to drop an answer, what was set aside.
 */
export function resultsLine(choices: FinderChoices, ranking: FinderRanking, pad = false): string {
  if (pad) return "Hands only, playable on a pad. Easiest first.";
  const dropped = new Set(ranking.dropped);
  const kept = (id: string) => chosenAnswers(choices, id).length > 0 && !dropped.has(id);
  const focus = kept(FOCUS_QUESTION) ? chosenAnswers(choices, FOCUS_QUESTION)[0] : undefined;
  const level = kept(LEVEL_QUESTION);
  const shown = focus ? `${focus.label}${level ? " at your level" : ""}` : level ? "everything at your level" : "every chart";
  const missing = ranking.dropped.map((id) => chosenWords(choices, id)).filter((w) => w).join(", ");
  if (!missing) {
    if (!focus && !level) return "Every chart, easiest first.";
    const gloss = focus ? answerGloss(focus) : null;
    return `${capitalize(shown)}${gloss ? `, ${gloss}` : ""}. Easiest first.`;
  }
  return `Nothing yet in ${missing}${level ? " at your level" : ""}, so here is ${shown}. Easiest first.`;
}
