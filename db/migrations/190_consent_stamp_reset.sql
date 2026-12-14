-- Owner finish: a changed phone number or email address clears the consent stamp (Carson, 2026-12-14: the recommended, more protective option).
-- Consent belongs to a number or address. When the value changes, the old stamp ("recorded by X, then") describes the OLD value, and a
-- stamp made by the editor would read as a customer's answer. So an UPDATE that changes `normalized` without the route saying the request
-- answered consent (rooftec.consent_answered, see 057) leaves no consent and no stamp: the three choices are false, consent_recorded_by
-- and consent_recorded_at are null, and the lead page reads "not recorded". An answered request that changes the value stamps its answer. Recording consent afterwards stamps afresh by 057's rules: a changed choice, or an answered request on a point
-- with no stamp. An unrelated later update (a re-written value, same number) is not an answer and does not refill the stamp.
-- contact_point keeps its audit trigger (contact_point_audit, 002), so who changed the value is still in audit_event.
-- Everything else is as in 057, including the table owner's exemption (restore, seed).
create or replace function contact_point_consent_stamp() returns trigger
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
  elsif new.normalized is distinct from old.normalized then
    -- A new value: an answered request stamps the answer for the new value; any other write leaves no consent and no stamp,
    -- whichever writer changed the value (the contact route already sets the choices false; this holds for every writer).
    if answered then
      new.consent_recorded_by := app_user_id();
      new.consent_recorded_at := now();
    else
      new.consent_call := false;
      new.consent_text := false;
      new.consent_email := false;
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
