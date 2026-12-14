-- 180: service areas (A60a). A company serves one or more areas ("Missoula, MT", "Sioux Falls, SD"). An area holds its map
-- centre and zoom, its bounding box, its IANA time zone and the key of the rule set its jobs follow. A null rule_set_key means
-- the area's legal and money rules are unknown (invariant 6); there is no fall-back to South Dakota.
--
-- data_region is a global list of the public-data regions a data store can be sliced by (like city_source in 051): the same for
-- every company, written only by migrations, read-only to requests. An area may name the region its public data comes from.
-- Migration 181 tags the area-scoped records with their area.

create table data_region (
  key text primary key check (key ~ '^[a-z0-9-]{3,60}$'),
  name text not null check (length(trim(name)) between 1 and 120),
  bbox geometry(polygon, 4326) not null check (st_isvalid(bbox)),
  created_at timestamptz not null default now()
);
revoke all on data_region from public;
grant select on data_region to rooftec_app;

insert into data_region (key, name, bbox) values
  ('us-sd-sioux-falls', 'Sioux Falls, SD', st_makeenvelope(-97.05, 43.35, -96.45, 43.75, 4326)),
  ('us-mt-missoula', 'Missoula, MT', st_makeenvelope(-114.75, 45.95, -113.65, 48.45, 4326));

create table area (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references company (id),
  name text not null check (length(trim(name)) between 1 and 80),
  state text not null check (state ~ '^[A-Z]{2}$'),
  country text not null default 'US' check (country = 'US'),
  time_zone text not null check (length(time_zone) between 1 and 60),   -- an IANA name; area_guard checks it against pg_timezone_names
  centre_lon numeric not null check (centre_lon between -180 and 180),
  centre_lat numeric not null check (centre_lat between -90 and 90),
  zoom numeric not null check (zoom between 0 and 22),
  bbox geometry(polygon, 4326) not null check (st_isvalid(bbox)),
  is_default boolean not null default false,
  rule_set_key text check (rule_set_key is null or rule_set_key ~ '^[A-Z]{2}$'),   -- null = unknown
  data_region_key text references data_region (key),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (company_id, id)
);
create unique index area_name_idx on area (company_id, lower(name));
-- One default area per company. Changing the default is "unset the old, set the new" in one transaction.
create unique index area_one_default_idx on area (company_id) where is_default;

create function area_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if not exists (select 1 from pg_timezone_names z where z.name = new.time_zone) then
    raise exception 'time_zone_unknown: % is not an IANA time zone name', new.time_zone using errcode = 'check_violation';
  end if;
  return new;
end
$$;
create trigger area_guard before insert or update on area for each row execute function area_guard();
create trigger area_revision before update on area for each row execute function bump_revision();
create trigger area_audit after insert or update or delete on area for each row execute function audit_row();
create trigger refuse_link_writes before insert or update or delete on area for each statement execute function refuse_link_writes();

alter table area enable row level security;
alter table area force row level security;
create policy tenant on area using (company_id = (select app_company_id())) with check (company_id = (select app_company_id()));
grant select, insert, update, delete on area to rooftec_app;

-- Backfill: every existing company gets "Sioux Falls, SD" (today's hard-coded values; the SD rules) and "Missoula, MT"
-- (rules unknown), and Missoula is the default. audit_row writes these inserts with no actor (a system action).
insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key, data_region_key)
select c.id, 'Sioux Falls, SD', 'SD', 'America/Chicago', -96.73, 43.545, 11.5,
       st_makeenvelope(-97.05, 43.35, -96.45, 43.75, 4326), false, 'SD', 'us-sd-sioux-falls'
  from company c;
insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key, data_region_key)
select c.id, 'Missoula, MT', 'MT', 'America/Denver', -113.994, 46.872, 11.5,
       st_makeenvelope(-114.75, 45.95, -113.65, 48.45, 4326), true, null, 'us-mt-missoula'
  from company c;
