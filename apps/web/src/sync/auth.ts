import type { SyncUser } from "./backend";

/**
 * Sign-in as the app sees it. The six-digit code sent by email is the primary
 * path; the link in the same email is the fallback and is completed by
 * `completeLinkSignIn` before the router runs. Implemented for Supabase in
 * `supabaseBackend.ts` and in memory by `FakeAuthBackend` for tests.
 */
export type AuthUser = SyncUser;

export interface AuthBackend {
  /** The signed-in user, or null. Never throws; unreachable means null. */
  getUser(): Promise<AuthUser | null>;
  /**
   * Asks the server for a fresh access token, whatever the local clock says
   * about the old one. Null means the session cannot be renewed: the backend
   * drops its local copy without firing onChange, and the caller ends the
   * sign-in and tells the user why. Throws SyncError("offline") when the
   * server could not be reached, so a dead network is never mistaken for a
   * dead session.
   */
  refresh(): Promise<AuthUser | null>;
  /** Emails a six-digit code (and a link) to the address. Creates the account on first use. */
  requestCode(email: string): Promise<void>;
  /** Exchanges the code for a session. Throws SyncError("unauthorized") on a wrong or expired code. */
  verifyCode(email: string, code: string): Promise<AuthUser>;
  /** Ends the session on this device only. Local data stays. */
  signOut(): Promise<void>;
  /** Fires with the user after sign-in, null after sign-out or expiry. Returns the unsubscribe function. */
  onChange(listener: (user: AuthUser | null) => void): () => void;
  /** Deletes the account and every row it owns, then signs out. Local data stays. */
  deleteAccount(): Promise<void>;
}

/** Where main.tsx leaves a one-line message for the account screen to show once, for example after an expired link. */
export const SIGNIN_NOTICE_KEY = "barline.signin.notice";
export const LINK_EXPIRED_MESSAGE = "That link has expired. Ask for a new code.";

/**
 * True when the page URL carries a sign-in link's tokens, or the error a
 * failed link redirects back with; both must be handled before the hash
 * router reads the URL. The flow is implicit, so there is no `code` to
 * exchange; the fragment holds either tokens or an error.
 */
export function hasLinkSignIn(url: string): boolean {
  return /[#&?](access_token|refresh_token|token_hash)=/.test(url) || linkError(url) !== null;
}

/** The error code a failed sign-in link put in the fragment (`otp_expired`, `access_denied`), or null when there is none. */
export function linkError(url: string): string | null {
  const at = url.indexOf("#");
  if (at === -1) return null;
  // A hash route may sit in front ("#/account&error=..."); it is skipped, the rest reads as a query string.
  const params = new URLSearchParams(url.slice(at + 1).replace(/^\/[^&]*&?/, ""));
  return params.get("error_code") ?? params.get("error");
}
