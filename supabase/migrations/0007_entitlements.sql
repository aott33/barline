-- The paid flag, M3-52.1 (docs/2-0-paper-to-phone-brief.md): one row per
-- account that pays to write, so the free and paid split has somewhere to
-- live before any number is enforced.
--
-- Nothing reads this to decide what a drummer may do. In 2.0 the account
-- screen shows one sentence when it is true and that is all: no count, no
-- paywall, no line in the editor, and the 200-chart cap stays what it is for
-- everyone. The flag exists so the webhook in M3-53.3 has somewhere to write
-- and the free number in M3-52.3 has somewhere to read, and so that neither
-- of those stories has to invent a table under time pressure.
--
-- No row means free. Signing up therefore writes nothing here and the free
-- path touches this table only to find it empty.
--
-- This is not the billing schema. The provider is undecided (open decision 6),
-- and when it is chosen, M3-53.3 needs somewhere to record event ids for
-- idempotency and M3-53.4 needs the provider's own customer id. Neither has a
-- column here, on purpose: this is a two-story table, and widening it now
-- would be guessing at a provider nobody has picked.

-- Table ----------------------------------------------------------------------

create table public.entitlements (
  -- One account has one answer, so the account is the key and the table
  -- cannot hold two of them.
  user_id uuid primary key references auth.users(id) on delete cascade,
  -- No default. The two writers are a person running SQL by hand and the
  -- provider's webhook, and both should have to say which way they mean it;
  -- a default would make the dangerous direction the silent one.
  paid boolean not null,
  -- Where the row came from: 'manual' for the statement in
  -- docs/accounts-setup.md, 'provider' for anything the billing webhook
  -- causes. Not 'checkout': a subscription ending flips paid to false by the
  -- same path, and that write is not a checkout.
  source text not null check (source in ('manual', 'provider')),
  -- Defaulted, unlike the synced tables, because nothing here is a client
  -- clock. set_sync_times clamps this column, it does not fill it, so
  -- without a default a forgotten column in the manual statement is a
  -- not-null violation at an unhelpful hour.
  updated_at timestamptz not null default now(),
  synced_at timestamptz not null default now()
);

-- No index beyond the primary key: every read here is by user id.

-- Triggers -------------------------------------------------------------------

create trigger entitlements_set_sync_times before insert or update on public.entitlements
  for each row execute function public.set_sync_times();

-- Row-level security ---------------------------------------------------------

alter table public.entitlements enable row level security;
alter table public.entitlements force row level security;
revoke all on public.entitlements from public, anon, authenticated;
-- Select and nothing else. An account may see whether it pays; it may not
-- change the answer. charts grants delete as well because a chart is the
-- owner's to throw away, and an entitlement is not: the account did not
-- create the row, cannot mean anything by removing it, and a client delete
-- would drop a paying account to free with no webhook involved and no record
-- of who did it.
grant select on public.entitlements to authenticated;
grant select, insert, update, delete on public.entitlements to service_role;

create policy own_select on public.entitlements for select to authenticated using (auth.uid() = user_id);
-- The API's policies. service_role bypasses row-level security, so these
-- never filter anything; they state the contract, that a row always names the
-- owner the API took from the verified token. api_delete is granted and
-- policied for uniformity with the other API-written tables rather than
-- because anything deletes: the row goes with the account, by the cascade
-- above, which needs no grant.
create policy api_insert on public.entitlements for insert to service_role with check (user_id is not null);
create policy api_update on public.entitlements for update to service_role using (true) with check (user_id is not null);
create policy api_delete on public.entitlements for delete to service_role using (true);
