-- Accounts and sync, security review: bounds on what one row and one account
-- may hold. The client already validates every record it writes, but the API
-- key is public and the tables accept any insert that passes the policies, so
-- the database has to hold the line itself: no chart id or device id longer
-- than the app would ever make, no loop larger than a bar range, no practice
-- day with more seconds than a day has, and no account with more rows than a
-- drummer could produce. The row caps are well above what the app pulls in
-- one request (1000 rows per table), so a real account never meets them; a
-- script hammering the API does.
--
-- Nothing here touches existing data: every stored value already sits inside
-- these bounds, which the pgTAP test checks by inserting the same rows the
-- earlier tests insert.

-- Row bounds -----------------------------------------------------------------

alter table public.chart_settings
  add constraint chart_settings_chart_id_length check (length(chart_id) <= 64),
  add constraint chart_settings_loop_size check (octet_length(loop::text) <= 256);

alter table public.favourites
  add constraint favourites_chart_id_length check (length(chart_id) <= 64);

alter table public.last_chart
  add constraint last_chart_chart_id_length check (length(chart_id) <= 64);

alter table public.practice_days
  add constraint practice_days_chart_id_length check (length(chart_id) <= 64),
  add constraint practice_days_device_id_length check (length(device_id) <= 64),
  add constraint practice_days_seconds_max check (seconds <= 86400),
  add constraint practice_days_passes_max check (passes <= 10000),
  add constraint practice_days_day_range check (day between date '2020-01-01' and current_date + 1);

-- Row caps per account -------------------------------------------------------

-- Refuses an insert once the account already holds the cap (the first
-- argument) in this table. The remaining arguments name the key columns
-- beside user_id: an upsert of a row the account already holds fires this
-- trigger too, adds nothing, and is let through, so an account at the cap can
-- still update what it has. Not security definer: the count runs under the
-- caller's own policies, which show exactly the rows being counted.
create function public.enforce_row_caps() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  cap integer := tg_argv[0]::integer;
  owner uuid := coalesce(new.user_id, auth.uid());
  fields jsonb := to_jsonb(new);
  match text := '';
  replacing boolean;
  held bigint;
begin
  for i in 1 .. tg_nargs - 1 loop
    match := match || format(' and %I = %L', tg_argv[i], fields ->> tg_argv[i]);
  end loop;
  execute format('select exists (select 1 from %I.%I where user_id = $1%s)', tg_table_schema, tg_table_name, match)
    into replacing using owner;
  if replacing then
    return new;
  end if;
  execute format('select count(*) from %I.%I where user_id = $1', tg_table_schema, tg_table_name)
    into held using owner;
  if held >= cap then
    raise exception 'This account already holds % % rows, which is the most it can hold.', cap, tg_table_name
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger chart_settings_row_cap before insert on public.chart_settings
  for each row execute function public.enforce_row_caps(2000, 'chart_id');
create trigger favourites_row_cap before insert on public.favourites
  for each row execute function public.enforce_row_caps(2000, 'chart_id');
create trigger practice_days_row_cap before insert on public.practice_days
  for each row execute function public.enforce_row_caps(20000, 'chart_id', 'day', 'device_id');
