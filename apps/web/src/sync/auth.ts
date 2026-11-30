import type { Clock, StorageLike } from "../settings";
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
  /** The session's access token for a call to the Bar Line API, or null when signed out. Never throws. */
  accessToken(): Promise<string | null>;
}

/** Where main.tsx leaves a one-line message for the account screen to show once, for example after an expired link. */
export const SIGNIN_NOTICE_KEY = "barline.signin.notice";
export const LINK_EXPIRED_MESSAGE = "That link has expired. Ask for a new code.";
/** Shown when a sign-in link arrives on a device that never asked for a code: the link was made for someone else, or for another device. */
export const LINK_NOT_REQUESTED_MESSAGE = "That link was not requested on this device. Ask for a code here.";

/** Leaves a one-line message for the account screen to show once. Never throws; without session storage the form shows without the note. */
export function leaveSigninNotice(message: string): void {
  try {
    sessionStorage.setItem(SIGNIN_NOTICE_KEY, message);
  } catch {
    /* no session storage: the form still shows, without the note */
  }
}

/** Where the "check your email" step is kept, so an installed app evicted while the user reads mail comes back to the code form. */
export const SIGNIN_KEY = "barline.signin.v1";
/** How long a sent code is worth waiting for. The server's expiry matches it; a stale form is worse than asking again. */
export const CODE_TTL_MS = 10 * 60_000;

/** The record under `SIGNIN_KEY`: which address a code went to, and when. */
export interface PendingSignIn { email: string; codeSentAt: number }

/**
 * The pending sign-in this device asked for, or null when there is none, it
 * is older than `CODE_TTL_MS`, or the record is unreadable. Read by the
 * controller to bring back the code form after a reload, and by the adapter
 * to decide whether a sign-in link may be completed here at all: a link that
 * arrives on a device that never asked for a code was made for someone else.
 */
export function readPendingSignIn(storage: StorageLike | null | undefined, clock: Clock = Date.now): PendingSignIn | null {
  if (!storage) return null;
  try {
    const raw = storage.getItem(SIGNIN_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const { email, codeSentAt } = parsed as { email?: unknown; codeSentAt?: unknown };
    if (typeof email !== "string" || !email || typeof codeSentAt !== "number" || !Number.isFinite(codeSentAt)) return null;
    const age = clock() - codeSentAt;
    return age >= 0 && age < CODE_TTL_MS ? { email, codeSentAt } : null;
  } catch {
    return null;
  }
}

/** Records or clears the pending sign-in. Never throws; without storage the step lives in memory only. */
export function writePendingSignIn(storage: StorageLike | null | undefined, pending: PendingSignIn | null): void {
  if (!storage) return;
  try {
    if (pending) storage.setItem(SIGNIN_KEY, JSON.stringify(pending));
    else storage.removeItem(SIGNIN_KEY);
  } catch {
    /* the step lives in memory only */
  }
}

/** What completing a sign-in link came to. */
export type LinkSignInResult =
  /** The tokens were exchanged for a session (or the client tried and the link had expired: the device is simply signed out). */
  | "completed"
  /** This device never asked for a code, or asked too long ago: the tokens were not touched and no session exists. */
  | "not_requested";

/**
 * Every parameter a sign-in redirect can carry, from the query string and the
 * fragment alike. PKCE answers in the query (`?code=`), the implicit flow
 * answered in the fragment, and Supabase puts a failed link's error in
 * whichever half the flow uses. Reading both means the flow can change without
 * this having to.
 */
function redirectParams(url: string): URLSearchParams {
  const params = new URLSearchParams();
  const hashAt = url.indexOf("#");
  const queryAt = url.indexOf("?");
  if (queryAt !== -1 && (hashAt === -1 || queryAt < hashAt)) {
    const end = hashAt === -1 ? url.length : hashAt;
    for (const [k, v] of new URLSearchParams(url.slice(queryAt + 1, end))) params.set(k, v);
  }
  if (hashAt !== -1) {
    // A hash route may sit in front ("#/account&error=..."); it is skipped, the rest reads as a query string.
    for (const [k, v] of new URLSearchParams(url.slice(hashAt + 1).replace(/^\/[^&]*&?/, ""))) params.set(k, v);
  }
  return params;
}

/**
 * True when the page URL carries a sign-in link's answer, tokens, an
 * authorization code or the error a failed link redirects back with. All of
 * them must be handled before the hash router reads the URL. `[#&?]` in front
 * of `code` is what keeps `error_code=` from reading as one.
 */
export function hasLinkSignIn(url: string): boolean {
  return /[#&?](access_token|refresh_token|token_hash|code)=/.test(url) || linkError(url) !== null;
}

/** The error code a failed sign-in link came back with (`otp_expired`, `access_denied`), or null when there is none. */
export function linkError(url: string): string | null {
  const params = redirectParams(url);
  return params.get("error_code") ?? params.get("error");
}

/** Everything a sign-in redirect adds to a URL. Removed together, so none of it lingers in the address bar, the history or a referrer. */
const SIGNIN_PARAMS = [
  "code", "error", "error_code", "error_description",
  "access_token", "refresh_token", "token_hash", "token_type",
  "expires_in", "expires_at", "provider_token", "provider_refresh_token", "type",
];

/**
 * The query string with every sign-in parameter taken out, keeping anything
 * else that was there. Under PKCE the code arrives in the query rather than the
 * fragment, so stripping the hash is no longer enough to clean the address bar.
 */
export function withoutSignInParams(search: string): string {
  if (!search) return "";
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  for (const key of SIGNIN_PARAMS) params.delete(key);
  const rest = params.toString();
  return rest ? `?${rest}` : "";
}
