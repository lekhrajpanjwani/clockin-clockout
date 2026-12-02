-- 0004_half_day_leave.sql
-- Half-day leave. A day can now carry leave of kind 'full' or 'half':
--   * full: as before — status 'leave', no sessions, clock-in blocked.
--   * half: the day can ALSO have work. With no sessions it is status 'leave';
--     once clocked in it follows the normal working/on_break/completed flow
--     and keeps leave_kind = 'half' + leave_reason.
-- Reports count a half day as 0.5 leave days; it is never a missed weekday.

-- ===========================================================================
-- 1. attendance.leave_kind
-- ===========================================================================
alter table public.attendance add column if not exists leave_kind text;
update public.attendance set leave_kind = 'full' where status = 'leave' and leave_kind is null;

alter table public.attendance drop constraint if exists attendance_status_consistency;
alter table public.attendance
  add constraint attendance_status_consistency
    check (
      (status in ('working', 'on_break')
        and clock_in is not null and clock_out is null)
      or
      (status = 'completed'
        and clock_in is not null and clock_out is not null and worked_minutes is not null)
      or
      (status = 'leave'
        and clock_in is null and clock_out is null
        and coalesce(worked_minutes, 0) = 0 and break_minutes = 0
        and leave_kind is not null)
    ),
  add constraint attendance_leave_consistency
    check (
      (leave_kind is null and leave_reason is null)
      or
      (leave_kind in ('full', 'half')
        and leave_reason is not null and length(btrim(leave_reason)) > 0
        -- only a half day can also have work on it
        and (status = 'leave' or leave_kind = 'half'))
    );

comment on column public.attendance.leave_kind is
  'null = no leave; full = whole day off (no sessions); half = half day off, may also have sessions.';

-- ===========================================================================
-- 2. Functions that treat leave differently
-- ===========================================================================

-- Recompute a day's summary; a half-day leave day with no sessions becomes status 'leave'.
create or replace function public.att_recalc_day(p_day uuid)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_status      text;
  v_kind        text;
  v_count       int;
  v_first_in    timestamptz;
  v_last_out    timestamptz;
  v_has_open    boolean;
  v_on_break    boolean;
  v_session_sec numeric;
  v_closed_brk  numeric;
  v_all_brk     numeric;
begin
  select status, leave_kind into v_status, v_kind from public.attendance where id = p_day for update;
  if not found or (v_status = 'leave' and v_kind = 'full') then
    return;
  end if;

  select count(*),
         min(clock_in),
         max(clock_out),
         coalesce(bool_or(clock_out is null), false),
         coalesce(sum(extract(epoch from (clock_out - clock_in))) filter (where clock_out is not null), 0)
    into v_count, v_first_in, v_last_out, v_has_open, v_session_sec
  from public.attendance_sessions
  where attendance_id = p_day;

  if v_count = 0 then
    -- A half-day leave day with no work (yet) is simply a leave day.
    if v_kind = 'half' then
      update public.attendance
         set status = 'leave', clock_in = null, clock_out = null, worked_minutes = 0, break_minutes = 0
       where id = p_day;
      return;
    end if;
    perform public.att_raise('NO_SESSIONS', 'A work day must have at least one session.');
  end if;

  select coalesce(bool_or(b.break_end is null), false),
         coalesce(sum(extract(epoch from (b.break_end - b.break_start)))
                  filter (where b.break_end is not null and s.clock_out is not null), 0),
         coalesce(sum(extract(epoch from (b.break_end - b.break_start)))
                  filter (where b.break_end is not null), 0)
    into v_on_break, v_closed_brk, v_all_brk
  from public.attendance_breaks b
  join public.attendance_sessions s on s.id = b.session_id
  where s.attendance_id = p_day;

  update public.attendance
     set status         = case when v_on_break then 'on_break'
                               when v_has_open then 'working'
                               else 'completed' end,
         clock_in       = v_first_in,
         clock_out      = case when v_has_open then null else v_last_out end,
         worked_minutes = greatest(0, round((v_session_sec - v_closed_brk) / 60.0))::int,
         break_minutes  = round(v_all_brk / 60.0)::int
   where id = p_day;
end;
$$;

