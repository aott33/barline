# Bar Line

Drum practice app with charts that are actually correct. Monorepo: TypeScript engraver and web app, Python API, and the account database under `supabase` (five migrations, five pgTAP suites, `config.toml` for the local stack). Read `docs/barline-product-spec.md` before proposing features and `docs/barline-chart-model.md` before touching anything that reads or writes a chart.

## Ground rules

- The chart JSON Schema (`packages/chart-schema/schema/barline-chart.schema.json`) is the contract. Never change the format without updating the schema, the TS types, the generated Pydantic models, both validators, the chart model doc, the two skills under `.claude/skills` and the fixtures, in one PR.
- Positions and durations are exact rationals. No floats in musical time, ever.
- Notation follows the conventions in `.claude/skills/barline-notation/SKILL.md`. When in doubt, the `notation-expert` agent decides; when the question is "would a teacher write it this way", the `drum-coach` agent decides.
- `packages/chart-schema/fixtures/teacher-beats.chart.json` and its render `docs/renders/teacher-beats.png` are the reference for beginner notation. A change that makes that render worse is wrong.
- No song titles, artist names or transcriptions of copyrighted parts anywhere in catalogue content, tests or fixtures. Descriptive names only.
- Plain language in docs and UI copy. No em dashes.
- No personal names in code, fixtures, docs, commit messages or pull request text. Refer to people by role: the teacher, the owner, the reviewer.

## Accounts and sync

- No secrets in the repo. Public `VITE_` values only in `.env.example` with placeholders. Server-only secrets (the Supabase service role key, model API keys, the GitHub token that files reports) live in the API's Vercel project environment and GitHub Actions secrets, never in the web project's environment and never in a `VITE_` variable.
- The service role key is used only by the API, which sets `user_id` from the verified token and never trusts the request body for ownership.
- The database schema changes only through migrations in `supabase/migrations`. The dashboard is read-only for schema.
- Every table gets RLS enabled and forced, one policy per verb with both clauses, and a revoke from public and anon, in the migration that creates it. A table the client writes grants the four verbs to `authenticated` with own-row policies. A table only the API writes revokes from `authenticated` as well and gives insert and update to `service_role` with policies that name it; what it hands back to `authenticated` is per table and is at most select and delete, never insert or update, with an own-row policy for every verb it does grant (`charts` gets select and delete, `entitlements` select only, `photo_calls` nothing at all). The schema guard test holds the list of API-only tables and the verbs each allows, so a new one of that shape adds a row rather than a special case. No data before RLS.
- Signed out is the complete product. Nothing under `apps/web/src/playback/` imports sync (tested).
- Every synced record carries `updatedAt`; append-only rows carry a client-generated id.
- The Supabase client is used in one adapter file, `apps/web/src/sync/supabaseBackend.ts`, loaded lazily. Everything else depends on `SyncBackend` and is tested with the fake.
- Remote data is validated on arrival with the same code that validates localStorage.

## Commands

- TypeScript: `pnpm install`, `pnpm test`, `pnpm typecheck`, `pnpm --filter @barline/web dev`
- Python: `cd services/api && uv sync && uv run pytest -q && uv run ruff check .`
- Render a fixture: `cd packages/engrave && pnpm render ../chart-schema/fixtures/<file> out.svg 420 --counts --labels`
- Regenerate Pydantic models after a schema change: see README.
- An open backlog item is at most 400 characters, with the reasoning in `docs/briefs/<id>.md`: `python3 scripts/backlog_length.py`, which CI runs. Done items are exempt.
- The unslop scanners (the cues people use to spot AI-made work), which CI runs at high severity: `python3 scripts/unslop/devibe_scan.py apps/web/src`, `python3 scripts/unslop/unslop_text_scan.py docs`, `python3 scripts/unslop/unslop_code_scan.py apps/web/src`. See `scripts/unslop/README.md`.

## Releases

- `CHANGELOG.md` at the root is the release record, in a drummer's words, newest first. Every merged change adds a line under Unreleased (Added, Changed or Fixed) and a dated entry in the backlog's changelog; the release record never names a backlog id.
- A release is one commit: move the Unreleased lines under a heading with the version and the date, and set the same version in `apps/web/package.json` (the menu footer shows it). Merging it to main runs `.github/workflows/release.yml`, which tags the merge `v<version>` and publishes a GitHub release with that changelog section as its notes; no tags by hand. 1.1.x is a fix or a small improvement to 1.1; 2.0 is the next named release in `docs/releases.md`.

## Definition of done

Tests pass on both sides, typecheck clean, ruff clean, the golden SVG snapshots were updated on purpose (not by accident), the change has its line under Unreleased in `CHANGELOG.md`, and the change is described in the PR in one paragraph a drummer could read.
