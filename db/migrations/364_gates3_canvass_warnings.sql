-- 364 (Gates 3, canvass): two refusals become acknowledged passes (docs/spec/acknowledge.md; migration 360's warning_acknowledged()).
-- Carson, 2026-12-16: "Nothing for the owner should be blocked". The route records the press (warning_ack) in its transaction before the write; the guard
-- lets the write through when the press is on record for that subject and key. Without one, both refuse as before.
--   canvass_event_guard (as 251 has it): a Do not knock with no reason is allowed when 'canvass.dnk_without_reason' is acknowledged for the building;
--     dnk_reason stays null (its CHECK is unchanged), and the reason shows as not recorded.
--   territory_guard (as 363 has it): an update of a retired territory is allowed when 'canvass.edit_retired_territory' is acknowledged for the territory.

CREATE OR REPLACE FUNCTION public.canvass_event_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  latest text;
  locked boolean;
  knock_needs_licence boolean;
  me uuid;
begin
  if new.kind = 'assign' then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin assigns buildings' using errcode = 'insufficient_privilege';
    end if;
    if new.assigned_to is not null and not exists (
         select 1 from membership m where m.company_id = new.company_id and m.id = new.assigned_to
            and m.revoked_at is null and m.role in ('owner_admin', 'estimator', 'project_manager')) then
      raise exception 'buildings are assigned to an active Owner/Admin or Estimator' using errcode = 'check_violation';
    end if;
  elsif not is_active_member(new.company_id, array['owner_admin', 'estimator', 'project_manager']::member_role[]) then
    raise exception 'only an active Owner/Admin or Estimator records canvassing' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from building_index b where b.id = new.building_id and b.gone_at is null) then
    raise exception 'canvassing is recorded on a building in the index' using errcode = 'foreign_key_violation';
  end if;
  if new.kind = 'status' then
    -- One status change per building at a time, so Do not knock cannot be overtaken by a race.
    perform pg_advisory_xact_lock(hashtextextended('canvass:' || new.company_id::text || ':' || new.building_id::text, 0));
    select e.status into latest from canvass_event e
     where e.company_id = new.company_id and e.building_id = new.building_id and e.kind = 'status'
     order by e.seq desc limit 1;
    select r.locks_building into locked from canvass_result r where r.key = latest;
    if coalesce(locked, false) then
      raise exception 'do_not_knock_permanent: Do not knock is permanent for this building' using errcode = 'RT409';
    end if;
    if new.status = 'do_not_knock' and new.dnk_reason is null
       and not warning_acknowledged('building_index', new.building_id::text, 'canvass.dnk_without_reason') then
      raise exception 'dnk_reason_required: Do not knock needs a reason (sign posted, or asked not to return)' using errcode = 'check_violation';
    end if;
    select r.needs_licence into knock_needs_licence from canvass_result r where r.key = new.status;
    if coalesce(knock_needs_licence, false) then
      select m.id into me from membership m where m.company_id = new.company_id and m.user_id = app_user_id() and m.revoked_at is null;
      if not exists (
           select 1 from (select l.licence_number, l.expires_on from canvasser_licence l
                           where l.company_id = new.company_id and l.membership_id = me order by l.seq desc limit 1) cur
            where cur.licence_number is not null
              and (cur.expires_on is null
                   or cur.expires_on >= (now() at time zone area_time_zone(new.company_id, new.area_id))::date)) then
        raise exception 'peddler_licence_required: a door-knock outcome needs a City peddler licence on file (W6)' using errcode = 'RT409';
      end if;
    end if;
  end if;
  new.actor := app_user_id();
  new.at := now();
  return new;
end
$function$;

create or replace function territory_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if tg_op = 'UPDATE' and area_move_active(old.area_id) and area_move_only(to_jsonb(old), to_jsonb(new)) then
    new.revision := old.revision + 1;
    new.updated_at := now();
    return new;
  end if;
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin manages territories' using errcode = 'insufficient_privilege';
  end if;
  if new.assigned_to is not null and not exists (
       select 1 from membership m where m.company_id = new.company_id and m.id = new.assigned_to
          and m.revoked_at is null and m.role in ('owner_admin', 'estimator')) then
    raise exception 'a territory is assigned to an active Owner/Admin or Estimator' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' then
    new.created_by := app_user_id();
    new.created_at := now();
    new.revision := 1;
  else
    if old.retired_at is not null and not warning_acknowledged('territory', old.id::text, 'canvass.edit_retired_territory') then
      raise exception 'territory_retired: a retired territory stays as it was' using errcode = 'RT409';
    end if;
    if new.area is distinct from old.area or new.created_by is distinct from old.created_by or new.created_at is distinct from old.created_at
       or new.company_id is distinct from old.company_id then
      raise exception 'a territory''s area and origin stay as drawn; draw a new one instead' using errcode = 'check_violation';
    end if;
    new.revision := old.revision + 1;
  end if;
  new.updated_at := now();
  return new;
end
$$;
