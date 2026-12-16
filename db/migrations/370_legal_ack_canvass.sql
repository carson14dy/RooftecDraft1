-- 370 (legal 1, part 3): a door-knock outcome with no current peddler licence warns, it does not wait. Carson, 2026-12-16: "For legal things I
-- want an acknowledge button but nevers stops you. Only warns with acknowledge."
--   canvass_event_guard (364, gates 3, as it stands): a door-knock outcome with no current peddler licence passes when the knocker has acknowledged
--     legal.canvass.peddler_licence for the building (a warning_ack row by this user). Do not knock's permanence stays refused (the homeowner's own
--     request); gates 3's acknowledged Do not knock without a reason is unchanged. The route writes the acknowledgement in the same transaction.
--   Numbered after 364 so it runs after gates 3's definition on a fresh database and on one where 364 is already applied (outside block 340-349
--   for that reason).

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
                   or cur.expires_on >= (now() at time zone area_time_zone(new.company_id, new.area_id))::date))
         -- 370 (legal 1, part 3): the press is the record. This canvasser's own acknowledgment of legal.canvass.peddler_licence for this
         -- building lets it through; another canvasser's press does not.
         and not exists (select 1 from warning_ack k
                         where k.company_id = new.company_id and k.subject_table = 'building_index' and k.subject_id = new.building_id::text
                           and k.warning_key = 'legal.canvass.peddler_licence' and k.acknowledged_by = app_user_id()) then
        raise exception 'peddler_licence_required: a door-knock outcome needs a City peddler licence on file (W6)' using errcode = 'RT409';
      end if;
    end if;
  end if;
  new.actor := app_user_id();
  new.at := now();
  return new;
end
$function$;
