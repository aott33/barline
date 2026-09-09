# A first-week tour of the code

A reading order for a developer who has never seen the repository. Each step names a file to open, what to look for, and something to try. Do the setup in `docs/contributing.md` first. Commands are shown from the repo root unless a `cd` says otherwise.

## Day 1: what a chart is

Open `docs/barline-product-spec.md` (the one-liner, the core loop and the v1 scope) and then `docs/barline-chart-model.md` end to end. Look for the shape diagram, the nine validation rules, and the sentence that positions are never stored.

**Then open** `packages/chart-schema/fixtures/teacher-beats.chart.json` beside `docs/renders/teacher-beats.png`. Find bar 1: eight events of `"dur": "1/8"`, the hi-hat on every one, snare on the third and seventh, kick on the first and fifth. That is the money beat in single-voice teaching style, and the PNG is what the engraver must draw from it.

To try it, render it yourself and open the SVG in a browser.

```
cd packages/engrave
pnpm render ../chart-schema/fixtures/teacher-beats.chart.json out.svg 420 --counts --labels
```

Render `conventions-sheet.chart.json` at 1100 too; it draws everything the engraver knows how to draw, one idea per bar, with `docs/conventions-sheet.md` as its key.

## Day 1, afternoon: exact time

Open `packages/engrave/src/rational.ts`. It is 35 lines: `Frac` with `add`, `mul`, `cmp` and `parse`. Every position and duration in the engraver is one of these.

Open `packages/engrave/src/rhythm.ts`. Look for `placeVoice`, which walks a voice and gives each event an exact `pos` and `len` (tuplets scale by `normal / actual`); `beamGroups`, which is where the half-bar beaming rule lives; `countLabels`, which produces the counts row and the spoken counts from one function; and `barContexts`, which carries the time signature and tempo through the bars and converts a dotted-quarter mark to quarters exactly.

To try it, run the rhythm tests and read their names; they are the rules in plain words.

```
pnpm --filter barline-engrave exec vitest run test/rhythm.test.ts
```

## Day 2: the validator on both sides

Open `packages/engrave/src/validate.ts` and `services/api/barline_api/chart/validate.py` side by side. They implement the same nine rules in the same order, and both test suites walk every fixture under `packages/chart-schema/fixtures`, so the fixtures are the shared contract test. Rule 9 is the size bound (200 bars, 64 events in a voice, caps on the title, notes and bar labels; `LIMITS` on both sides) and it runs first: a chart over the bar cap is reported and not walked further, because it can arrive by link from anyone.

To try it, break a chart and watch both sides complain. Copy the teacher's fixture somewhere, delete the last event of bar 1 so the voice sums to 7/8, and run each validator on it.

```
cd packages/engrave
pnpm exec tsx -e "import { readFileSync } from 'node:fs'; import { validateChart } from './src/index'; console.log(validateChart(JSON.parse(readFileSync(process.argv[1], 'utf8'))))" /path/to/broken.chart.json
```

```
cd services/api
uv run python -c "import json, sys; from barline_api.chart.validate import validate; print(validate(json.load(open(sys.argv[1]))))" /path/to/broken.chart.json
```

Both report rule 1, bar 0, voice 0: "voice sums to 7/8 but the bar is 1". Start the service (`uv run uvicorn barline_api.main:app --reload`) and POST the same file to `/charts/validate` for the JSON form of the answer.

## Day 2, afternoon: from shapes to a page

Open `packages/engrave/src/engrave.ts`. Read `EngraveOptions`, `BarBox` and `Engraved` at the top; they are the whole public surface. Then `GAP_TABLE` and `gapMin` (the spacing table and its log2 interpolation), `planBar`, `planSystems` (which bars share a line) and `barMap` (the `xAt` and `xAtNumber` maps the loop handles and the playhead use). Skim `engraveVoice` to see how a beam group becomes stems and beams. `glyphs.ts` has the `Shape` union and `ShapeKind`; `svg.ts` shows how thin the SVG layer is.

To try it, run the engraver tests, then render the ghost groove at 390 and at 860 and see the bars per system change while every gap keeps its minimum.

```
pnpm --filter barline-engrave test
cd packages/engrave
pnpm render ../chart-schema/fixtures/example-ghost-groove.chart.json narrow.svg 390 --counts
pnpm render ../chart-schema/fixtures/example-ghost-groove.chart.json wide.svg 860 --counts --labels --numbers
```

The two `toMatchSnapshot` calls in `test/engrave.test.ts` are the golden SVGs. Change a constant in `engrave.ts`, run the tests, and see the diff; then put it back.

## Day 3: playback

