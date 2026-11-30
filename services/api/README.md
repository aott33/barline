# Bar Line API

FastAPI. Validation of chart documents (no token), Supabase token
verification, and the validated write path for private charts (the
`charts` table from `supabase/migrations/0004_charts.sql`). The Pydantic
models are generated from the chart schema; the nine semantic rules live in
`barline_api/chart/validate.py` beside the TypeScript copy.

## Run locally

```
uv sync
uv run pytest -q
uv run ruff check .
uv run uvicorn barline_api.main:app --reload
```

With no environment set, `GET /health` and `POST /charts/validate` work and
`PUT /charts/{id}` and `DELETE /charts/{id}` answer 503. Once `SUPABASE_URL`
is set there is a project to check a token against, so validate asks for one
too, the way the deployed API does. To exercise the chart endpoints against a
Supabase project, set in the shell (never in a committed file):

```
export SUPABASE_URL=https://<project>.supabase.co
export SUPABASE_SERVICE_ROLE_KEY=<the service role key, secret>
export BARLINE_ALLOWED_ORIGINS=https://barline.io,http://localhost:5173
# only for a project still on the legacy shared JWT secret:
export SUPABASE_JWT_SECRET=<secret>
```

`barline_api/settings.py` documents each value. The startup log names what
is configured and never prints a value.

## Endpoints

- `GET /health`: `{"status": "ok", "schema": "<path>"}`.
- `POST /charts/validate`: a chart document; answers `{"valid", "issues"}`. Bearer token where `SUPABASE_URL` is set, none where it is not.
- `PUT /charts/{id}` (bearer token): `{"title", "rightsSource", "rightsStatus": "private", "updatedAt", "chart"}`; validates, then updates the signed-in user's row or inserts it. 401 bad token, 422 invalid (with `rules` and `bars`), 409 an id another account holds or the account at its cap, 503 unconfigured.
- `DELETE /charts/{id}` (bearer token): soft-deletes the signed-in user's row; 404 for anyone else's.

## Where the schema comes from

`BARLINE_SCHEMA_PATH` when set (the Docker image); else the copy
`scripts/bundle_schema.py` places at `barline_api/schema/` (Vercel runs it
as the build command; git ignores the copy); else the monorepo location. A
missing schema fails at startup with the path in the message.

## Deploy

A Vercel project with root directory `services/api`: `api/index.py` exposes
the app and `vercel.json` rewrites every path to it. `docs/accounts-setup.md`
lists the steps and the environment variables. The Dockerfile at this level
still builds the same service from the repo root.
