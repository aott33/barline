import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

/**
 * Signed out is the complete product and playback never waits on the
 * network. Nothing under src/playback may import the sync module, and only
 * the adapter may import the Supabase client.
 */
function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const src = join(__dirname, "..");

describe("module boundaries", () => {
  it("nothing under playback/ imports sync", () => {
    const offenders = walk(join(src, "playback")).filter((f) => /\.(ts|tsx)$/.test(f) && readFileSync(f, "utf8").includes("sync/"));
    expect(offenders).toEqual([]);
  });

  it("only sync/supabaseBackend.ts imports @supabase/supabase-js", () => {
    const offenders = walk(src)
      .filter((f) => /\.(ts|tsx)$/.test(f) && !f.endsWith("boundary.test.ts") && readFileSync(f, "utf8").includes("@supabase/supabase-js"))
      .map((f) => f.slice(src.length + 1));
    expect(offenders).toEqual(["sync/supabaseBackend.ts"]);
  });
});
