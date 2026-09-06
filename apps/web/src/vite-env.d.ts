/// <reference types="vite/client" />

/** Public build-time values. All optional: without the two Supabase values the account layer is absent and the app runs signed out; without the API URL, chart sync is off and My charts stays on the device. */
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_BARLINE_API_URL?: string;
}
