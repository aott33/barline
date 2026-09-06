import type { LoopRange } from "../playback";
import { validateRemoteChartSettings, validateRemotePreferences, type ChartSettingsRecord, type PreferencesRecord } from "../settings";
import type { FavouriteRecord, PracticeSessionRecord } from "./backend";

/**
 * Validators for the record types the sync layer moves around. The same code
 * checks a row arriving from the database and an outbox entry read back from
 * localStorage: both are untrusted input. Chart settings and preferences reuse
 * the validators in settings.ts; favourites and practice sessions have no
 * local store yet, so their rules live here.
 */

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0;
const isTimestamp = (v: unknown): v is number => isNum(v) && v >= 0;

/** A chart settings record with its chart id, checked strictly; null when rejected. */
export function validateChartSettingsRecord(value: unknown): ChartSettingsRecord | null {
  if (!isRecord(value) || !isId(value.chartId)) return null;
  const record = validateRemoteChartSettings(value);
  return record ? { ...record, chartId: value.chartId } : null;
}

export function validatePreferencesRecord(value: unknown): PreferencesRecord | null {
  return validateRemotePreferences(value);
}

export function validateFavouriteRecord(value: unknown): FavouriteRecord | null {
  if (!isRecord(value)) return null;
  const { chartId, favourite, updatedAt } = value;
  if (!isId(chartId) || typeof favourite !== "boolean" || !isTimestamp(updatedAt)) return null;
  return { chartId, favourite, updatedAt };
}

/** A loop kept as it was written; sessions are history, so the bars are not bounded against the chart. */
function loopOf(v: unknown): LoopRange | null {
  if (!isRecord(v) || !isNum(v.a) || !isNum(v.b)) return null;
  const loop: LoopRange = { a: v.a, b: v.b };
  if (isNum(v.aBeat)) loop.aBeat = v.aBeat;
  if (isNum(v.bBeat)) loop.bBeat = v.bBeat;
  return loop;
}

export function validatePracticeSessionRecord(value: unknown): PracticeSessionRecord | null {
  if (!isRecord(value)) return null;
  const { id, chartId, startedAt, endedAt, passes, bpmStart, bpmEnd, loop, deviceId } = value;
  if (!isId(id) || !isId(chartId)) return null;
  if (!isTimestamp(startedAt) || !isTimestamp(endedAt) || endedAt < startedAt) return null;
  if (!isNum(passes) || passes < 0 || !isNum(bpmStart) || !isNum(bpmEnd)) return null;
  return {
    id, chartId, startedAt, endedAt, passes, bpmStart, bpmEnd,
    loop: loop === null || loop === undefined ? null : loopOf(loop),
    deviceId: typeof deviceId === "string" && deviceId ? deviceId : null,
  };
}
