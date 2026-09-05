import type { Chart } from "@barline/chart-schema";
import { barContexts } from "barline-engrave";
import teacher from "@barline/chart-schema/fixtures/teacher-beats.chart.json";
import ghost from "@barline/chart-schema/fixtures/example-ghost-groove.chart.json";

/**
 * The library. To add a chart, import its JSON and append it here; the
 * library screen, filters and routing are all driven from this array.
 */
export const CHARTS: Chart[] = [teacher as Chart, ghost as Chart];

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

/** Case-insensitive filter over title, subtitle, author, genre and techniques; `kind` is a tag kind or "all". */
export function filterCharts(charts: Chart[], query: string, kind: string): Chart[] {
  const q = query.trim().toLowerCase();
  return charts.filter((c) => {
    if (kind !== "all" && c.tags?.kind !== kind) return false;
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
