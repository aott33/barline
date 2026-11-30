import { describe, it, expect } from "vitest";
import { barlineApiUrl, supabaseEnv } from "./env";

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

describe("barlineApiUrl", () => {
  it("returns the URL without a trailing slash, or null when absent or blank", () => {
    expect(barlineApiUrl({ VITE_BARLINE_API_URL: "https://api.example/" })).toBe("https://api.example");
    expect(barlineApiUrl({ VITE_BARLINE_API_URL: " https://api.example " })).toBe("https://api.example");
    expect(barlineApiUrl({})).toBeNull();
    expect(barlineApiUrl({ VITE_BARLINE_API_URL: "  " })).toBeNull();
    expect(barlineApiUrl({ VITE_BARLINE_API_URL: true })).toBeNull();
    expect(barlineApiUrl()).toBeNull(); // the test build sets nothing: chart sync is off
  });
});
