-- 181: tag every area-scoped company table with its area (A60a). area_id is nullable: null means the area is unknown (invariant 6),
-- and a company with no areas (a fresh test world) keeps working. The key is composite (company_id, area_id), so a row cannot
-- point at another company's area (invariant 8), and an area that still has rows cannot be deleted (on delete restrict).
--
-- Tagged: property, project, photo, job_document, job_model_file, studio_import (the tables that hold a blob key), watched_address,
-- territory, canvass_event, and the City-store records city_refresh_run, city_tag_change, city_export_upload, city_permit_export and
-- storm_day_notice_sent. Records that hang off a project (estimates, agreements, payments, crew records and so on) read their area
-- through project.area_id and are not tagged again.
--
-- Fill triggers set area_id on insert when the writer leaves it null, so the existing server insert sites stay as they are:
--   property       the company's area whose box holds the point (smallest box, then name, then id), else the default area;
--   project        its property's area, and rule_set_key from that area; both are pinned at create and never change;
--   the records of a project, a property, a territory or a building take that one's area.
-- The City-store records get no fill: another ticket makes their writers pass the area (the default area is Missoula, and these
-- rows are Sioux Falls data).

-- ---------- columns, keys and indexes ----------
do $$
declare t text;
begin
  foreach t in array array['property', 'project', 'photo', 'job_document', 'job_model_file', 'studio_import', 'watched_address',
                           'territory', 'canvass_event', 'city_refresh_run', 'city_tag_change', 'city_export_upload',
                           'city_permit_export', 'storm_day_notice_sent'] loop
    execute format('alter table %I add column area_id uuid', t);
    execute format('alter table %I add constraint %I foreign key (company_id, area_id) references area (company_id, id) on delete restrict', t, t || '_area_tag_fk');
    execute format('create index %I on %I (company_id, area_id)', t || '_area_tag_idx', t);
  end loop;
end
$$;
alter table project add column rule_set_key text check (rule_set_key is null or rule_set_key ~ '^[A-Z]{2}$');   -- null = unknown

-- city_permit_export and city_export_upload have column-level grants: the new column reads as its siblings do.
grant select (area_id) on city_permit_export, city_export_upload to rooftec_app;

-- ---------- backfill: every existing row belongs to the company's "Sioux Falls, SD" area ----------
-- The rows were not changed, only tagged, and no trigger is switched off for it: the column is set by a table rewrite
-- (alter column type ... using), which stores each row's new value without an UPDATE, so the append-only and immutability
-- guards, the audit triggers and the revision bump never see it, and no guard function needs an exception. Foreign-key checks
-- still run when the keys above are added. The rewrite runs before this file creates its own fill and pin triggers.
create function area_backfill(p_company uuid) returns uuid
  language sql stable set search_path = public, pg_temp
  as $$ select a.id from area a where a.company_id = p_company and a.name = 'Sioux Falls, SD' $$;
create function area_backfill_rule_set(p_company uuid, p_area uuid) returns text
  language sql stable set search_path = public, pg_temp
  as $$ select 'SD'::text where p_area is not null $$;
do $$
declare t text;
begin
  foreach t in array array['property', 'project', 'photo', 'job_document', 'job_model_file', 'studio_import', 'watched_address',
                           'territory', 'canvass_event', 'city_refresh_run', 'city_tag_change', 'city_export_upload',
                           'city_permit_export', 'storm_day_notice_sent'] loop
    execute format('alter table %I alter column area_id type uuid using area_backfill(company_id)', t);
  end loop;
end
$$;
alter table project alter column rule_set_key type text using area_backfill_rule_set(company_id, area_id);
drop function area_backfill_rule_set(uuid, uuid);
drop function area_backfill(uuid);

-- ---------- fill and pin triggers ----------
-- The company's area for a point: the smallest box that holds it, then name, then id; else the default area; else null.
create function area_at(p_company uuid, p_point geometry) returns uuid
  language sql stable set search_path = public, pg_temp
  as $$
    select coalesce(
      (select a.id from area a
        where a.company_id = p_company and p_point is not null and st_contains(a.bbox, p_point)
        order by st_area(a.bbox), a.name, a.id limit 1),
      (select a.id from area a where a.company_id = p_company and a.is_default))
  $$;
revoke all on function area_at(uuid, geometry) from public;
grant execute on function area_at(uuid, geometry) to rooftec_app;

create function property_area_fill() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  new.area_id := area_at(new.company_id, new.location::geometry);
  return new;
end
$$;
create trigger area_fill before insert on property for each row when (new.area_id is null) execute function property_area_fill();

create function project_area_fill() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if new.area_id is null then
    select p.area_id into new.area_id from property p where p.company_id = new.company_id and p.id = new.property_id;
  end if;
  -- The rule set always comes from the area, whatever the writer passed.
  new.rule_set_key := (select a.rule_set_key from area a where a.company_id = new.company_id and a.id = new.area_id);
  return new;
end
$$;
create trigger area_fill before insert on project for each row execute function project_area_fill();

-- Pinned at create, never changes (the job keeps its area and its rules when the default area or the area's rules change).
create function project_area_pin() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if new.area_id is distinct from old.area_id or new.rule_set_key is distinct from old.rule_set_key then
    raise exception 'area_pinned: a project''s area and rule set are pinned when it is created' using errcode = 'RT409';
  end if;
  return new;
end
$$;
create trigger area_pin before update on project for each row execute function project_area_pin();

create function area_from_project() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  select p.area_id into new.area_id from project p where p.company_id = new.company_id and p.id = new.project_id;
  return new;
end
$$;
create trigger area_fill before insert on photo for each row when (new.area_id is null) execute function area_from_project();
create trigger area_fill before insert on job_document for each row when (new.area_id is null and new.project_id is not null) execute function area_from_project();
create trigger area_fill before insert on job_model_file for each row when (new.area_id is null) execute function area_from_project();
create trigger area_fill before insert on studio_import for each row when (new.area_id is null) execute function area_from_project();

create function area_from_property() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  select p.area_id into new.area_id from property p where p.company_id = new.company_id and p.id = new.property_id;
  return new;
end
$$;
create trigger area_fill before insert on watched_address for each row when (new.area_id is null) execute function area_from_property();

create function territory_area_fill() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  new.area_id := area_at(new.company_id, st_centroid(new.area));
  return new;
end
$$;
create trigger area_fill before insert on territory for each row when (new.area_id is null) execute function territory_area_fill();

create function canvass_event_area_fill() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  new.area_id := area_at(new.company_id, (select b.location from building_index b where b.id = new.building_id));
  return new;
end
$$;
create trigger area_fill before insert on canvass_event for each row when (new.area_id is null) execute function canvass_event_area_fill();
