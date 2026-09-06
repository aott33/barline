import type { LoopRange } from "../playback";
import type { ChartRecord, ChartSettingsRecord, FavouriteRecord, PreferencesRecord } from "../settings";

/**
 * The seam between the app and whatever stores account data. Everything
 * outside `supabaseBackend.ts` depends on this interface and is tested with
 * `FakeSyncBackend`. Record shapes mirror the four tables in
 * supabase/migrations/0001_accounts.sql, in the app's own terms: camelCase,
 * and times as milliseconds since the epoch (the adapter converts).
 */

export type { ChartRecord, PreferencesRecord };
/** One row of `chart_settings`: the account record for a chart, plus which chart. Defined beside the local store so the bridge can build it. */
export type { ChartSettingsRecord };

/** One row of `favourites`. Removal is `favourite: false`, not row deletion, so it syncs like any write. Defined beside the local store, like chart settings. */
export type { FavouriteRecord };

/** One row of `practice_sessions`. Append-only; the client makes the id so a retry is idempotent. */
export interface PracticeSessionRecord {
  id: string;
  chartId: string;
  startedAt: number;
  endedAt: number;
  passes: number;
  bpmStart: number;
  bpmEnd: number;
  loop: LoopRange | null;
  deviceId: string | null;
}

/** Everything the account holds for one user, as one pull returns it. */
export interface SyncSnapshot {
  preferences: PreferencesRecord | null;
  chartSettings: ChartSettingsRecord[];
  favourites: FavouriteRecord[];
  practiceSessions: PracticeSessionRecord[];
}

/** The signed-in user, or null. Enough for slice 1; the auth flow arrives in slice 2. */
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
 * Every push names the user the records belong to, as the outbox entries
 * carry it. The backend compares it with the session it holds at the moment
 * of the call and throws SyncError("signed_out") when they differ, so a
 * user switch during an in-flight flush can never file one user's writes
 * under another's account.
 */
export interface SyncBackend {
  /** The signed-in user, or null. Never throws; unreachable means null. */
  currentUser(): Promise<SyncUser | null>;
  /** Every record the signed-in user owns. */
  pullAll(): Promise<SyncSnapshot>;
  pushPreferences(record: PreferencesRecord, userId: string): Promise<void>;
  pushChartSettings(records: readonly ChartSettingsRecord[], userId: string): Promise<void>;
  pushFavourites(records: readonly FavouriteRecord[], userId: string): Promise<void>;
  /** Appends sessions by id; a session already stored is left as it is. */
  appendPracticeSessions(records: readonly PracticeSessionRecord[], userId: string): Promise<void>;
}
