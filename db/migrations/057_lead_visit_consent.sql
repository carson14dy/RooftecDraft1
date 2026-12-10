-- A29 (Project: lead), engine part: a visit's arrived time and confirm note, and who recorded a contact point's consent and when.
-- New columns on tables that already carry their audit trigger, row-level security and export; no new table.

-- ---------- 1. a visit: the arrived time and the confirm note ----------
alter table appointment
  add column arrived_at timestamptz,
  add column arrived_by text references auth_user ("id"),
  add column confirm_note text check (confirm_note is null or length(trim(confirm_note)) between 1 and 500);

-- Legal audit: the arrived time is a server timestamp, a record of when the visit began (it may later be used as evidence of the
-- day of the visit, for example in the paperwork clocks). It is stamped here, never taken from the request, and once set it never
-- changes. The table's owner (restore, seed) keeps what it writes.
create function appointment_arrived_guard() returns trigger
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
    -- Setting it is the same right as the route's project.manage: the Owner, an Admin or the Project manager. Sales, Crew and a General
    -- contractor (who changes no lead, 042) are refused here too.
    if not is_active_member(new.company_id, array['owner_admin', 'project_manager']::member_role[]) then
      raise exception 'only an active Owner, Admin or Project manager marks a visit arrived' using errcode = 'insufficient_privilege';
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
create trigger appointment_arrived_guard before insert or update on appointment for each row execute function appointment_arrived_guard();
revoke all on function appointment_arrived_guard() from public;

-- ---------- 2. consent: who recorded it, and when ----------
-- Rows made before this migration stay null and read "not recorded": nobody is made up for them.
alter table contact_point
  add column consent_recorded_by text references auth_user ("id"),
  add column consent_recorded_at timestamptz;

-- Legal audit: the stamp says who recorded the consent choices and when. It covers the three yes/no choices as they stood at that
-- moment, not the wording that was said or shown to the customer, and it is not a signed consent by the customer (the e-records
-- consent, e_records_consent evidence, is a separate record). The choices stay yes/no columns (the sending guards read them as
-- "no" until a yes), and "unknown" is carried by the stamp: a point nobody answered has no stamp and reads "not recorded". The stamp is
-- set here, never from the request: on insert when a choice is yes or the route says the request answered (the transaction setting
-- rooftec.consent_answered, set by the route only when the request sent an explicit yes or no), and on any change of a choice or the first
-- answer to an unanswered point. (rooftec.consent_answered is a transaction-local hint, set by the routes with set_config(..., true); it
-- decides only whether an unanswered point counts as answered. The stamp itself is always the caller and now(), never a value the hint or
-- the request carries.) A body that changes nothing on an answered point does not restamp. The table's owner (restore, seed)
-- keeps what it writes.
create function contact_point_consent_stamp() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  answered boolean := coalesce(current_setting('rooftec.consent_answered', true), '') = 'on';
begin
  if pg_has_role(current_user, (select c.relowner from pg_catalog.pg_class c where c.oid = tg_relid), 'USAGE') then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if answered or new.consent_call or new.consent_text or new.consent_email then
      new.consent_recorded_by := app_user_id();
      new.consent_recorded_at := now();
    else
      new.consent_recorded_by := null;
      new.consent_recorded_at := null;
    end if;
  elsif (new.consent_call, new.consent_text, new.consent_email) is distinct from (old.consent_call, old.consent_text, old.consent_email)
        or (answered and old.consent_recorded_at is null) then
    new.consent_recorded_by := app_user_id();
    new.consent_recorded_at := now();
  else
    new.consent_recorded_by := old.consent_recorded_by;
    new.consent_recorded_at := old.consent_recorded_at;
  end if;
  return new;
end
$$;
create trigger contact_point_consent_stamp before insert or update on contact_point for each row execute function contact_point_consent_stamp();
revoke all on function contact_point_consent_stamp() from public;
