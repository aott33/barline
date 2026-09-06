-- Two users, own rows only. Runs as the local superuser and switches role per
-- statement the way PostgREST does: set the role, then the JWT claims.
begin;
create extension if not exists pgtap with schema extensions;
select plan(50);

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'user-a@example.com'),
  ('bbbbbbbb-0000-0000-0000-000000000002', 'user-b@example.com');

-- User A ---------------------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'aaaaaaaa-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);

select is(auth.uid(), 'aaaaaaaa-0000-0000-0000-000000000001'::uuid, 'auth.uid() reads the sub claim');

select lives_ok(
  $$insert into public.preferences (guide_level, updated_at) values (60, now())$$,
  'A inserts preferences without a user_id'
);
select is(
  (select user_id from public.preferences),
  'aaaaaaaa-0000-0000-0000-000000000001'::uuid,
  'the trigger set user_id to the signed-in user'
);

select throws_ok(
  $$insert into public.chart_settings (user_id, chart_id, bpm, loop, count_mode, count_in, counts, bar_numbers, updated_at)
    values ('bbbbbbbb-0000-0000-0000-000000000002', 'chart-1', 90, null, 'off', true, false, true, now())$$,
  '42501', null,
  'A cannot insert a row carrying B''s user_id'
);

select lives_ok(
  $$insert into public.chart_settings (chart_id, bpm, loop, count_mode, count_in, counts, bar_numbers, updated_at)
    values ('chart-1', 90, '{"a": 0, "b": 1}', 'click', true, false, true, now() - interval '1 minute')$$,
  'A inserts chart settings'
);
select lives_ok(
  $$insert into public.favourites (chart_id, favourite, updated_at) values ('chart-1', true, now())$$,
  'A inserts a favourite'
);
select lives_ok(
  $$insert into public.practice_days (chart_id, day, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-1', '2026-09-01', 5, 300, 80, 88, 84, now() - interval '10 minutes', now())$$,
  'A inserts a practice day'
);
select is(
  (select user_id from public.practice_days),
  'aaaaaaaa-0000-0000-0000-000000000001'::uuid,
  'the practice day belongs to A'
);
select lives_ok(
  $$insert into public.practice_days (chart_id, day, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-1', '2026-09-01', 9, 540, 80, 96, 92, now() - interval '5 minutes', now())
    on conflict (user_id, chart_id, day) do update set passes = excluded.passes, seconds = excluded.seconds,
      bpm_low = excluded.bpm_low, bpm_high = excluded.bpm_high, bpm_last = excluded.bpm_last, last_at = excluded.last_at, updated_at = excluded.updated_at$$,
  'A upserts the same chart and day: one row per chart per day'
);
select is(
  (select count(*)::int || ':' || max(passes) from public.practice_days where chart_id = 'chart-1'),
  '1:9',
  'the upsert replaced the row rather than adding one'
);
select throws_ok(
  $$insert into public.practice_days (chart_id, day, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-2', '2026-09-01', 1, 60, 96, 80, 80, now(), now())$$,
  '23514', null,
  'bpm_high may not be below bpm_low'
);
select throws_ok(
  $$insert into public.practice_days (chart_id, day, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-2', '2026-09-01', -1, 60, 80, 80, 80, now(), now())$$,
  '23514', null,
  'passes may not be negative'
);
select lives_ok(
  $$insert into public.last_chart (chart_id, updated_at) values ('chart-1', now())$$,
  'A inserts a last chart without a user_id'
);
select is(
  (select user_id from public.last_chart),
  'aaaaaaaa-0000-0000-0000-000000000001'::uuid,
  'the last chart belongs to A'
);

-- The clamp: a client clock an hour ahead is pulled back to five minutes; a past time is kept.
select lives_ok(
  $$insert into public.favourites (chart_id, favourite, updated_at) values ('chart-future', true, now() + interval '1 hour')$$,
  'A inserts a favourite stamped an hour ahead'
);
select is(
  (select updated_at from public.favourites where chart_id = 'chart-future'),
  now() + interval '5 minutes',
  'updated_at is clamped to five minutes ahead of the server'
);
select is(
  (select updated_at from public.chart_settings where chart_id = 'chart-1'),
  now() - interval '1 minute',
  'a past updated_at is stored as sent'
);
select is(
  (select synced_at from public.chart_settings where chart_id = 'chart-1'),
  now(),
  'synced_at is the server time'
);
select lives_ok(
  $$update public.favourites set favourite = false, updated_at = now() + interval '2 days' where chart_id = 'chart-future'$$,
  'A updates the favourite with a far-future stamp'
);
select is(
  (select updated_at from public.favourites where chart_id = 'chart-future'),
  now() + interval '5 minutes',
  'the clamp applies on update too'
);
select lives_ok(
  $$insert into public.practice_days (chart_id, day, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-future', '2026-09-02', 1, 30, 90, 90, 90, now() + interval '1 hour', now() + interval '1 hour')$$,
  'A inserts a practice day stamped an hour ahead'
);
select is(
  (select updated_at from public.practice_days where chart_id = 'chart-future'),
  now() + interval '5 minutes',
  'a practice day''s updated_at is clamped like the others'
);
select is(
  (select synced_at from public.practice_days where chart_id = 'chart-future'),
  now(),
  'and its synced_at is the server time'
);
select lives_ok(
  $$update public.last_chart set chart_id = 'chart-2', updated_at = now() + interval '2 days'$$,
  'A updates the last chart with a far-future stamp'
);
select is(
  (select updated_at from public.last_chart),
  now() + interval '5 minutes',
  'the last chart''s updated_at is clamped too'
);

-- User B ---------------------------------------------------------------------
reset role;
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'bbbbbbbb-0000-0000-0000-000000000002', 'role', 'authenticated')::text, true);

select is((select count(*) from public.preferences), 0::bigint, 'B sees no preferences yet');
select is((select count(*) from public.chart_settings), 0::bigint, 'B sees none of A''s chart settings');
select is((select count(*) from public.favourites), 0::bigint, 'B sees none of A''s favourites');
select is((select count(*) from public.practice_days), 0::bigint, 'B sees none of A''s practice days');
select is((select count(*) from public.last_chart), 0::bigint, 'B sees no last chart of A''s');

select lives_ok(
  $$insert into public.preferences (guide_level, updated_at) values (30, now())$$,
  'B inserts preferences'
);
select lives_ok(
  $$insert into public.chart_settings (chart_id, bpm, loop, count_mode, count_in, counts, bar_numbers, updated_at)
    values ('chart-1', 120, null, 'beats', false, true, false, now())$$,
  'B inserts settings for the same chart id'
);
select is((select count(*) from public.chart_settings), 1::bigint, 'B sees only B''s row for that chart');
select is((select bpm from public.chart_settings where chart_id = 'chart-1'), 120::smallint, 'and it is B''s row');
select lives_ok(
  $$insert into public.practice_days (chart_id, day, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-1', '2026-09-01', 2, 120, 100, 100, 100, now(), now())$$,
  'B inserts a practice day for the same chart and day'
);
select is((select passes from public.practice_days where chart_id = 'chart-1'), 2, 'B sees only B''s row for that chart and day');

-- Writes aimed at A's rows touch nothing: the using clause hides them.
-- Both run without error and change nothing; the superuser checks below prove it.
select lives_ok(
  $$update public.chart_settings set bpm = 200 where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$,
  'B''s update aimed at A''s row runs (and, checked below, changes nothing)'
);
select lives_ok(
  $$delete from public.favourites where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'$$,
  'B''s delete aimed at A''s rows runs (and, checked below, removes nothing)'
);
select throws_ok(
  $$update public.chart_settings set user_id = 'aaaaaaaa-0000-0000-0000-000000000001' where chart_id = 'chart-1'$$,
  '42501', null,
  'B cannot hand a row to A'
);

-- Anon ------------------------------------------------------------------------
reset role;
set local role anon;
select set_config('request.jwt.claims', '{"role": "anon"}', true);

select throws_ok($$select * from public.preferences$$, '42501', null, 'anon cannot read preferences');
select throws_ok($$select * from public.chart_settings$$, '42501', null, 'anon cannot read chart settings');
select throws_ok($$select * from public.favourites$$, '42501', null, 'anon cannot read favourites');
select throws_ok($$select * from public.practice_days$$, '42501', null, 'anon cannot read practice days');
select throws_ok($$select * from public.last_chart$$, '42501', null, 'anon cannot read the last chart');
select throws_ok($$select public.delete_my_account()$$, '42501', null, 'anon cannot call delete_my_account');

-- Back as the superuser: A's rows are still intact.
reset role;
select is((select bpm from public.chart_settings where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 90::smallint, 'A''s row was not changed by B');
select is((select count(*) from public.favourites where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'), 2::bigint, 'A''s favourites were not deleted by B');

-- Cascade: deleting the auth user removes every row --------------------------
delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select is(
  (select count(*) from public.preferences where user_id = 'aaaaaaaa-0000-0000-0000-000000000001')
  + (select count(*) from public.chart_settings where user_id = 'aaaaaaaa-0000-0000-0000-000000000001')
  + (select count(*) from public.favourites where user_id = 'aaaaaaaa-0000-0000-0000-000000000001')
  + (select count(*) from public.practice_days where user_id = 'aaaaaaaa-0000-0000-0000-000000000001')
  + (select count(*) from public.last_chart where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  0::bigint,
  'deleting the auth user cascades to every table'
);

-- delete_my_account as B ------------------------------------------------------
set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'bbbbbbbb-0000-0000-0000-000000000002', 'role', 'authenticated')::text, true);
select lives_ok($$select public.delete_my_account()$$, 'B deletes their own account');
reset role;
select is(
  (select count(*) from auth.users) + (select count(*) from public.preferences) + (select count(*) from public.chart_settings) + (select count(*) from public.practice_days),
  0::bigint,
  'B''s auth user and rows are gone, and nothing else is left'
);

select * from finish();
rollback;
