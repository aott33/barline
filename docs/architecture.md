# Barline architecture

A developer's map of the repository. It says what the pieces are, how they fit, and where each decision was made. Read `docs/barline-product-spec.md` for the product and `docs/barline-chart-model.md` for the chart format itself; this note points at both rather than repeating them.

## What Barline is

Barline is a drum practice app that renders proper drum-set notation, the way a teacher writes it, and wraps it in the loop, slow-down, count-in and click tools a learner needs. It ships with an original catalogue of grooves and fills organised by musical content (feel, subdivision, technique, level) rather than by song. It is local-first: signed out is the complete product, and an optional account syncs loops, tempos, favourites and practice history between devices.

## System diagram

```
                     +---------------------------------------------+
   phone / laptop    |  Web app (Vite + React, PWA)  on Vercel     |
   browser --------->|  apps/web                                    |
                     |   engraver  playback  settings  sync         |
                     +-----|-----------------------|----------------+
                           | private chart writes  | lazy, signed in only:
                           | (bearer token)        | reads and every other write
                           v                       v
      +---------------------------+     +------------------------------+
      |  FastAPI  services/api    |     |  Supabase                    |
      |  on Vercel (Python fns)   |     |   auth (email code + link)   |
      |  verifies the token,      |---->|   Postgres + RLS             |
      |  validates, writes charts |     |   supabase/migrations        |
      |  as the service role      |     +--------------|---------------+
      +---------------------------+                    | custom SMTP
                                                       v
   shared contract:                              +-------------+
   packages/chart-schema/schema/                 |  Resend     |  sign-in emails
   barline-chart.schema.json (bundled into       +-------------+
   the API at build)

   GitHub Actions: ci (TypeScript, Python), db (pgTAP), api-image (Docker)
```

The browser talks to Supabase directly over its REST layer for everything it owns outright: settings, favourites, practice, and reading its own private charts. The one thing it cannot write directly is a private chart, because a chart has to pass the schema and the eight rules before any device is asked to render it: those writes go to the FastAPI service, deployed as Vercel Python functions, which verifies the Supabase token, validates, and writes the row as the service role with the owner taken from the token.

## Monorepo layout

pnpm workspaces for TypeScript, uv for Python. One line per package:

- `packages/chart-schema`: the JSON Schema, the hand-maintained TypeScript types, the tag taxonomy and every fixture chart, including the catalogue. Depends on nothing.
- `packages/engrave` (published name `barline-engrave`, MIT): chart in, shapes or SVG out, plus the playback timeline and the TypeScript validator. Depends on `chart-schema` only; no framework.
- `apps/web`: the Vite + React app. Depends on `chart-schema`, `engrave`, React and, lazily, the Supabase client.
- `services/api`: FastAPI, Pydantic models generated from the schema, the Python validator, token verification and the private chart write path. Reads the schema file from `packages/chart-schema`, from the copy `scripts/bundle_schema.py` puts inside the package at build (Vercel), or from `BARLINE_SCHEMA_PATH` (the container).
- `supabase`: migrations, pgTAP tests and the local stack config. Nothing imports it; the web app's adapter mirrors its tables.
- `docs`: specs, briefs, review notes, rendered fixtures and the original prototype.
- `.claude`: the agent team and skills (see `docs/agent-team.md`).

## The chart format is the contract

`packages/chart-schema/schema/barline-chart.schema.json` says what a chart is. The TypeScript types in `packages/chart-schema/src/index.ts` are maintained by hand beside it; the Pydantic models in `services/api/barline_api/chart/models.py` are generated from it with `datamodel-codegen` (command in `README.md`). A change to the format touches the schema, both type sets, both validators, the fixtures and the chart model doc in one pull request; `docs/contributing.md` has the checklist.

Eight semantic rules the schema cannot express are implemented twice, in `packages/engrave/src/validate.ts` and `services/api/barline_api/chart/validate.py`, and both suites walk the same fixtures folder: every voice sums to its bar; tuplet inner sums match; no drum twice in one event; articulations fit the instrument; endings run 1, 2, 3; a `repeatEnd` has a start; unknown drums are declared in `kit`; an imported chart is never published.

Time is exact. Durations are strings naming a fraction of a whole note; positions are never stored and are computed by summing written lengths with rational arithmetic (`Frac` in TypeScript, `Fraction` in Python). No floats appear in musical time, because a triplet is 1/12 and a float is not, and because two renderers and a playback engine must agree to the last onset. Layout is never stored either: no coordinates, beams, counts or spacing in the file, so one chart renders on a phone, a laptop and later a PDF.

