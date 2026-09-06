-- Private charts, M3-1 (docs/m3-private-charts-brief.md): a chart a learner
-- or teacher writes is stored under their account and nobody else's.
--
-- The table follows the 0002 pattern with two differences the brief asks for:
--
-- 1. The client never writes. A chart row is only ever inserted or updated by
--    the API (services/api), which runs the schema and the eight rules first
--    and sets user_id from the verified token. The API connects with the
--    service role key, which is Supabase's design for a trusted server: the
--    service_role bypasses row-level security, so the API is trusted to
--    filter every write by the owner it took from the token and never from
--    the request body. The authenticated role therefore gets select and
--    delete only, with own-row policies, and no insert or update privilege at
--    all; a client that tries to write directly is refused before any policy
--    runs. The insert and update policies below name service_role so the
--    schema guard's "one policy per verb" rule still holds and the intent is
--    written down beside the table.
-- 2. Deletion is soft. deleted_at is set by the API (DELETE /charts/{id})
--    and the row stays, so the deletion syncs to the owner's other devices
--    like any other write and a chart that came back from a device that
--    missed the deletion does not resurrect it. A hard delete is still
--    allowed to the owner (own_delete) for the account's own housekeeping.
--
-- Owner decisions carried here: a private chart stays private
-- (rights_status is 'private' and nothing else, there is no publishing path);
-- an imported chart can never be published, kept as its own constraint so
-- the rule survives the day a publishing path arrives; 64 KB per chart and
-- 200 charts per account. Catalogue charts stay in the repo.

-- Table ----------------------------------------------------------------------

create table public.charts (
  -- Client-generated, so a chart written offline keeps its id when it syncs.
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null check (length(title) between 1 and 120),
  -- The chart document as the schema defines it; validated by the API before
  -- it lands here. The bound is a ceiling for a script, not a design limit.
  chart jsonb not null check (octet_length(chart::text) <= 65536),
  rights_source text not null check (rights_source in ('original', 'imported')),
  rights_status text not null default 'private' check (rights_status = 'private'),
  -- Redundant with the status check today, on purpose: when publishing
  -- arrives the status check loosens and this one still stands.
  constraint charts_imported_never_published check (not (rights_source = 'imported' and rights_status = 'published')),
  deleted_at timestamptz,
  updated_at timestamptz not null,
  synced_at timestamptz not null default now()
);

-- The pull: a device asks for the owner's rows synced after the last time it
-- looked, so the pull does not grow with every chart written.
create index charts_user_synced_idx on public.charts (user_id, synced_at);

-- Triggers -------------------------------------------------------------------

create trigger charts_set_sync_times before insert or update on public.charts
  for each row execute function public.set_sync_times();

-- 200 charts per account. The cap function counts under the caller's own
-- policies; the API writes as service_role, which sees every row, so the
-- count is the account's true total. A soft-deleted chart still holds its
-- slot until the owner removes it for good.
create trigger charts_row_cap before insert on public.charts
  for each row execute function public.enforce_row_caps(200, 'id');

-- Row-level security ---------------------------------------------------------

alter table public.charts enable row level security;
alter table public.charts force row level security;
revoke all on public.charts from public, anon, authenticated;
grant select, delete on public.charts to authenticated;
grant select, insert, update, delete on public.charts to service_role;

create policy own_select on public.charts for select to authenticated using (auth.uid() = user_id);
create policy own_delete on public.charts for delete to authenticated using (auth.uid() = user_id);
-- The API's policies. service_role bypasses row-level security, so these
-- never filter anything; they state the contract: a row always names its
-- owner, and the API took that owner from the verified token.
create policy api_insert on public.charts for insert to service_role with check (user_id is not null);
create policy api_update on public.charts for update to service_role using (true) with check (user_id is not null);
