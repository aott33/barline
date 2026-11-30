import type { Chart } from "@barline/chart-schema";
import { validateChart } from "barline-engrave";
import schema from "@barline/chart-schema/schema";
import { validateRemoteChartSettings, validateRemoteFavourite, validateRemoteLastChart, validateRemotePracticeDay, validateRemotePreferences, type ChartSettingsRecord, type PreferencesRecord } from "../settings";
import type { FavouriteRecord, LastChartRecord, PracticeDayRecord, PrivateChartRecord } from "./backend";

/**
 * Validators for the record types the sync layer moves around. The same code
 * checks a row arriving from the database and an outbox entry read back from
 * localStorage: both are untrusted input. Every record type has a local
 * store in settings.ts, so every validator lives there and is reused here.
 */

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const isStamp = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0;

/** A chart settings record with its chart id, checked strictly; null when rejected. */
export function validateChartSettingsRecord(value: unknown): ChartSettingsRecord | null {
  if (!isRecord(value) || !isId(value.chartId)) return null;
  const record = validateRemoteChartSettings(value);
  return record ? { ...record, chartId: value.chartId } : null;
}

export function validatePreferencesRecord(value: unknown): PreferencesRecord | null {
  return validateRemotePreferences(value);
}

export function validateLastChartRecord(value: unknown): LastChartRecord | null {
  return validateRemoteLastChart(value);
}

export function validateFavouriteRecord(value: unknown): FavouriteRecord | null {
  return validateRemoteFavourite(value);
}

export function validatePracticeDayRecord(value: unknown): PracticeDayRecord | null {
  return validateRemotePracticeDay(value);
}

/** The most characters a chart title may have, the same bound as the `charts` table. */
export const CHART_TITLE_MAX = 120;

/**
 * Whether a value has the shape of a chart document: the required fields of
 * the schema, and bars made of voices made of event lists, deep enough that
 * the engraver's validator can walk it without throwing. Everything finer
 * (durations, drums, articulations) is the validator's job.
 */
export function looksLikeChart(value: unknown): value is Chart {
  if (!isRecord(value)) return false;
  if (value.schemaVersion !== "1.0" || !isId(value.id) || !isId(value.title) || !Array.isArray(value.bars)) return false;
  const shaped = value.bars.every((bar) =>
    isRecord(bar) && Array.isArray(bar.voices) && bar.voices.every((voice) => isRecord(voice) && Array.isArray(voice.events) && voice.events.every(isRecord)));
  return shaped && withinBounds(value as unknown as Chart);
}

/*
 * The schema's own numbers, read from the schema so they cannot drift. The
 * client does not run a JSON Schema validator (M3-29), and the nine rules bound
 * bars and events but not a meter, a tuplet ratio, a tempo or a duration. A
 * link is anonymous input: a bar of thirty million beats balanced by a tuplet
 * passed every rule in no time and then ran the engraver for three minutes
 * before it overflowed the stack (the general review's first finding). These
 * are the bounds the API would refuse; the client refuses them too.
 */
type Defs = {
  duration: { enum: string[] };
  timeSignature: { properties: { num: { minimum: number; maximum: number }; den: { enum: number[] } } };
  tempo: { properties: { bpm: { maximum: number }; dots: { maximum: number } } };
  tuplet: { properties: { tuplet: { properties: { actual: { minimum: number; maximum: number }; normal: { minimum: number; maximum: number } } } } };
  event: { properties: { dots: { maximum: number } } };
  note: { properties: { art: { items: { enum: string[] } }; velocity: { minimum: number; maximum: number } } };
  bar: { properties: { dynamic: { enum: string[] }; repeatEnd: { minimum: number }; ending: { minimum: number } } };
  voice: { properties: { stem: { enum: string[] } } };
};
const DEFS = (schema as unknown as { $defs: Defs }).$defs;
const DURATIONS = new Set(DEFS.duration.enum);
const ARTS = new Set(DEFS.note.properties.art.items.enum);
const DYNAMICS = new Set(DEFS.bar.properties.dynamic.enum);
const STEMS = new Set(DEFS.voice.properties.stem.enum);
const DENS = new Set(DEFS.timeSignature.properties.den.enum);
const { minimum: NUM_MIN, maximum: NUM_MAX } = DEFS.timeSignature.properties.num;
const BPM_MAX = DEFS.tempo.properties.bpm.maximum;
const TEMPO_DOTS_MAX = DEFS.tempo.properties.dots.maximum;
const EVENT_DOTS_MAX = DEFS.event.properties.dots.maximum;
const { actual: ACTUAL, normal: NORMAL } = DEFS.tuplet.properties.tuplet.properties;
const { minimum: VEL_MIN, maximum: VEL_MAX } = DEFS.note.properties.velocity;

const intIn = (v: unknown, min: number, max: number): boolean => typeof v === "number" && Number.isInteger(v) && v >= min && v <= max;
const optional = (v: unknown, ok: (x: unknown) => boolean): boolean => v === undefined || ok(v);