Open `packages/engrave/src/playback.ts`: `expandRepeats` turns repeat signs and endings into the order of bars played, and `buildTimeline` gives every hit a time in seconds. Both are pure and framework-free.

Open `apps/web/src/playback/transport.ts`. Read the constants (`LOOKAHEAD`, `HIDDEN_LOOKAHEAD`, `TICK_MS`, `START_LEAD`) and the comment above `createTransport`. Follow `buildProgram` (the loop range becomes a list of program bars), `fire` (what sounds for each item kind) and the pass counter in `advance`. Then `kit.ts` for the `Kit` interface and `useTransport.ts` for where the AudioContext is created (inside `play`, under the tap).

To try it, run the transport tests. They drive the real scheduler on `fakeClock.ts` with `noopKit.ts` recording what would have sounded, so you can read exact audio times in the assertions.

```
pnpm --filter @barline/web exec vitest run src/playback/transport.test.ts
```

## Day 3, afternoon: the app in a browser

Open `apps/web/src/main.tsx`, `App.tsx` and `route.ts`. The router is a hash on the URL; `main.tsx` deals with a sign-in link before the router sees it. Then `charts.ts`: every `*.chart.json` under the fixtures folder is picked up at build time, and `inLibrary` keeps the ones that carry tags, so the conventions sheet, which has none, stays out of the list a student scrolls.

Open `apps/web/src/screens/ChartScreen.tsx` and `apps/web/src/chart/ChartView.tsx`. The view measures its host, engraves at that width, and paints each shape through `ShapeEl.tsx`, which maps `ShapeKind` to the ink tokens in `styles.css`. The playhead moves from the transport's frame callback and never passes through React state.

To try it, start the app and open a chart.

```
pnpm --filter @barline/web dev
```

Tap a bar to loop it, press Play, change the tempo, cycle the Count button through Off, Click, Beats and As written. Then open the browser's developer tools, Application, Local Storage, and find `barline.settings.v2`: the chart's id keyed to its bpm, loop, count mode and an `updatedAt`. Toggle drum labels and watch `barline.device.v1` change instead; labels are device-only and never sync.

## Day 4: what a drummer writes, finds and sends

Open `apps/web/src/editor/grid.ts`. The comment at the top is the value rule, and it is the reason the file exists: a grid is what a teacher taps, a chart is what the engraver reads, and this is the only place the two meet. A note runs to the next onset but never past its own beat, a note on the beat may reach one step further, rests fill what is left largest first, and a voice written at one uniform value is written back as the author chose. No React, no storage, every position a `Frac`. Then `EditorScreen.tsx` (the screen; it hydrates a saved chart through `gridFromChart` and refuses a chart the grid cannot hold with a named `RefusalReason`), `GridPad.tsx` (the rows and cells a finger taps, with a long press for the marks) and `history.ts` (undo and redo as a plain value, fifty deep).

To try it, go to the library and press New chart. Tap a beat into bar 1 in eighths, switch the bar to sixteenths and watch the preview above the grid re-engrave. Then run the grid tests and find the one that builds the teacher's sheet by taps and gets the fixture back bar for bar.

```
pnpm --filter @barline/web exec vitest run src/editor/grid.test.ts
```

Open `apps/web/src/finder.ts` and `apps/web/src/screens/Finder.tsx`. The questions are content, `taxonomy.json` under `finder`; `matchesAnswer` is the filter, `rankCharts` puts the genre matches first and drops answers in a fixed order rather than show an empty list, and `resultsLine` writes the line above the results. The screen is one accordion: choosing an answer changes the count and never the layout, and only the footer button moves the flow on. `docs/finder-screen-brief.md` has the measurements behind that.

To try it, open `#/find`, answer the first question and watch the count change without the page moving. Then change one answer's filters in `taxonomy.json` and see the count follow it with no code change.

Open `apps/web/src/share.ts` and `apps/web/src/screens/SharedScreen.tsx`. The chart travels compressed in the URL fragment, `#/s/<payload>` in `route.ts`: deflate-raw, base64url, a version character. Nothing is fetched and nothing is stored, because a fragment never reaches a server. A link is input from anyone, so read the two caps at the top and notice the document goes through the same validator that guards localStorage.

To try it, press Send on one of your own, paste the link into a private window, and see it open signed out at the tempo and loop it was sent with. Keep this chart puts it in My charts on that device.

Open `apps/web/src/myCharts.ts`: `barline.charts.v1`, one record per chart, the same `PrivateChartRecord` the sync layer moves, validated on read through the nine rules, deletion soft with `deletedAt` so it syncs like any other write.

To try it, save a chart, find the key in Local Storage, delete the chart from the chart screen (Delete, in the row with Edit and Send, which asks first) and see the row stay with `deletedAt` set.

