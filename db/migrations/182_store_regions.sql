-- 182: the shared public stores are kept per data region (A60a), so one region can be refreshed or deleted alone and a second
-- region's rows cannot overwrite the first's.
--
-- Index by region, not partitions: a new region would need DDL the app role cannot run (A60a decision). Every widened key leads with
-- region_key, so `delete ... where region_key = $1` is an index scan.
--
-- Existing rows are Sioux Falls data ('us-sd-sioux-falls'). The column is added with that default for the backfill and the default is
-- dropped at once: a writer names its region on every insert, and there is no silent South Dakota fall-back for new writes.

-- ---------- region_key on the eight shared stores ----------
do $$
declare t text;
begin
  foreach t in array array['city_permit', 'city_parcel', 'city_source', 'storm_report', 'storm_grid', 'storm_source_check',
                           'building_index', 'building_source'] loop
    execute format('alter table %I add column region_key text not null default %L references data_region (key)', t, 'us-sd-sioux-falls');
    execute format('alter table %I alter column region_key drop default', t);
  end loop;
end
$$;

-- ---------- widened keys (the region first) ----------
alter table city_permit drop constraint city_permit_pkey, add primary key (region_key, object_id);
alter table city_parcel drop constraint city_parcel_pkey, add primary key (region_key, object_id);
-- A lookup by the layer's OBJECTID alone (the views' readers) keeps an index.
create index city_permit_object_idx on city_permit (object_id);
create index city_parcel_object_idx on city_parcel (object_id);
alter table city_source drop constraint city_source_pkey, add primary key (region_key, layer);

alter table storm_report drop constraint storm_report_source_key_key, add constraint storm_report_region_source_key_key unique (region_key, source_key);
alter table storm_grid drop constraint storm_grid_source_valid_at_key, add constraint storm_grid_region_source_valid_at_key unique (region_key, source, valid_at);
alter table storm_source_check drop constraint storm_source_check_pkey, add primary key (region_key, source);
-- building_index.id stays the primary key (property.building_id and canvass_event point at it); only the source's own key widens.
alter table building_index drop constraint building_index_source_source_id_key, add constraint building_index_region_source_key unique (region_key, source, source_id);
alter table building_source drop constraint building_source_pkey, add primary key (region_key, source);

-- ---------- the refresh run names its region ----------
-- Added with the Sioux Falls default so existing runs need no update (the append-only guards stay in force), then the default is dropped.
alter table city_refresh_run add column region_key text not null default 'us-sd-sioux-falls' references data_region (key);
alter table city_refresh_run alter column region_key drop default;
drop index city_refresh_run_one_running;
-- One refresh of a layer runs at a time in a company and a region.
create unique index city_refresh_run_one_running on city_refresh_run (company_id, region_key, layer) where state = 'running';

-- A run's region and area are set when it starts and never change (a request may update a run's state).
create function city_refresh_run_region_pin() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if new.region_key <> old.region_key or new.area_id is distinct from old.area_id then
    raise exception 'a refresh run keeps its region and area' using errcode = 'insufficient_privilege';
  end if;
  return new;
end
$$;
revoke all on function city_refresh_run_region_pin() from public;
create trigger city_refresh_run_region_pin before update on city_refresh_run for each row execute function city_refresh_run_region_pin();

-- ---------- the store writers: every write is scoped to the run's region ----------
create or replace function city_finish_page(p_run uuid, p_layer text, p_read integer, p_new integer, p_changed integer, p_next integer, p_last bigint, p_done boolean, p_as_of date) returns void
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v_line text := format('City of Sioux Falls %s layer, read %s', case p_layer when 'permits' then 'Building Permits' else 'parcel' end, to_char(now(), 'YYYY-MM-DD'));
  v_region text := (select region_key from city_refresh_run where id = p_run);
