import type { Chart } from "@barline/chart-schema";
import type { PhotoReading } from "../photo/reading";
import type { ChartRecord, ChartSettingsRecord, FavouriteRecord, LastChartRecord, PracticeDayRecord, PreferencesRecord } from "../settings";

/**
 * The seam between the app and whatever stores account data. Everything
 * outside `supabaseBackend.ts` depends on this interface and is tested with
 * `FakeSyncBackend`. Record shapes mirror the six tables in
 * supabase/migrations (0001, 0002 and 0004), in the app's own terms:
 * camelCase, and times as milliseconds since the epoch (the adapter converts).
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
   * device that pulls often is not sent every day ever practiced each time.
   * Null or absent means all of them: the first pull after a sign-in. The
   * adapter widens the window a little (rows whose `synced_at` is up to a
   * minute before the cursor come back too), because `synced_at` is the
   * server's transaction start time and a row appears only at commit; the
   * merge is idempotent, so re-seeing a row costs nothing.
   */
  practiceSince?: number | null;
}

/**
 * One row of `charts` (migration 0004): a chart the account owns. `chart` is
 * the document itself, checked against the chart types and the eight rules
 * on arrival (`validatePrivateChartRecord`). `deletedAt` set means the owner
 * deleted it; the row stays so every device learns of the deletion. Written
 * only through the API, which validates first; read straight from the
 * database under row-level security.
 */
export interface PrivateChartRecord {
  /** Client-generated UUID, the same as `chart.id`. */
  id: string;
  /** 1 to 120 characters, the same as `chart.title` when saved from the editor. */
  title: string;
  chart: Chart;
  rightsSource: "original" | "imported";
  updatedAt: number;
  deletedAt: number | null;
}

/** What one `listCharts` call returns: the rows, and the cursor for the next call, as the practice pull does. */
export interface PrivateChartList {
  charts: PrivateChartRecord[];
  /** The server time (`synced_at`) of the newest row returned, or null when none was. */
  cursor: number | null;
  /** True when the table answered with `PULL_LIMIT` rows and may hold more. */
  truncated?: boolean;
}

/** The signed-in user, or null. */
export interface SyncUser {
  id: string;
  email: string | null;
}

/** Why a call failed, in the terms the queue rules use: offline and busy retry, 401 refreshes, forbidden drops and reports. */
export type SyncErrorKind = "offline" | "unauthorized" | "forbidden" | "busy" | "signed_out" | "unknown";

/** Statuses that mean try again in a moment rather than never: a timeout and a rate limit. */
const RETRYABLE_STATUSES: readonly number[] = [408, 429];

/**
 * The one rule turning an HTTP status into a queue decision, shared by the
 * Supabase adapter, the API path and the fake so they cannot drift apart.
 * They did drift once: the chart path dropped any 4xx but 401 while the five
 * database paths only knew 401 and 403, so the row cap trigger's 400 fell
 * through to "retry forever" and an account at its cap blocked its own queue
 * permanently while showing an ordinary waiting state.
 *
 * No status at all is the network, so offline. 401 is a token to refresh. A
 * timeout or a rate limit is the server asking for a moment, so it waits and
 * is never dropped, because dropping a rate-limited write loses it silently.
 * Every other 4xx is this device's own mistake, which no amount of retrying
 * will fix: dropped and reported. 5xx waits.
 */
export function httpErrorKind(status: number | undefined): SyncErrorKind {
  if (!status) return "offline";
  if (status === 401) return "unauthorized";
  if (RETRYABLE_STATUSES.includes(status)) return "busy";
  if (status >= 400 && status < 500) return "forbidden";
  return "unknown";
}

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

  /**
   * Private charts. Writes go through the Bar Line API, which runs the schema
   * and the eight rules and sets the owner from the token; reads come
   * straight from the database under row-level security. `chartSyncEnabled`
   * is false when the build has no API URL (`VITE_BARLINE_API_URL`): My
   * charts then stays on the device, and the two write methods throw
   * SyncError("unknown") without a network call.
   */
  chartSyncEnabled(): boolean;
  /** The named user's charts, deleted ones included, synced after `since` (server time, milliseconds) when given. Refused when the session belongs to someone else. */
  listCharts(userId: string, since?: number | null): Promise<PrivateChartList>;
  /**
   * Validates and stores one chart under the user the token names. The API
   * answers 401 for a bad or expired token (kind "unauthorized": refresh and
   * retry), 422 for a chart that fails validation and 409 for an id another
   * account holds or an account at its cap (kind "forbidden": dropped and
   * reported, since the device validated before queueing), and no answer for
   * the network (kind "offline").
   */
  pushChart(record: PrivateChartRecord, token: string): Promise<void>;
  /** Soft-deletes the chart under the user the token names. 404 (not this account's) is kind "forbidden": dropped, nothing to retry. */
  deleteChart(id: string, token: string): Promise<void>;

  /**
   * Photo import (M3-121), on for the accounts the API lists while it is
   * tested. `photoAccess` is the probe: true for an account on the list,
   * false for the unknown-route 404 everyone else gets, and a thrown
   * SyncError for anything that is not an answer. `readPhoto` sends one
   * photo (base64, JPEG or PNG) and hands back the reading the editor builds
   * the chart from, validated on arrival like every reply; the API's plain
   * sentence for a sheet it would not hand over arrives as kind "forbidden"
   * with the sentence as the message, a rate limit as "busy". `checkChart`
   * is the API's validator on a chart this side built, the second of the
   * two validators a draft passes before it is shown.
   */
  photoAccess(token: string): Promise<boolean>;
  readPhoto(image: string, mediaType: PhotoMediaType, token: string): Promise<PhotoReading>;
  checkChart(chart: Chart, token: string): Promise<boolean>;

  /**
   * Whether the account the token names pays to write (M3-52). Nothing is
   * withheld by it in 2.0; the signed-in card shows one line when it is true.
   *
   * A reply that is not the flag throws rather than answering false, and so
   * does every failure. "This account is free" and "we could not ask" are
   * different facts, and the story that enforces a free number reads the
   * difference, so a false must only ever mean the API said false.
   */
  entitlement(token: string): Promise<boolean>;
}

/** The two image types the reader takes. */
export type PhotoMediaType = "image/jpeg" | "image/png";
