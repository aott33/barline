import { validateRemoteChartSettings, validateRemoteFavourite, validateRemoteLastChart, validateRemotePracticeDay, validateRemotePreferences, type ChartSettingsRecord, type PreferencesRecord } from "../settings";
import type { FavouriteRecord, LastChartRecord, PracticeDayRecord } from "./backend";

/**
 * Validators for the record types the sync layer moves around. The same code
 * checks a row arriving from the database and an outbox entry read back from
 * localStorage: both are untrusted input. Every record type has a local
 * store in settings.ts, so every validator lives there and is reused here.
 */

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const isId = (v: unknown): v is string => typeof v === "string" && v.length > 0;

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
