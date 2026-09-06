import { describe, it, expect } from "vitest";
import { supabaseEnv } from "./env";

describe("supabaseEnv", () => {
  it("returns both values when present", () => {
    expect(supabaseEnv({ VITE_SUPABASE_URL: "https://YOUR-PROJECT.supabase.co", VITE_SUPABASE_ANON_KEY: "sb_publishable_xxx" }))
      .toEqual({ url: "https://YOUR-PROJECT.supabase.co", anonKey: "sb_publishable_xxx" });
  });

  it("trims whitespace", () => {
    expect(supabaseEnv({ VITE_SUPABASE_URL: " https://YOUR-PROJECT.supabase.co ", VITE_SUPABASE_ANON_KEY: " sb_publishable_xxx\n" }))
      .toEqual({ url: "https://YOUR-PROJECT.supabase.co", anonKey: "sb_publishable_xxx" });
  });

  it("is null when either value is absent or blank", () => {
    expect(supabaseEnv({})).toBeNull();
    expect(supabaseEnv({ VITE_SUPABASE_URL: "https://YOUR-PROJECT.supabase.co" })).toBeNull();
    expect(supabaseEnv({ VITE_SUPABASE_ANON_KEY: "sb_publishable_xxx" })).toBeNull();
    expect(supabaseEnv({ VITE_SUPABASE_URL: "   ", VITE_SUPABASE_ANON_KEY: "sb_publishable_xxx" })).toBeNull();
    expect(supabaseEnv({ VITE_SUPABASE_URL: "https://YOUR-PROJECT.supabase.co", VITE_SUPABASE_ANON_KEY: "" })).toBeNull();
    // Vite exposes non-string flags on the same object; they never count as a value.
    expect(supabaseEnv({ VITE_SUPABASE_URL: true, VITE_SUPABASE_ANON_KEY: "sb_publishable_xxx" })).toBeNull();
  });

  it("reads import.meta.env by default and finds nothing in the test build", () => {
    expect(supabaseEnv()).toBeNull();
  });
});