begin
  update city_refresh_run
     set pages = pages + 1, rows_read = rows_read + p_read, rows_new = rows_new + p_new, rows_changed = rows_changed + p_changed,
         resume_offset = p_next, resume_after = greatest(coalesce(resume_after, p_last), coalesce(p_last, resume_after)), data_as_of = p_as_of, state = case when p_done then 'done' else state end,
         finished_at = case when p_done then now() else null end
   where id = p_run;
  if p_done then
    -- This run has read the whole layer (every page, across any resumes): a row of its region no page of this run saw has left the layer. Another region's rows are never touched.
    if (select rows_read from city_refresh_run where id = p_run) > 0 then
      if p_layer = 'permits' then
        delete from city_permit where region_key = v_region and last_run is distinct from p_run;
      else
        delete from city_parcel where region_key = v_region and last_run is distinct from p_run;
      end if;
    end if;
    insert into city_source (region_key, layer, data_as_of, last_read_at, row_count, source_line)
    values (v_region, p_layer, p_as_of, now(),
            case p_layer when 'permits' then (select count(*) from city_permit where region_key = v_region) else (select count(*) from city_parcel where region_key = v_region) end, v_line)
    on conflict (region_key, layer) do update set data_as_of = excluded.data_as_of, last_read_at = excluded.last_read_at, row_count = excluded.row_count, source_line = excluded.source_line;
  end if;
end
$$;

create or replace function city_store_permit_page(p_run uuid, p_rows jsonb, p_next integer, p_done boolean, p_as_of date) returns table (rows_new integer, rows_changed integer)
  language plpgsql security definer set search_path = public, pg_temp
  as $$
declare
  n_new integer;
  n_changed integer;
  v_region text;
begin
  perform city_check_run(p_run, 'permits');
  v_region := (select r.region_key from city_refresh_run r where r.id = p_run);
  with src as (
    select distinct on (x.object_id) x.*
      from jsonb_to_recordset(p_rows) as x (permit_number text, object_id bigint, dwelling_units numeric, permit_type text, work_class text, status text, address text, contractor_name text,
                                            valuation numeric, applied_ms bigint, issued_ms bigint, finalized_ms bigint, raw_dates jsonb,
                                            lon double precision, lat double precision, raw jsonb)
     where x.object_id is not null
     order by x.object_id
  ), stamp as (
    update city_permit t set last_run = p_run from src s where t.region_key = v_region and t.object_id = s.object_id and t.raw = s.raw
    returning t.object_id
  ), up as (
    insert into city_permit as t (region_key, permit_number, object_id, dwelling_units, permit_type, work_class, status, address, contractor_name, valuation, applied_ms, issued_ms, finalized_ms,
                                  raw_dates, point, raw, read_at, data_as_of, source_line, last_run)
    select v_region, permit_number, object_id, dwelling_units, permit_type, work_class, status, address, contractor_name, valuation, applied_ms, issued_ms, finalized_ms,
           coalesce(raw_dates, '{}'::jsonb), case when lon is not null and lat is not null then st_setsrid(st_makepoint(lon, lat), 4326)::geography end,
           raw, now(), p_as_of, format('City of Sioux Falls Building Permits layer, read %s', to_char(now(), 'YYYY-MM-DD')), p_run
      from src
    on conflict (region_key, object_id) do update
       set permit_number = excluded.permit_number, dwelling_units = excluded.dwelling_units, permit_type = excluded.permit_type, work_class = excluded.work_class, status = excluded.status, address = excluded.address,
           contractor_name = excluded.contractor_name, valuation = excluded.valuation, applied_ms = excluded.applied_ms, issued_ms = excluded.issued_ms,
           finalized_ms = excluded.finalized_ms, raw_dates = excluded.raw_dates, point = excluded.point, raw = excluded.raw,
           read_at = excluded.read_at, data_as_of = excluded.data_as_of, source_line = excluded.source_line, last_run = p_run
     where t.raw is distinct from excluded.raw
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted)::integer, count(*) filter (where not inserted)::integer into n_new, n_changed from up;
  perform city_finish_page(p_run, 'permits', coalesce(jsonb_array_length(p_rows), 0), n_new, n_changed, p_next, (select max((x ->> 'object_id')::bigint) from jsonb_array_elements(p_rows) x), p_done, p_as_of);
  return query select n_new, n_changed;
