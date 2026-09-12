-- Migration 0007: the paid flag. An account may read its own answer and
-- change nothing; the API's role writes; no row means free; a row cannot
-- claim a source nobody defined; and the row goes when the account does.
-- Runs as the local superuser and switches role per statement the way
-- PostgREST does.
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'user-a@example.com'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'user-b@example.com');

-- Shape ------------------------------------------------------------------------
select has_table('public', 'entitlements', 'the entitlements table exists');
select col_is_pk('public', 'entitlements', 'user_id', 'the account is the key, so it cannot hold two answers');
select col_not_null('public', 'entitlements', 'paid', 'a row always says which way it means it');
select col_hasnt_default('public', 'entitlements', 'paid', 'paid has no default: the dangerous direction is never the silent one');
select col_not_null('public', 'entitlements', 'source', 'a row always says where it came from');
select has_trigger('public', 'entitlements', 'entitlements_set_sync_times', 'entitlements stamps synced_at and clamps updated_at');

-- Row-level security -----------------------------------------------------------
select ok(
  (select relrowsecurity from pg_class where oid = 'public.entitlements'::regclass),
  'row-level security is enabled on entitlements'
);
select ok(
  (select relforcerowsecurity from pg_class where oid = 'public.entitlements'::regclass),
  'row-level security is forced on entitlements, so the owner is not exempt'
);
select is(
  (select count(*) from unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as priv
    where has_table_privilege('anon', 'public.entitlements', priv)),
  0::bigint,
  'anon has no privilege on entitlements'
);

-- The API writes ---------------------------------------------------------------
set local role service_role;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
select lives_ok(
  $$insert into public.entitlements (user_id, paid, source) values ('aaaaaaaa-0000-0000-0000-000000000001', true, 'manual')$$,
  'the API flags A as paying'
);
select lives_ok(
  $$insert into public.entitlements (user_id, paid, source) values ('bbbbbbbb-0000-0000-0000-000000000002', false, 'provider')$$,
  'the API records B as not paying, which a webhook does when a subscription ends'
);
select throws_ok(
  $$insert into public.entitlements (user_id, paid, source) values ('aaaaaaaa-0000-0000-0000-000000000001', true, 'manual')$$,
  '23505', null,
  'one account cannot hold two answers'
);
select throws_ok(
  $$update public.entitlements set source = 'checkout' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$,
  '23514', null,
  'a row cannot claim a source nobody defined'
);
select lives_ok(
  $$update public.entitlements set paid = false where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$,
  'the API can flip the flag back, which is how a subscription ends'
);

-- What a signed-in account may do ----------------------------------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'aaaaaaaa-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
select is(
  (select count(*) from public.entitlements),
  1::bigint,
  'A sees its own row and nobody else''s'
);
select is(
  (select paid from public.entitlements),
  false,
  'and sees the answer the API wrote'
);
select throws_ok(
  $$insert into public.entitlements (user_id, paid, source) values ('aaaaaaaa-0000-0000-0000-000000000001', true, 'manual')$$,
  '42501', null,
  'a signed-in account cannot write itself a paid row'
);
select throws_ok(
  $$update public.entitlements set paid = true$$,
  '42501', null,
  'a signed-in account cannot promote itself'
);
select throws_ok(
  $$delete from public.entitlements$$,
  '42501', null,
  'a signed-in account cannot delete its row, which would drop a paying account to free with no record'
);

-- No row is the free answer, and the row goes with the account ------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'bbbbbbbb-0000-0000-0000-000000000002', 'role', 'authenticated')::text, true);
reset role;
delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is(
  (select count(*) from public.entitlements where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  0::bigint,
  'deleting the account takes its flag with it'
);
select is(
  (select count(*) from public.entitlements),
  1::bigint,
  'and leaves the other account alone'
);

select * from finish();
rollback;
