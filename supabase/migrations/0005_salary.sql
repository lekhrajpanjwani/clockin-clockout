-- 0005_salary.sql
-- Salary — see docs/07-salary-plan.md
--
--   * salary_revisions        "₹X per month from <month>" (decided each January; any month allowed)
--   * salary_bonuses          one-off amounts added to a month (Diwali, performance, …)
--   * salary_leave_overrides  the month's unpaid leave count, when attendance doesn't know it
--
-- The month's salary itself is calculated in the API (src/lib/shared/salary):
--   round(monthly salary ÷ calendar days × (days − leave)) + bonuses
--
-- Same security model as attendance: users may READ their own rows; every
-- write goes through a sal_* function that only service_role can execute.

-- ===========================================================================
-- 1. Tables
-- ===========================================================================

-- A month is stored as the date of its 1st day.
create or replace function public.sal_is_month(p date)
returns boolean
language sql
immutable
as $$ select p is not null and extract(day from p) = 1 $$;

create table if not exists public.salary_revisions (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references auth.users (id) on delete cascade,
  effective_month  date not null,
  monthly_amount   numeric(12, 2) not null,
  note             text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),

  constraint salary_revisions_month_valid check (public.sal_is_month(effective_month)),
  constraint salary_revisions_amount_valid check (monthly_amount > 0 and monthly_amount < 100000000),
  constraint salary_revisions_note_valid check (note is null or length(note) <= 200),
  constraint salary_revisions_one_per_month unique (user_id, effective_month)
);

create table if not exists public.salary_bonuses (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  month       date not null,
  amount      numeric(12, 2) not null,
  note        text not null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  constraint salary_bonuses_month_valid check (public.sal_is_month(month)),
  constraint salary_bonuses_amount_valid check (amount > 0 and amount < 100000000),
  constraint salary_bonuses_note_valid check (length(btrim(note)) between 1 and 200)
);

create index if not exists salary_bonuses_user_month_idx on public.salary_bonuses (user_id, month);

create table if not exists public.salary_leave_overrides (
  user_id     uuid not null references auth.users (id) on delete cascade,
  month       date not null,
  leave_days  numeric(4, 1) not null,
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),

  primary key (user_id, month),
  constraint salary_leave_overrides_month_valid check (public.sal_is_month(month)),
  -- 0 … days in that month, in steps of 0.5
  constraint salary_leave_overrides_days_valid check (
    leave_days >= 0
    and leave_days <= extract(day from (month + interval '1 month' - interval '1 day'))
    and leave_days * 2 = trunc(leave_days * 2)
  ),
  constraint salary_leave_overrides_note_valid check (note is null or length(note) <= 200)
);

drop trigger if exists salary_revisions_set_updated_at on public.salary_revisions;
create trigger salary_revisions_set_updated_at
  before update on public.salary_revisions
  for each row execute function public.set_updated_at();

drop trigger if exists salary_bonuses_set_updated_at on public.salary_bonuses;
create trigger salary_bonuses_set_updated_at
  before update on public.salary_bonuses
  for each row execute function public.set_updated_at();

drop trigger if exists salary_leave_overrides_set_updated_at on public.salary_leave_overrides;
create trigger salary_leave_overrides_set_updated_at
  before update on public.salary_leave_overrides
  for each row execute function public.set_updated_at();

-- ===========================================================================
-- 2. Row Level Security & privileges: read own rows; no direct writes
-- ===========================================================================
alter table public.salary_revisions       enable row level security;
alter table public.salary_bonuses         enable row level security;
alter table public.salary_leave_overrides enable row level security;

drop policy if exists salary_revisions_select_own on public.salary_revisions;
create policy salary_revisions_select_own on public.salary_revisions
  for select using (auth.uid() = user_id);

drop policy if exists salary_bonuses_select_own on public.salary_bonuses;
create policy salary_bonuses_select_own on public.salary_bonuses
  for select using (auth.uid() = user_id);

drop policy if exists salary_leave_overrides_select_own on public.salary_leave_overrides;
create policy salary_leave_overrides_select_own on public.salary_leave_overrides
  for select using (auth.uid() = user_id);

