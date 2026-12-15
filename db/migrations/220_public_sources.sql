-- 220: the public-data sources per region and layer (A60d). One global list, like data_region (180): the same for every company, written only
-- by migrations, read-only to requests. A source names the line printed beside its data, the credit, the fields a refresh may read and
-- whether the owner's mailing address and a permit's contractor name may be kept.
--
-- CLAUDE.md: only the Sioux Falls City permit and parcel stores are copied whole (outFields=*); every other source is requested by named fields only.
-- The store writers below refuse a row whose raw record holds a field the source did not name, and keep no mailing address or contractor for a
-- source with mailing = false.

create table data_source (
  region_key text not null references data_region (key),
  layer text not null check (layer in ('permits', 'parcels')),
  line_prefix text not null check (length(trim(line_prefix)) > 0),
  credit text not null check (length(trim(credit)) > 0),
  whole_layer boolean not null,
  fields text[],
  mailing boolean not null default false,
  primary key (region_key, layer),
  check (whole_layer = (fields is null)),
  check (not whole_layer or region_key = 'us-sd-sioux-falls')
);
revoke all on data_source from public;
grant select on data_source to rooftec_app;

insert into data_source (region_key, layer, line_prefix, credit, whole_layer, fields, mailing) values
  ('us-sd-sioux-falls', 'permits', 'City of Sioux Falls Building Permits layer', 'City of Sioux Falls, CC BY 4.0. Data changed by Rooftec: matched to addresses and tagged.', true, null, true),
  ('us-sd-sioux-falls', 'parcels', 'City of Sioux Falls parcel layer', 'City of Sioux Falls, CC BY 4.0. Data changed by Rooftec: matched to addresses and tagged.', true, null, true),
  ('us-mt-missoula', 'parcels', 'Montana State Library cadastral parcels (Montana Cadastral Framework)', 'Montana State Library, Department of Revenue', false,
   array['OBJECTID', 'PARCELID', 'CountyName', 'AddressLine1', 'CityStateZip', 'OwnerName'], false),
  ('us-mt-missoula', 'permits', 'City of Missoula roofing permits (AddressesWithPermits_mso)', 'City of Missoula', false,
   array['OBJECTID', 'RecordID', 'B1_PER_TYPE', 'RecordStatus', 'RecordStatusDate', 'ApplicationDate', 'Address'], false);

-- The source of a run's region and layer; no row is an error (a region with no named source is never stored).
create function city_run_source(p_run uuid, p_layer text) returns data_source
  language plpgsql stable set search_path = public, pg_temp
  as $$
declare
  v_src data_source;
begin
  select s.* into v_src from data_source s join city_refresh_run r on r.region_key = s.region_key where r.id = p_run and s.layer = p_layer;
  if not found then
    raise exception 'no public data source is named for this run''s region and layer' using errcode = 'check_violation';
  end if;
  return v_src;
end
$$;
revoke all on function city_run_source(uuid, text) from public;

-- A source with named fields: every key of every row's raw record must be one of them.
create function city_check_raw_keys(p_rows jsonb, p_src data_source) returns void
  language plpgsql stable set search_path = public, pg_temp
  as $$
declare
  v_key text;
begin
  if p_src.whole_layer then
    return;
  end if;
  select k into v_key
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) x, jsonb_object_keys(case when jsonb_typeof(x -> 'raw') = 'object' then x -> 'raw' else '{}'::jsonb end) k
   where k <> all (p_src.fields) limit 1;
  if found then
    raise exception 'the field % is not named for the % % source', v_key, p_src.region_key, p_src.layer using errcode = 'check_violation';
  end if;
end
$$;
revoke all on function city_check_raw_keys(jsonb, data_source) from public;

create or replace function city_finish_page(p_run uuid, p_layer text, p_read integer, p_new integer, p_changed integer, p_next integer, p_last bigint, p_done boolean, p_as_of date) returns void
  language plpgsql set search_path = public, pg_temp
  as $$
declare
  v_src data_source := city_run_source(p_run, p_layer);
  v_line text := format('%s, read %s', v_src.line_prefix, to_char(now(), 'YYYY-MM-DD'));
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
  v_src data_source;
begin
  perform city_check_run(p_run, 'permits');
  v_region := (select r.region_key from city_refresh_run r where r.id = p_run);
  v_src := city_run_source(p_run, 'permits');
  perform city_check_raw_keys(p_rows, v_src);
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
    select v_region, permit_number, object_id, dwelling_units, permit_type, work_class, status, address, case when v_src.mailing then contractor_name end, valuation, applied_ms, issued_ms, finalized_ms,
           coalesce(raw_dates, '{}'::jsonb), case when lon is not null and lat is not null then st_setsrid(st_makepoint(lon, lat), 4326)::geography end,
           raw, now(), p_as_of, format('%s, read %s', v_src.line_prefix, to_char(now(), 'YYYY-MM-DD')), p_run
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
  v_src data_source;
