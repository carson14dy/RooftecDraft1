-- 078: Sales mark a visit arrived on their own job (A29 question 1, Carson DeYoung, 2026-12-10: "1. yes"). 057 allowed the Owner, an Admin
-- or the Project manager; the route now lets Sales log calls, book and change visits and record outcomes on a job they sold or are
-- accountable for, so "arrived" follows. Same function, one branch widened; everything else in 057's guard is as it was. RLS stays tenant.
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
    -- The visit happened: it is not cancelled or moved afterwards (the route says 409; this is the same rule in the database).
    if new.starts_at is distinct from old.starts_at or new.ends_at is distinct from old.ends_at then
      raise exception 'a visit that has arrived cannot be moved' using errcode = 'check_violation';
    end if;
    if new.state = 'cancelled' and old.state <> 'cancelled' then
      raise exception 'a visit that has arrived cannot be cancelled' using errcode = 'check_violation';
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
    if old.state = 'cancelled' or new.state = 'cancelled' then
      raise exception 'a cancelled visit has no arrived time' using errcode = 'check_violation';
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
