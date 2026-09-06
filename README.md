# Barline

Drum practice with charts that are actually correct.

Monorepo for the Barline product: a TypeScript notation engraver and web app, and a Python service for charts, catalogue and imports. Product spec, chart model and catalogue schema live in `docs/`.

## Layout

```
packages/chart-schema   JSON Schema for the chart format, taxonomy, fixtures, TS types
packages/engrave        barline-engrave: chart in, shapes or SVG out. MIT. No framework dependency.
apps/web                Vite + React chart viewer (M1)
services/api            FastAPI service: validation now, catalogue and imports next
supabase                account database: migrations, RLS policy tests, local stack config
docs/                   specs, review brief, rendered fixtures, the original prototype
```

## Setup

TypeScript side (pnpm 9, Node 22):

```
pnpm install
pnpm test           # engraver tests, including golden SVG snapshots
pnpm typecheck
pnpm --filter @barline/web dev
```

Python side (uv):

```
cd services/api
uv sync
uv run pytest -q
uv run uvicorn barline_api.main:app --reload
```

Render a fixture to SVG:

```
cd packages/engrave
pnpm render ../chart-schema/fixtures/teacher-beats.chart.json out.svg 420 --counts --labels
```

## The contract

`packages/chart-schema/schema/barline-chart.schema.json` is the source of truth for what a chart is. The TypeScript types are hand-maintained beside it for now; the Pydantic models in `services/api/barline_api/chart/models.py` are generated from it:

```
cd services/api
uv run datamodel-codegen --input ../../packages/chart-schema/schema/barline-chart.schema.json \
  --input-file-type jsonschema --output barline_api/chart/models.py \
  --output-model-type pydantic_v2.BaseModel --use-standard-collections --use-union-operator --field-constraints \
  --class-name Chart
```

Eight semantic rules the schema can't express (voice sums, tuplet sums, articulation fit, repeat structure, rights) are implemented twice, in `packages/engrave/src/validate.ts` and `services/api/barline_api/chart/validate.py`, and both run against the same fixtures.

## Fixtures

- `teacher-beats.chart.json`: six beginner beats transcribed from a teacher's lesson sheet. Single-voice teaching style, half-bar beaming, counts. The engraver has to reproduce `docs/renders/teacher-beats.png` from it.
- `example-ghost-groove.chart.json`: two voices, ghost notes, open hi-hat, triplet fill with flam and sticking, buzz roll, x3 repeat with a simile bar, choke.

## Status

M0 done (specs, schema, taxonomy). M1 in progress: engraver ported to TypeScript against the real chart model with tests; Python validator and API skeleton; chart viewer. Next: M2 backend and library.
