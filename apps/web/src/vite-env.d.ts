/// <reference types="vite/client" />

/** The release number from package.json, put in by the build (vite.config.ts). The menu footer shows it. */
declare const __BARLINE_VERSION__: string;

/** Public build-time values. All optional: without the two Supabase values the account layer is absent and the app runs signed out; without the API URL, chart sync is off and My charts stays on the device. */
interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  readonly VITE_BARLINE_API_URL?: string;
}
