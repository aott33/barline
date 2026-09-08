# Barline

Drum practice with charts that are actually correct.

A drum practice app that renders proper drum-set notation the way a teacher writes it, with the loop, slow-down, count-in and click tools a learner needs, and an original catalogue of grooves and fills searchable by musical content. Local-first: everything works signed out, and an optional account syncs loops, tempos, favourites and practice history between devices.

Monorepo: a TypeScript notation engraver and web app, a Python API service, and the account database as SQL migrations.

## Start here

- `docs/architecture.md`: how the pieces fit, the chart contract, the engraver, playback, sync, the database, CI and deployment, and why each decision was made.
- `docs/contributing.md`: machine setup, commands, the ground rules, how to add a chart, a format change or a migration, testing, the agent team, pull requests and the definition of done.
- `docs/tour.md`: a first-week reading order through the code with something to try at each step.
- `docs/barline-product-spec.md`: what is being built and for whom.
- `docs/barline-chart-model.md`: the chart format explained, and the rules the schema cannot express.
- `docs/accounts-setup.md`: the owner's checklist for the hosted Supabase and Vercel projects.

`CLAUDE.md` holds the ground rules in short form.

## Layout

```
packages/chart-schema   JSON Schema for the chart format, TS types, tag taxonomy, fixtures and the catalogue
packages/engrave        barline-engrave: chart in, shapes or SVG out; playback timeline; validator. MIT, no framework
apps/web                Vite + React app: library, chart viewer, practice dock, playback, accounts and sync
services/api            FastAPI service: validation, token checks and the private chart write path; Vercel Python functions
supabase                account database: migrations, pgTAP policy tests, local stack config
docs/                   specs, briefs, review notes, rendered fixtures, the original prototype
.claude/                agent team and skills (see docs/agent-team.md)
```

## Commands

TypeScript side (Node 22, pnpm 9 via corepack):

```
pnpm install
pnpm test           # engraver and web app tests, including golden SVG snapshots
pnpm typecheck
pnpm --filter @barline/web dev
```

Python side (uv):

```
cd services/api
uv sync
uv run pytest -q
uv run ruff check .
uv run uvicorn barline_api.main:app --reload
```

Render a fixture to SVG:

```
cd packages/engrave
pnpm render ../chart-schema/fixtures/teacher-beats.chart.json out.svg 420 --counts --labels
```

Database policy tests need Docker and the Supabase CLI (`supabase start`, `supabase test db`); `supabase/README.md` and `docs/tour.md` cover the plain Postgres route.

## The contract

`packages/chart-schema/schema/barline-chart.schema.json` is the source of truth for what a chart is. The TypeScript types in `packages/chart-schema/src/index.ts` are maintained by hand beside it; the Pydantic models in `services/api/barline_api/chart/models.py` are generated from it:

```
cd services/api
uv run datamodel-codegen --input ../../packages/chart-schema/schema/barline-chart.schema.json \
  --input-file-type jsonschema --output barline_api/chart/models.py \
  --output-model-type pydantic_v2.BaseModel --use-standard-collections --use-union-operator --field-constraints \
  --class-name Chart
```

Nine semantic rules (voice sums, tuplet sums, articulation fit, repeat structure, rights, and the size bounds the schema also carries) are implemented twice, in `packages/engrave/src/validate.ts` and `services/api/barline_api/chart/validate.py`, and both suites run against every fixture.

## Fixtures

- `teacher-beats.chart.json`: six beginner beats from a teacher's lesson sheet. Single-voice teaching style, half-bar beaming, counts. The engraver has to reproduce `docs/renders/teacher-beats.png` from it.
- `example-ghost-groove.chart.json`: two voices, ghost notes, open hi-hat, triplet fill with flam and sticking, buzz roll, x3 repeat with a simile bar, choke.
- `conventions-sheet.chart.json`: every notehead, articulation, rhythm and structure on one page for the teacher to mark up (`docs/conventions-sheet.md`).
- `catalogue/`: the original charts the app ships with, levels 1 to 5, reviewed by the drum-coach agent.

## Status

M0 and M1 done: specs, schema, taxonomy, engraver with tests, Python validator, chart viewer with playback. M2 done in the main: the catalogue, library, favourites, practice history, accounts and sync are live. M3 in progress: the private charts table, the API's token checks and validated write path are in; My charts in the library, the phone editor and sharing by link are next. `docs/backlog.md` has the detail.