begin
  perform city_check_run(p_run, 'parcels');
  v_region := (select r.region_key from city_refresh_run r where r.id = p_run);
  v_src := city_run_source(p_run, 'parcels');
  perform city_check_raw_keys(p_rows, v_src);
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
    select v_region, parcel_id, object_id, county_id, county, legal, form_signedby, form_comments, address, owner_name1, owner_name2,
           case when v_src.mailing then own_address end, case when v_src.mailing then own_city end, case when v_src.mailing then own_state end,
           case when v_src.mailing then own_zip end, case when v_src.mailing then own_zip2 end, owner_occ_status,
           case when outline is not null then st_multi(st_setsrid(st_geomfromgeojson(outline), 4326)) end,
           raw, now(), p_as_of, format('%s, read %s', v_src.line_prefix, to_char(now(), 'YYYY-MM-DD')), p_run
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

-- ---------- the role-limited views carry the region (the new column is last, as a view may only add at the end) ----------
create or replace view city_permit_facts as
  select p.permit_number, p.object_id, p.permit_type, p.work_class, p.status, p.address, p.address_key, p.valuation, p.dwelling_units, p.applied_ms, p.issued_ms,
         p.finalized_ms, p.raw_dates, st_y(p.point::geometry) as lat, st_x(p.point::geometry) as lon,
         d.description, d.source as description_source, p.read_at, p.data_as_of, p.source_line,
         p.region_key
    from city_permit p
    left join lateral (
      select e.description, e.source from city_permit_export e
       where p.region_key = 'us-sd-sioux-falls' and e.company_id = (select app_company_id()) and e.permit_number = p.permit_number and e.description is not null
       order by e.seq desc limit 1) d on true
   where is_active_member((select app_company_id()), array['owner_admin', 'project_manager', 'estimator', 'general_contractor']::member_role[]);

create or replace view city_permit_private as
  select p.permit_number, p.object_id, p.permit_type, p.work_class, p.status, p.address, p.address_key, p.valuation, p.dwelling_units, p.applied_ms, p.issued_ms,
         p.finalized_ms, p.raw_dates, st_y(p.point::geometry) as lat, st_x(p.point::geometry) as lon,
         d.description, d.source as description_source, p.read_at, p.data_as_of, p.source_line,
         coalesce(p.contractor_name, c.contractor) as contractor_name,
         p.region_key
    from city_permit p
    left join lateral (
      select e.description, e.source from city_permit_export e
       where p.region_key = 'us-sd-sioux-falls' and e.company_id = (select app_company_id()) and e.permit_number = p.permit_number and e.description is not null
       order by e.seq desc limit 1) d on true
    left join lateral (
      select e.contractor from city_permit_export e
       where p.region_key = 'us-sd-sioux-falls' and e.company_id = (select app_company_id()) and e.permit_number = p.permit_number and e.contractor is not null
       order by e.seq desc limit 1) c on true
   where is_active_member((select app_company_id()), array['owner_admin']::member_role[]);

create or replace view city_parcel_site as
  select object_id, parcel_id, address, address_key, st_asgeojson(outline, 6) as outline, read_at, data_as_of, source_line, region_key
    from city_parcel
   where is_active_member((select app_company_id()), array['owner_admin', 'project_manager', 'estimator', 'general_contractor']::member_role[]);

create or replace view city_parcel_owner as
  select object_id, parcel_id, address, address_key, st_asgeojson(outline, 6) as outline, read_at, data_as_of, source_line,
         owner_name1, owner_name2, owner_occ_status, region_key
    from city_parcel
   where is_active_member((select app_company_id()), array['owner_admin', 'project_manager', 'estimator']::member_role[]);

create or replace view city_parcel_private as
  select object_id, parcel_id, address, address_key, st_asgeojson(outline, 6) as outline, read_at, data_as_of, source_line,
         owner_name1, owner_name2, owner_occ_status, own_address, own_city, own_state, own_zip, own_zip2, region_key
    from city_parcel
   where is_active_member((select app_company_id()), array['owner_admin']::member_role[]);

-- ---------- lookups by point ----------
-- The parcels at a point with their region: the same role check as city_parcel_at (151), which stays as it is. Two regions may use the same OBJECTID.
create function city_parcel_keys_at(p_lon double precision, p_lat double precision) returns table (region_key text, object_id bigint)
  language plpgsql stable security definer set search_path = public, pg_temp
  as $$
begin
  if not is_active_member((select app_company_id()), array['owner_admin', 'project_manager', 'estimator', 'general_contractor']::member_role[]) then
    raise exception 'only the office roles that read City parcel facts look up a parcel' using errcode = 'insufficient_privilege';
  end if;
  if p_lon is null or p_lat is null then
    return;
  end if;
  return query
    select p.region_key, p.object_id from city_parcel p where st_covers(p.outline, st_setsrid(st_makepoint(p_lon, p_lat), 4326)) order by p.region_key, p.object_id;
end
$$;
revoke all on function city_parcel_keys_at(double precision, double precision) from public;
grant execute on function city_parcel_keys_at(double precision, double precision) to rooftec_app;

-- The keys of the data regions whose box covers a point; null when none, or when a coordinate is missing.
create function city_regions_at(p_lon double precision, p_lat double precision) returns text[]
  language sql stable set search_path = public, pg_temp
  as $$
  select case when p_lon is null or p_lat is null then null
              else (select array_agg(r.key order by r.key) from data_region r where st_covers(r.bbox, st_setsrid(st_makepoint(p_lon, p_lat), 4326))) end
$$;
revoke all on function city_regions_at(double precision, double precision) from public;
grant execute on function city_regions_at(double precision, double precision) to rooftec_app;