revoke insert, update, delete, truncate on
  public.salary_revisions, public.salary_bonuses, public.salary_leave_overrides
  from anon, authenticated;

-- ===========================================================================
-- 3. Write functions (service_role only). Errors use att_raise codes, mapped
--    to HTTP statuses in netlify/functions/_shared/dbErrors.ts.
-- ===========================================================================

create or replace function public.sal_check_month(p date)
returns void
language plpgsql
as $$
begin
  if not public.sal_is_month(p) or p < date '2000-01-01' or p > date '2100-12-01' then
    perform public.att_raise('INVALID_MONTH', 'Pick a month (the 1st of the month).');
  end if;
end;
$$;

create or replace function public.sal_check_amount(p numeric)
returns void
language plpgsql
as $$
begin
  if p is null or p <= 0 or p >= 100000000 or p <> round(p, 2) then
    perform public.att_raise('INVALID_AMOUNT', 'Enter an amount greater than zero.');
  end if;
end;
$$;

create or replace function public.sal_clean_note(p text, p_required boolean default false)
returns text
language plpgsql
as $$
declare
  v text := nullif(btrim(coalesce(p, '')), '');
begin
  if p_required and v is null then
    perform public.att_raise('NOTE_REQUIRED', 'Add a short note (e.g. "Diwali bonus").');
  end if;
  if length(v) > 200 then
    perform public.att_raise('NOTE_TOO_LONG', 'Keep the note under 200 characters.');
  end if;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------
-- Salary revisions
-- ---------------------------------------------------------------------------
create or replace function public.sal_add_revision(
  p_user_id uuid, p_effective_month date, p_monthly_amount numeric, p_note text default null
)
returns public.salary_revisions
language plpgsql
set search_path = public
as $$
declare
  v_row public.salary_revisions;
begin
  perform public.sal_check_month(p_effective_month);
  perform public.sal_check_amount(p_monthly_amount);
  if exists (select 1 from public.salary_revisions
              where user_id = p_user_id and effective_month = p_effective_month) then
    perform public.att_raise('SALARY_MONTH_TAKEN', 'There is already a salary starting that month. Edit it instead.');
  end if;
  insert into public.salary_revisions (user_id, effective_month, monthly_amount, note)
  values (p_user_id, p_effective_month, p_monthly_amount, public.sal_clean_note(p_note))
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.sal_update_revision(
  p_user_id uuid, p_id uuid, p_effective_month date, p_monthly_amount numeric, p_note text default null
)
returns public.salary_revisions
language plpgsql
set search_path = public
as $$
declare
  v_row public.salary_revisions;
begin
  perform public.sal_check_month(p_effective_month);
  perform public.sal_check_amount(p_monthly_amount);
  if exists (select 1 from public.salary_revisions
              where user_id = p_user_id and effective_month = p_effective_month and id <> p_id) then
    perform public.att_raise('SALARY_MONTH_TAKEN', 'There is already a salary starting that month.');
  end if;
  update public.salary_revisions
     set effective_month = p_effective_month,
         monthly_amount  = p_monthly_amount,
         note            = public.sal_clean_note(p_note)
   where id = p_id and user_id = p_user_id
  returning * into v_row;
  if not found then
    perform public.att_raise('NOT_FOUND', 'That salary entry was not found.');
  end if;
  return v_row;
end;
$$;

create or replace function public.sal_delete_revision(p_user_id uuid, p_id uuid)
returns void
language plpgsql
set search_path = public
as $$
begin
  delete from public.salary_revisions where id = p_id and user_id = p_user_id;
  if not found then
    perform public.att_raise('NOT_FOUND', 'That salary entry was not found.');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Bonuses
-- ---------------------------------------------------------------------------
create or replace function public.sal_add_bonus(
  p_user_id uuid, p_month date, p_amount numeric, p_note text
)
returns public.salary_bonuses
language plpgsql
set search_path = public
as $$
declare
  v_row public.salary_bonuses;
