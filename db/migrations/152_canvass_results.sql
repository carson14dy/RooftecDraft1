-- A42a-1 (2026-12-10, rows W19 and W20): the door results as a list with behaviours, and the reason for Do not knock.
--  - canvass_result: a shared reference table, the same for every company, readable by requests and written only by
--    migrations. Each row holds a result's key, the key of its words, and what it does: counts as a knock, needs a
--    City peddler licence (W6), locks the building (Do not knock, LP3) and offers a lead. It holds no company data.
--  - canvass_event.status now points at it instead of a fixed list, and canvass_event_guard reads the behaviours from it.
--  - canvass_event.dnk_reason: "Sign posted" or "Asked not to return" (W20). A new Do not knock event needs one, in the
--    database and in the route. Earlier rows stay null and read "reason not recorded".
-- The guard's role rules are unchanged from migrations 024 and 037: Owner/Admin assigns; Owner/Admin, Estimator (Sales)
-- and Project manager record.

create table canvass_result (
  key text primary key check (key ~ '^[a-z][a-z_]*$'),
  words_key text not null unique check (words_key ~ '^app\.[a-z0-9]+(?:[.-][a-z0-9]+)*$'),
  counts_as_knock boolean not null,
  needs_licence boolean not null,
  locks_building boolean not null,
  offers_lead boolean not null,
  -- A result that locks a building is never a knock: nobody knocks on a Do not knock door.
  constraint lock_is_no_knock check (not (locks_building and (counts_as_knock or needs_licence)))
);

insert into canvass_result (key, words_key, counts_as_knock, needs_licence, locks_building, offers_lead) values
  ('not_visited',       'app.canvass-result-not-visited',       false, false, false, false),
  ('no_answer',         'app.canvass-result-no-answer',         true,  true,  false, false),
  ('not_interested',    'app.canvass-result-not-interested',    true,  true,  false, false),
  ('interested',        'app.canvass-result-interested',        true,  true,  false, true),
  ('inspection_booked', 'app.canvass-result-inspection-booked', true,  true,  false, true),
  ('do_not_knock',      'app.canvass-result-do-not-knock',      false, false, true,  false),
  ('come_back',         'app.canvass-result-come-back',         true,  true,  false, false);

grant select on canvass_result to rooftec_app;
-- No insert, update or delete grant: only a migration changes the list.
create trigger canvass_result_no_change before update or delete on canvass_result for each row execute function append_only();
create trigger canvass_result_no_truncate before truncate on canvass_result for each statement execute function append_only();

alter table canvass_event drop constraint canvass_event_status_check;
alter table canvass_event add constraint canvass_event_status_fkey foreign key (status) references canvass_result (key);
alter table canvass_event add column dnk_reason text;
alter table canvass_event add constraint dnk_reason_values check (dnk_reason is null or dnk_reason in ('sign_posted', 'asked_not_to_return'));
alter table canvass_event add constraint dnk_reason_only_on_dnk check (dnk_reason is null or (kind = 'status' and status = 'do_not_knock'));

create or replace function canvass_event_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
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
    if new.status = 'do_not_knock' and new.dnk_reason is null then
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
                   or cur.expires_on >= (now() at time zone (select c.time_zone from company c where c.id = new.company_id))::date)) then
        raise exception 'peddler_licence_required: a door-knock outcome needs a City peddler licence on file (W6)' using errcode = 'RT409';
      end if;
    end if;
  end if;
  new.actor := app_user_id();
  new.at := now();
  return new;
end
$$;
