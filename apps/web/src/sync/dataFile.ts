import type { BarMeter } from "../chart/loop";
import { applyRemoteChart, listMyChartRecords } from "../myCharts";
import { applyRemoteChartSettings, applyRemoteFavourite, applyRemoteLastChart, applyRemotePracticeDay, applyRemotePreferences, listChartRecords, listFavouriteRecords, listPracticeDays, readDeviceId, readLastChartRecord, readPreferencesRecord, validateRemoteChartSettings, validateRemoteFavourite, validateRemoteLastChart, validateRemotePracticeDay, validateRemotePreferences, type Clock, type StorageLike } from "../settings";
import type { PrivateChartRecord, SyncSnapshot } from "./backend";
import { validatePrivateChartRecord } from "./records";

/**
 * The barline-data.json file: what Download my data writes and Import my
 * data reads. Its shape is `SyncSnapshot`, the same whether it came from the
 * account or from the stores on a signed-out device, so a file made either
 * way restores either way. The drummer's own charts ride along in `charts`,
 * whole records, so a download is a backup of the charts as well as the
 * settings.
 *
 * Importing applies the file's records to the local stores exactly as a
 * pull from the account would: every record goes through the storage
 * validators, latest write wins per record (an older or identical copy is
 * skipped), and practice rows merge by the practice-day rule, with rows of
 * other devices stored beside this device's own. Records that changed are
 * announced with source "import", so an open screen re-reads them and,
 * signed in, the sync queue sends them. Rows of other devices are announced
 * as "remote" and not queued: a pull from the cursor cannot show whether the
 * account's copy is larger, so they wait for the next full pull, which
 * uploads them merged like any local row the account did not return.
 */

/** A parsed file whose containers are the right shape; the records inside are still unchecked. */
export interface DataFile {
  preferences: unknown;
  lastChart: unknown;
  chartSettings: unknown[];
  favourites: unknown[];
  practiceDays: unknown[];
  /** Absent in a file written before My charts; read as an empty list. */
  charts: unknown[];
}

/** What Download my data writes: a sync snapshot with the drummer's own charts beside it. */
export interface DataSnapshot extends SyncSnapshot {
  charts: PrivateChartRecord[];
}

export interface ImportOptions {
  /**
   * The bar meter of a chart in the library, or null for a chart this build
   * does not know. With a meter the loop is bounded by the chart's bars and
   * dropped when outside, as loading does; without one the loop is checked
   * for shape only and bounded when the chart is next opened, which is how a
   * record pulled from the account is treated. Absent means no chart is known.
   */
  meterOf?: (chartId: string) => BarMeter | null;
  clock?: Clock;
}

/** How many records were written and how many were not: invalid, older than what is here, or already here. */
export interface ImportResult { imported: number; skipped: number }

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Everything the stores on this device hold, in the file's shape. Signed out, this is what Download my data writes. */
export function exportLocalData(storage: StorageLike | null | undefined): DataSnapshot {
  return {
    preferences: readPreferencesRecord(storage),
    lastChart: readLastChartRecord(storage),
    chartSettings: listChartRecords(storage),
    favourites: listFavouriteRecords(storage),
    practiceDays: listPracticeDays(storage),
    practiceCursor: null,
    charts: listMyChartRecords(storage),
  };
}

/**
 * The file's text as a data file, or null when it is not one: not JSON, not
 * an object, or missing the three record lists. The single records may be
 * absent (read as null) so a hand-trimmed file still imports.
 */
export function parseDataFile(text: string): DataFile | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const { preferences, lastChart, chartSettings, favourites, practiceDays, charts } = parsed;
  if (!Array.isArray(chartSettings) || !Array.isArray(favourites) || !Array.isArray(practiceDays)) return null;
  return { preferences: preferences ?? null, lastChart: lastChart ?? null, chartSettings, favourites, practiceDays, charts: Array.isArray(charts) ? charts : [] };
}

/**
 * Writes a data file into the local stores. Returns null when the text is
 * not a data file, otherwise how many records were imported and skipped. A
 * skipped record is invalid, older than the copy already here, or says what
 * is already here. Never throws.
 */
export function importDataFile(storage: StorageLike | null | undefined, text: string, options: ImportOptions = {}): ImportResult | null {
  const file = parseDataFile(text);
  if (!file) return null;
  const clock = options.clock ?? Date.now;
  const meterOf = options.meterOf ?? (() => null);
  const own = readDeviceId(storage);
  const result: ImportResult = { imported: 0, skipped: 0 };
  const tally = (written: boolean) => { written ? result.imported++ : result.skipped++; };

  if (file.preferences !== null) {
    const r = validateRemotePreferences(file.preferences);
    tally(!!r && applyRemotePreferences(storage, r, clock, { source: "import" }));
  }
  if (file.lastChart !== null) {
    const r = validateRemoteLastChart(file.lastChart);
    tally(!!r && applyRemoteLastChart(storage, r, { source: "import" }));
  }
  for (const raw of file.chartSettings) {
    const chartId = isRecord(raw) && typeof raw.chartId === "string" && raw.chartId ? raw.chartId : null;
    const r = chartId ? validateRemoteChartSettings(raw, meterOf(chartId) ?? undefined) : null;
    tally(!!r && !!chartId && applyRemoteChartSettings(storage, { ...r, chartId }, clock, { source: "import" }));
  }
  for (const raw of file.favourites) {
    const r = validateRemoteFavourite(raw);
    tally(!!r && applyRemoteFavourite(storage, r, { source: "import" }));
  }
  for (const raw of file.charts) {
    const r = validatePrivateChartRecord(raw);
    tally(!!r && applyRemoteChart(storage, r, { source: "import" }));
  }
  for (const raw of file.practiceDays) {
    const r = validateRemotePracticeDay(raw);
    // This device's own rows go up like a local pass would; another device's rows wait for a full pull, which merges them with the account's copy.
    tally(!!r && applyRemotePracticeDay(storage, r, { source: own !== null && r.deviceId === own ? "import" : "remote" }));
  }
  return result;
}

/** The one-line result shown on the account screen. */
export function importSummary(result: ImportResult): string {
  return `Imported ${result.imported} ${result.imported === 1 ? "record" : "records"}, ${result.skipped} skipped.`;
}

/** The line shown when the file could not be read as a data file. */
export const NOT_A_DATA_FILE = "That file is not a Bar Line export.";
