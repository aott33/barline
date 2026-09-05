# tech-lead memory

## Environment
- No rasteriser is on PATH. Headless Chromium lives under /opt/pw-browsers/ (chromium-1194/chrome-linux/chrome, run with --no-sandbox). Render a fixture with `pnpm render` in packages/engrave, then rasterise the SVG with a small playwright-core script.
- Reference renders live in docs/renders and are regenerated from the fixtures at 420 (beginner beats) and 760 (two-voice groove) px with counts and labels.

## Recurring patterns to watch
- Helpers in apps/web re-deriving what the engraver already exposes (used drums vs Engraved.drums, loop clamping in two places). Prefer the engraver's API.
- Engraver tests that select glyphs by magic geometry (rx, w, h, font size) break on any glyph retune; prefer ShapeKind tags or exported constants.
- The playback transport is framework-free and tested with an injected clock; new scheduler paths (loop change mid-play, rate change during count-in) need a test each.

## Decisions
- Golden SVG snapshots change only with a visual review of both fixtures at 390 and 860 px and an explanation in the commit body.
- The engraver may return a page wider than the requested width; the web chart view sizes its SVG from Engraved.width and the surface scrolls horizontally.
