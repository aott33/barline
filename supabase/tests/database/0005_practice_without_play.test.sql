-- Migration 0005: a practice day with Play never pressed. A row with no passes
-- may carry no tempo and may be logged by hand; a row with passes must carry
-- all three tempos; the bounds and the caps from before still hold. Runs as
-- the local superuser and switches role per statement the way PostgREST does.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

insert into auth.users (id, email) values
  ('aaaaaaaa-0000-0000-0000-000000000001', 'user-a@example.com');

-- Shape ------------------------------------------------------------------------
select has_column('public', 'practice_days', 'logged', 'a practice day can be logged by hand');
select col_type_is('public', 'practice_days', 'logged', 'boolean', 'logged is a boolean');
select col_not_null('public', 'practice_days', 'logged', 'logged is never null');
select col_default_is('public', 'practice_days', 'logged', 'false', 'a row is not logged by hand unless said so');
select col_is_null('public', 'practice_days', 'bpm_low', 'the low tempo may be absent');
select col_is_null('public', 'practice_days', 'bpm_high', 'the high tempo may be absent');
select col_is_null('public', 'practice_days', 'bpm_last', 'the last tempo may be absent');
select ok(
  exists (select 1 from pg_constraint where conrelid = 'public.practice_days'::regclass and conname = 'practice_days_tempo_with_passes' and contype = 'c'),
  'the tempo-with-passes rule is its own named check constraint'
);

set local role authenticated;
select set_config('request.jwt.claims', json_build_object('sub', 'aaaaaaaa-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);

-- What the tap and the timer write ---------------------------------------------
select lives_ok(
  $$insert into public.practice_days (chart_id, day, device_id, passes, seconds, bpm_low, bpm_high, bpm_last, logged, last_at, updated_at)
    values ('chart-1', '2026-09-09', 'device-1', 0, 0, null, null, null, true, now(), now())$$,
  'a day logged by hand, with no passes, no seconds and no tempo, is accepted'
);
select lives_ok(
  $$insert into public.practice_days (chart_id, day, device_id, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-2', '2026-09-09', 'device-1', 0, 600, null, null, null, now(), now())$$,
  'a day timed and never played, with minutes and no tempo, is accepted and reads as not logged'
);
select is(
  (select logged from public.practice_days where chart_id = 'chart-2'),
  false,
  'logged defaults to false when the client does not send it'
);

-- What a pass writes still must carry its tempo ----------------------------------
select throws_ok(
  $$insert into public.practice_days (chart_id, day, device_id, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-3', '2026-09-09', 'device-1', 3, 90, null, null, null, now(), now())$$,
  '23514', null,
  'a day with passes and no tempo is refused'
);
select throws_ok(
  $$insert into public.practice_days (chart_id, day, device_id, passes, seconds, bpm_low, bpm_high, bpm_last, last_at, updated_at)
    values ('chart-3', '2026-09-09', 'device-1', 0, 0, 80, null, null, now(), now())$$,
  '23514', null,
  'a row with only some of the three tempos is refused'
);

select * from finish();
rollback;
