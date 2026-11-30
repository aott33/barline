-- Migration 0004: private charts. Two users see only their own rows, anon
-- sees nothing, the client cannot write, the API's role can, every
-- constraint refuses what it should, the cap holds at 200, a soft delete is
-- visible only to its owner and deleting the auth user takes the rows with
-- it. Runs as the local superuser and switches role per statement the way
-- PostgREST does; service_role is what the API connects as.
begin;
create extension if not exists pgtap with schema extensions;
select plan(53);

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'user-a@example.com'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'user-b@example.com');

-- Shape ------------------------------------------------------------------------
select has_table('public', 'charts', 'the charts table exists');
select col_is_pk('public', 'charts', 'id', 'a chart is keyed by its client-generated id');
select col_not_null('public', 'charts', 'user_id', 'every chart names its owner');
select col_default_is('public', 'charts', 'rights_status', 'private', 'a chart is private unless said otherwise');
select col_is_null('public', 'charts', 'deleted_at', 'deleted_at is null while the chart is live');
select has_index('public', 'charts', 'charts_user_synced_idx', 'the pull cursor index exists');
select has_trigger('public', 'charts', 'charts_set_sync_times', 'charts stamps synced_at and clamps updated_at');
select has_trigger('public', 'charts', 'charts_row_cap', 'charts is capped');
select ok(
  exists (select 1 from pg_constraint where conrelid = 'public.charts'::regclass and conname = 'charts_imported_never_published' and contype = 'c'),
  'the imported-never-published rule is its own named check constraint'
);

-- The client cannot write ------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'aaaaaaaa-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
select throws_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
    values ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Mine', '{"bars": []}', 'original', now())$$,
  '42501', null,
  'a signed-in client cannot insert a chart directly, even under its own user_id'
);
select is((select count(*) from public.charts), 0::bigint, 'A sees no charts yet');

-- The API writes for A and B -----------------------------------------------------
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
select lives_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
    values ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'A''s beat', '{"schemaVersion": "1.0", "id": "11111111-0000-0000-0000-000000000001", "title": "A''s beat", "bars": []}', 'original', now() - interval '1 minute')$$,
  'the API inserts a chart for A'
);
select lives_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
    values ('22222222-0000-0000-0000-000000000002', 'bbbbbbbb-0000-0000-0000-000000000002', 'B''s fill', '{"schemaVersion": "1.0", "id": "22222222-0000-0000-0000-000000000002", "title": "B''s fill", "bars": []}', 'imported', now())$$,
  'the API inserts an imported chart for B'
);
select lives_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
    values ('22222222-0000-0000-0000-000000000003', 'bbbbbbbb-0000-0000-0000-000000000002', 'B''s groove', '{"bars": []}', 'original', now() + interval '1 hour')$$,
  'the API inserts a second chart for B, stamped an hour ahead'
);
select is((select count(*) from public.charts), 3::bigint, 'the API sees every row');
select is(
  (select synced_at from public.charts where id = '11111111-0000-0000-0000-000000000001'),
  now(),
  'synced_at is the server time'
);
select is(
  (select updated_at from public.charts where id = '11111111-0000-0000-0000-000000000001'),
  now() - interval '1 minute',
  'a past updated_at is stored as sent'
);
select is(
  (select updated_at from public.charts where id = '22222222-0000-0000-0000-000000000003'),
  now() + interval '5 minutes',
  'updated_at is clamped to five minutes ahead of the server'
);
select lives_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
    values ('11111111-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'A''s beat, renamed', '{"bars": []}', 'original', now())
    on conflict (id) do update set title = excluded.title, chart = excluded.chart, updated_at = excluded.updated_at, deleted_at = null$$,
  'the API upserts A''s chart in place'
);
select is((select title from public.charts where id = '11111111-0000-0000-0000-000000000001'), 'A''s beat, renamed', 'and the row was updated');

-- Each constraint refuses ---------------------------------------------------------
select throws_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, rights_status, updated_at)
    values ('33333333-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Public', '{"bars": []}', 'original', 'published', now())$$,
  '23514', null,
  'a chart cannot be published: status is private only'
);
select throws_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, rights_status, updated_at)
    values ('33333333-0000-0000-0000-000000000002', 'aaaaaaaa-0000-0000-0000-000000000001', 'Public import', '{"bars": []}', 'imported', 'published', now())$$,
  '23514', null,
  'an imported chart cannot be published either'
);
select throws_ok(
  $$update public.charts set rights_status = 'published' where id = '22222222-0000-0000-0000-000000000002'$$,
  '23514', null,
  'and B''s imported chart cannot be moved to published'
);
select throws_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
    values ('33333333-0000-0000-0000-000000000003', 'aaaaaaaa-0000-0000-0000-000000000001', 'Licensed', '{"bars": []}', 'licensed', now())$$,
  '23514', null,
  'rights_source is original or imported only'
);
select throws_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
    values ('33333333-0000-0000-0000-000000000004', 'aaaaaaaa-0000-0000-0000-000000000001', '', '{"bars": []}', 'original', now())$$,
  '23514', null,
  'an empty title is refused'
);
select throws_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
    values ('33333333-0000-0000-0000-000000000005', 'aaaaaaaa-0000-0000-0000-000000000001', repeat('t', 121), '{"bars": []}', 'original', now())$$,
  '23514', null,
  'a title longer than 120 characters is refused'
);
select throws_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
    values ('33333333-0000-0000-0000-000000000006', 'aaaaaaaa-0000-0000-0000-000000000001', 'Huge', ('{"pad": "' || repeat('p', 65536) || '"}')::jsonb, 'original', now())$$,
  '23514', null,
  'a chart larger than 64 KB is refused'
);
select throws_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
    values ('33333333-0000-0000-0000-000000000007', 'cccccccc-0000-0000-0000-000000000003', 'Orphan', '{"bars": []}', 'original', now())$$,
  '23503', null,
  'a chart for a user that does not exist is refused'
);
select throws_ok(
  $$insert into public.charts (id, title, chart, rights_source, updated_at)
    values ('33333333-0000-0000-0000-000000000008', 'No owner', '{"bars": []}', 'original', now())$$,
  '23502', null,
  'a chart without an owner is refused'
);

