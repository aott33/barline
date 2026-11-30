import type { Chart } from "@barline/chart-schema";
import { barContexts, type TempoMark } from "barline-engrave";
import { defaultSettings, type ChartSettings } from "./settings";
/**
 * The library: every chart file under packages/chart-schema/fixtures, including
 * the catalogue folder, picked up at build time. Drop a validated *.chart.json
 * in there and it appears here; the library screen, filters and routing are
 * all driven from this array. Sorted by difficulty, then title.
 */
const files = import.meta.glob<Chart>("../../../packages/chart-schema/fixtures/**/*.chart.json", { eager: true, import: "default" });

/**
 * A fixture is a chart in the library only if it carries tags. Some fixtures
 * are reference documents rather than practice material: the conventions
 * sheet is 39 bars of every notation case in one file, written for the
 * notation review and saying so in its own rights notes. Tags are what the
 * catalogue schema asks of a chart and what every filter and the practice
 * finder read, so a fixture with none is not something a drummer can find,
 * sort or be shown a level for, and it does not belong in front of a student.
 */
const inLibrary = (chart: Chart): boolean => chart.tags !== undefined && Object.keys(chart.tags).length > 0;

/**
 * The first chart of Your first month (firstMonth.ts), pinned to the head of
 * any list it is in so a beginner opening the library meets chart 1 of the
 * sequence first rather than wherever its level and title put it. The money
 * beat held this place in 1.0; the drum-coach's order for 1.1 starts one step
 * earlier, on the quarter-note hi-hat beat, because everyone gets it in the
 * first sitting.
 */
export const FIRST_CHART_ID = "01J9YC0AQ4HATS1KCK13SNR24X";

/** The tempo in quarters, which is what "slower" means across 4/4 and 6/8. */
const quarterTempo = (c: Chart): number => barContexts(c)[0]?.bpm ?? c.tempo?.bpm ?? 100;

/**
 * The one order every list of charts takes: the first chart, then easiest,
 * then slowest, then shortest, then by title. The library and the finder used
 * to sort differently (the library by title within a level), which put a
 * week's homework and two kick variations before the beat they are built on;
 * the drum-coach asked for bar count before title so a two-bar groove comes
 * before a four-bar fill at the same tempo.
 */
export type LevelOrder = "easiest" | "hardest";

export function sortCharts(charts: Chart[], order: LevelOrder = "easiest"): Chart[] {
  // Hardest first negates the level comparison and nothing else: the ties inside a level stay
  // slowest, shortest, title, and the first chart keeps the head of its own level's group, which
  // is then the last group. A list whose first row contradicts its heading is worse than no pin.
  const sign = order === "hardest" ? -1 : 1;
  return [...charts].sort((a, b) =>
    sign * ((a.tags?.difficulty ?? 9) - (b.tags?.difficulty ?? 9))
    || Number(b.id === FIRST_CHART_ID) - Number(a.id === FIRST_CHART_ID)
    || quarterTempo(a) - quarterTempo(b)
    || a.bars.length - b.bars.length
    || a.title.localeCompare(b.title));
}

export const CHARTS: Chart[] = sortCharts(Object.values(files).filter(inLibrary));

/** When a chart was last practiced: its latest practice day and when that day's last pass completed. */
export interface LastPractice { day: string; lastAt: number }

/**
 * The Practicing list's order: charts practiced most recently first (by day,
 * then by the last pass within the day), and charts never practiced after them
 * in the order they came. The sort is stable, so the default order holds among
 * charts with no history.
 */
export function sortByRecentPractice(charts: Chart[], latest: ReadonlyMap<string, LastPractice>): Chart[] {
  return [...charts].sort((a, b) => {
    const la = latest.get(a.id), lb = latest.get(b.id);
    if (la && lb) return lb.day.localeCompare(la.day) || lb.lastAt - la.lastAt;
    return la ? -1 : lb ? 1 : 0;
  });
}

export const findChart = (charts: readonly Chart[], id: string): Chart | undefined => charts.find((c) => c.id === id);

const KIND_LABEL: Record<string, string> = {
  groove: "Grooves", fill: "Fills", exercise: "Exercises", etude: "Etudes", song: "Songs", rudiment: "Rudiments",
};
const FEEL_LABEL: Record<string, string> = {
  straight: "Straight", swing: "Swing", shuffle: "Shuffle", halfTime: "Half time", doubleTime: "Double time", latin: "Latin", linear: "Linear",
};
const SUBDIVISION_LABEL: Record<string, string> = {
  quarter: "Quarters", eighth: "Eighths", sixteenth: "Sixteenths", triplet: "Triplets", sextuplet: "Sextuplets", mixed: "Mixed",
};

const capitalize = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

export const kindLabel = (kind: string) => KIND_LABEL[kind] ?? capitalize(kind);

/** Distinct `tags.kind` values in first-seen order. */
export function kindsOf(charts: Chart[]): string[] {
  const out: string[] = [];
  for (const c of charts) {
    const k = c.tags?.kind;
    if (k && !out.includes(k)) out.push(k);
  }
  return out;
}

/** The library filter value that shows only favourites; not a tag kind, so no chart can carry it. */
export const FAVOURITES_FILTER = "favourites";