## The engraver pipeline

From chart JSON to pixels, in `packages/engrave/src`:

1. `rational.ts`: `Frac`, the exact fraction, and `F(n, d)` to make one.
2. `rhythm.ts`: `barContexts` walks the bars and carries the time signature and tempo in force (a tempo is a metronome mark, bpm counting a unit with dots; `quarterBpm` converts exactly). `placeVoice` flattens a voice into events with exact positions and tuplet scaling. `beamGroups` derives beams from the meter (half-bar eighths in 4/4, per beat otherwise, per dotted quarter in compound meters). `countLabels` derives the counts row, and the spoken counts come from the same function so they can never disagree.
3. `engrave.ts`: `planBar` measures each bar's need with proportional spacing: the onsets of all voices are merged, every gap takes a minimum width from a publisher table indexed by its length (interpolated in log2 time for tuplets), and ghosts, grace notes and dots add room. `planSystems` chooses bars per system, balancing widths and keeping a simile bar beside the bar it repeats; slack is shared in proportion to need. `barMap` turns the plan into `xAt(pos)` and `xAtNumber(frac)`, the piecewise-linear maps the loop handles and the playhead use. `engraveSystem` and `engraveVoice` draw everything else.
4. `glyphs.ts`: the primitive `Shape` union (line, rect, ellipse, circle, path, text) and the notehead, rest, clef and time signature drawings. Every shape may carry a `ShapeKind` (`staff`, `barline`, `count`, `number`, `label`, `header`, `note`) so a host can theme ink by role.
5. `svg.ts`: `toSvg` serialises shapes for the CLI (`scripts/render.ts`) and for the golden snapshots.

The web app does not use `toSvg`. `apps/web/src/chart/ChartView.tsx` measures its host, calls `engrave` at that width, and renders each shape as a React SVG element through `ShapeEl.tsx`, which maps `ShapeKind` to CSS tokens (`--ink-staff`, `--ink-barline`, `--ink-muted`) for the dark theme. If a bar cannot fit at legible spacing the engraver returns a wider page and the view scrolls sideways; glyphs never shrink and drum labels are never dropped.

The reference render rule: `docs/renders/teacher-beats.png` is the engraver's target for beginner notation. Two fixtures have golden SVG snapshots in `packages/engrave/test/__snapshots__`; a change that moves them is reviewed by eye before it is committed.

## Playback

