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
                     +-----------|-----------------------|---------+
                                 |                       | lazy, signed in only
                                 |                       v
                                 |        +------------------------------+
                                 |        |  Supabase                    |
                                 |        |   auth (email code + link)   |
                                 |        |   Postgres + RLS             |
                                 |        |   supabase/migrations        |
                                 |        +--------------|---------------+
                                 |                       | custom SMTP
                                 |                       v
                                 |                 +-------------+
                                 |                 |  Resend     |  sign-in emails
                                 |                 +-------------+
                                 |
   shared contract:  packages/chart-schema/schema/barline-chart.schema.json
                                 |
                     +-----------v-------------------------------+
                     |  FastAPI service  services/api            |
                     |  validation now, catalogue and imports    |
                     |  later; built and tested in CI, not hosted|
                     +-------------------------------------------+

   GitHub Actions: ci (TypeScript, Python), db (pgTAP), api-image (Docker)
```

The browser talks to Supabase directly over its REST layer; there is no Barline server between them today. The FastAPI service validates the chart format on the second side and is where private charts and importers will land, but it is not deployed.

## Monorepo layout

pnpm workspaces for TypeScript, uv for Python. One line per package:

- `packages/chart-schema`: the JSON Schema, the hand-maintained TypeScript types, the tag taxonomy and every fixture chart, including the catalogue. Depends on nothing.
- `packages/engrave` (published name `barline-engrave`, MIT): chart in, shapes or SVG out, plus the playback timeline and the TypeScript validator. Depends on `chart-schema` only; no framework.
- `apps/web`: the Vite + React app. Depends on `chart-schema`, `engrave`, React and, lazily, the Supabase client.
- `services/api`: FastAPI, Pydantic models generated from the schema, the Python validator. Reads the schema file from `packages/chart-schema` (or `BARLINE_SCHEMA_PATH` in a container).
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

- Routing: a hash router in `route.ts`. `#/` is the library, `#/chart/<id>` a chart, `#/chart/<id>/practice` its practice history, `#/account` the account screen. A landing page for first visits is described in `docs/landing-page-brief.md`. `main.tsx` completes a sign-in link before the router runs so tokens never reach it.
- Screens in `screens/`: `Library` (search, filters, sort by level or recently practised, the Continue card), `ChartScreen` (the engraved chart, loop handles, the practice dock, keyboard shortcuts), `PracticeScreen` (days, passes, tempo range) and `Account`.
- The catalogue is `charts.ts`: every `*.chart.json` under `packages/chart-schema/fixtures`, picked up at build time with `import.meta.glob`.
- Settings live in `settings.ts` as small validated stores over localStorage. Account records, which sync: `barline.settings.v2` (per chart: bpm, loop, count mode, count-in, counts, bar numbers), `barline.prefs.v2` (guide level), `barline.lastchart.v1`, `barline.favourites.v1`, `barline.practice.v1`. The device record, which never leaves the device: `barline.device.v1` (drum labels, play side, keep awake, the device id, the last account). Every read goes through a validator that drops bad fields one by one and never throws, and the same validators check rows arriving from the account.
- Every save fires a `SettingsChange` event with a `source` of `local`, `remote` or `import`. Screens re-read on remote changes (a chart screen waits until playback stops); the sync queue sends local and import changes.

## Accounts and sync

`docs/sync-model.md` is the short version the code follows; `docs/m2-accounts-architecture.md` is where it was decided.

- The seam is `sync/backend.ts`: `SyncBackend` (pull everything, push each record type) and `AuthBackend`. `fakeBackend.ts` is an in-memory implementation that can go offline, answer 401 or 403, or delay; every controller test runs against it.
- `sync/supabaseBackend.ts` is the only file that imports `@supabase/supabase-js`, and it imports it lazily inside functions, so first paint never loads the library. It maps snake_case rows to the app's records and validates each one on arrival.
- `sync/engine.ts` is pure: the outbox (one slot per record; a second write to the same chart replaces the queued one; practice rows one slot per chart, day and device), entries tagged per user and quarantined for another user, reconcile on first sign-in, backoff (2 s doubling to a 5 min cap) and the failure plan (offline waits, 401 refreshes once, 403 drops and reports, a dead session signs out).
- `sync/controller.ts` owns the state machine with injected clock, timers and events. Flushes run two seconds after a local write, on sign-in, on `online`, on becoming visible and on Sync now: push, then pull, then push what the pull made newer.
- Latest write wins per whole record on `updatedAt`; a tie goes to the server copy. A trigger clamps `updated_at` to five minutes ahead of server time. Practice days are the exception: one row per chart per local day per device, only the owning device writes it, and the app sums rows across devices on read; two copies of the same row merge by larger totals and wider range, which is idempotent, so a re-push never inflates.
- The practice pull uses a cursor per user (the newest `synced_at` seen) less a one-minute overlap, because `synced_at` is transaction start time and a row appears at commit. The cursor is cleared on sign-out.
- A shared device: the device record remembers the last account, and a different account signing in is asked once whether to keep the data here and upload it or start fresh; no backend call is made until it answers.
- Download my data writes `barline-data.json`, signed in or out; Import my data reads one back through the same validators and apply rules as a pull (`sync/dataFile.ts`).
- Sign-in is a six-digit code typed into the app; the link in the same email is the fallback and completes only on the device that asked for the code, which closes login CSRF.

## Database

