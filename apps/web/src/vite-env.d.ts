/// <reference types="vite/client" />

/** Public build-time values. Both are optional: when either is missing the account layer is absent and the app runs signed out. */
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
}
