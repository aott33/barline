import { useEffect, useSyncExternalStore } from "react";
import type { Chart } from "@barline/chart-schema";
import { supabaseEnv } from "../env";
import type { PhotoReading } from "../photo/reading";
import type { PhotoMediaType } from "./backend";
import { safeStorage } from "../settings";
import type { AuthUser } from "./auth";
import type { DataSnapshot } from "./dataFile";
import { READ_SHEET_OFFLINE, createAccountController, type AccountController } from "./controller";
import { supabaseServices } from "./supabaseBackend";

/**
 * The account as screens see it. One hook, one controller behind it. The
 * screens never import the Supabase client or the sync engine; they read this
 * state and call these actions. Playback code never imports this file.
 *
 * Status meanings:
 * - unavailable: no Supabase configuration in the environment; sign-in is hidden.
 * - signed_out: sign-in available, nobody signed in.
 * - sending: a code was requested and the email is on its way.
 * - code_sent: waiting for the user to type the six-digit code.
 * - verifying: the code is being checked.
 * - signed_in: a user is signed in; `sync` says what the engine is doing.
 */
export type AccountStatus = "unavailable" | "signed_out" | "sending" | "code_sent" | "verifying" | "signed_in";

/** off: signed out. idle: everything pushed. syncing: a flush is running. offline: waiting for the network. error: the last flush failed and will retry. */
export type SyncStatus = "off" | "idle" | "syncing" | "offline" | "error";

export interface AccountState {
  status: AccountStatus;
  user: AuthUser | null;
  /** The address typed on the sign-in form, kept while the code is entered. */
  email: string;
  /** When the last code was sent (milliseconds since the epoch), while one is pending; the screen counts the resend cooldown from it. Null otherwise. */
  codeSentAt: number | null;
  /** A short sentence for the user, or null. Cleared by the next action. */
  error: string | null;
  sync: SyncStatus;
  /** When the last successful flush finished, milliseconds since the epoch, or null. */
  lastSyncedAt: number | null;
  /** Whether the drummer's own charts go to the account: signed in on a build that has the API address. Absent means no (M3-21). */
  chartSync?: boolean;
  /**
   * Whether this account may photograph a sheet (M3-121): the API's answer to
   * the probe, asked once per sign-in when a screen that could offer the
   * control asks for it. Held in memory only, never in storage or the data
   * file, and absent until asked, so every other account renders no control
   * and reads no word about it.
   */
  photoImport?: boolean;
  /**
   * Whether this account pays to write (M3-52). Asked at sign-in and again on
   * Sync now. Nothing is withheld by it in 2.0: the signed-in card shows one
   * line when it is true, and that is the whole of it.
   *
   * Absent means not asked, or asked and not answered, which is not the same
   * as false and is not to be read as it. The story that enforces a free
   * number reads the difference, and it is the one place where getting it
   * wrong bills somebody. Held in memory only, never in storage or the data
   * file, and absent signed out, where there is no account to ask about.
   */
  paid?: boolean;
  /**
   * Set while an account has just signed in and has not yet said what to do
   * with the data saved here: keep it and upload it, or start fresh from the
   * account. Asked when a different account than the one this device
   * remembers signs in (`previousAccountId` names it), and when the first
   * account ever signs in on a device that already holds chart settings,
   * favourites or practice (`previousAccountId` is null). Sync stays off
   * until `keepLocalData` or `startFresh` is called. Null otherwise.
   */
  handover: { previousAccountId: string | null } | null;
}