Five tables in `public`: `preferences`, `last_chart`, `chart_settings`, `favourites`, `practice_days`. Each carries `user_id` referencing `auth.users` with cascade, the client's `updated_at` and the server's `synced_at`. The pattern every table follows, in its creating migration: enable and force row-level security, revoke all from `public` and `anon`, grant the four verbs to `authenticated`, one policy per verb with `using` and `with check` on `auth.uid() = user_id`. Triggers: `set_user_id` fills a missing owner, `set_sync_times` stamps `synced_at` and clamps `updated_at`, `enforce_row_caps` (0003) refuses inserts past 2000 chart settings, 2000 favourites or 20000 practice days per account while letting upserts through. `delete_my_account()` is a security-definer function that deletes the auth row and lets the cascades run. Migration 0003 also bounds every row (id lengths, loop bytes, seconds and passes per day, the day range).

Migrations are plain SQL under `supabase/migrations`; the dashboard is read-only for schema. Today the owner applies them by `supabase db push` after `supabase link`, or by pasting a file into the SQL editor and running `supabase migration repair --status applied <n>` so the CLI does not run it twice; `docs/accounts-setup.md` has the order for each migration. The pgTAP tests in `supabase/tests/database` (a schema guard that fails on any table without RLS or a policy per verb, a two-user walk through every table, and the limits) run under `supabase test db` with Docker, or against any PostgreSQL 16 with pgTAP as `supabase/README.md` and `docs/tour.md` describe.

## Security headers

`apps/web/vercel.json` sets a Content-Security-Policy (`default-src 'self'`, scripts self only, `connect-src` self plus the Supabase project URL, no frames, no workers, no objects), `Referrer-Policy`, `X-Content-Type-Options`, `X-Frame-Options: DENY`, a `Permissions-Policy` that allows only the screen wake lock, and HSTS with subdomains. If the Supabase project ever moves, `connect-src` must change with it.

## Continuous integration

Three workflows under `.github/workflows`:

- `ci.yml`, on every push and pull request: a TypeScript job (`pnpm install --frozen-lockfile`, `pnpm typecheck`, `pnpm test`, `pnpm --filter @barline/web build`) and a Python job (`uv sync`, `uv run ruff check .`, `uv run pytest -q`).
- `supabase.yml`, only when `supabase/**` changes: `supabase db start` and `supabase test db`.
- `api-image.yml`, only when the service, the schema or the Dockerfile change: builds the image from the repo root and runs the startup schema check inside it.

A merge needs the two fast jobs green, the path-filtered jobs green when they ran, and the reviews the agent team doc asks for. The owner merges.

## Deployment

Vercel builds `main` with the project root directory set to `apps/web`; `vercel.json` there supplies the headers. Two environment variables, for Production and Preview: `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Both are public by design and appear with placeholders in `apps/web/.env.example`; when either is missing the app runs with no account layer. Secrets live only in the Supabase dashboard and GitHub Actions secrets. The dashboard settings (site URL, redirect URLs, OTP length and expiry, the email templates that must carry `{{ .Token }}`, custom SMTP through Resend) are listed in `docs/accounts-setup.md` with a phone walkthrough to check them.

## Decisions and why

- Local-first, sign-in optional: the app must work at the kit with no network, so signed out is the complete product (`docs/m2-accounts-brief.md`).
- No floats in musical time: tuplets and swing need exact positions two renderers agree on (`docs/barline-chart-model.md`, Time).
- The schema is the contract, changed only in one pull request across both languages (`CLAUDE.md`, `docs/barline-chart-model.md`).
- Layout, beams and counts are derived, never stored, so one file renders anywhere (`docs/barline-chart-model.md`).
- Proportional spacing by gap rather than linear time, so sextuplets fit a phone and a simile bar sits beside its source (`docs/backlog.md`, M2-9).
- Single-voice teaching style for beginner charts, confirmed against the teacher's lesson sheet (`docs/barline-chart-model.md`, Voices).
- A tempo mark carries a unit with dots so 12/8 reads dotted quarter = 64 and plays the same (`docs/backlog.md`, M2-8).
- Supabase over an own backend: user-owned rows plus RLS need no server code until private charts (`docs/m2-accounts-architecture.md`).
- The FastAPI service is built and tested but not hosted until it is needed (`docs/m2-accounts-architecture.md`).
- A six-digit code over a magic link as the primary path, because a link on a phone opens in the mail app's browser, not the installed app; the link completes only on the device that asked for it (`docs/m2-accounts-architecture.md`, `docs/sync-model.md`).
- Latest write wins per whole record, no field merge, tie to the server (`docs/sync-model.md`).
- Practice history as one row per chart per day per device, summed on read: a teacher wants the shape of the week, and per-device rows cannot lose each other's passes (`docs/backlog.md`, M2-26).
- No popularity sort or public favourite counts until there are enough users for the numbers to mean anything (`docs/backlog.md`, M2-37).
- The Supabase free tier for now, treating an unreachable backend as sync off, with an upgrade before real users depend on history (`docs/backlog.md`, M2-16).
- Original catalogue only, descriptive names, no song or artist names anywhere (`docs/barline-product-spec.md`).

## Known limits and next milestones

From `docs/backlog.md` and the product spec roadmap:

- The kit is a synthesised placeholder; sampled kits, the mixer and tempo ramp are M4.
- The catalogue is bundled into the web app from the fixtures folder; there are no catalogue tables, no chart CRUD (M2-3) and no authoring editor (M2-5).
- The API does not verify Supabase JWTs yet (M2-19), and private charts (M2-30, M2-31) are unbuilt, so imports (M3) have nowhere to land.
- Sign in with Google (M2-32) and teacher's picks (M2-37) are open; the practice finder has its matching rules but not its screen.
- A pull fetches at most 1000 rows per table and refuses a truncated snapshot rather than guess.
- Offline works only as far as the browser cache; downloads, billing and the free tier limits are M4. Own-audio sync (M5) and native shells (M6) come after public v1.
- Nested tuplets, cross-staff notation and per-note stem direction are outside chart model 1.0.