begin
  perform public.sal_check_month(p_month);
  perform public.sal_check_amount(p_amount);
  insert into public.salary_bonuses (user_id, month, amount, note)
  values (p_user_id, p_month, p_amount, public.sal_clean_note(p_note, true))
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.sal_update_bonus(
  p_user_id uuid, p_id uuid, p_month date, p_amount numeric, p_note text
)
returns public.salary_bonuses
language plpgsql
set search_path = public
as $$
declare
  v_row public.salary_bonuses;
begin
  perform public.sal_check_month(p_month);
  perform public.sal_check_amount(p_amount);
  update public.salary_bonuses
     set month  = p_month,
         amount = p_amount,
         note   = public.sal_clean_note(p_note, true)
   where id = p_id and user_id = p_user_id
  returning * into v_row;
  if not found then
    perform public.att_raise('NOT_FOUND', 'That bonus was not found.');
  end if;
  return v_row;
end;
$$;

create or replace function public.sal_delete_bonus(p_user_id uuid, p_id uuid)
returns void
language plpgsql
set search_path = public
as $$
begin
  delete from public.salary_bonuses where id = p_id and user_id = p_user_id;
  if not found then
    perform public.att_raise('NOT_FOUND', 'That bonus was not found.');
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Leave override: replaces the attendance leave count for that month
-- ---------------------------------------------------------------------------
create or replace function public.sal_set_leave_override(
  p_user_id uuid, p_month date, p_leave_days numeric, p_note text default null
)
returns public.salary_leave_overrides
language plpgsql
set search_path = public
as $$
declare
  v_row  public.salary_leave_overrides;
  v_days int;
begin
  perform public.sal_check_month(p_month);
  v_days := extract(day from (p_month + interval '1 month' - interval '1 day'))::int;
  if p_leave_days is null or p_leave_days < 0 or p_leave_days > v_days
     or p_leave_days * 2 <> trunc(p_leave_days * 2) then
    perform public.att_raise('INVALID_LEAVE_DAYS',
      format('Leave days must be between 0 and %s, in steps of 0.5.', v_days));
  end if;
  insert into public.salary_leave_overrides (user_id, month, leave_days, note)
  values (p_user_id, p_month, p_leave_days, public.sal_clean_note(p_note))
  on conflict (user_id, month) do update
     set leave_days = excluded.leave_days,
         note       = excluded.note
  returning * into v_row;
  return v_row;
end;
$$;

create or replace function public.sal_clear_leave_override(p_user_id uuid, p_month date)
returns void
language plpgsql
set search_path = public
as $$
begin
  delete from public.salary_leave_overrides where user_id = p_user_id and month = p_month;
  if not found then
    perform public.att_raise('NOT_FOUND', 'There is no leave override for that month.');
  end if;
end;
$$;

-- ===========================================================================
-- 4. Function privileges: service_role only
-- ===========================================================================
revoke execute on function
  public.sal_is_month(date),
  public.sal_check_month(date),
  public.sal_check_amount(numeric),
  public.sal_clean_note(text, boolean),
  public.sal_add_revision(uuid, date, numeric, text),
  public.sal_update_revision(uuid, uuid, date, numeric, text),
  public.sal_delete_revision(uuid, uuid),
  public.sal_add_bonus(uuid, date, numeric, text),
  public.sal_update_bonus(uuid, uuid, date, numeric, text),
  public.sal_delete_bonus(uuid, uuid),
  public.sal_set_leave_override(uuid, date, numeric, text),
  public.sal_clear_leave_override(uuid, date)
  from public, anon, authenticated;

grant execute on function
  public.sal_is_month(date),
  public.sal_check_month(date),
  public.sal_check_amount(numeric),
  public.sal_clean_note(text, boolean),
  public.sal_add_revision(uuid, date, numeric, text),
  public.sal_update_revision(uuid, uuid, date, numeric, text),
  public.sal_delete_revision(uuid, uuid),
  public.sal_add_bonus(uuid, date, numeric, text),
  public.sal_update_bonus(uuid, uuid, date, numeric, text),
  public.sal_delete_bonus(uuid, uuid),
  public.sal_set_leave_override(uuid, date, numeric, text),
  public.sal_clear_leave_override(uuid, date)
  to service_role;
