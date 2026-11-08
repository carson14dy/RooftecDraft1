-- MX4 (2026-11-08): canvassing on the shared building index. Company rows under row-level security; the building
-- index itself stays shared and read-only (migration 022). docs/plan/map-storm-expansion.md §9, decisions 3 and 4.
--  - canvass_event: append-only history of statuses, notes and assignments per building. The current status and
--    assignment are the latest row of each kind; nothing is ever edited or deleted.
--  - canvasser_licence: each canvasser's City peddler licence (W6), append-only; the latest row per member counts.
--  - territory: a named area on the map, optionally assigned. Owner/Admin draws, renames, reassigns and retires.
-- No owner, phone, email or occupancy column exists in any of them (plan §6; LP3).

create table canvasser_licence (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  membership_id uuid not null,
  licence_number text check (licence_number is null or licence_number ~ '^[A-Za-z0-9][A-Za-z0-9 ./-]{1,39}$'),
  expires_on date,
  -- A row with no number withdraws the member's licence.
  recorded_by text not null references auth_user ("id"),
  recorded_at timestamptz not null default now(),
  seq bigint generated always as identity,
  unique (company_id, id),
  foreign key (company_id, membership_id) references membership (company_id, id),
  constraint withdrawn_has_no_date check (licence_number is not null or expires_on is null)
);
create index canvasser_licence_member_idx on canvasser_licence (company_id, membership_id, seq desc);

create function canvasser_licence_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
    raise exception 'only an active Owner/Admin records a canvasser''s licence' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from membership m where m.company_id = new.company_id and m.id = new.membership_id
                   and m.revoked_at is null and m.role in ('owner_admin', 'estimator')) then
    raise exception 'a licence belongs to an active Owner/Admin or Estimator of the company' using errcode = 'check_violation';
  end if;
  new.recorded_by := app_user_id();
  new.recorded_at := now();
  return new;
end
$$;
revoke all on function canvasser_licence_guard() from public;

alter table canvasser_licence enable row level security;
alter table canvasser_licence force row level security;
create policy tenant on canvasser_licence using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on canvasser_licence to rooftec_app;
create trigger canvasser_licence_guard before insert on canvasser_licence for each row execute function canvasser_licence_guard();
create trigger canvasser_licence_append_only before update or delete on canvasser_licence for each row execute function append_only();
create trigger canvasser_licence_no_truncate before truncate on canvasser_licence for each statement execute function append_only();
create trigger canvasser_licence_audit after insert on canvasser_licence for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on canvasser_licence for each statement execute function refuse_link_writes();

create table canvass_event (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  building_id uuid not null references building_index (id),
  kind text not null check (kind in ('status', 'note', 'assign')),
  status text check (status in ('not_visited', 'no_answer', 'not_interested', 'interested', 'inspection_booked', 'do_not_knock')),
  note text check (note is null or length(trim(note)) between 1 and 1000),
  -- For kind 'assign': the member assigned, or null to clear the assignment.
  assigned_to uuid,
  idempotency_key text not null check (length(idempotency_key) between 8 and 200),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  actor text not null references auth_user ("id"),
  at timestamptz not null default now(),
  seq bigint generated always as identity,
  unique (company_id, id),
  unique (company_id, idempotency_key),
  foreign key (company_id, assigned_to) references membership (company_id, id),
  constraint kind_fields check (
    (kind = 'status' and status is not null and note is null and assigned_to is null)
    or (kind = 'note' and note is not null and status is null and assigned_to is null)
    or (kind = 'assign' and status is null and note is null))
);
create index canvass_event_building_idx on canvass_event (company_id, building_id, kind, seq desc);

create function canvass_event_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  latest text;
  me uuid;
begin
  if new.kind = 'assign' then
    if not is_active_member(new.company_id, array['owner_admin']::member_role[]) then
      raise exception 'only an active Owner/Admin assigns buildings' using errcode = 'insufficient_privilege';
    end if;
    if new.assigned_to is not null and not exists (
         select 1 from membership m where m.company_id = new.company_id and m.id = new.assigned_to
            and m.revoked_at is null and m.role in ('owner_admin', 'estimator')) then
      raise exception 'buildings are assigned to an active Owner/Admin or Estimator' using errcode = 'check_violation';
    end if;
  elsif not is_active_member(new.company_id, array['owner_admin', 'estimator']::member_role[]) then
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
    if latest = 'do_not_knock' then
      raise exception 'do_not_knock_permanent: Do not knock is permanent for this building' using errcode = 'RT409';
    end if;
    if new.status in ('no_answer', 'not_interested', 'interested', 'inspection_booked') then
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
revoke all on function canvass_event_guard() from public;

alter table canvass_event enable row level security;
alter table canvass_event force row level security;
create policy tenant on canvass_event using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert on canvass_event to rooftec_app;
create trigger canvass_event_guard before insert on canvass_event for each row execute function canvass_event_guard();
create trigger canvass_event_append_only before update or delete on canvass_event for each row execute function append_only();
create trigger canvass_event_no_truncate before truncate on canvass_event for each statement execute function append_only();
create trigger canvass_event_audit after insert on canvass_event for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on canvass_event for each statement execute function refuse_link_writes();

create table territory (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  name text not null check (length(trim(name)) between 1 and 80),
  area geometry(polygon, 4326) not null check (st_isvalid(area) and st_area(area::geography) <= 2.5e9),
  assigned_to uuid,
  created_by text not null references auth_user ("id"),
  created_at timestamptz not null default now(),
  retired_at timestamptz,
  revision integer not null default 1,
  updated_at timestamptz not null default now(),
  unique (company_id, id),
  foreign key (company_id, assigned_to) references membership (company_id, id)
);
create unique index territory_name_idx on territory (company_id, lower(name)) where retired_at is null;
create index territory_area_idx on territory using gist (area);

create function territory_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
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
    if old.retired_at is not null then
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
revoke all on function territory_guard() from public;

alter table territory enable row level security;
alter table territory force row level security;
create policy tenant on territory using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert, update (name, assigned_to, retired_at, revision, updated_at) on territory to rooftec_app;
create trigger territory_guard before insert or update on territory for each row execute function territory_guard();
create trigger territory_no_delete before delete on territory for each row execute function append_only();
create trigger territory_no_truncate before truncate on territory for each statement execute function append_only();
create trigger territory_audit after insert or update on territory for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on territory for each statement execute function refuse_link_writes();
