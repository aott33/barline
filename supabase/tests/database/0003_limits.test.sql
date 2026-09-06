-- Migration 0003: every row bound refuses what it should, the per-account row
-- cap refuses the row past the cap and nothing before it, and the rows the
-- earlier tests insert still pass. Runs as the local superuser and switches
-- role per statement the way PostgREST does.
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'user-a@example.com');

select has_function('public', 'enforce_row_caps', 'the row cap trigger function exists');
select has_trigger('public', 'chart_settings', 'chart_settings_row_cap', 'chart_settings is capped');
select has_trigger('public', 'favourites', 'favourites_row_cap', 'favourites is capped');
select has_trigger('public', 'practice_days', 'practice_days_row_cap', 'practice_days is capped');

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'aaaaaaaa-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);

-- Valid rows, the same shapes the earlier tests insert, still pass ------------
select lives_ok(
  $$insert into public.preferences (guide_level, updated_at) values (60, now())$$,
  'a valid preferences row is accepted'
);
select lives_ok(
  $$insert into public.chart_settings (chart_id, bpm, loop, count_mode, count_in, counts, bar_numbers, updated_at)
    values ('chart-1', 90, '{"a": 0, "b": 1}', 'click', true, false, true, now())$$,
  'a valid chart settings row with a loop is accepted'
);
select lives_ok(
  $$insert into public.chart_settings (chart_id, bpm, loop, count_mode, count_in, counts, bar_numbers, updated_at)
    values (repeat('x', 64), 90, null, 'off', true, false, true, now())$$,
  'a 64-character chart id is accepted'
);
select lives_ok(
  $$insert into public.favourites (chart_id, favourite, updated_at) values ('chart-1', true, now())$$,
  'a valid favourite is accepted'
);
select lives_ok(
  $$insert into public.practice_days (chart_id, day, device_id, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-1', '2026-09-01', 'device-1', 5, 300, 80, 88, 84, now() - interval '10 minutes', now())$$,
  'a valid practice day is accepted'
);
select lives_ok(
  $$insert into public.practice_days (chart_id, day, device_id, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-1', current_date + 1, 'device-1', 10000, 86400, 80, 88, 84, now(), now())$$,
  'a practice day at every upper bound (tomorrow for a device ahead of the server, 10000 passes, 86400 seconds) is accepted'
);
select lives_ok(
  $$insert into public.last_chart (chart_id, updated_at) values ('chart-1', now())$$,
  'a valid last chart is accepted'
);

-- Each bound refuses ---------------------------------------------------------
select throws_ok(
  $$insert into public.chart_settings (chart_id, bpm, loop, count_mode, count_in, counts, bar_numbers, updated_at)
    values (repeat('x', 65), 90, null, 'off', true, false, true, now())$$,
  '23514', null,
  'chart_settings refuses a chart id longer than 64 characters'
);
select throws_ok(
  $$insert into public.favourites (chart_id, favourite, updated_at) values (repeat('x', 65), true, now())$$,
  '23514', null,
  'favourites refuses a chart id longer than 64 characters'
);
select throws_ok(
  $$update public.last_chart set chart_id = repeat('x', 65)$$,
  '23514', null,
  'last_chart refuses a chart id longer than 64 characters'
);
select throws_ok(
  $$insert into public.practice_days (chart_id, day, device_id, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values (repeat('x', 65), '2026-09-01', 'device-1', 1, 60, 80, 80, 80, now(), now())$$,
  '23514', null,
  'practice_days refuses a chart id longer than 64 characters'
);
select throws_ok(
  $$insert into public.practice_days (chart_id, day, device_id, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-2', '2026-09-01', repeat('d', 65), 1, 60, 80, 80, 80, now(), now())$$,
  '23514', null,
  'practice_days refuses a device id longer than 64 characters'
);
select throws_ok(
  $$insert into public.chart_settings (chart_id, bpm, loop, count_mode, count_in, counts, bar_numbers, updated_at)
    values ('chart-2', 90, ('{"a": 0, "b": 1, "pad": "' || repeat('p', 256) || '"}')::jsonb, 'off', true, false, true, now())$$,
  '23514', null,
  'chart_settings refuses a loop larger than 256 bytes'
);
select throws_ok(
  $$insert into public.practice_days (chart_id, day, device_id, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-2', '2026-09-01', 'device-1', 1, 86401, 80, 80, 80, now(), now())$$,
  '23514', null,
  'practice_days refuses more seconds than a day has'
);
select throws_ok(
  $$insert into public.practice_days (chart_id, day, device_id, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-2', '2026-09-01', 'device-1', 10001, 60, 80, 80, 80, now(), now())$$,
  '23514', null,
  'practice_days refuses more than 10000 passes'
);
select throws_ok(
  $$insert into public.practice_days (chart_id, day, device_id, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-2', '2019-12-31', 'device-1', 1, 60, 80, 80, 80, now(), now())$$,
  '23514', null,
  'practice_days refuses a day before 2020'
);
select throws_ok(
  $$insert into public.practice_days (chart_id, day, device_id, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-2', current_date + 2, 'device-1', 1, 60, 80, 80, 80, now(), now())$$,
  '23514', null,
  'practice_days refuses a day more than one ahead of the server'
);
select throws_ok(
  $$update public.practice_days set seconds = 90000 where chart_id = 'chart-1' and day = '2026-09-01'$$,
  '23514', null,
  'the bounds apply on update too'
);

-- The row cap: favourites, filled to 2000 as the superuser -------------------
reset role;
insert into public.favourites (user_id, chart_id, favourite, updated_at)
  select 'aaaaaaaa-0000-0000-0000-000000000001', 'fill-' || g, true, now()
  from generate_series(1, 1999) as g;
select is(
  (select count(*) from public.favourites where user_id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  2000::bigint,
  'A holds exactly 2000 favourites (chart-1 and 1999 fill rows)'
);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'aaaaaaaa-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
select throws_ok(
  $$insert into public.favourites (chart_id, favourite, updated_at) values ('one-too-many', true, now())$$,
  'P0001', 'This account already holds 2000 favourites rows, which is the most it can hold.',
  'the 2001st favourite is refused with a plain message'
);
select throws_ok(
  $$insert into public.favourites (chart_id, favourite, updated_at) values ('one-too-many', true, now())
    on conflict (user_id, chart_id) do update set favourite = excluded.favourite, updated_at = excluded.updated_at$$,
  'P0001', null,
  'an upsert of a new row at the cap is refused too'
);
select lives_ok(
  $$insert into public.favourites (chart_id, favourite, updated_at) values ('chart-1', false, now())
    on conflict (user_id, chart_id) do update set favourite = excluded.favourite, updated_at = excluded.updated_at$$,
  'an upsert of a row the account already holds still goes through at the cap'
);
select is(
  (select favourite from public.favourites where chart_id = 'chart-1'),
  false,
  'and it updated the row'
);
select lives_ok(
  $$update public.favourites set updated_at = now() where chart_id = 'fill-1'$$,
  'a plain update at the cap is not refused'
);
select lives_ok(
  $$delete from public.favourites where chart_id = 'fill-1'$$,
  'A deletes one favourite'
);
select lives_ok(
  $$insert into public.favourites (chart_id, favourite, updated_at) values ('one-too-many', true, now())$$,
  'and the next insert is accepted again'
);
select is(
  (select count(*) from public.favourites),
  2000::bigint,
  'A is back at exactly 2000'
);
-- The other tables are nowhere near their caps.
select lives_ok(
  $$insert into public.chart_settings (chart_id, bpm, loop, count_mode, count_in, counts, bar_numbers, updated_at)
    values ('chart-3', 90, null, 'off', true, false, true, now())$$,
  'chart_settings still accepts rows while favourites is at its cap'
);
select lives_ok(
  $$insert into public.practice_days (chart_id, day, device_id, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-3', '2026-09-02', 'device-1', 1, 60, 80, 80, 80, now(), now())$$,
  'practice_days still accepts rows while favourites is at its cap'
);

select * from finish();
rollback;
