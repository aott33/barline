# Contributing to Barline

How to set up a machine, what the rules are and why, and what done means. `docs/architecture.md` explains how the pieces fit; `docs/tour.md` is a reading order for the first week.

## Machine setup

1. Node 22. Check with `node --version`.
2. pnpm 9 through corepack, so the version matches `packageManager` in `package.json`: `corepack enable` then `corepack prepare pnpm@9.15.9 --activate`.
3. uv for Python (the service needs Python 3.11 or later; uv fetches one if needed).
4. Optional, for database work: Docker and the Supabase CLI (`supabase/README.md`). Without them the pgTAP tests still run against any PostgreSQL 16 with the pgtap extension; `docs/tour.md` step 8 shows how.
5. Optional, for screenshots: a headless Chromium. Nothing in the repo installs one; the app has no screenshot tooling of its own. If Playwright's browsers are present under `/opt/pw-browsers` or `~/.cache/ms-playwright`, the `chrome` binary there takes `--headless=new --no-sandbox --window-size=390,844 --screenshot=out.png <file or url>` and writes a phone-sized PNG.

Then from the repo root:

```
pnpm install
cd services/api && uv sync
```

## Commands

TypeScript, from the root:

```
pnpm test                          # every package: engraver, web app
pnpm typecheck
pnpm --filter barline-engrave test # the engraver alone, golden SVG snapshots included
pnpm --filter @barline/web test
pnpm --filter @barline/web dev     # http://localhost:5173
pnpm --filter @barline/web build
```

The package names differ on purpose: the engraver is `barline-engrave`, unscoped because it is meant to be published on its own under the MIT licence, while `@barline/chart-schema` and `@barline/web` belong to this repository. Use those exact names with `--filter`.

Python, from `services/api`:

```
uv run pytest -q
uv run ruff check .
uv run uvicorn barline_api.main:app --reload   # GET /health, POST /charts/validate
```

Render a fixture, from `packages/engrave`:

```
pnpm render ../chart-schema/fixtures/teacher-beats.chart.json out.svg 420 --counts --labels
```

The third argument is the page width; `--numbers` adds bar numbers. Open the SVG in a browser.

## Ground rules and the reason behind each

- The chart JSON Schema is the contract. Both languages trust it, so a format change that reaches only one side breaks the other silently.
- Positions and durations are exact rationals. A triplet eighth is 1/12 of a whole note; a float is not, and the engraver, the playhead and the validator must agree to the last onset.
- Notation follows `.claude/skills/barline-notation/SKILL.md`. The notation-expert agent decides how something should look; the drum-coach decides whether a teacher would write it that way.
- `teacher-beats.chart.json` and `docs/renders/teacher-beats.png` are the reference for beginner notation. If a change makes that render worse, the change is wrong, whatever the tests say.
- No song titles, artist names or transcriptions of copyrighted parts, anywhere. The catalogue is original by design; the product cannot carry the licensing cost of anything else.
- Plain language in docs and UI copy, no em dashes. A learner at the kit reads the screen at arm's length.
- No personal names in code, fixtures, docs, commits or pull requests. Refer to people by role: the owner, the teacher, the reviewer.
- No secrets in the repo. Only public `VITE_` values appear in `.env.example`, with placeholders; `.gitignore` excludes every other `.env*`.
- The database schema changes only through migrations. Change a table in the dashboard and the next `supabase db reset` forgets it.
- Every table gets RLS enabled and forced, four verb policies with both clauses, and a revoke from anon, in the migration that creates it; the schema guard test fails otherwise. No data before RLS.
- Signed out is the complete product, and nothing under `apps/web/src/playback/` imports sync; `sync/boundary.test.ts` enforces it. Playback never waits on the network.
- Every synced record carries `updatedAt`; that is the conflict key.
- The Supabase client is used in one adapter file, loaded lazily. Everything else depends on `SyncBackend` and is tested with the fake.
- Remote data is validated on arrival with the same code that validates localStorage. Both are untrusted input.

## Adding a catalogue chart

1. Write the JSON by hand under `packages/chart-schema/fixtures/catalogue/`, named by level and content: `2-open-hihat-and-of-4.chart.json`. `.claude/skills/barline-chart-format/SKILL.md` has the shape and a minimal beginner bar. The catalogue-author agent does this from a brief.
2. Title and notes describe the music, never a song or an artist. Tags come only from `packages/chart-schema/taxonomy.json`; difficulty follows the rubric in `docs/barline-catalogue-schema.md`. `rights` is `{ "source": "original", "status": "private", "author": "Barline" }` until reviewed.
3. Beginner charts (levels 1 and 2) are single voice, stems up, eighths beamed across the half bar. Move to two voices only when kick and hands diverge.
4. Validate on both sides: `pnpm --filter barline-engrave test` and, in `services/api`, `uv run pytest -q`. Both suites walk the fixtures folder, so a new file is picked up with no registration.
5. Render it with `pnpm render` at 390 and at 860 and look at it.
6. Ask the drum-coach agent for a review (verdict, playability, the level, the wording), then apply the feedback.

The web app picks the file up at build time; it appears in the library with no other change.

## Changing the chart format

