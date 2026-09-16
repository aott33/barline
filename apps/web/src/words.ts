import type { Articulation, Chart } from "@barline/chart-schema";
import taxonomy from "@barline/chart-schema/taxonomy";

/**
 * Drum words (M3-48): the plain meaning of a word a beginner meets on screen.
 *
 * The owner, practicing the backbeat with one ghost note, could see the ghost
 * note on the staff and did not know what a ghost note is. The words live in
 * `taxonomy.json` beside the tags themselves, written by the drum-coach: one
 * `line` short enough to read at the kit, which stands alone before its first
 * comma because the finder cuts it there, and an optional `more` sentence of
 * how it feels or what to do.
 *
 * They reach the student in two places, both decided by the coach and the
 * product owner on 9 September 2026: a row of words under the notation, each
 * one a tap that opens a small sheet, and the meaning under each drawing in
 * the Key. Not inside the teacher's paragraph, since prose that needs a link
 * is prose to rewrite; not on the library row, which is one link to the chart;
 * and not on the staff itself, where a notehead is nowhere near a tap target.
 */

export interface Term {
  /** The meaning in one line, at most about fifteen words. */
  line: string;
  /** How it feels, or what to do about it. */
  more?: string;
}

export const TERMS: Record<string, Term> = (taxonomy as { terms: Record<string, Term> }).terms;

/** The word as a student says it, where the tag is not already that. */
const WORD_LABEL: Record<string, string> = {
  halfTime: "Half time", quarter: "Quarters", eighth: "Eighths", sixteenth: "Sixteenths",
  triplet: "Triplets", sextuplet: "Sextuplets", "the and": "The and", "count-in": "Count-in",
};

/** A tag or word as it is shown on a chip: the coach's word where there is one, else the tag with its first letter up. */
export function wordLabel(key: string): string {
  return WORD_LABEL[key] ?? (key ? key[0]!.toUpperCase() + key.slice(1) : key);
}

/** The term for a key, or null when nothing is written for it yet. A word with no meaning is never shown as a tap. */
export const termFor = (key: string): Term | null => TERMS[key] ?? null;

/** One word on the chart's row: the key it is looked up by and the word shown. */
export interface ChartWord { key: string; label: string }

/**
 * The words under a chart, in the order a reader meets them: how it feels,
 * what it is counted in, then what it teaches. Only words with a meaning
 * written for them, so the row never offers a tap that says nothing, and
 * never the same word twice.
 */
export function chartWords(chart: Chart): ChartWord[] {
  const tags = chart.tags ?? {};
  const keys = [tags.feel, tags.subdivision, ...(tags.techniques ?? [])];
  const out: ChartWord[] = [];
  for (const key of keys) {
    if (typeof key !== "string" || !key || !termFor(key)) continue;
    if (out.some((w) => w.key === key)) continue;
    out.push({ key, label: wordLabel(key) });
  }
  return out;
}

/**
 * The word behind a mark in the Key: the ghost notehead is the ghost notes
 * the tags name, the flam is flams. Marks with no word of their own (the rim,
 * the dead stroke) simply carry no meaning line.
 */
const ART_TERM: Partial<Record<Articulation, string>> = {
  accent: "accents", ghost: "ghost notes", flam: "flams", crossStick: "cross-stick", open: "open hi-hat",
};

export const termForArticulation = (art: Articulation): Term | null => {
  const key = ART_TERM[art];
  return key ? termFor(key) : null;
};

/** The word behind a mark the Key draws that is not an articulation: the sticking row, a dynamic. */
export const termForMark = (label: string): Term | null => {
  const key = label.toLowerCase();
  return termFor(key === "dynamic" ? "dynamics" : key.endsWith("triplet") ? "triplet" : key);
};
