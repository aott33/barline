# Accounts and sync: architecture note

> This is the decision record written before any of the account code existed. It is kept as the reasoning behind the ground rules. Where it differs from `docs/architecture.md` and `docs/sync-model.md`, those two describe the code as it is today and this note is superseded.

Tech-lead review of the plan in `docs/m2-accounts-brief.md`, recorded before any code. Decisions the owner has made: the app stays local-first and fully usable signed out; sign-in is optional and syncs; the stack is Supabase (Postgres, email auth, row-level security) alongside the existing FastAPI service; the web app stays on Vercel.

## Verdict

Supabase fits. Slices 1 to 4 are user-owned rows read and written by the same user, so Postgres plus RLS plus the REST layer means no backend code until private charts. The risks below each have a mitigation that becomes a ground rule.

## Risks and mitigations

- Lock-in. What is proprietary is small: hosted auth config, the REST URL shape, the client library. Keep the schema only in `supabase/migrations/*.sql`; policies use `auth.uid()` and nothing else from the auth schema; the web app touches the Supabase client in one adapter file behind a `SyncBackend` interface. Exit is a database dump plus any Postgres and another auth provider. Passwordless sign-in means no password hashes to migrate.
- RLS mistakes. Failure modes: a new table without RLS; an insert or update policy with `using` but no `with check`; views without security invoker. Mitigations: enable and force RLS in the migration that creates each table; revoke everything from `anon` on user tables; a trigger sets `user_id = auth.uid()` on insert; a test fails if any public table lacks RLS or has no policies.
- Email delivery. The built-in mailer is for development only; production needs custom SMTP on a domain with SPF, DKIM and DMARC. On a phone a magic link opens in the mail app's browser, not the installed app, and the hash router would misread tokens in the URL fragment. Make the six-digit code the primary path and the link the fallback, handled before routing.
- Free tier. The limit that bites is the pause after inactivity. The app treats "backend unreachable" as "sync off" with no damage to the signed-out experience. Move to a paid tier before real users depend on their history.
- Token verification. Verify JWTs in FastAPI against the project's public JWKS with a cached client, checking issuer, audience and expiry, taking the user id from `sub`. Rotation then needs no deploy. Never call the auth server per request.

## FastAPI

Not needed for slices 1 to 4, so the decision was to keep it building and tested and not to host it until private charts needed a validated write path. That day came with M3: the service is hosted now, as Vercel Python functions in a second Vercel project, chosen over an Edge Function because the Python side already held the generated models, the validator and the token design (`docs/architecture.md`, The API). What slice 1 did do: a `BARLINE_SCHEMA_PATH` override with the monorepo path as fallback, a startup check that loads the schema, and a Dockerfile built from the repo root that copies the schema beside the service, exercised by CI. The product spec's hosting section was updated to match.

## What syncs

- Account, per chart: loop, bpm, count mode, count-in, counts, bar numbers.
- Account, global: guide level (one `preferences` row) and the last chart opened (one `last_chart` row, with its own stamp so the two never overwrite each other).
- Account, per chart per local calendar day per device: practice history. Each device's row is its own record; counts are summed across devices on read (see below).
- Device only: drum labels (default depends on viewport), play side, keep awake, and the device id that names this device's practice rows.

## Tables

All user tables carry `user_id uuid references auth.users(id) on delete cascade`, a client write time `updated_at` (the latest-write-wins key) and a server time `synced_at`.

