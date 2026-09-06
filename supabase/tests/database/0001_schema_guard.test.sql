-- Schema guard: every table in public has row-level security enabled and
-- forced, a policy for each of the four verbs with the right clauses, and no
-- privileges for anon. A new table that forgets any of this fails here.
begin;
create extension if not exists pgtap with schema extensions;
select plan(11);

select is(
  (select count(*) from pg_tables where schemaname = 'public'),
  5::bigint,
  'the five account tables exist in public'
);

select bag_eq(
  $$select tablename from pg_tables where schemaname = 'public'$$,
  $$values ('preferences'), ('chart_settings'), ('favourites'), ('practice_days'), ('last_chart')$$,
  'they are preferences, chart_settings, favourites, practice_days and last_chart'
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
    where t.schemaname = 'public'
      and not has_table_privilege('authenticated', format('%I.%I', t.schemaname, t.tablename), priv)),
  0::bigint,
  'authenticated can select, insert, update and delete on every public table'
);

select ok(
  has_function_privilege('authenticated', 'public.delete_my_account()', 'EXECUTE')
    and not has_function_privilege('anon', 'public.delete_my_account()', 'EXECUTE'),
  'delete_my_account is callable by authenticated and not by anon'
);

select * from finish();
rollback;
