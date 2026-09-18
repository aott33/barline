import { describe, expect, it } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

/**
 * The head of `index.html`, which no screen renders and no other test reads.
 * It is what a search engine sees before any JavaScript runs, and it went wrong
 * quietly: the only icon a crawler could fetch was a 32 pixel PNG under Google's
 * floor, behind an inlined data URI it could not fetch at all, so the result for
 * the site carried the browser's own globe (found by the owner, 18 September
 * 2026). These are the facts that broke it, pinned.
 */
const root = (p: string) => fileURLToPath(new URL(`../${p}`, import.meta.url));
const html = readFileSync(root("index.html"), "utf8");
const links = [...html.matchAll(/<link\b[^>]*>/g)].map((m) => m[0]);
const attr = (tag: string, name: string) => tag.match(new RegExp(`${name}="([^"]*)"`))?.[1];
const icons = links.filter((l) => attr(l, "rel")?.split(/\s+/).includes("icon"));

describe("the head a crawler reads", () => {
  it("says the name in full, in the title and as the site name", () => {
    expect(html).toContain("<title>Bar Line: drum charts to read, loop and practice</title>");
    expect(attr(html.match(/<meta property="og:site_name"[^>]*>/)![0], "content")).toBe("Bar Line");
    expect(attr(html.match(/<link rel="canonical"[^>]*>/)![0], "href")).toBe("https://barline.io/");
  });

  it("offers every icon as a file a crawler can fetch, never inlined", () => {
    expect(icons.length).toBeGreaterThan(0);
    for (const tag of [...icons, ...links.filter((l) => attr(l, "rel") === "apple-touch-icon")]) {
      const href = attr(tag, "href")!;
      expect(href, tag).toMatch(/^\/[\w.-]+$/);
      expect(existsSync(root(`public${href}`)), href).toBe(true);
    }
  });

  it("keeps the fallback file at the root, holding squares at Google's floor of 48 and no smaller", () => {
    expect(icons.some((l) => attr(l, "href") === "/favicon.ico")).toBe(true);
    const ico = readFileSync(root("public/favicon.ico"));
    expect(ico.readUInt16LE(2)).toBe(1); // an icon, not a cursor
    const count = ico.readUInt16LE(4);
    expect(count).toBeGreaterThan(0);
    for (let i = 0; i < count; i++) {
      const entry = 6 + i * 16;
      const side = ico[entry] || 256;
      expect(side % 48, `${side} is not a multiple of 48`).toBe(0);
      // Each image is a PNG, the container every current decoder reads.
      const offset = ico.readUInt32LE(entry + 12);
      expect([...ico.subarray(offset, offset + 4)]).toEqual([0x89, 0x50, 0x4e, 0x47]);
    }
  });

  it("declares a raster icon no smaller than that floor, for anything that will not take the SVG", () => {
    const raster = icons.filter((l) => attr(l, "type") === "image/png");
    expect(raster.length).toBeGreaterThan(0);
    for (const tag of raster) {
      const side = Number(attr(tag, "sizes")!.split("x")[0]);
      expect(side % 48, `${side} is not a multiple of 48`).toBe(0);
    }
  });
});