```sql
create table public.preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  guide_level smallint not null default 100 check (guide_level between 0 and 100),
  updated_at timestamptz not null,
  synced_at timestamptz not null default now()
);

create table public.last_chart (
  user_id uuid primary key references auth.users(id) on delete cascade,
  chart_id text not null,
  updated_at timestamptz not null,
  synced_at timestamptz not null default now()
);

create table public.chart_settings (
  user_id uuid not null references auth.users(id) on delete cascade,
  chart_id text not null,
  bpm smallint not null check (bpm between 40 and 240),
  loop jsonb,
  count_mode text not null check (count_mode in ('off','click','beats','counts')),
  count_in boolean not null,
  counts boolean not null,
  bar_numbers boolean not null,
  updated_at timestamptz not null,
  synced_at timestamptz not null default now(),
  primary key (user_id, chart_id)
);

create table public.favourites (
  user_id uuid not null references auth.users(id) on delete cascade,
  chart_id text not null,
  favourite boolean not null,
  updated_at timestamptz not null,
  synced_at timestamptz not null default now(),
  primary key (user_id, chart_id)
);

create table public.practice_days (
  user_id uuid not null references auth.users(id) on delete cascade,
  chart_id text not null,
  day date not null,
  device_id text not null,
  passes integer not null check (passes >= 0),
  seconds integer not null check (seconds >= 0),
  -- Since migration 0005 the three tempos may be null while passes is 0 (a day
  -- logged by hand or timed, never played), and `logged boolean not null default false` follows them.
  bpm_low smallint not null check (bpm_low between 40 and 240),
  bpm_high smallint not null check (bpm_high between 40 and 240) check (bpm_high >= bpm_low),
  bpm_last smallint not null check (bpm_last between 40 and 240),
  last_at timestamptz not null,
  updated_at timestamptz not null,
  synced_at timestamptz not null default now(),
  primary key (user_id, chart_id, day, device_id)
);
```

Favourites are a boolean state, not row presence, so removal is a write and the same conflict rule covers them, the preferences, the last chart and the chart settings.

Practice days are the one record type not settled by latest write wins. The rule: each device's row is its own record, and counts are summed across devices. One row holds what one device recorded on one chart on one local calendar day (the device's calendar): passes, seconds, the lowest and highest tempo used, and the tempo of the last completed pass with when it completed (`bpm_last`, `last_at`). `device_id` is a random id the client makes once per device and keeps in its device-only store; it goes up only inside these rows. A pass counts only when the chart or the loop plays through to the end; Stop mid-pass counts nothing. Two devices that practiced the same chart on the same day are two rows, and the client adds them up when it shows a day: `passes` and `seconds` summed, `bpm_low` min, `bpm_high` max, `bpm_last` from the row whose `last_at` is later. Taking the max of each counter across devices, the earlier design, undercounted whenever both devices practiced the same day. Only the owning device writes a row, so the table is a plain upsert target keyed on user, chart, day and device; when the client meets a copy of its own row (a push whose reply was lost, say) it merges by larger totals, wider range and later last tempo, which is commutative and idempotent, so a re-pushed row never inflates the count. A queued practice row is never pushed before the pull, so the device always holds the account's copies before it writes. `last_chart_id` was dropped from `preferences` and `practice_sessions` was dropped in migration 0002, before any production data existed.

The pull cursor: `practice_days` is read with `synced_at` greater than the newest value the device has seen for that account (kept per user beside the outbox in localStorage) less a one-minute overlap, so the pull does not grow with every day practiced and a row whose transaction began before the cursor but committed after the last pull is still seen (`synced_at` is transaction start time; the merge is idempotent, so re-seeing rows is free). The cursor advances only when every pulled row was stored. The first pull after a sign-in has no cursor and reads every row; a sign-out, or another user signing in over the first, clears the cursor, since days recorded meanwhile have to meet the account's copies.

## Policies, per table

```sql
alter table public.chart_settings enable row level security;
alter table public.chart_settings force row level security;
revoke all on public.chart_settings from public, anon;
grant select, insert, update, delete on public.chart_settings to authenticated;
create policy own_select on public.chart_settings for select using (auth.uid() = user_id);
create policy own_insert on public.chart_settings for insert with check (auth.uid() = user_id);
create policy own_update on public.chart_settings for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy own_delete on public.chart_settings for delete using (auth.uid() = user_id);
```

Account deletion is a security-definer function that deletes the auth user for `auth.uid()`; the foreign keys cascade. The client then signs out, clears its queue and keeps local data. A client-side "download my data" dumps the account's rows to JSON: the five tables above as one snapshot, and, since M3, the sixth table, `charts`, exported beside it.

## Sync rules