function tempoOk(t: unknown): boolean {
  if (!isRecord(t)) return false;
  return typeof t.bpm === "number" && Number.isFinite(t.bpm) && t.bpm > 0 && t.bpm <= BPM_MAX
    && optional(t.unit, (u) => typeof u === "string" && DURATIONS.has(u))
    && optional(t.dots, (d) => intIn(d, 0, TEMPO_DOTS_MAX));
}
function timeSignatureOk(ts: unknown): boolean {
  if (!isRecord(ts)) return false;
  return intIn(ts.num, NUM_MIN, NUM_MAX) && typeof ts.den === "number" && DENS.has(ts.den)
    && optional(ts.beaming, (b) => Array.isArray(b) && b.length <= NUM_MAX && b.every((n) => intIn(n, 1, NUM_MAX)));
}
function eventOk(e: Record<string, unknown>): boolean {
  if (typeof e.dur !== "string" || !DURATIONS.has(e.dur)) return false;
  if (!optional(e.dots, (d) => intIn(d, 0, EVENT_DOTS_MAX))) return false;
  if (e.notes !== undefined) {
    if (!Array.isArray(e.notes)) return false;
    for (const n of e.notes) {
      if (!isRecord(n) || typeof n.drum !== "string" || !/^[a-z][a-zA-Z0-9]*$/.test(n.drum)) return false;
      if (!optional(n.art, (a) => Array.isArray(a) && a.every((x) => typeof x === "string" && ARTS.has(x)))) return false;
      if (!optional(n.sticking, (s) => s === "R" || s === "L")) return false;
      if (!optional(n.velocity, (v) => intIn(v, VEL_MIN, VEL_MAX))) return false;
    }
  }
  return true;
}
function withinBounds(chart: Chart): boolean {
  const c = chart as unknown as Record<string, unknown>;
  if (!optional(c.tempo, tempoOk) || !optional(c.timeSignature, timeSignatureOk)) return false;
  for (const bar of chart.bars as unknown as Record<string, unknown>[]) {
    if (!optional(bar.tempo, tempoOk) || !optional(bar.timeSignature, timeSignatureOk)) return false;
    if (!optional(bar.dynamic, (d) => typeof d === "string" && DYNAMICS.has(d))) return false;
    if (!optional(bar.repeatEnd, (n) => intIn(n, DEFS.bar.properties.repeatEnd.minimum, 1_000))) return false;
    if (!optional(bar.ending, (n) => intIn(n, DEFS.bar.properties.ending.minimum, 100))) return false;
    for (const voice of bar.voices as Record<string, unknown>[]) {
      if (typeof voice.stem !== "string" || !STEMS.has(voice.stem)) return false;
      for (const item of voice.events as Record<string, unknown>[]) {
        if (isRecord(item.tuplet)) {
          const t = item.tuplet;
          if (!intIn(t.actual, ACTUAL.minimum, ACTUAL.maximum) || !intIn(t.normal, NORMAL.minimum, NORMAL.maximum)) return false;
          if (typeof t.base !== "string" || !DURATIONS.has(t.base)) return false;
          if (!Array.isArray(item.events) || !item.events.every((e) => isRecord(e) && !("tuplet" in e) && eventOk(e))) return false;
        } else if (!eventOk(item)) return false;
      }
    }
  }
  return true;
}

/**
 * A private chart record as it arrives from the database, an outbox entry
 * or, in M3-3, the local store: checked strictly, the document run through
 * the same eight rules the API applies, and null when anything is off. A
 * chart the engraver cannot even walk is rejected rather than thrown on.
 */
export function validatePrivateChartRecord(value: unknown): PrivateChartRecord | null {
  if (!isRecord(value)) return null;
  const { id, title, chart, rightsSource, updatedAt, deletedAt } = value;
  if (!isId(id) || id.length > 64) return null;
  if (typeof title !== "string" || title.length < 1 || title.length > CHART_TITLE_MAX) return null;
  if (rightsSource !== "original" && rightsSource !== "imported") return null;
  if (!isStamp(updatedAt)) return null;
  if (deletedAt !== null && deletedAt !== undefined && !isStamp(deletedAt)) return null;
  if (!looksLikeChart(chart) || chart.id !== id) return null;
  if (chart.rights && (chart.rights.status !== "private" || chart.rights.source !== rightsSource)) return null;
  try {
    if (validateChart(chart).length > 0) return null;
  } catch {
    return null;
  }
  return { id, title, chart, rightsSource, updatedAt, deletedAt: deletedAt ?? null };
}

/**
 * A value as a string that does not depend on the order of an object's keys,
 * so a chart that went through the database (jsonb reorders keys) compares
 * equal to the copy this device holds. Only used to tell "the same chart"
 * from "a different chart"; the order of an array is content and is kept.
 */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (isRecord(value)) {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value ?? null) ?? "null";
}

/**
 * Whether two private chart records say the same thing, the write stamp
 * aside: the same title, rights source, deletion state and document. The
 * device uses it to leave the stamp alone when a save changes nothing, and
 * the sync engine to adopt the account's stamp instead of pushing the same
 * chart again.
 */
export function samePrivateChartContent(a: PrivateChartRecord, b: PrivateChartRecord): boolean {
  return a.id === b.id && a.title === b.title && a.rightsSource === b.rightsSource
    && (a.deletedAt === null) === (b.deletedAt === null) && canonical(a.chart) === canonical(b.chart);
}