Open `apps/web/src/screens/Roadmap.tsx` and `Landing.tsx`. Both are pages about the app rather than screens of it. The roadmap is built from `docs/releases.md` with no dates on purpose (the comment at the top says why); the landing hero is bar 1 of the teacher's sheet through the same engraver, and its copy is snapshot tested.

To try it, change one word of the landing copy and watch `Landing.test.tsx` fail; put it back.

Open `apps/web/src/nav/AppBar.tsx` and `Menu.tsx`: the one row on every screen, the wordmark on the library and a named Back everywhere else, the Menu button carrying the sync mark when signed in. The menu is a dialog that moves focus in and back and handles Escape, Tab and the scrim itself; `MenuHere` says which row is the page you are on.

To try it, open the menu from a chart with the keyboard, Tab round it, press Escape, and see focus land back on the button.

## Day 4, afternoon: settings and the sync seam

Open `apps/web/src/settings.ts`. It is long but regular: for each record type a storage key, a reader that validates field by field and never throws, a writer that stamps `updatedAt` only when content changes, and a `validateRemote...` twin for rows from the account. Read `SettingsChange` and `subscribeSettings` near the top; every screen and the sync queue hang off that event.

Open `apps/web/src/sync/backend.ts` (the `SyncBackend` interface), `fakeBackend.ts` (the fake that can go offline or answer 401 and 403), `engine.ts` (pure functions: outbox slots, reconcile, backoff, the failure plan) and `controller.ts` (the state machine; read the long comment at the top). Look at `supabaseBackend.ts` last and notice the client is imported inside functions. `boundary.test.ts` keeps the seams honest: playback never imports sync, and only the adapter imports the Supabase client.

To try it, run the controller tests against the fake with `docs/sync-model.md` open beside them; the test names are the rules.

```
pnpm --filter @barline/web exec vitest run src/sync/controller.test.ts
```

Find the test for a user switch during a flush and the one for two devices practicing the same day, and trace each through `controller.ts`.

## Day 5: the database

Open `supabase/migrations/0001_accounts.sql`, then `0002_practice_days_last_chart.sql`, `0003_limits.sql`, `0004_charts.sql` (the one table whose inserts and updates go only through the API: the client can select and delete its own rows under the two authenticated policies, and nothing else) and `0005_practice_without_play.sql` (a practice day counted with Play never pressed: the tempos may be absent while there are no passes, and a `logged` mark). Look for the pattern repeated per table: enable and force RLS, revoke from anon, grant to authenticated, four policies. Then the two triggers and `delete_my_account()`. Read `supabase/tests/database/0001_schema_guard.test.sql`: it is what stops a new table shipping without policies.

To try it, apply the migrations to a scratch database and run the pgTAP tests. With Docker and the Supabase CLI: `supabase start`, `supabase db reset`, `supabase test db`. Without them, any PostgreSQL 17 (the major version in `supabase/config.toml`, which must match the hosted project) with the `pgtap` extension installed will do, as `supabase/README.md` says. Create a database and give it the stand-ins the Supabase stack normally provides:

```sql
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;
create schema auth;
create schema extensions;
grant usage on schema auth, extensions to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
create extension if not exists pgtap with schema extensions;
create table auth.users (id uuid primary key, email text);
create function auth.uid() returns uuid
language sql stable
as $$ select (nullif(current_setting('request.jwt.claims', true), '')::json ->> 'sub')::uuid $$;
grant execute on function auth.uid() to anon, authenticated, service_role;
```

Then, as a role that owns the database:

```
psql -d barline_scratch -c "alter database barline_scratch set search_path = public, extensions"
for f in supabase/migrations/*.sql; do psql -v ON_ERROR_STOP=1 -d barline_scratch -f $f; done
pg_prove -d barline_scratch --ext .sql -r supabase/tests/database
```

Expect five files and 192 tests passing. Each test file runs inside `begin ... rollback`, so the database is clean afterwards and you can run them again.

## Day 5, afternoon: how work happens

Open `docs/releases.md` first: it is the plan of record, every open item assigned to a release and a category, and the public roadmap page is built from it. Then `docs/backlog.md` for what is done and what is next, `docs/reviews/` for the product, teaching, technical and security reviews that shaped the plan, `docs/agent-team.md` for who reviews what, and `.claude/agents/tech-lead.md` for the checks a review runs. `docs/accounts-setup.md` is the owner's checklist for the hosted project; read it once so the dashboard is not a mystery when a sign-in email does not arrive.

To try it, pick a todo line from the backlog, ask the product-owner agent for its acceptance criteria, and write the failing test first.
