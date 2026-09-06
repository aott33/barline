-- Accounts and sync, slice 1: the four account tables from docs/m2-accounts-architecture.md.
--
-- Every table: user_id references auth.users and cascades on delete; updated_at is
-- the client's write time (latest write wins); synced_at is the server time of
-- the write. Policies use auth.uid() and nothing else from the auth schema.
-- Row-level security is enabled and forced, anon has no privileges, and the
-- authenticated role gets one policy per verb, with both clauses where they apply.

-- Tables ---------------------------------------------------------------------

create table public.preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  guide_level smallint not null default 100 check (guide_level between 0 and 100),
  last_chart_id text,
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

create table public.practice_sessions (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  chart_id text not null,
  started_at timestamptz not null,
  ended_at timestamptz not null check (ended_at >= started_at),
  passes integer not null check (passes >= 0),
  bpm_start smallint not null,
  bpm_end smallint not null,
  loop jsonb,
  device_id text
);

-- Sessions have no user-keyed primary key, so the policy filter and the
-- per-chart history view need this index.
create index practice_sessions_user_started_idx on public.practice_sessions (user_id, started_at desc);

-- Triggers -------------------------------------------------------------------

-- A client may omit user_id; the row belongs to whoever is signed in. A wrong
-- user_id is not corrected here: the insert policy rejects it.
create function public.set_user_id() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is null then
    new.user_id := auth.uid();
  end if;
  return new;
end;
$$;

-- synced_at is always the server's time. updated_at is the client's clock and
-- may never run more than five minutes ahead of the server, so a wrong clock
-- cannot win every conflict for ever.
create function public.set_sync_times() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.synced_at := now();
  if new.updated_at > now() + interval '5 minutes' then
    new.updated_at := now() + interval '5 minutes';
  end if;
  return new;
end;
$$;

create trigger preferences_set_user_id before insert on public.preferences
  for each row execute function public.set_user_id();
create trigger preferences_set_sync_times before insert or update on public.preferences
  for each row execute function public.set_sync_times();

create trigger chart_settings_set_user_id before insert on public.chart_settings
  for each row execute function public.set_user_id();
create trigger chart_settings_set_sync_times before insert or update on public.chart_settings
  for each row execute function public.set_sync_times();

create trigger favourites_set_user_id before insert on public.favourites
  for each row execute function public.set_user_id();
create trigger favourites_set_sync_times before insert or update on public.favourites
  for each row execute function public.set_sync_times();

create trigger practice_sessions_set_user_id before insert on public.practice_sessions
  for each row execute function public.set_user_id();

-- Row-level security ---------------------------------------------------------

alter table public.preferences enable row level security;
alter table public.preferences force row level security;
revoke all on public.preferences from public, anon;
grant select, insert, update, delete on public.preferences to authenticated;
create policy own_select on public.preferences for select using (auth.uid() = user_id);
create policy own_insert on public.preferences for insert with check (auth.uid() = user_id);
create policy own_update on public.preferences for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy own_delete on public.preferences for delete using (auth.uid() = user_id);

alter table public.chart_settings enable row level security;
alter table public.chart_settings force row level security;
revoke all on public.chart_settings from public, anon;
grant select, insert, update, delete on public.chart_settings to authenticated;
create policy own_select on public.chart_settings for select using (auth.uid() = user_id);
create policy own_insert on public.chart_settings for insert with check (auth.uid() = user_id);
create policy own_update on public.chart_settings for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy own_delete on public.chart_settings for delete using (auth.uid() = user_id);

alter table public.favourites enable row level security;
alter table public.favourites force row level security;
revoke all on public.favourites from public, anon;
grant select, insert, update, delete on public.favourites to authenticated;
create policy own_select on public.favourites for select using (auth.uid() = user_id);
create policy own_insert on public.favourites for insert with check (auth.uid() = user_id);
create policy own_update on public.favourites for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy own_delete on public.favourites for delete using (auth.uid() = user_id);

alter table public.practice_sessions enable row level security;
alter table public.practice_sessions force row level security;
revoke all on public.practice_sessions from public, anon;
grant select, insert, update, delete on public.practice_sessions to authenticated;
create policy own_select on public.practice_sessions for select using (auth.uid() = user_id);
create policy own_insert on public.practice_sessions for insert with check (auth.uid() = user_id);
create policy own_update on public.practice_sessions for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy own_delete on public.practice_sessions for delete using (auth.uid() = user_id);

-- Account deletion -----------------------------------------------------------

-- Deletes the signed-in user's auth row; the foreign keys cascade to every
-- table above. Runs as the migration owner because the authenticated role has
-- no access to auth.users. The client signs out afterwards and keeps local data.
create function public.delete_my_account() returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'delete_my_account: no user is signed in' using errcode = '28000';
  end if;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