One pull request, and all of these in it:

1. `packages/chart-schema/schema/barline-chart.schema.json`.
2. `packages/chart-schema/src/index.ts`, the TypeScript types, by hand.
3. The Pydantic models, regenerated from `services/api`:

   ```
   uv run datamodel-codegen --input ../../packages/chart-schema/schema/barline-chart.schema.json \
     --input-file-type jsonschema --output barline_api/chart/models.py \
     --output-model-type pydantic_v2.BaseModel --use-standard-collections --use-union-operator --field-constraints \
     --class-name Chart
   ```

4. Both validators if a rule changes: `packages/engrave/src/validate.ts` and `services/api/barline_api/chart/validate.py`, with a test on each side.
5. The engraver and playback if the new field is drawn or heard.
6. `docs/barline-chart-model.md` and the two skills under `.claude/skills`.
7. Fixtures that show the new field, and the conventions sheet if it is visual.

Minor versions add optional fields only. A major version needs a migration function in both languages.

## Adding a migration

1. Name it in sequence, `supabase/migrations/000N_short_description.sql` (the CLI's `supabase migration new` produces a timestamped name; either is fine, the order is what matters).
2. Copy the pattern from `0002_practice_days_last_chart.sql`: create the table with `user_id` referencing `auth.users` on delete cascade, `updated_at` and `synced_at`; attach `set_user_id` and `set_sync_times`; then enable and force RLS, `revoke all ... from public, anon`, grant the four verbs to `authenticated`, and one policy per verb using `auth.uid() = user_id`, with `with check` on insert and update.
3. Add a pgTAP test under `supabase/tests/database/` inside `begin ... rollback`, and update the count in `0001_schema_guard.test.sql`, which knows how many tables there are.
4. Run the tests: `supabase db reset && supabase test db` with Docker, or the plain Postgres route in `docs/tour.md`.
5. Say in the pull request whether the migration must be applied before or after the app build that uses it. The owner applies it to the hosted project with `supabase db push`, or by pasting it into the SQL editor and running `supabase migration repair --status applied 000N`; `docs/accounts-setup.md` records each one.

## Working on the web app

- Design tokens live at the top of `apps/web/src/styles.css`: surfaces, text, the amber accent, notation ink, `--target: 44px`. Use them; no hex values in components.
- Every tap target is at least 44px (`min-height: var(--target)`). Focus rings are the global `:focus-visible` rule; never remove an outline without replacing it.
- Phone first. Design at 390 wide in portrait, then let it grow, and check landscape, where the dock and the chart share the height.
- A pull request that changes a screen carries a screenshot at 390x844; the Chromium note above is one way to make it.
- Playback code never imports sync, and no await sits between the user's tap and the first sound.
- Copy is plain and short; the drum-coach agent reviews wording a learner reads.

## Testing conventions

- Vitest on the TypeScript side; the web app runs in jsdom with testing-library for screens. Tests sit beside the code as `*.test.ts` or `*.test.tsx`; the engraver keeps its tests under `packages/engrave/test`.
- Fake, do not mock. `sync/fakeBackend.ts` stands in for Supabase and can go offline or answer 401 or 403; `playback/fakeClock.ts` drives the transport deterministically; `playback/noopKit.ts` records what would have sounded. Inject clocks and storage rather than stubbing globals.
- Golden SVG snapshots (`packages/engrave/test/__snapshots__`) change only on purpose: render both fixtures, look at them, and say in the pull request what moved and why.
- Both validators walk every file under `packages/chart-schema/fixtures`, so a broken fixture fails both suites. pytest and ruff on the Python side.

## The agent team

Subagents in `.claude/agents/`, described in `docs/agent-team.md`:

- product-owner: scope, stories with acceptance criteria, `docs/backlog.md`. At the start of a milestone or when a request would grow scope.
- notation-expert: how notation should look and be modelled. Reviews every engraver or fixture change, rendering rather than guessing from code.
- drum-coach: playability, level, whether a teacher would write it that way, and the wording a learner sees. Reviews every catalogue chart and practice feature.
- catalogue-author: writes original charts from a brief, validates and renders them, then hands them to the drum-coach.
- tech-lead: read-only review of correctness, tests and the contract across both languages, before every merge.

Two skills under `.claude/skills/`: `barline-notation` (the conventions summary) and `barline-chart-format` (how to write and validate a chart, with the eight rules). Load them whenever a task touches how a chart looks.

## Pull request conventions

- Small pull requests, one story or one slice each, on a branch.
- The description is one paragraph a drummer could read: what changed for them and why. Technical notes may follow, but the paragraph comes first.
- No personal names in the text or the commits. Say the owner, the teacher, the reviewer.
- If a golden snapshot moved, say why. If a migration is included, say when it is applied relative to the deploy.
- Reviews: the tech-lead always; the notation-expert for engraver and fixture changes; the drum-coach for catalogue content and practice features.
- The owner merges when the reviewers say merge and CI is green.

## Definition of done

Tests pass on both sides, typecheck is clean, ruff is clean, the golden SVG snapshots were updated on purpose and not by accident, the reference render is no worse, and the change is described in the pull request in one paragraph a drummer could read.
