-- 254: a new area gets a data region (A60e). assign_area_region() answers the data region an area's public data comes from:
--   1. the existing region whose box holds the area's centre and whose key leads with the area's state (us-<state>-...), the smallest box
--      when several do (Missoula's seeded region for a Missoula area);
--   2. otherwise a new region, key us-<state>-<slug of the name>, made unique, with the area's time zone and the area's box clamped to at
--      most 3.0 degrees of longitude by 3.0 degrees of latitude centred on the area's centre (a real metro area fits; one huge box does not
--      become a shared region that Import storms would fetch whole). The region is global data every company can read, so its name is
--      generic ("MT bozeman": the state and the slug) and never the company's own area name.
-- data_region stays written only by migrations and this one function (security definer; an active Owner/Admin, or the database owner's
-- bootstrap). The region's box is not changed when the area's box is edited later, and a seeded region's row is never touched.
-- The routes call it on create and on update while data_region_key is null; they never overwrite a region that is set.

create function assign_area_region(p_name text, p_state text, p_lon numeric, p_lat numeric, p_box geometry, p_zone text) returns text
  language plpgsql security definer set search_path = public, pg_temp
  as $$
declare
  v_key text;
  v_slug text;
  v_base text;
  v_n integer := 1;
  v_half constant float8 := 1.5;
  v_w float8;
  v_s float8;
  v_e float8;
  v_nn float8;
  v_owner oid := (select c.relowner from pg_catalog.pg_class c where c.oid = 'public.data_region'::regclass);
begin
  if not (app_company_id() is not null and is_active_member(app_company_id(), array['owner_admin']::member_role[]))
     and not pg_has_role(session_user, v_owner, 'USAGE') then
    raise exception 'only an active Owner/Admin names an area''s data region' using errcode = 'insufficient_privilege';
  end if;
  -- One writer at a time, so two new areas in one place share one new region.
  perform pg_advisory_xact_lock(hashtextextended('data_region:assign', 0));
  select r.key into v_key
    from data_region r
   where st_contains(r.bbox, st_setsrid(st_makepoint(p_lon, p_lat), 4326)) and left(r.key, 6) = 'us-' || lower(p_state) || '-'
   order by st_area(r.bbox), r.key
   limit 1;
  if v_key is not null then
    return v_key;
  end if;
  v_slug := trim(both '-' from regexp_replace(lower(regexp_replace(p_name, ',\s*' || p_state || '\s*$', '', 'i')), '[^a-z0-9]+', '-', 'g'));
  if v_slug = '' then v_slug := 'area'; end if;
  v_base := 'us-' || lower(p_state) || '-' || trim(both '-' from left(v_slug, 40));
  v_key := v_base;
  while exists (select 1 from data_region r where r.key = v_key) loop
    v_n := v_n + 1;
    v_key := v_base || '-' || v_n;
  end loop;
  -- The area's box cut to the 3 x 3 degree square round its centre; when the two do not overlap, the square itself.
  v_w := greatest(st_xmin(p_box), p_lon::float8 - v_half, -180);
  v_s := greatest(st_ymin(p_box), p_lat::float8 - v_half, -90);
  v_e := least(st_xmax(p_box), p_lon::float8 + v_half, 180);
  v_nn := least(st_ymax(p_box), p_lat::float8 + v_half, 90);
  if not (v_w < v_e and v_s < v_nn) then
    v_w := greatest(p_lon::float8 - v_half, -180);
    v_s := greatest(p_lat::float8 - v_half, -90);
    v_e := least(p_lon::float8 + v_half, 180);
    v_nn := least(p_lat::float8 + v_half, 90);
  end if;
  insert into data_region (key, name, bbox, time_zone)
  values (v_key, upper(p_state) || ' ' || trim(both '-' from left(v_slug, 40)), st_makeenvelope(v_w, v_s, v_e, v_nn, 4326), p_zone);
  return v_key;
end
$$;
revoke all on function assign_area_region(text, text, numeric, numeric, geometry, text) from public;
grant execute on function assign_area_region(text, text, numeric, numeric, geometry, text) to rooftec_app;
