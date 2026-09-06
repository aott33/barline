# Supabase project files

The database schema for accounts and sync lives here as plain SQL. The hosted
dashboard is read-only for schema: every change is a migration in this folder,
applied locally first and to the hosted project by the CLI. If you change a table
in the dashboard the next `supabase db reset` will not know about it.

## Local development

You need Docker and the Supabase CLI. Install the CLI from the releases page
(https://github.com/supabase/cli/releases) or with your package manager.

```
supabase start        # Postgres, auth and the local mail viewer, using config.toml
supabase db reset     # drop the local database and replay every migration
supabase test db      # run the pgTAP tests under tests/database
supabase stop         # when you are done
```

`supabase start` prints the local API URL and the publishable key. Put them in
`apps/web/.env` as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the file is
ignored by git; `apps/web/.env.example` shows the shape). Magic-link and
six-digit-code emails land in the local mail viewer, whose URL `supabase start`
also prints.

The Postgres major version in `config.toml` must match the hosted project.

## Adding a migration

```
supabase migration new short_description
```

That creates `migrations/<timestamp>_short_description.sql`. Write the SQL, then
`supabase db reset` to replay everything from scratch and `supabase test db` to
run the policy tests. Every new table needs, in the same migration: row-level
security enabled and forced, `revoke all ... from public, anon`, a grant to
`authenticated`, and one policy per verb (`with check` on insert and update,
`using` on select, update and delete). The schema guard test fails otherwise.

Never put data in a table before its policies exist.

## Tests

`tests/database/*.test.sql` are pgTAP files. Each one runs inside `begin ...
rollback`, so it leaves no rows behind. To act as a signed-in user a test does
what PostgREST does:

```sql
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', '<user uuid>', 'role', 'authenticated')::text, true);
```

`0001_schema_guard` checks every public table for RLS, policies and anon
privileges. `0002_own_rows` walks two users through inserts, cross-user reads
and writes, anon access, the `updated_at` clamp, cascade on delete and
`delete_my_account()`.

CI runs the same two commands (`supabase db start`, `supabase test db`) in
`.github/workflows/supabase.yml` whenever anything under `supabase/` changes.

## Deploying to the hosted project

Secrets (database password, access token, SMTP credentials) live only in the
Supabase dashboard and GitHub Actions secrets. Nothing in this folder needs them.
Linking and pushing migrations is a manual step for now:

```
supabase link --project-ref <ref>
supabase db push
```
