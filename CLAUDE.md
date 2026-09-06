# Barline

Drum practice app with charts that are actually correct. Monorepo: TypeScript engraver and web app, Python API. Read `docs/barline-product-spec.md` before proposing features and `docs/barline-chart-model.md` before touching anything that reads or writes a chart.

## Ground rules

- The chart JSON Schema (`packages/chart-schema/schema/barline-chart.schema.json`) is the contract. Never change the format without updating the schema, the TS types, the generated Pydantic models, both validators, and the chart model doc, in one PR.
- Positions and durations are exact rationals. No floats in musical time, ever.
- Notation follows the conventions in `.claude/skills/barline-notation/SKILL.md`. When in doubt, the `notation-expert` agent decides; when the question is "would a teacher write it this way", the `drum-coach` agent decides.
- `packages/chart-schema/fixtures/teacher-beats.chart.json` and its render `docs/renders/teacher-beats.png` are the reference for beginner notation. A change that makes that render worse is wrong.
- No song titles, artist names or transcriptions of copyrighted parts anywhere in catalogue content, tests or fixtures. Descriptive names only.
- Plain language in docs and UI copy. No em dashes.
- No personal names in code, fixtures, docs, commit messages or pull request text. Refer to people by role: the teacher, the owner, the reviewer.

## Commands

- TypeScript: `pnpm install`, `pnpm test`, `pnpm typecheck`, `pnpm --filter @barline/web dev`
- Python: `cd services/api && uv sync && uv run pytest -q && uv run ruff check .`
- Render a fixture: `cd packages/engrave && pnpm render ../chart-schema/fixtures/<file> out.svg 420 --counts --labels`
- Regenerate Pydantic models after a schema change: see README.

## Definition of done

Tests pass on both sides, typecheck clean, ruff clean, the golden SVG snapshots were updated on purpose (not by accident), and the change is described in the PR in one paragraph a drummer could read.