`packages/engrave/src/playback.ts` has `expandRepeats` (the linear bar order, following repeats and endings) and `buildTimeline` (absolute seconds for every hit and beat at the chart's own tempo). Everything else is under `apps/web/src/playback/`:

- `transport.ts` is a look-ahead scheduler. Every `TICK_MS` (25 ms) it schedules everything due within `LOOKAHEAD` (0.15 s, or 1.5 s while the tab is hidden, because hidden tabs get one timer a second) against the audio clock, and a frame loop publishes state as the clock reaches each cue. It builds a program from the loop range (bars and beat groups), plays the count-in, and bumps a pass counter at every wrap; Stop resets it and a loop change mid-play starts pass 1 again.
- `kit.ts` is the `Kit` interface: `hit`, `click`, `say`, `setGuideLevel`, `dispose`. `synthKit.ts` is the placeholder Web Audio kit; `voiceKit.ts` layers the recorded count words (`apps/web/public/counts/*.wav`) on top, clicking until a clip has loaded; `noopKit.ts` records calls for tests, and `fakeClock.ts` makes the whole thing testable without audio.
- Count modes: `off`, `click`, `beats` (spoken beat numbers) and `counts` (the written counts spoken: "1 e + a", "2 trip let"). The count-in clicks even in `off`.
- `useTransport.ts` creates the AudioContext inside `play()`, under the user gesture, and runs the transport at `bpm / chartBpm`.

The rule: nothing under `apps/web/src/playback/` imports the sync module, and no await sits between the tap and the first sound. `apps/web/src/sync/boundary.test.ts` greps for it. Practice passes are recorded by a React effect (`screens/usePracticeRecorder.ts`) that watches the published pass counter; nothing runs in the scheduler.

## The web app shell

- Routing: a hash router in `route.ts`. `#/` is the library, `#/my-charts` the library with its Mine filter pressed, `#/chart/<id>` a chart, `#/chart/<id>/practice` its practice history, `#/chart/<id>/edit` the editor for one of your own charts, `#/account` the account screen. A chart id is looked up in the catalogue first and then in the drummer's own charts, so both open on the same screen with the same tools. A landing page for first visits is described in `docs/landing-page-brief.md`. `main.tsx` completes a sign-in link before the router runs so tokens never reach it.
- Screens in `screens/`: `Library` (the Continue card, then one filter block and one list: Help me choose and New chart, search, and one chip row reading Catalogue, Mine, Favourites, Practising and then the kinds). There is no order control: each list carries the one order that is right for it, the catalogue and the kinds by level, Practising by the latest practice day, Mine by the newest change, and a polite live region names the list, the count and the order when it changes. `ChartScreen` (the engraved chart, loop handles, the practice dock, keyboard shortcuts), `PracticeScreen` (days, passes, tempo range) and `Account`. The editor is its own folder, `editor/`, described below; it is also where a chart of your own is renamed and deleted. The drummer's own charts are not a screen or a section of one: `MyCharts.ts` is the store as a hook, and Mine is the filter value that swaps the list's source, the way Favourites and Practising do.
- The catalogue is `charts.ts`: every `*.chart.json` under `packages/chart-schema/fixtures`, picked up at build time with `import.meta.glob`.
- Settings live in `settings.ts` as small validated stores over localStorage. Account records, which sync: `barline.settings.v2` (per chart: bpm, loop, count mode, count-in, counts, bar numbers), `barline.prefs.v2` (guide level), `barline.lastchart.v1`, `barline.favourites.v1`, `barline.practice.v1`. The device record, which never leaves the device: `barline.device.v1` (drum labels, play side, keep awake, the device id, the last account). Every read goes through a validator that drops bad fields one by one and never throws, and the same validators check rows arriving from the account.
- The charts a drummer writes live in `myCharts.ts` over `barline.charts.v1`, one entry per chart id, on the same pattern: validated on read (the shape and the engraver's eight rules), stamped only on a content change, deleted softly by `deletedAt`, capped at 200 like the account, and working signed out.
- Every save fires a `SettingsChange` event with a `source` of `local`, `remote` or `import`. Screens re-read on remote changes (a chart screen waits until playback stops); the sync queue sends local and import changes.

## The editor

The chart editor (`apps/web/src/editor/`, story M3-4) is a grid of taps that
writes a chart. It splits in two: a pure model with no React in it, and the
screen around it.

- `grid.ts` is the model. A `Grid` is `rows` (drum ids, top to bottom in staff
  order) and `bars`, each bar `{ resolution: "1/8" | "1/16", label?, cells }`
  with one cell per row per slot, a cell being `{ on, art }`. `GridMeta` is
  everything in a chart that is not its bars. `gridFromChart(chart)` reads a
  chart in or says why it cannot; `chartFromGrid(grid, meta)` writes one back.
  Every position and length inside is a `Frac` from the engraver, so nothing
  in musical time is a float.
- The rows a beginner needs are crash, hi-hat, high tom, snare, floor tom and
  kick, which is six rows in portrait at a 36px cell. The hi-hat row switches
  between hi-hat and ride, since a beginner plays one or the other. A chart
  that already carries another drum (a hi-hat foot, say) gets an extra row in
  staff order, so reading one in never drops a note.
- `EditorScreen.tsx` holds the document (the grid and the chart's own fields)
  in an undo stack fifty deep (`history.ts`), rebuilds the chart on every tap,
  and draws it with the same `ChartView` the chart screen uses. Play is the
  same transport. Save goes through `saveMyChart`, so the editor writes
  exactly what the store validates: the shape and the engraver's eight rules.
- `GridPad.tsx` is the pad: a block per bar, cells never under 36px, a bar of
  sixteenths scrolling sideways rather than shrinking, a tap to toggle and a
  400ms long press for the marks menu. Undo, Redo, Play and Save are pinned in
  the bottom third, under the thumb.
- The subset the first cut edits is single voice, stems up, 4/4, eighths or
  sixteenths. Accent, open hi-hat and closed hi-hat are in the palette; a
  ghost, a flam or a cross-stick already in a chart is kept on the way in and
  on the way out but is not offered. A chart with two voices, tuplets,
  sticking, tremolo, ties, another meter or a mark outside that set opens
  read-only with one line: "This chart uses notation the editor cannot edit
  yet", naming the reason.

### The grid to chart rule

This is the whole of how a grid of taps becomes written durations. The
notation expert settled it; the tests in `grid.test.ts` are the table.

Take the bar's onsets as exact rationals. A note runs to the next onset, but
never past the end of its own beat, and never past the next half-beat boundary
unless it starts on the beat or on the half beat. So on a sixteenth grid, from
the beat you may write a sixteenth, an eighth, a dotted eighth or a quarter;
from the "e" or the "a" only a sixteenth; from the "+" only a sixteenth or an
eighth. A hit on the beat followed by a hit on the "a" is a dotted eighth. A
hit on the "e" followed by nothing until beat 2 is a sixteenth plus an eighth
rest, not a dotted eighth.

What is left over is filled with the fewest rests obeying the same boundaries,
largest first, left to right: an empty beat is one quarter rest, never a half
rest joining two beats; a wholly empty bar is a single whole rest. On an
eighth grid the same rule yields eighths, quarters and eighth or quarter rests
only.

Reading a chart in and writing it back out is the identity for everything the
editor can hold. The round trip is pinned to `teacher-beats.chart.json` and
nine catalogue charts, and every chart the editor produces passes
`validateChart`. Bar fields the editor has no control for (the text above a
bar, `simile`, the repeat marks, an ending) travel through untouched, and a
note order a chart wrote that is not staff order is kept as it was.

## Accounts and sync

`docs/sync-model.md` is the short version the code follows; `docs/m2-accounts-architecture.md` is where it was decided.

- The seam is `sync/backend.ts`: `SyncBackend` (pull everything, push each record type) and `AuthBackend`. `fakeBackend.ts` is an in-memory implementation that can go offline, answer 401 or 403, or delay; every controller test runs against it.
- `sync/supabaseBackend.ts` is the only file that imports `@supabase/supabase-js`, and it imports it lazily inside functions, so first paint never loads the library. It maps snake_case rows to the app's records and validates each one on arrival.
- `sync/engine.ts` is pure: the outbox (one slot per record; a second write to the same chart replaces the queued one; practice rows one slot per chart, day and device; one slot per own chart, sent one call each rather than batched), entries tagged per user and quarantined for another user, reconcile on first sign-in, backoff (2 s doubling to a 5 min cap) and the failure plan (offline waits, 401 refreshes once, 403 drops and reports, a dead session signs out).
- `sync/controller.ts` owns the state machine with injected clock, timers and events. Flushes run two seconds after a local write, on sign-in, on `online`, on becoming visible and on Sync now: push, then pull, then push what the pull made newer.
- Latest write wins per whole record on `updatedAt`; a tie goes to the server copy. A trigger clamps `updated_at` to five minutes ahead of server time. Practice days are the exception: one row per chart per local day per device, only the owning device writes it, and the app sums rows across devices on read; two copies of the same row merge by larger totals and wider range, which is idempotent, so a re-push never inflates.
- The practice pull uses a cursor per user (the newest `synced_at` seen) less a one-minute overlap, because `synced_at` is transaction start time and a row appears at commit. The cursor is cleared on sign-out. The charts list has its own cursor beside it, with the same overlap.
- Private charts are written through the API (`pushChart`, `deleteChart`, with the session's access token) and read from the database (`listCharts`); a chart the API refuses is dropped and reported once, with its own line. Without `VITE_BARLINE_API_URL` chart sync is off: nothing is queued and no chart call is made.
- A shared device: the device record remembers the last account, and a different account signing in is asked once whether to keep the data here and upload it or start fresh; no backend call is made until it answers.
- Download my data writes `barline-data.json`, signed in or out; Import my data reads one back through the same validators and apply rules as a pull (`sync/dataFile.ts`).
- Sign-in is a six-digit code typed into the app; the link in the same email is the fallback and completes only on the device that asked for the code, which closes login CSRF.

## Database

Six tables in `public`: `preferences`, `last_chart`, `chart_settings`, `favourites`, `practice_days` and `charts`. Each carries `user_id` referencing `auth.users` with cascade, the client's `updated_at` and the server's `synced_at`. The pattern every table follows, in its creating migration: enable and force row-level security, revoke all from `public` and `anon`, grant the verbs to `authenticated`, one policy per verb with `using` and `with check` on `auth.uid() = user_id`. Triggers: `set_user_id` fills a missing owner, `set_sync_times` stamps `synced_at` and clamps `updated_at`, `enforce_row_caps` (0003) refuses inserts past 2000 chart settings, 2000 favourites, 20000 practice days or 200 charts per account while letting upserts through. `delete_my_account()` is a security-definer function that deletes the auth row and lets the cascades run. Migration 0003 also bounds every row (id lengths, loop bytes, seconds and passes per day, the day range).

`charts` (migration 0004) is the one table the client does not write. A row is a client-generated uuid, the owner, a title of 1 to 120 characters, the chart document as jsonb (at most 64 KB), `rights_source` (`original` or `imported`), `rights_status` (`private`, and a separate constraint says an imported chart can never be `published`, so the rule outlives the day publishing arrives), `deleted_at` for soft deletion, and the two stamps. `authenticated` gets select and delete with own-row policies and no insert or update privilege at all; insert and update are granted to `service_role`, which the API uses. The service role bypasses row-level security by design, so the API sets `user_id` from the verified token and filters every update by it, and never reads an owner from the request body.

Migrations are plain SQL under `supabase/migrations`; the dashboard is read-only for schema. Today the owner applies them by `supabase db push` after `supabase link`, or by pasting a file into the SQL editor and running `supabase migration repair --status applied <n>` so the CLI does not run it twice; `docs/accounts-setup.md` has the order for each migration. The pgTAP tests in `supabase/tests/database` (a schema guard that fails on any table without RLS or a policy per verb, a two-user walk through every table, and the limits) run under `supabase test db` with Docker, or against any PostgreSQL 16 with pgTAP as `supabase/README.md` and `docs/tour.md` describe.

## The API

`services/api` is FastAPI. `POST /charts/validate` and `GET /health` need no token. `PUT /charts/{id}` and `DELETE /charts/{id}` need a Supabase access token as a bearer: `barline_api/auth.py` verifies it against the project's published signing keys (`{SUPABASE_URL}/auth/v1/.well-known/jwks.json`, fetched once and cached, refetched when an unknown key id arrives so rotation needs no deploy), checks the issuer, the audience `authenticated` and the expiry, and takes the user id from `sub`; a project still on a shared HS256 secret sets `SUPABASE_JWT_SECRET` and tokens signed that way are checked against it. `PUT` runs the schema and the eight rules and answers 422 with the rule numbers and bar indexes, refuses a body whose rights status is not `private`, then updates the row filtered by id and owner or inserts a new one (never an upsert, so an id another account holds fails on the primary key). `DELETE` sets `deleted_at` on the owner's row and answers 404 for anyone else's. Both go through `barline_api/storage.py`, the only place the service role key is used, sent as a header and never logged. Without `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` those two endpoints answer 503 and everything else keeps working. CORS allows the app's origin only (`BARLINE_ALLOWED_ORIGINS`).

Deployment is a second Vercel project with root directory `services/api`: `api/index.py` exposes the app, `vercel.json` rewrites every path to it and runs `scripts/bundle_schema.py` as the build command, which copies the schema into the package so the function finds it without the monorepo (`docs/accounts-setup.md` has the steps). The Dockerfile still builds the same service with `BARLINE_SCHEMA_PATH`.

## Security headers

`apps/web/vercel.json` sets a Content-Security-Policy (`default-src 'self'`, scripts self only, `connect-src` self plus the Supabase project URL, no frames, no workers, no objects), `Referrer-Policy`, `X-Content-Type-Options`, `X-Frame-Options: DENY`, a `Permissions-Policy` that allows only the screen wake lock, and HSTS with subdomains. If the Supabase project ever moves, `connect-src` must change with it; the API origin joins `connect-src` when My charts syncs (M3-3).

## Continuous integration

Three workflows under `.github/workflows`:

- `ci.yml`, on every push and pull request: a TypeScript job (`pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test`, `pnpm --filter @barline/web build`) and a Python job (`uv sync`, `uv run ruff check .`, `uv run pytest -q`, which includes a test that copies the service out of the monorepo and starts it the way Vercel does).
- `supabase.yml`, only when `supabase/**` changes: `supabase db start` and `supabase test db`.
- `api-image.yml`, only when the service, the schema or the Dockerfile change: builds the image from the repo root and runs the startup schema check inside it.

A merge needs the two fast jobs green, the path-filtered jobs green when they ran, and the reviews the agent team doc asks for. The owner merges.

## Deployment

Two Vercel projects build `main`. The web app has root directory `apps/web`; `vercel.json` there supplies the headers. Its environment, for Production and Preview: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and, once the API is up, `VITE_BARLINE_API_URL`. All three are public by design and appear with placeholders in `apps/web/.env.example`; without the first two the app runs with no account layer, without the third chart sync is off and My charts stays on the device. The API has root directory `services/api` and holds the server-only values: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (secret) and, for an older project, `SUPABASE_JWT_SECRET`. The service role key lives there and in no other place: never in the web project, never in a `VITE_` variable. Other secrets live only in the Supabase dashboard and GitHub Actions secrets. The dashboard settings (site URL, redirect URLs, OTP length and expiry, the email templates that must carry `{{ .Token }}`, custom SMTP through Resend) and the two Vercel projects are listed in `docs/accounts-setup.md` with a phone walkthrough to check them.

## Decisions and why

- Local-first, sign-in optional: the app must work at the kit with no network, so signed out is the complete product (`docs/m2-accounts-brief.md`).
- No floats in musical time: tuplets and swing need exact positions two renderers agree on (`docs/barline-chart-model.md`, Time).
- The schema is the contract, changed only in one pull request across both languages (`CLAUDE.md`, `docs/barline-chart-model.md`).
- Layout, beams and counts are derived, never stored, so one file renders anywhere (`docs/barline-chart-model.md`).
- Proportional spacing by gap rather than linear time, so sextuplets fit a phone and a simile bar sits beside its source (`docs/backlog.md`, M2-9).
- Single-voice teaching style for beginner charts, confirmed against the teacher's lesson sheet (`docs/barline-chart-model.md`, Voices).
- A tempo mark carries a unit with dots so 12/8 reads dotted quarter = 64 and plays the same (`docs/backlog.md`, M2-8).
- Supabase over an own backend: user-owned rows plus RLS need no server code until private charts (`docs/m2-accounts-architecture.md`).
- The FastAPI service was built and tested but not hosted until private charts needed a validated write path; it is deployed as Vercel Python functions rather than a Supabase Edge Function because the Python side already holds the generated models, the validator and the token design, and the photo model call is Python (`docs/m3-private-charts-brief.md`).
- Private charts are written only through the API, never by the client, and stay private: no publishing path, and an imported chart can never be published, as a database constraint (`docs/m3-private-charts-brief.md`, D2).
- A six-digit code over a magic link as the primary path, because a link on a phone opens in the mail app's browser, not the installed app; the link completes only on the device that asked for it (`docs/m2-accounts-architecture.md`, `docs/sync-model.md`).
- Latest write wins per whole record, no field merge, tie to the server (`docs/sync-model.md`).
- Practice history as one row per chart per day per device, summed on read: a teacher wants the shape of the week, and per-device rows cannot lose each other's passes (`docs/backlog.md`, M2-26).
- No popularity sort or public favourite counts until there are enough users for the numbers to mean anything (`docs/backlog.md`, M2-37).
- The Supabase free tier for now, treating an unreachable backend as sync off, with an upgrade before real users depend on history (`docs/backlog.md`, M2-16).
- Original catalogue only, descriptive names, no song or artist names anywhere (`docs/barline-product-spec.md`).

## Known limits and next milestones

From `docs/backlog.md` and the product spec roadmap:

- The kit is a synthesised placeholder; sampled kits, the mixer and tempo ramp are M4.
- The catalogue is bundled into the web app from the fixtures folder; there are no catalogue tables and no authoring editor yet (M3-4).
- Private charts have their table and their validated write path (M3-1, M3-2) and the client seam (`listCharts`, `pushChart`, `deleteChart` on `SyncBackend`); My charts in the library and the sync wiring are M3-3, sharing by link M3-6.
- Sign in with Google (M2-32) and teacher's picks (M2-37) are open; the practice finder has its matching rules and its screen (M2-15, M3-8), and the charts the drum coach found missing for it (jazz, latin, reggae, beginner accents and ghost notes, a level 1 fill, more hands-only charts) are their own slice.
- A pull fetches at most 1000 rows per table and refuses a truncated snapshot rather than guess.
- Offline works only as far as the browser cache; downloads, billing and the free tier limits are M4. Own-audio sync (M5) and native shells (M6) come after public v1.
- Nested tuplets, cross-staff notation and per-note stem direction are outside chart model 1.0.
