import type { Chart } from "@barline/chart-schema";
import { validateChart } from "barline-engrave";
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
 * The most characters the editor lets a teacher write in a chart's notes: the
 * drum-coach's ruling for a line read once at setup, two lines growing to
 * three on a phone. A cap on writing, not on reading: a catalogue chart's
 * paragraph runs to 800 characters and arrives by link untouched.
 */
export const CHART_NOTES_MAX = 200;

/**
 * Whether a value has the shape of a chart document: the required fields of
 * the schema, and bars made of voices made of event lists, deep enough that
 * the engraver's validator can walk it without throwing. Everything finer
 * (durations, drums, articulations) is the validator's job.
 */
export function looksLikeChart(value: unknown): value is Chart {
  if (!isRecord(value)) return false;
  if (value.schemaVersion !== "1.0" || !isId(value.id) || !isId(value.title) || !Array.isArray(value.bars)) return false;
  return value.bars.every((bar) =>
    isRecord(bar) && Array.isArray(bar.voices) && bar.voices.every((voice) => isRecord(voice) && Array.isArray(voice.events) && voice.events.every(isRecord)));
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
