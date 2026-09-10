/**
 * Rebuild the link preview image, `apps/web/public/og.png`.
 *
 *   pnpm og
 *
 * The image is what every messaging app and search result shows when someone
 * sends a Bar Line link, so it is the first notation most people ever see from
 * us. It used to be made by hand, which is how it came to say "practise" while
 * every other line in the app says "practice": there was no source to fix, only
 * a PNG. This script is the source now.
 *
 * The bar is bar 1 of the teacher's lesson sheet, engraved by the same engraver
 * the app uses, so the preview cannot drift from what the app draws. The words
 * and the palette come from the landing page. Chromium rasterises the page at
 * exactly the 1200 by 630 the Open Graph tags declare.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { engrave, toSvg } from "../src/index";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const FIXTURE = join(ROOT, "packages", "chart-schema", "fixtures", "teacher-beats.chart.json");
const OUT = join(ROOT, "apps", "web", "public", "og.png");

/** The Open Graph size the meta tags promise. Changing it means changing them too. */
const WIDTH = 1200;
const HEIGHT = 630;

/** From apps/web/src/styles.css: --bg, --text, --text-muted, --ink, --accent, --font-title. */
const BG = "#141A22";
const TEXT = "#E6EAF0";
const MUTED = "#9AA7B6";
const INK = "rgba(230, 234, 240, 0.92)";
const ACCENT = "#F5A524";
const SERIF = "Georgia, 'Times New Roman', Times, serif";
const SANS = "system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif";

/** The one line under the wordmark. It says practice, the way the page title and the app itself do. */
const TAGLINE = "Drum charts to read, loop and practice, written the way a teacher writes them.";

/** Playwright's Chromium, which this environment installs; a local Chrome does as well. */
const CHROMIUM = [
  "/opt/pw-browsers/chromium-1194/chrome-linux/chrome",
  "/opt/pw-browsers/chromium/chrome-linux/chrome",
  "/usr/bin/chromium",
  "/usr/bin/google-chrome",
].find((p) => existsSync(p));

function page(): string {
  const chart = JSON.parse(readFileSync(FIXTURE, "utf8"));
  const bar = { ...chart, bars: [chart.bars[0]] };
  const e = engrave(bar, { width: 980, counts: true, labels: true, barNumbers: false });
  // No paper: the staff sits on the page's own dark ground rather than a white card.
  const svg = toSvg(e.shapes, e.width, e.height, { ink: INK, paper: null, fontSerif: SERIF, fontSans: SANS });
  return `<!doctype html><meta charset="utf-8"><style>
  html, body { margin: 0; padding: 0; }
  body { width: ${WIDTH}px; height: ${HEIGHT}px; background: ${BG}; color: ${TEXT}; font-family: ${SANS};
         display: flex; flex-direction: column; justify-content: center; box-sizing: border-box; padding: 0 96px; }
  h1 { font-family: ${SERIF}; font-style: italic; font-weight: 400; font-size: 74px; line-height: 1.1; margin: 0 0 32px; }
  /* One line at this size and this padding. Anything larger wraps, and a wrapped tagline reads as an accident. */
  p { color: ${MUTED}; font-size: 25px; line-height: 1.35; margin: 0 0 40px; white-space: nowrap; }
  .stage { display: flex; justify-content: center; }
  .rule { height: 3px; background: ${ACCENT}; margin-top: 40px; }
  </style>
  <h1>Bar Line</h1><p>${TAGLINE}</p>
  <div class="stage">${svg}</div>
  <div class="rule"></div>`;
}

const dir = mkdtempSync(join(tmpdir(), "barline-og-"));
try {
  const html = join(dir, "og.html");
  writeFileSync(html, page());
  if (!CHROMIUM) throw new Error("No Chromium found. Set one of the paths in CHROMIUM, or run this where Playwright's Chromium is installed.");
  execFileSync(CHROMIUM, [
    "--headless",
    "--disable-gpu",
    "--no-sandbox",
    "--hide-scrollbars",
    "--force-device-scale-factor=1",
    `--window-size=${WIDTH},${HEIGHT}`,
    `--screenshot=${OUT}`,
    `file://${html}`,
  ], { stdio: "pipe" });
  console.log(`${OUT}: ${WIDTH}x${HEIGHT}`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