- Latest write wins per record on `updated_at`, tie broken by `synced_at`. A trigger clamps `updated_at` to at most five minutes ahead of server time so a wrong clock cannot win forever. Remote records are validated on arrival with the same code that validates localStorage.
- Local store first: add `updatedAt` to every record, bump the storage keys to v2 with an in-place migration. No Supabase dependency; it unblocks everything.
- Offline queue in localStorage behind the existing storage seam. Upserts coalesce per record, practice rows per chart, day and device. Flush on sign-in, on the `online` event, on becoming visible, and two seconds after a local write. Push, then pull. Backoff with a cap; 401 refreshes and retries; 403 drops the item and reports, because it is a policy bug. Queue entries are tagged with the user id; another user signing in on the same device quarantines the old entries.
- First sign-in: pull everything, then per record: both sides, latest wins; only local, push; only remote, apply. A new account uploads the local store.
- Never block playback. Nothing under `apps/web/src/playback/` imports the sync module. No await between the user gesture and audio start. Remote hydration is a state update, never awaited before first render. While playing, remote changes to the open chart's loop, bpm and count mode wait until stop. Signed out or unreachable means zero network calls. The Supabase client loads lazily, never in the first paint. Practice passes are recorded from the transport's published state in a React effect, never in the scheduler.

## Security basics

Public values (`VITE_SUPABASE_URL`, the publishable key `VITE_SUPABASE_ANON_KEY` and, since M3, `VITE_BARLINE_API_URL`) live in the web project's Vercel environment and in `apps/web/.env.example` with placeholders. Secrets (the service role key, the database password, SMTP credentials, the CLI token) never reach the web project or the bundle: the service role key lives only in the API's own Vercel project, and the rest only in GitHub Actions secrets and the Supabase dashboard. `.gitignore` gets `.env*` with `!.env.example` before the first local env file exists. Restrict auth redirect URLs to production and localhost; keep rate limits on. Later billing columns are written only by a webhook, with column-level revoke so the client cannot promote itself.

## Testing

- Unit, no I/O: the sync engine as pure functions over maps of `{ record, updatedAt }`, queue coalescing, per-user tagging, backoff, with injected clock and storage. A `FakeSyncBackend` that can be offline, return 401 or 403, or delay.
- Integration against local Supabase (Docker plus the CLI): two users, own rows only, no insert with another user's id, anon sees nothing, deletion cascades, the clamp trigger fires, and the schema guard: every public table has RLS and at least one policy.
- CI: a third job on `supabase/**` and `services/api/**` path changes running the local database and the policy tests, not gating the fast jobs. The sign-in flow is checked by hand, once on an installed phone app before launch.

## Ground rules to add to CLAUDE.md when slice 1 starts

- No secrets in the repo; only public `VITE_` values appear in `.env.example`.
- The database schema changes only through checked-in migrations; the dashboard is read-only.
- Every table gets RLS, four verb policies with both clauses, and revoke from anon, in its creating migration, enforced by a test. No data before RLS.
- Signed out is the complete product. Code under the playback folder never imports sync.
- Every synced record carries `updatedAt`; append-only rows carry a client-generated id.
- The Supabase client is used in one adapter file; everything else depends on `SyncBackend` and is tested with the fake.
- Remote data is validated on arrival like localStorage.

## Order of work

Slice 1: env rules and typed accessors (small); split settings into account and device sets with timestamps and v2 keys (medium); Supabase project files and local dev docs (small); migration 0001 with tables, RLS, grants, triggers and the delete function (medium); schema guard and two-user policy tests plus the CI job (medium); `SyncBackend`, fake and adapter skeleton (small); FastAPI schema path override, startup check and Dockerfile (small); docs including a sync model note and spec updates (small).

Slice 2: auth with lazy client, code entry, link fallback and sign-out (medium to large); sync engine unit-tested against the fake (medium); wiring into the chart and library screens with the playback guard (medium); account screen with delete and download (small to medium); production email and redirect allowlist, phone walkthrough (small).

Slices 3 and 4 reuse the engine. Slice 5 decides FastAPI versus an Edge Function.
