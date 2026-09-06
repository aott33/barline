import type { Chart } from "@barline/chart-schema";
import taxonomy from "@barline/chart-schema/taxonomy";
import { barContexts } from "barline-engrave";

/**
 * The practice finder's matching rules. The questions and their answers come
 * from `taxonomy.json` under `finder` (docs/barline-catalogue-schema.md), so
 * tuning an answer is a content change. Each answer is a set of filters; a
 * chart is a result when it passes every filter of every answer given.
 *
 * Genre is the one soft filter. "Don't mind" carries no genres and matches
 * everything, and a chart with no genre (a pad rudiment, a reading exercise)
 * matches every genre answer, so "Practice pad" and "Faster hands" still
 * return the hands-only rudiments whatever the player said they like to play.
 */
export interface FinderAnswer {
  label: string;
  genre?: string[];
  difficulty?: number[];
  kind?: string[];
  techniques?: string[];
  limbs?: string[];
  notationStyle?: string;
}

export interface FinderQuestion { id: string; text: string; multi?: boolean; options: FinderAnswer[] }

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
  if (!overlaps(answer.limbs, t.limbs)) return false;
  if (answer.notationStyle) {
    const single = chart.bars.every((b) => b.voices.length <= 1);
    if ((answer.notationStyle === "single") !== single) return false;
  }
  return true;
}

/** A chart's opening tempo in quarter notes per minute, so a dotted quarter 64 sorts as the 96 it plays at. */
const quarterTempo = (c: Chart): number => barContexts(c)[0]?.bpm ?? c.tempo?.bpm ?? 100;

/**
 * The charts that pass every answer, easiest and slowest first (the finder's
 * default sort: difficulty, then tempo in quarters, then title).
 */
export function findCharts(charts: readonly Chart[], answers: readonly FinderAnswer[]): Chart[] {
  return charts
    .filter((c) => answers.every((a) => matchesAnswer(c, a)))
    .sort((a, b) => (a.tags?.difficulty ?? 9) - (b.tags?.difficulty ?? 9) || quarterTempo(a) - quarterTempo(b) || a.title.localeCompare(b.title));
}
