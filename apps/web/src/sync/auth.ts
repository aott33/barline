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

/** True when the page URL carries a sign-in link's tokens, which must be handled before the hash router reads the URL. */
export function hasLinkSignIn(url: string): boolean {
  return /[#&?](access_token|refresh_token|code|token_hash)=/.test(url);
}