/**
 * The library filter value that shows the charts the drummer wrote. Like
 * FAVOURITES_FILTER it is not a tag kind, so no chart can carry it; unlike a
 * kind it swaps the list's source rather than narrowing it, which the library
 * does by handing `filterCharts` a different array.
 */
export const MINE_FILTER = "mine";

/**
 * The library filter value that shows the charts with practice history, from
 * the catalogue and from the drummer's own charts alike. The third member of
 * the family FAVOURITES_FILTER and MINE_FILTER belong to: not a tag kind, so
 * no chart can carry it, and it swaps the list's source rather than narrowing
 * it. Its order is `sortByRecentPractice`, which is the list's own order
 * rather than anything the drummer sets.
 */
export const PRACTICED_FILTER = "practiced";

/**
 * Case-insensitive filter over title, subtitle, author, genre and techniques;
 * `kind` is a tag kind, "all", or FAVOURITES_FILTER, which keeps the charts
 * whose ids are in `favourites`.
 */
export function filterCharts(charts: Chart[], query: string, kind: string, favourites: ReadonlySet<string> = new Set()): Chart[] {
  const q = query.trim().toLowerCase();
  return charts.filter((c) => {
    if (kind === FAVOURITES_FILTER) {
      if (!favourites.has(c.id)) return false;
    } else if (kind !== "all" && c.tags?.kind !== kind) return false;
    if (!q) return true;
    const hay = [c.title, c.subtitle, c.author, ...(c.tags?.genre ?? []), ...(c.tags?.techniques ?? [])]
      .filter((s): s is string => !!s)
      .join(" ")
      .toLowerCase();
    return hay.includes(q);
  });
}

/** The note glyph for each tempo unit; the quarter is the one the app has always shown. */
const UNIT_GLYPH: Record<string, string> = { "1/1": "\u{1D15D}", "1/2": "\u{1D15E}", "1/4": "\u2669", "1/8": "\u266A", "1/16": "\u{1D161}", "1/32": "\u{1D162}", "1/64": "\u{1D163}" };
const UNIT_WORD: Record<string, string> = { "1/1": "whole", "1/2": "half", "1/4": "quarter", "1/8": "eighth", "1/16": "sixteenth", "1/32": "thirty-second", "1/64": "sixty-fourth" };

/** The written tempo unit as a glyph with a dot per dot: "♩" for a quarter, "♩." for the dotted quarter of 6/8 and 12/8. */
export const tempoGlyph = (mark: Pick<TempoMark, "unit" | "dots">): string => (UNIT_GLYPH[mark.unit] ?? "\u2669") + ".".repeat(mark.dots);

/** The written tempo unit in words, for labels a screen reader speaks: "quarter", "dotted quarter", "eighth". */
export const tempoUnitWords = (mark: Pick<TempoMark, "unit" | "dots">): string =>
  (mark.dots >= 2 ? "double dotted " : mark.dots === 1 ? "dotted " : "") + (UNIT_WORD[mark.unit] ?? mark.unit);

/**
 * The written tempo and its unit. `bpm` counts the chart's own unit (dotted
 * quarter 64 for a 12/8 shuffle, not quarter 96), which is what the dock
 * shows, the slider moves and the per-chart settings store; playback
 * normalises to quarters itself.
 */
export interface ChartMeta { bpm: number; tempoGlyph: string; tempoUnit: string; ts: string; bars: number; author: string }

/** A level 1 or 2 chart opens with the counts and the drum names showing at every width, the way the reference render looks (M3-18). */
export const isBeginner = (chart: Chart): boolean => (chart.tags?.difficulty ?? 9) <= 2;

/** The settings a chart starts from before anything is saved for it: its own tempo, and the beginner rule for counts and names. The chart screen and the printed page read the same ones. */
export const chartDefaults = (chart: Chart, wide: boolean): ChartSettings => defaultSettings(chartMeta(chart).bpm, wide, isBeginner(chart));

export function chartMeta(chart: Chart): ChartMeta {
  const first = barContexts(chart)[0];
  const ts = first?.ts ?? chart.timeSignature ?? { num: 4, den: 4 };
  const mark = first?.tempo ?? { bpm: chart.tempo?.bpm ?? 100, unit: chart.tempo?.unit ?? "1/4", dots: chart.tempo?.dots ?? 0 };
  return {
    bpm: Math.round(mark.bpm),
    tempoGlyph: tempoGlyph(mark),
    tempoUnit: tempoUnitWords(mark),
    ts: `${ts.num}/${ts.den}`,
    bars: chart.bars.length,
    author: chart.author?.trim() || "Bar Line",
  };
}

/** The muted second line of a library row, without the difficulty dots. */
export function libraryLine(chart: Chart): string[] {
  const t = chart.tags ?? {};
  const parts: string[] = [];
  if (t.feel) parts.push(FEEL_LABEL[t.feel] ?? capitalize(t.feel));
  if (t.subdivision) parts.push(SUBDIVISION_LABEL[t.subdivision] ?? capitalize(t.subdivision));
  const meta = chartMeta(chart);
  parts.push(`${meta.tempoGlyph} ${meta.bpm}`);
  // The word a teacher says ("level 2 work"); the taxonomy's labels belong in a legend or the finder.
  if (t.difficulty) parts.push(`Level ${t.difficulty}`);
  return parts;
}
