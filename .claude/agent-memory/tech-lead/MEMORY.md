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

## Editor grid model (M3-60 two voices, 2026-09-07)
- Recurring bug shape: an editing op in apps/web/src/editor/grid.ts rebuilds the Grid literally (`swapHatRow` returns `{ rows, bars }`) and silently drops any field added later. Every new Grid field needs a "every editing op preserves it" test over the exported ops, not one test per op.
- The hat-row substitution (hihat -> ride when the chart plays ride) lives only in `gridFromChart`. Anything that unions `EDITOR_ROWS`/`editorRows()` back into `grid.rows` re-adds an empty hihat row to a ride chart and kills `swapHatRow` (which no-ops when both rows are present). Add only the row you mean.
- `inStaffOrder` takes chart meta for kit staffPosition overrides; the editing ops (`setVoicing`, `swapHatRow`) call it with `{}` or nothing, so a custom-kit chart can be reordered by editing. Grid ops have no meta; thread it or keep the existing order.
- Rest-spelling changes in `eventsOf` apply to both voicings. The module header rule (grid.ts, "an empty beat is one quarter rest, never a half rest joining two beats") is the contract; changing it changes how already-saved one-voice charts round-trip, which shows up as "Changes not saved" on reopen.
- Voicing is derived from the chart on read, not stored: one choice per chart, refused when bars disagree. docs/barline-chart-model.md already had the up=hands/down=feet convention, so two voices in the editor is not a schema change.
- Golden SVGs cover only teacher-beats and example-ghost-groove. Respelling catalogue fixtures to match the editor's writer has no visual coverage, and the chart's own `notes` prose can end up describing the old spelling (the bossa still says "a dotted quarter and an eighth"). Check the prose and render the fixture.

## Editor second cut review (M3-5, M3-14, 2026-09-08)
- Probe harness that works: a vitest config in the scratchpad with `root: apps/web` and `include` pointing at absolute probe paths, run from apps/web with `pnpm exec vitest run --config <that file>`. Import grid.ts and charts.ts by absolute path. Census of CHARTS through roundTrip takes one second.
- Repeat invariants live in three places that must agree: grid.ts `passages`/`repeatAllowed`, validate.ts rule 6 (orphan end tolerated on bar 0 only), and playback.ts `expandRepeats` (a second repeatStart inside an open passage is ignored). Tests pinned the happy paths; the holes were deleteBar's guard and open (unclosed) starts, which repeatAllowed ignores.
- Every grid op that rewrites all bars (setTimeSignature, swapHatRow, setVoicing) must decide what to do with `extra.timeSignature` and `extra.tempo`; a bar-level meter left in extra after a chart-level meter change writes an invalid chart.
- The tempo rule for meter changes is "keep the number" only for the default unit; a chart read with unit 1/8 gets its speed changed by a meter switch.
- Catalogue fixtures live in packages/chart-schema/fixtures/catalogue/ (subdirectory); grep the parent recursively.
- Hostile-body probes for the API: an in-process `TestClient` script in the scratchpad (nested arrays, a 63 KB chart of invalid events, non-object bodies) gives CPU and reply size per request in seconds, no server needed.
- `engrave` is worse than quadratic in bar count (1000 bars 0.7 s, 2000 bars 4.4 s, 4000 bars 55 s), so any new arrival path for charts needs a bar cap before a byte cap. Rule 9 (200 bars, 64 events a voice, string caps) is that cap on both sides since the second security review.

