-- Schema guard: every table in public has row-level security enabled and
-- forced, a policy for each of the four verbs with the right clauses, and no
-- privileges for anon. A new table that forgets any of this fails here.
--
-- Some tables are written by the API and not by the client: charts (0004),
-- where the client reads and deletes its own rows, photo_calls (0006), where
-- the client has nothing at all, and entitlements (0007), where it reads and
-- nothing more. Insert and update always belong to
-- service_role, which the API uses. The list at the end names each such
-- table and the verbs authenticated may hold on it, so a later grant cannot
-- quietly open one and a new table of this shape adds a row rather than a
-- special case.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

select is(
  (select count(*) from pg_tables where schemaname = 'public'),
  8::bigint,
  'the eight account tables exist in public'
);

select bag_eq(
  $$select tablename from pg_tables where schemaname = 'public'$$,
  $$values ('preferences'), ('chart_settings'), ('favourites'), ('practice_days'), ('last_chart'), ('charts'), ('photo_calls'), ('entitlements')$$,
  'they are preferences, chart_settings, favourites, practice_days, last_chart, charts, photo_calls and entitlements'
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

-- The API-only tables: the client never inserts or updates, the API does as
-- service_role. Each row is the table and the verbs authenticated may hold
-- on it. A verb it holds and is not listed, or a listed verb it does not
-- hold, fails below. A new table of this shape adds one row here.
create temporary table api_only (
  tablename text primary key,
  -- The 'never insert or update' half of the rule below, held by the table rather than trusted to the list.
  client_verbs text[] check (not (client_verbs && array['INSERT', 'UPDATE']))
);
insert into api_only values
  ('charts',       array['SELECT', 'DELETE']),
  ('photo_calls',  array[]::text[]),
  ('entitlements', array['SELECT']);

select is(
  (select count(*) from pg_tables t
    cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) as priv
    where t.schemaname = 'public' and t.tablename not in (select tablename from api_only)
      and not has_table_privilege('authenticated', format('%I.%I', t.schemaname, t.tablename), priv)),
  0::bigint,
  'authenticated can select, insert, update and delete on every client-written table'
);

-- The API-only tables, by the list above rather than one case per table.
select is(
  (select count(*) from api_only a
     cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE']) as verb
   where has_table_privilege('authenticated', format('public.%I', a.tablename), verb)
         <> (verb = any (a.client_verbs))),
  0::bigint,
  'on an API-only table authenticated holds exactly the verbs it is allowed, and never insert or update'
);

select is(
  (select count(*) from api_only a
     cross join unnest(array['INSERT', 'UPDATE']) as verb
   where not has_table_privilege('service_role', format('public.%I', a.tablename), verb)
      or not exists (select 1 from pg_policies p
                     where p.schemaname = 'public' and p.tablename = a.tablename
                       and p.cmd = verb and 'service_role' = any (p.roles))),
  0::bigint,
  'service_role can insert and update every API-only table, with a policy naming it for each'
);

select is(
  (select count(*) from pg_policies p join api_only a on a.tablename = p.tablename
   where p.schemaname = 'public' and 'authenticated' = any (p.roles)
     and not (p.cmd = any (a.client_verbs))),
  0::bigint,
  'no policy gives authenticated a verb the table does not grant it'
);

select ok(
  has_function_privilege('authenticated', 'public.delete_my_account()', 'EXECUTE')
    and not has_function_privilege('anon', 'public.delete_my_account()', 'EXECUTE'),
  'delete_my_account is callable by authenticated and not by anon'
);

select * from finish();
rollback;
