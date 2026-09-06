import type { AuthUser } from "./auth";
import type { SyncSnapshot } from "./backend";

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
  /** A short sentence for the user, or null. Cleared by the next action. */
  error: string | null;
  sync: SyncStatus;
  /** When the last successful flush finished, milliseconds since the epoch, or null. */
  lastSyncedAt: number | null;
}

export interface AccountActions {
  setEmail(email: string): void;
  requestCode(): Promise<void>;
  verifyCode(code: string): Promise<void>;
  /** Back from the code form to the email form. */
  cancelCode(): void;
  signOut(): Promise<void>;
  deleteAccount(): Promise<void>;
  /** Everything the account holds, for the user to download as JSON. */
  downloadData(): Promise<SyncSnapshot>;
  /** Push the outbox and pull now, for example when the account screen opens. Never throws. */
  syncNow(): Promise<void>;
}

export const UNAVAILABLE: AccountState = { status: "unavailable", user: null, email: "", error: null, sync: "off", lastSyncedAt: null };

const noop = async () => {};
const NO_ACTIONS: AccountActions = {
  setEmail: () => {},
  requestCode: noop,
  verifyCode: noop,
  cancelCode: () => {},
  signOut: noop,
  deleteAccount: noop,
  downloadData: async () => ({ preferences: null, chartSettings: [], favourites: [], practiceSessions: [] }),
  syncNow: noop,
};

/**
 * Placeholder until the account controller lands: reports "unavailable" so
 * the screens hide sign-in. The real implementation keeps this signature.
 */
export function useAccount(): [AccountState, AccountActions] {
  return [UNAVAILABLE, NO_ACTIONS];
}
