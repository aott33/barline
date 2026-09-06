import type { ChartRecord, ChartSettingsRecord, FavouriteRecord, LastChartRecord, PracticeDayRecord, PreferencesRecord } from "../settings";

/**
 * The seam between the app and whatever stores account data. Everything
 * outside `supabaseBackend.ts` depends on this interface and is tested with
 * `FakeSyncBackend`. Record shapes mirror the five tables in
 * supabase/migrations (0001 and 0002), in the app's own terms: camelCase,
 * and times as milliseconds since the epoch (the adapter converts).
 */

export type { ChartRecord, PreferencesRecord };
/** One row of `chart_settings`: the account record for a chart, plus which chart. Defined beside the local store so the bridge can build it. */
export type { ChartSettingsRecord };

/** One row of `favourites`. Removal is `favourite: false`, not row deletion, so it syncs like any write. Defined beside the local store, like chart settings. */
export type { FavouriteRecord };

/** One row of `practice_days`: one chart, one local calendar day, one device. Two copies of the same row merge by the practice-day rule; rows of different devices are summed for display. Defined beside the local store. */
export type { PracticeDayRecord };

/** The `last_chart` row: the chart opened last, with its own stamp. Defined beside the local store. */
export type { LastChartRecord };

/** Everything the account holds for one user, as one pull returns it. */
export interface SyncSnapshot {
  preferences: PreferencesRecord | null;
  lastChart: LastChartRecord | null;
  chartSettings: ChartSettingsRecord[];
  favourites: FavouriteRecord[];
  /** Every practice day, or only those synced after the cursor the pull was given. */
  practiceDays: PracticeDayRecord[];
  /**
   * The server time (`synced_at`, as milliseconds) of the newest practice day
   * in this pull, to hand back as the next pull's cursor; null when the pull
   * returned no practice days, in which case the caller keeps its cursor.
   */
  practiceCursor: number | null;
  /**
   * True when some table answered with `PULL_LIMIT` rows, which is the most a
   * single request returns: the account may hold more, and applying a part
   * of it would make the device push its own copies over rows it never saw.
   * The controller treats it as a sync error instead of applying anything.
   */
  truncated?: boolean;
}

/**
 * The most rows one pull request asks for per table, the same as the API's
 * page size, so the adapter can tell a full page from a short one. The row
 * caps in migration 0003 (2000 chart settings, 2000 favourites, 20000
 * practice days) are above it on purpose: a device only ever pulls all
 * practice days once, at sign-in, and by cursor afterwards.
 */
export const PULL_LIMIT = 1000;

/** What a pull may leave out. */
export interface PullOptions {
  /**
   * Only practice days synced after this server time (milliseconds), so a
   * device that pulls often is not sent every day ever practised each time.
   * Null or absent means all of them: the first pull after a sign-in. The
   * adapter widens the window a little (rows whose `synced_at` is up to a
   * minute before the cursor come back too), because `synced_at` is the
   * server's transaction start time and a row appears only at commit; the
   * merge is idempotent, so re-seeing a row costs nothing.
   */
  practiceSince?: number | null;
}

/** The signed-in user, or null. */
export interface SyncUser {
  id: string;
  email: string | null;
}

/** Why a call failed, in the terms the queue rules use: offline retries, 401 refreshes, 403 drops and reports. */
export type SyncErrorKind = "offline" | "unauthorized" | "forbidden" | "signed_out" | "unknown";

export class SyncError extends Error {
  constructor(public readonly kind: SyncErrorKind, message: string, public readonly status?: number) {
    super(message);
    this.name = "SyncError";
  }
}

/**
 * Every push, and the pull, names the user the records belong to, as the
 * outbox entries carry it. The backend compares it with the session it holds
 * at the moment of the call and throws SyncError("signed_out") when they
 * differ, so a user switch during an in-flight flush can never file one
 * user's writes under another's account, nor apply another user's rows to
 * this device.
 *
 * Pushes are plain upserts, practice days included: the merge with what the
 * account already holds happens on the device before the push (pull, merge,
 * push the merged row), so the backend needs no merge of its own.
 */
export interface SyncBackend {
  /** The signed-in user, or null. Never throws; unreachable means null. */
  currentUser(): Promise<SyncUser | null>;
  /** Every record the named user owns, practice days from the cursor on when one is given. Refused when the session belongs to someone else. */
  pullAll(userId: string, options?: PullOptions): Promise<SyncSnapshot>;
  pushPreferences(record: PreferencesRecord, userId: string): Promise<void>;
  pushLastChart(record: LastChartRecord, userId: string): Promise<void>;
  pushChartSettings(records: readonly ChartSettingsRecord[], userId: string): Promise<void>;
  pushFavourites(records: readonly FavouriteRecord[], userId: string): Promise<void>;
  pushPracticeDays(records: readonly PracticeDayRecord[], userId: string): Promise<void>;
}
