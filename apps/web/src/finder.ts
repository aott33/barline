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

/** A chart's opening tempo in quarter notes per minute, so a dotted quarter 64 sorts as the 96 it plays at. */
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

export const GENRE_GROUPS: readonly { label: string; genre: readonly string[] }[] =
  (FINDER_QUESTIONS.find((q) => q.id === GENRE_QUESTION)?.options ?? []).filter((o) => (o.genre?.length ?? 0) > 0).map((o) => ({ label: o.label, genre: o.genre! }));
