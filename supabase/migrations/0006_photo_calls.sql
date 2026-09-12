-- The photo tally, M3-121.6 (docs/2-0-paper-to-phone-brief.md): one row per
-- reading an account asked for, so the API can refuse the day's next sheet
-- before it spends money on it.
--
-- Photo import is switched on by a list in the API's own environment, and a
-- list is a thing a person edits. The per-account window the route already
-- holds lives in one copy of the function's memory, which means it forgets
-- on every cold start and counts nothing across the copies a busy minute
-- spawns. This table is the durable count: the route reads the last 24
-- hours before it calls the model, and writes a row after the model answers.
--
-- The rows are append-only and they are a bill, not the drummer's data. The
-- client never reads them: there is nothing here a drummer would want to see
-- that the editor does not already show, and an account's spend is the
-- owner's business rather than a thing to publish back to the phone. So
-- `authenticated` is granted nothing at all, which makes this the third
-- shape of API-written table after charts (select and delete) and, when it
-- lands, entitlements (select). The schema guard holds the list.
--
-- The photo itself is nowhere in here. A row is an id, an owner, a time and
-- a number of cents.

-- Table ----------------------------------------------------------------------

create table public.photo_calls (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  called_at timestamptz not null default now(),
  -- What the reading cost, in cents, as the API computed it from the reply's
  -- token counts. A refusal the model was paid for still carries its cost; a
  -- sheet refused before the call is never a row.
  cost_cents integer not null check (cost_cents >= 0)
);

-- The one read: this account's rows since a moment 24 hours ago.
create index photo_calls_user_called_idx on public.photo_calls (user_id, called_at);

-- Row-level security ---------------------------------------------------------

alter table public.photo_calls enable row level security;
alter table public.photo_calls force row level security;
revoke all on public.photo_calls from public, anon, authenticated;
grant select, insert, update on public.photo_calls to service_role;

-- service_role bypasses row-level security, so these never filter anything;
-- they state the contract, that a row always names the owner the API took
-- from the verified token. api_update and api_delete exist because the guard
-- wants a policy for every verb; nothing updates a tally row and nothing
-- deletes one. Delete is not granted to anybody at all, on purpose: these
-- rows are a bill, and a leaked key should not be able to erase the record
-- of what it spent. A row still goes when the account does, by the cascade
-- above, which runs with the rights of the constraint and not of a grant.
create policy api_select on public.photo_calls for select to service_role using (true);
create policy api_insert on public.photo_calls for insert to service_role with check (user_id is not null);
create policy api_update on public.photo_calls for update to service_role using (true) with check (user_id is not null);
create policy api_delete on public.photo_calls for delete to service_role using (true);
