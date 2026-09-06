import type { Chart } from "@barline/chart-schema";
import { barContexts } from "barline-engrave";
/**
 * The library: every chart file under packages/chart-schema/fixtures, including
 * the catalogue folder, picked up at build time. Drop a validated *.chart.json
 * in there and it appears here; the library screen, filters and routing are
 * all driven from this array. Sorted by difficulty, then title.
 */
const files = import.meta.glob<Chart>("../../../packages/chart-schema/fixtures/**/*.chart.json", { eager: true, import: "default" });

export function sortCharts(charts: Chart[]): Chart[] {
  return [...charts].sort((a, b) => (a.tags?.difficulty ?? 9) - (b.tags?.difficulty ?? 9) || a.title.localeCompare(b.title));
}

export const CHARTS: Chart[] = sortCharts(Object.values(files));

/** When a chart was last practised: its latest practice day and when that day's last pass completed. */
export interface LastPractice { day: string; lastAt: number }

/**
 * The "Recently practised" order: charts practised most recently first (by
 * day, then by the last pass within the day), and charts never practised after
 * them in the order they came. The sort is stable, so the default order holds
 * among charts with no history.
 */
export function sortByRecentPractice(charts: Chart[], latest: ReadonlyMap<string, LastPractice>): Chart[] {
  return [...charts].sort((a, b) => {
    const la = latest.get(a.id), lb = latest.get(b.id);
    if (la && lb) return lb.day.localeCompare(la.day) || lb.lastAt - la.lastAt;
    return la ? -1 : lb ? 1 : 0;
  });
}

export const findChart = (charts: Chart[], id: string): Chart | undefined => charts.find((c) => c.id === id);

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

export interface ChartMeta { bpm: number; ts: string; bars: number; author: string }

export function chartMeta(chart: Chart): ChartMeta {
  const first = barContexts(chart)[0];
  const ts = first?.ts ?? chart.timeSignature ?? { num: 4, den: 4 };
  return {
    bpm: Math.round(first?.bpm ?? chart.tempo?.bpm ?? 100),
    ts: `${ts.num}/${ts.den}`,
    bars: chart.bars.length,
    author: chart.author?.trim() || "Barline",
  };
}

/** The muted second line of a library row, without the difficulty dots. */
export function libraryLine(chart: Chart): string[] {
  const t = chart.tags ?? {};
  const parts: string[] = [];
  if (t.feel) parts.push(FEEL_LABEL[t.feel] ?? capitalize(t.feel));
  if (t.subdivision) parts.push(SUBDIVISION_LABEL[t.subdivision] ?? capitalize(t.subdivision));
  parts.push(`♩ ${chartMeta(chart).bpm}`);
  return parts;
}
