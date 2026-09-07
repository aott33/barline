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

## Sync engine review (slice 2, 2026-09-06)
- Layout: engine.ts (pure), controller.ts (state machine, injected clock/timers/events), useAccount.ts (singleton hook), supabaseBackend.ts (only supabase-js importer, library imported inside a function; adapter module itself sits in the main chunk, that is fine). boundary.test.ts enforces both import rules.
- Recurring hazard: async `run()` captures `state.user` once and never re-checks after awaits. Any user switch mid-flight (other tab, quick sign out and in) can push user A's outbox through user B's session. Ask for a generation counter plus an adapter-side userId check on every push.
- The 401 "refresh" is `auth.getUser()` = `getSession()`, which only refreshes when the local clock says expired. A server-side reject with a locally valid token loops in backoff. Want an explicit refresh() on AuthBackend.
- Server clamps updated_at to now+5min; a device clock further ahead re-pushes the same record on every pull because local stays "newer". Content-equal records should adopt the remote stamp, not push.
- ChartScreen save effects re-save after a remote apply; saveSettings notifies "local" even when nothing changed, so every remote apply echoes one push. Skip notify when the stamp was kept.
- Controller UI state (email, code_sent) is memory only; iOS kills the PWA while the user reads mail. Persist the code step.
- Library `continueFrom` is memoised on [charts] only; remote prefs never refresh the Continue card.
- Test harness pattern worth reusing: fakeTime with advance() firing timers in order and settling microtasks; fake backends with call logs so "zero network calls" is a real assertion.

## Practice history review (slice 4, 2026-09-06)
- Practice days are merge-not-LWW and the table is a plain upsert target, so the client's view of the account row must be complete before any push. Anything that lets the client miss a remote row (cursor race, midnight day mismatch, quota failure on apply) becomes a destructive overwrite on the server, not a stale view. Review every pull path with that lens.
- Timestamp cursors on `synced_at = now()` (transaction start, visible at commit) miss rows committed after a concurrent pull that already advanced past their stamp. Want an overlap window on the client (`since - 60s`), cheap because the merge is idempotent. The FakeSyncBackend assigns syncedAt at commit (monotonic tick), so it cannot show this race; give it a way to backdate.
- max() per counter undercounts when two devices practiced the same chart on the same day from a common base; correct answer is per-device sub-rows (device_id in the PK, sum on read). Decide before the migration is applied, since the PK changes.
- SettingsChange for practice should carry the day; the controller reading "today" from its own clock breaks at midnight.
- Migration files are pasted into the hosted SQL editor by hand: check `if exists` guards and a `migration repair` note in docs/accounts-setup.md. pgTAP cannot run here (no Docker); count plan() by grepping `^select (is|lives_ok|throws_ok|ok|bag_eq)\(`.
