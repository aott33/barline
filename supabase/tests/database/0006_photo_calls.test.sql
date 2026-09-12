-- Migration 0006: the photo tally. The client has nothing here at all, the
-- API's role writes and reads, a row cannot carry a negative bill, the
-- 24-hour question the route asks answers what the route expects, and the
-- rows go when the account does. Runs as the local superuser and switches
-- role per statement the way PostgREST does.
begin;
create extension if not exists pgtap with schema extensions;
select plan(23);

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'user-a@example.com'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'user-b@example.com');

-- Shape ------------------------------------------------------------------------
select has_table('public', 'photo_calls', 'the photo_calls table exists');
select col_is_pk('public', 'photo_calls', 'id', 'a tally row is keyed by its own id');
select col_not_null('public', 'photo_calls', 'user_id', 'every row names the account that asked');
select col_not_null('public', 'photo_calls', 'called_at', 'every row says when it was asked for');
select col_not_null('public', 'photo_calls', 'cost_cents', 'every row carries what it cost');
select has_index('public', 'photo_calls', 'photo_calls_user_called_idx', 'the index the daily question reads exists');

-- Row-level security -----------------------------------------------------------
select ok(
  (select relrowsecurity from pg_class where oid = 'public.photo_calls'::regclass),
  'row-level security is enabled on photo_calls'
);
select ok(
  (select relforcerowsecurity from pg_class where oid = 'public.photo_calls'::regclass),
  'row-level security is forced on photo_calls, so the owner is not exempt'
);
select is(
  (select count(*) from pg_tables t cross join unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER']) as priv
    where t.schemaname = 'public' and t.tablename = 'photo_calls'
      and has_table_privilege('anon', 'public.photo_calls', priv)),
  0::bigint,
  'anon has no privilege on photo_calls'
);

-- The client has nothing -------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'aaaaaaaa-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
select throws_ok(
  $$select count(*) from public.photo_calls$$,
  '42501', null,
  'a signed-in client cannot read the tally, not even its own rows'
);
select throws_ok(
  $$insert into public.photo_calls (user_id, cost_cents) values ('aaaaaaaa-0000-0000-0000-000000000001', 0)$$,
  '42501', null,
  'a signed-in client cannot write a tally row'
);
select throws_ok(
  $$update public.photo_calls set cost_cents = 0$$,
  '42501', null,
  'a signed-in client cannot change a tally row'
);
select throws_ok(
  $$delete from public.photo_calls$$,
  '42501', null,
  'a signed-in client cannot delete a tally row, so it cannot clear its own bill'
);

-- The API writes ---------------------------------------------------------------
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
select lives_ok(
  $$insert into public.photo_calls (user_id, called_at, cost_cents) values ('aaaaaaaa-0000-0000-0000-000000000001', now(), 4)$$,
  'the API records a reading for A'
);
select lives_ok(
  $$insert into public.photo_calls (user_id, called_at, cost_cents) values ('aaaaaaaa-0000-0000-0000-000000000001', now() - interval '2 hours', 11)$$,
  'the API records an earlier reading for A'
);
select lives_ok(
  $$insert into public.photo_calls (user_id, called_at, cost_cents) values ('aaaaaaaa-0000-0000-0000-000000000001', now() - interval '25 hours', 25)$$,
  'the API records a reading for A from before the window'
);
select lives_ok(
  $$insert into public.photo_calls (user_id, called_at, cost_cents) values ('bbbbbbbb-0000-0000-0000-000000000002', now(), 7)$$,
  'the API records a reading for B'
);
select throws_ok(
  $$insert into public.photo_calls (user_id, cost_cents) values ('aaaaaaaa-0000-0000-0000-000000000001', -1)$$,
  '23514', null,
  'a tally row cannot carry a negative bill'
);

-- The question the route asks before it spends anything ------------------------
select is(
  (select count(*) from public.photo_calls where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' and called_at >= now() - interval '24 hours'),
  2::bigint,
  'A''s day counts the two readings inside the window and not the one before it'
);
select is(
  (select coalesce(sum(cost_cents), 0) from public.photo_calls where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' and called_at >= now() - interval '24 hours'),
  15::bigint,
  'A''s day costs the two readings inside the window, not yesterday''s'
);
select is(
  (select count(*) from public.photo_calls where user_id = 'bbbbbbbb-0000-0000-0000-000000000002' and called_at >= now() - interval '24 hours'),
  1::bigint,
  'B''s day counts only B''s reading'
);

-- The rows go with the account -------------------------------------------------
reset role;
delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is(
  (select count(*) from public.photo_calls where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  0::bigint,
  'deleting the account takes A''s tally with it'
);
select is(
  (select count(*) from public.photo_calls),
  1::bigint,
  'and leaves B''s alone'
);

select * from finish();
rollback;