-- Clock in: blocked on a full leave day only.
create or replace function public.att_clock_in(
  p_user_id uuid, p_timezone text, p_now timestamptz default now()
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_date   date := (p_now at time zone p_timezone)::date;
  v_day    public.attendance%rowtype;
  v_before jsonb;
  v_after  jsonb;
begin
  if exists (select 1 from public.attendance_sessions where user_id = p_user_id and clock_out is null) then
    perform public.att_raise('ALREADY_CLOCKED_IN', 'You are already clocked in. Clock out first.');
  end if;

  select * into v_day from public.attendance
   where user_id = p_user_id and work_date = v_date
   for update;

  if found then
    if v_day.leave_kind = 'full' then
      perform public.att_raise('ON_LEAVE', 'This day is marked as leave. Cancel the leave to clock in.');
    end if;
    v_before := public.att_day_snapshot(v_day.id);
  else
    insert into public.attendance (user_id, work_date, timezone, status, clock_in)
    values (p_user_id, v_date, p_timezone, 'working', p_now)
    returning * into v_day;
  end if;

  insert into public.attendance_sessions (attendance_id, user_id, clock_in)
  values (v_day.id, p_user_id, p_now);

  perform public.att_recalc_day(v_day.id);
  v_after := public.att_day_snapshot(v_day.id);
  perform public.att_audit(p_user_id, v_day.id, v_date, 'clock_in', 'user', null, v_before, v_after);
  return v_after;
end;
$$;

-- Corrections: blocked on a full leave day only; on a half-day leave day,
-- removing every session keeps the leave.
create or replace function public.att_regularize(
  p_user_id   uuid,
  p_work_date date,
  p_timezone  text,
  p_sessions  jsonb,
  p_reason    text,
  p_now       timestamptz default now()
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_day     public.attendance%rowtype;
  v_found   boolean;
  v_tz      text;
  v_today   date;
  v_before  jsonb;
  v_after   jsonb;
  v_sess    jsonb;
  v_brk     jsonb;
  v_ci      timestamptz;
  v_co      timestamptz;
  v_bs      timestamptz;
  v_be      timestamptz;
  v_sid     uuid;
  v_min_in  timestamptz;
  v_max_out timestamptz;
begin
  if p_reason is null or length(btrim(p_reason)) < 3 then
    perform public.att_raise('REASON_REQUIRED', 'Please give a reason for the correction (at least 3 characters).');
  end if;
  if p_sessions is null or jsonb_typeof(p_sessions) <> 'array' then
    perform public.att_raise('INVALID_SESSIONS', 'Sessions must be a list.');
  end if;
  if jsonb_array_length(p_sessions) > 12 then
    perform public.att_raise('INVALID_SESSIONS', 'A day can have at most 12 sessions.');
  end if;

  select * into v_day from public.attendance
   where user_id = p_user_id and work_date = p_work_date
   for update;
  v_found := found;

  v_tz := coalesce(v_day.timezone, p_timezone);
  v_today := (p_now at time zone v_tz)::date;
  if p_work_date > v_today or p_work_date < v_today - 30 then
    perform public.att_raise('OUTSIDE_CORRECTION_WINDOW', 'Only today and the previous 30 days can be corrected.');
  end if;

  if v_found then
    if v_day.leave_kind = 'full' then
      perform public.att_raise('DAY_IS_LEAVE', 'This day is marked as leave. Cancel the leave first.');
    end if;
    if exists (select 1 from public.attendance_sessions
                where attendance_id = v_day.id and clock_out is null) then
      perform public.att_raise('SESSION_OPEN', 'Clock out before correcting this day.');
    end if;
    v_before := public.att_day_snapshot(v_day.id);
    delete from public.attendance_sessions where attendance_id = v_day.id; -- breaks cascade
  end if;

  -- Removing every session removes the day — except a half-day leave day,
  -- which stays as a leave day without work.
  if jsonb_array_length(p_sessions) = 0 then
    if v_found and v_day.leave_kind = 'half' then
      update public.attendance set needs_review = false where id = v_day.id;
      perform public.att_recalc_day(v_day.id);
      v_after := public.att_day_snapshot(v_day.id);
      perform public.att_audit(p_user_id, v_day.id, p_work_date, 'regularize', 'user',
                               btrim(p_reason), v_before, v_after);
      return v_after;
    end if;
    if v_found then
      delete from public.attendance where id = v_day.id;
      perform public.att_audit(p_user_id, v_day.id, p_work_date, 'regularize', 'user',
                               btrim(p_reason), v_before, null);
    end if;
    return null;
  end if;

  -- Validate every session/break before writing anything.
  for v_sess in select * from jsonb_array_elements(p_sessions) loop
    v_ci := nullif(v_sess->>'clock_in', '')::timestamptz;
    v_co := nullif(v_sess->>'clock_out', '')::timestamptz;
    if v_ci is null or v_co is null then
      perform public.att_raise('INVALID_SESSION', 'Every session needs both a clock-in and a clock-out time.');
    end if;
    if v_co <= v_ci then
      perform public.att_raise('INVALID_SESSION', 'Clock-out must be after clock-in.');
    end if;
    if v_co > p_now then
      perform public.att_raise('FUTURE_TIME', 'Times cannot be in the future.');
    end if;
    if v_co - v_ci > interval '24 hours' then
      perform public.att_raise('SESSION_TOO_LONG', 'A session cannot be longer than 24 hours.');
    end if;
    if (v_ci at time zone v_tz)::date <> p_work_date then
      perform public.att_raise('SESSION_DATE_MISMATCH', 'Each session must start on the day being corrected.');
    end if;
    if v_sess ? 'breaks' and jsonb_typeof(v_sess->'breaks') <> 'array' then
      perform public.att_raise('INVALID_BREAK', 'Breaks must be a list.');
    end if;
    for v_brk in select * from jsonb_array_elements(coalesce(v_sess->'breaks', '[]'::jsonb)) loop
      v_bs := nullif(v_brk->>'break_start', '')::timestamptz;
      v_be := nullif(v_brk->>'break_end', '')::timestamptz;
      if v_bs is null or v_be is null or v_be <= v_bs then
        perform public.att_raise('INVALID_BREAK', 'Every break needs a start and an end after it.');
      end if;
      if v_bs < v_ci or v_be > v_co then
        perform public.att_raise('BREAK_OUTSIDE_SESSION', 'Breaks must fall inside their session.');
      end if;
    end loop;
    v_min_in  := least(coalesce(v_min_in, v_ci), v_ci);
    v_max_out := greatest(coalesce(v_max_out, v_co), v_co);
  end loop;

  if not v_found then
    insert into public.attendance (user_id, work_date, timezone, status, clock_in, clock_out, worked_minutes)
    values (p_user_id, p_work_date, v_tz, 'completed', v_min_in, v_max_out, 0)
    returning * into v_day;
  end if;

  begin
    for v_sess in select * from jsonb_array_elements(p_sessions) loop
      insert into public.attendance_sessions (attendance_id, user_id, clock_in, clock_out, closed_by)
      values (v_day.id, p_user_id, (v_sess->>'clock_in')::timestamptz, (v_sess->>'clock_out')::timestamptz,
              'correction')
      returning id into v_sid;

      for v_brk in select * from jsonb_array_elements(coalesce(v_sess->'breaks', '[]'::jsonb)) loop
        insert into public.attendance_breaks (session_id, user_id, break_start, break_end)
        values (v_sid, p_user_id, (v_brk->>'break_start')::timestamptz, (v_brk->>'break_end')::timestamptz);
      end loop;
    end loop;
  exception when exclusion_violation then
    perform public.att_raise('OVERLAPPING_TIMES',
      'Sessions (or breaks) overlap each other or another day''s session.');
  end;

  update public.attendance set needs_review = false where id = v_day.id;
  perform public.att_recalc_day(v_day.id);
  v_after := public.att_day_snapshot(v_day.id);
  perform public.att_audit(p_user_id, v_day.id, p_work_date, 'regularize', 'user', btrim(p_reason), v_before, v_after);
  return v_after;
end;
$$;

-- ---------------------------------------------------------------------------
-- Leave: p_kind 'full' (default, as before) or 'half'.
--   full: today .. +1 year, only on a day without attendance.
--   half: also allowed on a day that already has attendance, and back to 30
--         days ago (like corrections), so it can be added after the fact.
-- ---------------------------------------------------------------------------
drop function if exists public.att_mark_leave(uuid, date, text, text, timestamptz);

create or replace function public.att_mark_leave(
  p_user_id uuid, p_work_date date, p_timezone text, p_reason text,
  p_now timestamptz default now(), p_kind text default 'full'
)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  v_today  date := (p_now at time zone p_timezone)::date;
  v_day    public.attendance%rowtype;
  v_before jsonb;
  v_after  jsonb;
begin
  if p_kind is null or p_kind not in ('full', 'half') then
    perform public.att_raise('INVALID_LEAVE_KIND', 'Leave must be a full day or a half day.');
  end if;
  if p_reason is null or length(btrim(p_reason)) < 3 then
    perform public.att_raise('REASON_REQUIRED', 'Please give a reason for the leave (at least 3 characters).');
  end if;
  if p_kind = 'full' and p_work_date < v_today then
    perform public.att_raise('LEAVE_DATE_IN_PAST', 'Leave can be marked for today or a future date.');
  end if;
  if p_kind = 'half' and p_work_date < v_today - 30 then
    perform public.att_raise('OUTSIDE_CORRECTION_WINDOW', 'A half day can be added for today or up to 30 days back.');
  end if;
  if p_work_date > v_today + 365 then
    perform public.att_raise('LEAVE_DATE_TOO_FAR', 'Leave can be marked up to one year ahead.');
  end if;

  select * into v_day from public.attendance
   where user_id = p_user_id and work_date = p_work_date
   for update;
  if found then
    if v_day.leave_kind is not null then
      perform public.att_raise('ALREADY_ON_LEAVE', 'This day is already marked as leave.');
    end if;
    if p_kind = 'full' then
      perform public.att_raise('DAY_HAS_ATTENDANCE',
        'You already have attendance on this day. Mark a half day instead, or correct the day first.');
    end if;
    v_before := public.att_day_snapshot(v_day.id);
    update public.attendance set leave_kind = 'half', leave_reason = btrim(p_reason)
     where id = v_day.id;
  else
    insert into public.attendance (user_id, work_date, timezone, status, worked_minutes, leave_kind, leave_reason)
    values (p_user_id, p_work_date, p_timezone, 'leave', 0, p_kind, btrim(p_reason))
    returning * into v_day;
  end if;

  v_after := public.att_day_snapshot(v_day.id);
  perform public.att_audit(p_user_id, v_day.id, p_work_date, 'leave_mark', 'user', btrim(p_reason), v_before, v_after);
  return v_after;
end;
$$;

-- Cancel leave: a leave-only day is removed; a half day with work keeps its work.
create or replace function public.att_cancel_leave(
  p_user_id uuid, p_work_date date, p_reason text default null, p_now timestamptz default now()
)
returns void
language plpgsql
set search_path = public
as $$
declare
  v_day    public.attendance%rowtype;
  v_before jsonb;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  select * into v_day from public.attendance
   where user_id = p_user_id and work_date = p_work_date
   for update;
  if not found or v_day.leave_kind is null then
    perform public.att_raise('NOT_ON_LEAVE', 'This day is not marked as leave.');
  end if;
  if p_work_date < (p_now at time zone v_day.timezone)::date - 30 then
    perform public.att_raise('OUTSIDE_CORRECTION_WINDOW', 'Leave older than 30 days cannot be cancelled.');
  end if;

  v_before := public.att_day_snapshot(v_day.id);
  if v_day.status = 'leave' then
    delete from public.attendance where id = v_day.id;
    perform public.att_audit(p_user_id, v_day.id, p_work_date, 'leave_cancel', 'user', v_reason, v_before, null);
  else
    update public.attendance set leave_kind = null, leave_reason = null where id = v_day.id;
    perform public.att_audit(p_user_id, v_day.id, p_work_date, 'leave_cancel', 'user', v_reason,
                             v_before, public.att_day_snapshot(v_day.id));
  end if;
end;
$$;

-- ===========================================================================
-- 3. Privileges (new att_mark_leave signature): service_role only
-- ===========================================================================
revoke execute on function public.att_mark_leave(uuid, date, text, text, timestamptz, text)
  from public, anon, authenticated;
grant execute on function public.att_mark_leave(uuid, date, text, text, timestamptz, text)
  to service_role;
