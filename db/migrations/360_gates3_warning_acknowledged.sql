
-- 360 (Gates 3, leads): warning_acknowledged(), the database half of the warn + Acknowledge block for trigger twins (docs/spec/acknowledge.md).
-- A route that converts a refusal into a warning records the press (server/warnings.ts requireAcknowledged: a warning_ack row, migration 341) in
-- its own transaction BEFORE the write. A trigger that repeats the same rule would still refuse that write, so it asks this function and lets the
-- write through when the press is on record for that subject and key (Carson, 2026-12-16: "Nothing for the owner should be blocked").
-- It reads the current company's rows only (company_id = app_company_id(), and warning_ack's own row-level security), so it is not security definer.
create function warning_acknowledged(p_subject_table text, p_subject_id text, p_warning_key text) returns boolean
  language sql stable set search_path = public, pg_temp
  as $$
  select exists (
    select 1 from warning_ack a
     where a.company_id = app_company_id() and a.subject_table = p_subject_table and a.subject_id = p_subject_id and a.warning_key = p_warning_key);
$$;
revoke all on function warning_acknowledged(text, text, text) from public;
grant execute on function warning_acknowledged(text, text, text) to rooftec_app;

-- appointment_arrived_guard (057, widened by 078), as 078 has it, with two refusals turned into acknowledged passes:
--   moving or cancelling a visit that has arrived: allowed when 'appointment.change_after_arrival' is acknowledged for the visit;
--   marking a cancelled visit arrived: allowed when 'appointment.arrive_after_cancel' is acknowledged for the visit, and the visit goes back to
--   its booked state ('proposed', the column's default) so a visit is never both cancelled and arrived. Arriving and cancelling in one
--   statement stays refused. The arrival time stays the first one recorded.
create or replace function appointment_arrived_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.arrived_at := null;
    new.arrived_by := null;
    return new;
  end if;
  if old.arrived_at is not null then
    new.arrived_at := old.arrived_at;
    new.arrived_by := old.arrived_by;
    -- The visit happened: moving or cancelling it afterwards takes an acknowledgement (the route's warning, the same rule in the database).
    if new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at then
      if not warning_acknowledged('appointment', new.id::text, 'appointment.change_after_arrival') then
        raise exception 'a visit that has arrived cannot be moved' using errcode = 'check_violation';
      end if;
    end if;
    if new.state = 'cancelled' and old.state <> 'cancelled' then
      if not warning_acknowledged('appointment', new.id::text, 'appointment.change_after_arrival') then
        raise exception 'a visit that has arrived cannot be cancelled' using errcode = 'check_violation';
      end if;
    end if;
  elsif new.arrived_at is not null then
    -- Setting it is the same right as the route's: the Owner, an Admin or the Project manager, and (Carson, 2026-12-10) Sales on a job they
    -- sold or are accountable for (sales_own_job_guard's rule, 042). Crew and a General contractor (who changes no lead, 042) are refused here too.
    if not (is_active_member(new.company_id, array['owner_admin', 'project_manager']::member_role[])
            or (is_active_member(new.company_id, array['estimator']::member_role[])
                and exists (select 1 from project p where p.company_id = new.company_id and p.id = new.project_id
                             and (p.sold_by = app_user_id() or p.accountable_user_id = app_user_id())))) then
      raise exception 'only an active Owner, Admin or Project manager, or Sales on their own job, marks a visit arrived' using errcode = 'insufficient_privilege';
    end if;
    -- Arriving while cancelling in the same statement is the same refusal: a visit is never both cancelled and arrived.
    if new.state = 'cancelled' and old.state <> 'cancelled' then
      raise exception 'a cancelled visit has no arrived time' using errcode = 'check_violation';
    end if;
    -- A cancelled visit that someone then arrived at (new.state is still cancelled when the statement does not touch it): allowed once
    -- acknowledged, and the visit is booked again.
    if old.state = 'cancelled' then
      if not warning_acknowledged('appointment', new.id::text, 'appointment.arrive_after_cancel') then
        raise exception 'a cancelled visit has no arrived time' using errcode = 'check_violation';
      end if;
      if new.state = 'cancelled' then
        new.state := 'proposed';
      end if;
    end if;
    new.arrived_at := now();
    new.arrived_by := app_user_id();
  else
    new.arrived_by := null;
  end if;
  return new;
end
$$;
revoke all on function appointment_arrived_guard() from public;
