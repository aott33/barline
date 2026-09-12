-- Schema guard: every table in public has row-level security enabled and
-- forced, a policy for each of the four verbs with the right clauses, and no
-- privileges for anon. A new table that forgets any of this fails here.
--
-- One table is written by the API and not by the client: charts (0004). The
-- authenticated role may select and delete its own rows there and nothing
-- else; insert and update belong to service_role, which the API uses. The
-- checks at the end pin that down so a later grant cannot quietly open it.
begin;
create extension if not exists pgtap with schema extensions;
select plan(15);

select is(
  (select count(*) from pg_tables where schemaname = 'public'),
  6::bigint,
  'the six account tables exist in public'
);

select bag_eq(
  $$select tablename from pg_tables where schemaname = 'public'$$,
  $$values ('preferences'), ('chart_settings'), ('favourites'), ('practice_days'), ('last_chart'), ('charts')$$,
  'they are preferences, chart_settings, favourites, practice_days, last_chart and charts'
);

select is(
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity),
  0::bigint,
  'every public table has row-level security enabled'
);

select is(
  (select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relforcerowsecurity),
  0::bigint,
  'every public table forces row-level security on its owner too'
);

select is(
  (select count(*) from pg_tables t
    where t.schemaname = 'public'
      and not exists (select 1 from pg_policies p where p.schemaname = t.schemaname and p.tablename = t.tablename)),
  0::bigint,
  'every public table has at least one policy'
);

select is(
  (select count(*) from pg_tables t cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) as verb
    where t.schemaname = 'public'
      and not exists (select 1 from pg_policies p where p.schemaname = t.schemaname and p.tablename = t.tablename and p.cmd = verb)),
  0::bigint,
  'every public table has a policy for each of select, insert, update and delete'
);

select is(
  (select count(*) from pg_policies where schemaname = 'public' and cmd in ('INSERT', 'UPDATE') and with_check is null),
  0::bigint,
  'every insert and update policy carries a with check clause'
);

select is(
  (select count(*) from pg_policies where schemaname = 'public' and cmd in ('SELECT', 'UPDATE', 'DELETE') and qual is null),
  0::bigint,
  'every select, update and delete policy carries a using clause'
);

select is(
  (select count(*) from pg_tables t
    cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as priv
    where t.schemaname = 'public'
      and has_table_privilege('anon', format('%I.%I', t.schemaname, t.tablename), priv)),
  0::bigint,
  'anon has no privilege on any public table'
);

select is(
  (select count(*) from pg_tables t
    cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) as priv
    where t.schemaname = 'public' and t.tablename <> 'charts'
      and not has_table_privilege('authenticated', format('%I.%I', t.schemaname, t.tablename), priv)),
  0::bigint,
  'authenticated can select, insert, update and delete on every client-written table'
);

-- charts: the client reads and deletes its own rows; only the API writes.
select ok(
  has_table_privilege('authenticated', 'public.charts', 'SELECT')
    and has_table_privilege('authenticated', 'public.charts', 'DELETE'),
  'authenticated can select and delete on charts'
);
select ok(
  not has_table_privilege('authenticated', 'public.charts', 'INSERT')
    and not has_table_privilege('authenticated', 'public.charts', 'UPDATE'),
  'authenticated can neither insert nor update charts: the API does that'
);
select ok(
  has_table_privilege('service_role', 'public.charts', 'INSERT')
    and has_table_privilege('service_role', 'public.charts', 'UPDATE'),
  'service_role, which the API uses, can insert and update charts'
);
select bag_eq(
  $$select policyname || ':' || cmd || ':' || array_to_string(roles, ',') from pg_policies where schemaname = 'public' and tablename = 'charts'$$,
  $$values ('own_select:SELECT:authenticated'), ('own_delete:DELETE:authenticated'), ('api_insert:INSERT:service_role'), ('api_update:UPDATE:service_role')$$,
  'the charts policies are own_select and own_delete for authenticated, api_insert and api_update for service_role'
);

select ok(
  has_function_privilege('authenticated', 'public.delete_my_account()', 'EXECUTE')
    and not has_function_privilege('anon', 'public.delete_my_account()', 'EXECUTE'),
  'delete_my_account is callable by authenticated and not by anon'
);

select * from finish();
rollback;