## General app review before 1.0 (2026-09-08)
- The service worker is fine as configured: vite-plugin-pwa forces skipWaiting/clientsClaim only for `injectRegister: "auto"` (dist/index.js ~875), and this app uses "script". The `self.skipWaiting()` in dist/sw.js is inside the SKIP_WAITING message handler nothing posts. Do not re-investigate.
- Hostile-chart probe (scratchpad vitest config with root apps/web, results appended to a file because an OOM kills the worker's console): the client shape check plus nine rules accepts `timeSignature.num` 3e7 with a tuplet `normal` 7.5e6 (rule 1 balances), and `engrave` then runs 190 s before a stack overflow; 3e8 OOMs. Also accepted: dur "1/3", stem "sideways", art "nonsense", bpm 0 and negative. Rule 9 caps bars and events, not the meter, the tuplet ratio, dots or bpm. That is the case for M3-29 (or a bounds pass in `looksLikeChart`). There is no React error boundary anywhere in apps/web.
- Compound meter probe (noop kit + fakeClock): 12/8 at dotted quarter 64 gives a 12-click count-in at 313 ms and 12 clicks a bar; 6/8 gives 6 and 6; `beatGroups` says 4 and 2. M3-65 is real and sits in playback.ts:45-47 (beats at 1/den) and transport.ts:364-365 (count-in ts.num).
- Two signed-in tabs: controller `persist()` writes the whole in-memory outbox, so the second tab's persist overwrites the first tab's queued entries; a practice row lost that way waits for a full pull (cursor pulls never push absent rows).
- Golden coverage today: teacher-beats at 420 and example-ghost-groove at 760 only. rhythm.test.ts walks every fixture through validateChart, nothing engraves every fixture.
- MAX_BARS in the editor is 8 (grid.ts:646), so rule 9 cannot invalidate an editor-made chart; M3-36's realistic triggers are the `schemaVersion === "1.0"` check in looksLikeChart, a future rule tightening, and an imported data file.
- The number 120 (title cap) lives in validate.ts LIMITS, records.ts CHART_TITLE_MAX and the schema; `sameLoop` exists three times (settings.ts, engine.ts, chart/loop.ts) with different treatment of an absent aBeat.
- Dead-export scan: loop over `^export (const|function|class)` per non-test file and grep the rest of src; a minute, worth repeating after big PRs.

## Feedback endpoint review (M3-93, 2026-09-08)
- `git diff HEAD~1 -- <pathspec>` and `git show HEAD -- <path>` return nothing in this harness for some files even with `-C`; take the full diff and grep for `^diff --git a/<file>`, or read the file.
- The API's `clean()` in feedback.py strips control chars but keeps \t \n \r, so any value placed on a `- Name: value` line can forge fact lines. Fact values need `" ".join(value.split())`.
- The in-memory RateWindow is per Vercel instance and never evicts keys; under load the effective limit is instances x 5. Cross-instance state without a DB: count recent issues with the label via the GitHub search API, or a Vercel WAF rate rule on the path.
- The honeypot only stops form scrapers; the JSON route is visible in the bundle, so a direct POST skips it. Say so in the module header rather than counting it as a defence.
- `noteError` keeps the engraver's thrown message (`unknown drum ${id}`, `bad duration ${s}`), which are chart field values, not private prose. Acceptable; watch new throws that interpolate titles or notes.

## Practice that counts review (1.1 first five, 2026-09-09)
- Practice pushes are one batch per flush and a 4xx (httpErrorKind: 400 -> forbidden -> drop) drops the whole batch and marks every key refused. Any client path that can write a row the DB checks refuse (seconds > 86400, passes > 10000) is therefore a "lose every queued practice row" bug, not a one-row bug. The client validator's `isCount` has no upper bound; the DB caps live only in 0003.
- vite-plugin-pwa `registerType: "autoUpdate"` with `injectRegister: "script"` still ships client/build/register.js, which reloads on workbox-window `activated` (isUpdate or isExternal). Anything the app adds on controllerchange is a second reload. skipWaiting/clientsClaim are forced only when injectRegister is "auto" or unset (dist/index.js:874).
- The generated sw.js does have the SKIP_WAITING message handler (dist/sw.js), so posting it from the page works; a plain reload does not activate a waiting worker, so a fallback reload lands back on the old build.
- Timer pattern: elapsed counted from a stored startedAt with no ceiling means a forgotten timer writes hours or days on the next open. Every "count from a timestamp" feature needs an abandonment cap and a per-row clamp.
- `PracticeDayRecord.lastAt` now means "last touched by anything" (tap, timer, pass) but `sumPracticeDays` still uses it to choose the last tempo across devices. Overloaded stamps: ask for a second field before the meaning drifts further.
- Hooks that take `now` from `useTimer` only advance while a timer runs; a chart screen held open with the wake lock across midnight keeps yesterday's `today`. Read the clock inside the hook.
- An AudioContext created inside a setInterval callback starts suspended on iOS; a chime at a timer target must be unlocked from the Start tap.

## Copy paths in myCharts.ts (M3-126, 2026-09-15)
- `copyChartDocument` / `copyMyChart` carry a `keep` mode ("catalogue" drops author, subtitle, notes, tags, x, stamps; "own" drops stamps only). Rights are always rewritten to `{ source: copiedSource(source), status: "private" }` and the record's `rightsSource` must equal `chart.rights.source` or records.ts:156 refuses the row, so "imported" survives any copy. Watch for callers passing `undefined, undefined, keep` positionally; an options object was asked for.

## Keep a copy card review (M3-22, 2026-09-15)
- Account state starts as `signed_out` (controller.ts SIGNED_OUT) and turns `signed_in` only after `start()`'s async `auth.getUser()`, which lazily imports the Supabase client. There is no "restoring" status. Anything gated on `account.status !== "signed_in"` at first render shows for a signed-in drummer on every cold load. The synchronous signal is `hasStoredSession(storage)` in sync/supabaseBackend.ts, used by firstRun.ts:33; gate first-paint UI on that too. Library.test.tsx mocks useAccount with a settled state, so it cannot catch this; set `AUTH_STORAGE_KEY` in localStorage with a signed_out state to test it.
- `saveJson` now lives in apps/web/src/saveFile.ts with `DATA_FILE_NAME`; the signed-out `downloadData()` (controller.ts:631) is `exportLocalData(storage)`, the same call KeepCopyCard makes. Download tests use `Object.assign(URL, {createObjectURL, revokeObjectURL})` plus a spy on `HTMLAnchorElement.prototype.click`; vitest isolates per file so the URL patch does not cross files. Watch for a download test that asserts only `blob.type` while its comment claims the contents.
- `practiceDaysHere` counts rows of every deviceId in the store, so "on this device" means "in this browser's store" once rows were pulled from an account and the drummer signed out without clearing.

## Own charts in the finder review (M3-9.2, 2026-09-15)
- The harness quirk is wider than pathspec diffs: `git diff HEAD`, `git diff-index -p HEAD` and `git show HEAD:<path>` all came back empty or stale while `--stat` worked, and the "uncommitted" tree turned out to be committed as HEAD mid-review. Always confirm with `git log -1` and `git hash-object <file>` against `git ls-tree HEAD <file>`, then diff `git cat-file -p <parent blob>` against `<head blob>` with plain `diff -u`. Output over 30 KB is persisted to a tool-results file; read that file rather than re-running.
- finder.ts split: `matchesAnswer` = tag checks then `matchesNotes` (limbs, limbsWithin, drumsWithin, notationStyle); `matchesFromNotes` = `readsNotes && matchesNotes`, used for own charts. `readsNotes` treats `limbsWithin: []` and `drumsWithin: []` as readable (they mean "nothing allowed" in matchesNotes too); `limbs: []` is a no-op in both. No taxonomy answer carries either today.
- `rankCharts.dropped` order is genre, focus, level, with level only after focus, so "level dropped, focus kept" cannot happen. `ownResults` skips a dropped focus; that is the one place the ladder leaks into a list the owner said is outside it. Watch it if M3-9.3 adds kind and genre to own charts: the ladder will then drop answers own charts could answer.
- Own charts written before 1.1.20 carry no `tags.limbs` until re-saved (EditorScreen.tsx:227 knows); the finder reads limbs from the tag, drums from the notes. A notes-derived fallback would import editor/grid into finder.ts; decide before the next own-chart facet.

## Subdivision on save review (M3-9.5, 2026-09-15)
- Derived tags all go through `withDerivedTags` in apps/web/src/editor/grid.ts, and EditorScreen.tsx:231 settles the stored chart through the same function before the dirty compare, so a new derived tag never makes an old own chart open unsaved. The comment above it still names only limbs; ask for it to say "tags" next time one is added.
- Census harness (scratchpad vitest config, root apps/web, environment node, walk packages/chart-schema/fixtures recursively): 48 fixtures, 39 open in the editor and all round-trip `same`; 9 refused (five tuplets, one endings, one 7/8, two bell mark). Run it whenever a fixture is retagged or a derived tag is added; the in-repo tests only cover named slugs plus the tagged census.
- `subdivisionOf` floors at "den >= 8 means eighth", not the brief's "1/den"; the schema allows den 16 and 32, the editor writes neither. If x/16 ever enters the editor, the floor needs to come from den.
- The engraver never reads `tags` (grep packages/engrave/src), so a retag can never move a golden SVG.

## Triplets in the editor review (M3-59, 2026-09-16)
- `Resolution` is now three-way ("1/8" | "1/16" | "1/12"). Any `res === "1/8" ? a : b` ternary silently treats Trips as sixteenths; grep for them when a fourth grid (M3-131 sextuplet) lands. `PER_BEAT` is duplicated in grid.ts and GridPad.tsx; asked for one export.
- `gridFromChart`'s hands-feet voicing check (`drumsIn`, grid.ts ~453) looks at `"notes" in e` on top-level items only, so a drum inside a tuplet wrapper is invisible to it. Harmless while tuplets were refused; with 1/12 accepted a hand drum in a down-voice wrapper is read and written back into the up voice. Any new per-item scan of `voice.events` must go through `placeVoice` or recurse on `isTuplet`.
- `eventsOf` returns `Event[]` and casts the wrapper `as unknown as Event`; asked for `VoiceItem[]`. Callers already assign into `Voice.events: VoiceItem[]`.
- The 1/12 write path assumes quarter beats (`F(beat, 4)`, `slots / 3`); it is only safe because compound meters never get a 1/12 bar (button hidden, `setTimeSignature` straightens first). `setBarResolution` itself has no ts and would happily make a 1/12 bar in 6/8.
- Wrapper inner sum is pinned by validator rule 2 (engrave/src/validate.ts:46), not by the editor's read; the read relies on charts being validated on arrival.
- HEAD moved mid-review again (a follow-up commit landed); `git log --oneline main..HEAD` before and after, and review the range.
- Key rows (M3-132, M3-133): `excerpt` takes `ts` and `width` per item and each item's bar carries its own meter; the lead-in is a lone rest of bar length, which prints as a whole rest and is cropped. Never show a rest through `excerpt`. Tuplet numbers, brackets, tie arcs, sticking letters and ghost parentheses carry no ShapeKind, so the marks crop (`s.k === undefined`) keeps them all.
- Probe harness for legend rows: the scratchpad vitest config with root apps/web, write each `LegendRow` as SVG with `<g transform="translate(dx 0)">` around `shapeToSvg` output (without the translate the row is blank), then the playwright svg2png script.
- HEAD moved mid-review a third time (the reviewed tree was committed while tests ran); confirm the commit hash and md5 the reviewed file against the commit's blob before reporting.

## Seconds on one stem review (M3-134, 2026-09-16)
- `NoteGeo` now carries `xs` (per-head x) beside `x` (chord x). Any per-head mark keyed on `g.x` or on `VoiceEnds.first/last.x` is a bug once a head is displaced: the cross-bar tie path (engrave.ts ~422-435) was missed while the in-bar tie was fixed. Grep `\.x\b` on NoteGeo users whenever head geometry changes.
- Marks placed "beside the stem" on the normal head (choke at +10, dots at +9.5, ghost parens at +/-6.6) land on the displaced head of a second; publishers put the chord's dots in one column after the rightmost head. Down-stem grace notes at chord x - 12 sit on a head displaced left.
- Probe harness for the engraver: scratchpad vitest config with `root: packages/engrave` and an absolute `include`; rasterise with `/opt/pw-browsers/chromium-1194/chrome-linux/chrome --headless=new --no-sandbox --screenshot=... file://<html wrapping the svg at 2x>`; crop with a negative-margin div. No playwright package is installed.
- HEAD moved mid-review a fourth time (the tree committed while the suite ran); `git diff HEAD~1 --stat` matched the reviewed diff.

## Lists review (M3-135, 2026-09-17)
- Device-only pointers (`lists`, `finder`, `sent`) fall back to synced records (`lastChartId`, practice), so "on this device" in a brief needs checking against the fallback; `listHere` and `shownLists` both read the account's last chart.
- The write-always-notify shape had a third instance (`noteListOpened`); it now returns early when the chart is unchanged. Any new device-record writer called from a screen's mount effect needs that guard, since a chart to practice and back remounts the screen.
- `ChartScreen` gates the list door and the place on `listOf(chart.id)`, not on the month; a second bundled list needs only a `LISTS` entry.

## Practice screen without its list (M3-136, 2026-09-17)
- Recurring shape: a screen guards its picture on "is there any data ever" (`groups.length`) when the picture only draws a window. With every row older than 56 days the grid still renders, all 56 tiles empty, and `weeksAriaLabel(0)` says "0 days practiced", a string the coach's M3-50 ruling bans and the copy test bans but never exercises at 0. Gate window views on `daysWithAnything(cells) > 0`, and test every copy helper at its zero argument, not only at a happy number.
- The device record (`DEVICE_KEY`) is never synced and never in the data file (only `device.id` travels, inside practice rows), and `readDevice` rebuilds field by field, so dropping a device-only field needs no migration: a stored value is ignored and disappears on the next device write. Confirmed for `eightWeeks`; the same argument covers the next one.
- Practice screen copy lives in `apps/web/src/screens/eightWeeks.ts` (words and numbers) and is asserted in `eightWeeks.test.ts` against the coach's banned list; `PracticeAllScreen.tsx` holds only the shape. Keep copy out of the component.
