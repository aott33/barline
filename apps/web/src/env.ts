/**
 * Typed access to the public build-time values the account layer needs.
 *
 * Only `VITE_` values are ever read here; they are public by design and
 * end up in the browser bundle. Secrets never come through this module.
 */
export interface SupabaseEnv {
  url: string;
  anonKey: string;
}

/** The shape of `import.meta.env`, kept loose so tests can pass a plain object. */
export type EnvLike = Record<string, string | boolean | undefined>;

const text = (v: unknown): string => (typeof v === "string" ? v.trim() : "");

/**
 * The Supabase URL and publishable key, or null when either is absent or blank.
 * Null means "no account layer": the app runs signed out and makes no network calls.
 */
export function supabaseEnv(env: EnvLike = import.meta.env as EnvLike): SupabaseEnv | null {
  const url = text(env.VITE_SUPABASE_URL);
  const anonKey = text(env.VITE_SUPABASE_ANON_KEY);
  if (!url || !anonKey) return null;
  return { url, anonKey };
}