end
$$;

create or replace function city_store_parcel_page(p_run uuid, p_rows jsonb, p_next integer, p_done boolean, p_as_of date) returns table (rows_new integer, rows_changed integer)
  language plpgsql security definer set search_path = public, pg_temp
  as $$
declare
  n_new integer;
  n_changed integer;
  v_region text;
begin
  perform city_check_run(p_run, 'parcels');
  v_region := (select r.region_key from city_refresh_run r where r.id = p_run);
  with src as (
    select distinct on (x.object_id) x.*
      from jsonb_to_recordset(p_rows) as x (parcel_id text, object_id bigint, county_id text, county text, legal text, form_signedby text, form_comments text, address text, owner_name1 text, owner_name2 text, own_address text, own_city text, own_state text,
                                            own_zip text, own_zip2 text, owner_occ_status text, outline text, raw jsonb)
     where x.object_id is not null
     order by x.object_id
  ), stamp as (
    update city_parcel t set last_run = p_run from src s where t.region_key = v_region and t.object_id = s.object_id and t.raw = s.raw
    returning t.object_id
  ), up as (
    insert into city_parcel as t (region_key, parcel_id, object_id, county_id, county, legal, form_signedby, form_comments, address, owner_name1, owner_name2, own_address, own_city, own_state, own_zip, own_zip2, owner_occ_status,
                                  outline, raw, read_at, data_as_of, source_line, last_run)
    select v_region, parcel_id, object_id, county_id, county, legal, form_signedby, form_comments, address, owner_name1, owner_name2, own_address, own_city, own_state, own_zip, own_zip2, owner_occ_status,
           case when outline is not null then st_multi(st_setsrid(st_geomfromgeojson(outline), 4326)) end,
           raw, now(), p_as_of, format('City of Sioux Falls parcel layer, read %s', to_char(now(), 'YYYY-MM-DD')), p_run
      from src
    on conflict (region_key, object_id) do update
       set parcel_id = excluded.parcel_id, county_id = excluded.county_id, county = excluded.county, legal = excluded.legal, form_signedby = excluded.form_signedby,
           form_comments = excluded.form_comments, address = excluded.address, owner_name1 = excluded.owner_name1, owner_name2 = excluded.owner_name2, own_address = excluded.own_address,
           own_city = excluded.own_city, own_state = excluded.own_state, own_zip = excluded.own_zip, own_zip2 = excluded.own_zip2,
           owner_occ_status = excluded.owner_occ_status, outline = excluded.outline, raw = excluded.raw, read_at = excluded.read_at,
           data_as_of = excluded.data_as_of, source_line = excluded.source_line, last_run = p_run
     where t.raw is distinct from excluded.raw
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted)::integer, count(*) filter (where not inserted)::integer into n_new, n_changed from up;
  perform city_finish_page(p_run, 'parcels', coalesce(jsonb_array_length(p_rows), 0), n_new, n_changed, p_next, (select max((x ->> 'object_id')::bigint) from jsonb_array_elements(p_rows) x), p_done, p_as_of);
  return query select n_new, n_changed;
end
$$;

-- The Data sources pane: one line per layer and region, the stored count of that region only (the new column is last, as a view may only add at the end).
create or replace view city_store_status as
  select s.layer, s.data_as_of, s.last_read_at, s.row_count, s.source_line,
         case s.layer when 'permits' then (select count(*) from city_permit p where p.region_key = s.region_key) else (select count(*) from city_parcel p where p.region_key = s.region_key) end as stored_rows,
         s.region_key
    from city_source s
   where is_active_member((select app_company_id()), array['owner_admin']::member_role[]);