-- Own rows only ----------------------------------------------------------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'aaaaaaaa-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
select is((select count(*) from public.charts), 1::bigint, 'A sees one chart');
select is((select title from public.charts), 'A''s beat, renamed', 'and it is A''s');
select throws_ok(
  $$update public.charts set title = 'Hijacked' where user_id = 'bbbbbbbb-0000-0000-0000-000000000002'$$,
  '42501', null,
  'A cannot update charts at all, B''s or A''s own'
);
select throws_ok(
  $$update public.charts set title = 'Renamed by the client' where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$,
  '42501', null,
  'not even A''s own title: the API does that after validating'
);
select lives_ok(
  $$delete from public.charts where user_id = 'bbbbbbbb-0000-0000-0000-000000000002'$$,
  'A''s delete aimed at B''s charts runs (and, checked below, removes nothing)'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'bbbbbbbb-0000-0000-0000-000000000002', 'role', 'authenticated')::text, true);
select is((select count(*) from public.charts), 2::bigint, 'B sees B''s two charts and none of A''s');
select is((select count(*) from public.charts where deleted_at is null), 2::bigint, 'both are live');

-- Anon ---------------------------------------------------------------------------------
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);
select throws_ok($$select * from public.charts$$, '42501', null, 'anon cannot read charts');
select throws_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
    values ('44444444-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'Anon', '{"bars": []}', 'original', now())$$,
  '42501', null,
  'anon cannot insert charts'
);

-- Soft delete: the API sets deleted_at, the owner sees it, nobody else does ---------
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
select lives_ok(
  $$update public.charts set deleted_at = now(), updated_at = now() where id = '22222222-0000-0000-0000-000000000002' and user_id = 'bbbbbbbb-0000-0000-0000-000000000002'$$,
  'the API soft-deletes B''s imported chart, filtering by the owner it took from the token'
);
select is(
  (select count(*) from public.charts where id = '22222222-0000-0000-0000-000000000002' and deleted_at is not null),
  1::bigint,
  'the row is still there with deleted_at set'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'bbbbbbbb-0000-0000-0000-000000000002', 'role', 'authenticated')::text, true);
select is((select count(*) from public.charts where deleted_at is not null), 1::bigint, 'B sees the soft-deleted chart, so B''s other devices learn of the deletion');
select is((select count(*) from public.charts where deleted_at is null), 1::bigint, 'and one live chart');
select lives_ok(
  $$delete from public.charts where id = '22222222-0000-0000-0000-000000000002'$$,
  'B removes the soft-deleted chart for good'
);
select is((select count(*) from public.charts), 1::bigint, 'B is down to one chart');

reset role;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'aaaaaaaa-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
select is((select count(*) from public.charts), 1::bigint, 'A still sees only A''s chart');

-- The cap: 200 charts per account -------------------------------------------------------
reset role;
insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
  select ('55555555-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid, 'aaaaaaaa-0000-0000-0000-000000000001', 'fill ' || g, '{"bars": []}', 'original', now()
  from generate_series(1, 199) as g;
select is(
  (select count(*) from public.charts where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  200::bigint,
  'A holds exactly 200 charts'
);
set local role service_role;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
select throws_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
    values ('66666666-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'one too many', '{"bars": []}', 'original', now())$$,
  'P0001', 'This account already holds 200 charts rows, which is the most it can hold.',
  'the 201st chart is refused with a plain message, even from the API'
);
select lives_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
    values ('55555555-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'fill 1, edited', '{"bars": []}', 'original', now())
    on conflict (id) do update set title = excluded.title, chart = excluded.chart, updated_at = excluded.updated_at$$,
  'an upsert of a chart the account already holds still goes through at the cap'
);
select lives_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
    values ('77777777-0000-0000-0000-000000000001', 'bbbbbbbb-0000-0000-0000-000000000002', 'B is not at the cap', '{"bars": []}', 'original', now())$$,
  'B, with one chart, is not held back by A''s cap'
);

reset role;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'aaaaaaaa-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
select lives_ok(
  $$delete from public.charts where id = '55555555-0000-0000-0000-000000000199'$$,
  'A removes one chart'
);
reset role;
set local role service_role;
select set_config('request.jwt.claims', '{"role": "service_role"}', true);
select lives_ok(
  $$insert into public.charts (id, user_id, title, chart, rights_source, updated_at)
    values ('66666666-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000001', 'room again', '{"bars": []}', 'original', now())$$,
  'and the next chart for A is accepted again'
);

-- Cascade -----------------------------------------------------------------------------------
reset role;
delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is(
  (select count(*) from public.charts where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  0::bigint,
  'deleting the auth user takes every chart with it'
);
select is((select count(*) from public.charts), 2::bigint, 'B''s two charts are untouched');

select * from finish();
rollback;
