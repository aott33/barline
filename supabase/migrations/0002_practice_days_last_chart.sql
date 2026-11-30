-- Accounts and sync, slice 4: practice history becomes one row per chart per
-- day per device, and the last chart moves out of preferences into its own
-- record.
--
-- Owner decision (backlog M2-26): a teacher wants the shape of the week, not
-- the tape of it. Each row holds the passes and seconds one device recorded on
-- one chart on one local calendar day, the lowest and highest tempo used and
-- the tempo of the last completed pass. Each device's row is its own record:
-- two devices that practiced the same chart on the same day are two rows,
-- which the client adds up for display (passes and seconds summed, the widest
-- range, the last tempo of the later pass). Only the device that owns a row
-- writes it, so the table is a plain upsert target; when a device meets a copy
-- of its own row it merges by larger totals, wider range and later last
-- tempo, so a re-pushed row never inflates the count.
--
-- Owner decision (backlog M2-35): the last chart opened and the guide level
-- used to share the preferences row, so under latest write wins a tempo
-- slider nudge on one device could undo a chart opened on another. Each now
-- has its own updated_at.
--
-- No production data exists yet: the practice_sessions table was created by
-- 0001 and never written to, and last_chart_id has only ever held test rows.
-- Dropping both loses nothing.

-- Practice sessions out ------------------------------------------------------

-- Dropping the table takes its index with it.
drop table if exists public.practice_sessions;

-- Practice days --------------------------------------------------------------

create table public.practice_days (
  user_id uuid not null references auth.users(id) on delete cascade,
  chart_id text not null,
  day date not null,
  -- A random id the client makes once per device and keeps in its device-only
  -- store; it travels only inside these rows.
  device_id text not null,
  passes integer not null check (passes >= 0),
  seconds integer not null check (seconds >= 0),
  bpm_low smallint not null check (bpm_low between 40 and 240),
  bpm_high smallint not null check (bpm_high between 40 and 240) check (bpm_high >= bpm_low),
  bpm_last smallint not null check (bpm_last between 40 and 240),
  last_at timestamptz not null,
  updated_at timestamptz not null,
  synced_at timestamptz not null default now(),
  primary key (user_id, chart_id, day, device_id)
);

-- The pull cursor: a device asks for the rows synced after the last time it
-- looked, so the pull does not grow with every day practiced.
create index practice_days_user_synced_idx on public.practice_days (user_id, synced_at);

create trigger practice_days_set_user_id before insert on public.practice_days
  for each row execute function public.set_user_id();
create trigger practice_days_set_sync_times before insert or update on public.practice_days
  for each row execute function public.set_sync_times();

alter table public.practice_days enable row level security;
alter table public.practice_days force row level security;
revoke all on public.practice_days from public, anon;
grant select, insert, update, delete on public.practice_days to authenticated;
create policy own_select on public.practice_days for select using (auth.uid() = user_id);
create policy own_insert on public.practice_days for insert with check (auth.uid() = user_id);
create policy own_update on public.practice_days for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy own_delete on public.practice_days for delete using (auth.uid() = user_id);

-- Last chart -----------------------------------------------------------------

create table public.last_chart (
  user_id uuid primary key references auth.users(id) on delete cascade,
  chart_id text not null,
  updated_at timestamptz not null,
  synced_at timestamptz not null default now()
);

create trigger last_chart_set_user_id before insert on public.last_chart
  for each row execute function public.set_user_id();
create trigger last_chart_set_sync_times before insert or update on public.last_chart
  for each row execute function public.set_sync_times();

alter table public.last_chart enable row level security;
alter table public.last_chart force row level security;
revoke all on public.last_chart from public, anon;
grant select, insert, update, delete on public.last_chart to authenticated;
create policy own_select on public.last_chart for select using (auth.uid() = user_id);
create policy own_insert on public.last_chart for insert with check (auth.uid() = user_id);
create policy own_update on public.last_chart for update using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy own_delete on public.last_chart for delete using (auth.uid() = user_id);

-- Preferences lose the last chart --------------------------------------------

-- No data to carry over: the column was never written by a released build.
alter table public.preferences drop column if exists last_chart_id;