export interface AccountActions {
  setEmail(email: string): void;
  requestCode(): Promise<void>;
  verifyCode(code: string): Promise<void>;
  /** Back from the code form to the email form. */
  cancelCode(): void;
  signOut(): Promise<void>;
  /** For a shared kit: removes the account-synced stores from this device (chart settings, preferences, last chart, favourites, practice and the drummer's own charts) and the user's queued writes, keeps the device-only record, then signs out. */
  signOutAndClear(): Promise<void>;
  /** Deletes the account and signs out. Resolves true when the account is gone, false when it is still there (the state carries the message). */
  deleteAccount(): Promise<boolean>;
  /** Everything the account holds, for the user to download as JSON, the drummer's own charts included; signed out (or before the handover choice), everything the stores on this device hold, in the same shape. */
  downloadData(): Promise<DataSnapshot>;
  /** Push the outbox and pull now, for example when the account screen opens. Never throws. */
  syncNow(): Promise<void>;
  /** Answers the handover: keep the data saved on this device and upload it, then sync as usual. Does nothing when no handover is pending. */
  keepLocalData(): Promise<void>;
  /** Answers the handover: clear the account-synced data on this device, keep the device-only settings, then pull from the account. Does nothing when no handover is pending. */
  startFresh(): Promise<void>;
  /** Asks the API once per sign-in whether this account may photograph a sheet, and sets `photoImport`. False signed out, on a build without the API, or when the API cannot be asked. */
  photoAccess(): Promise<boolean>;
  /**
   * Asks the API whether this account pays to write, and sets `paid`. Once per
   * sign-in, when a screen that shows the answer asks; `refresh` asks again,
   * which is what Sync now does. Undefined signed out, on a build without the
   * API, while the shared-device question is pending, or when the API could
   * not be asked, and a failure never answers false. Never throws.
   */
  entitlement(refresh?: boolean): Promise<boolean | undefined>;
  /** Sends one photo and hands back the reading, or the one line to show. Never throws. */
  readSheet(image: string, mediaType: PhotoMediaType): Promise<ReadSheetResult>;
  /** The API's validator on a chart built here: true or false when it answered, null when it could not be asked. Never throws. */
  checkChart(chart: Chart): Promise<boolean | null>;
}

export type ReadSheetResult = { ok: true; reading: PhotoReading } | { ok: false; line: string };

/** The line for a reading that never reached the API, defined beside the controller that says it. */
export { READ_SHEET_OFFLINE } from "./controller";

export const UNAVAILABLE: AccountState = { status: "unavailable", user: null, email: "", codeSentAt: null, error: null, sync: "off", lastSyncedAt: null, handover: null };

const noop = async () => {};
const NO_ACTIONS: AccountActions = {
  setEmail: () => {},
  requestCode: noop,
  verifyCode: noop,
  cancelCode: () => {},
  signOut: noop,
  signOutAndClear: noop,
  deleteAccount: async () => false,
  downloadData: async () => ({ preferences: null, lastChart: null, chartSettings: [], favourites: [], practiceDays: [], practiceCursor: null, charts: [] }),
  syncNow: noop,
  keepLocalData: noop,
  startFresh: noop,
  photoAccess: async () => false,
  entitlement: async () => undefined,
  readSheet: async () => ({ ok: false, line: READ_SHEET_OFFLINE }),
  checkChart: async () => null,
};

/** The one controller for the page, made on first use; null when the environment has no Supabase values. */
let singleton: AccountController | null | undefined;

function controller(): AccountController | null {
  if (singleton === undefined) {
    const env = supabaseEnv();
    if (env) {
      const { auth, data } = supabaseServices(env);
      singleton = createAccountController({ auth, data, storage: safeStorage() });
    } else {
      singleton = null;
    }
  }
  return singleton;
}

const subscribeNothing = () => () => {};
const readUnavailable = () => UNAVAILABLE;

/**
 * The account as one state and a set of actions. Cheap on every render: the
 * controller is a plain object made once, and nothing touches the Supabase
 * client until the first effect asks for the stored session, which loads the
 * client only when a session was stored. Without configuration the state is
 * "unavailable" and nothing at all is created.
 */
export function useAccount(): [AccountState, AccountActions] {
  const c = controller();
  const state = useSyncExternalStore(c ? c.subscribe : subscribeNothing, c ? c.getState : readUnavailable, c ? c.getState : readUnavailable);
  useEffect(() => {
    c?.start();
  }, [c]);
  return [state, c ? c.actions : NO_ACTIONS];
}
