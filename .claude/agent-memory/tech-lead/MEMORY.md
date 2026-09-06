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

## Accounts and sync (architecture review, 2026-09-06)
- The FastAPI service resolves the schema by walking four parents up from validate.py, so it cannot be deployed outside the monorepo without a BARLINE_SCHEMA_PATH override and a startup check. It is not needed until private charts (slice 5).
- The local settings store has no per-record timestamps; add updatedAt and bump the storage keys to v2 before any sync work. Latest write wins needs it.
- Sign-in: prefer the six-digit code over the magic link on phones (the link opens in the mail app's browser, not the installed PWA, and the hash router would parse tokens in the fragment).
- Every public table: enable and force RLS, four verb policies with using and with check, revoke from anon, in the creating migration; a test queries pg_tables and pg_policies.
