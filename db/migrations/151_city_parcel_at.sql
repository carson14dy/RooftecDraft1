-- 151: the parcels at a point (A41 Maps, the building drawer; docs/briefs/a41-maps.md).
--
-- The drawer asks which stored parcels cover a building's point. Reading the role's views for that scans every outline (the view hands the outline
-- out as GeoJSON text), so this is one function on the base table's spatial index (city_parcel_outline_idx), like city_same_parcel (052).
-- It returns the parcels' object_id only: no owner, no name, no address, no parcel row. The caller then reads what its role may read, through
-- its own view (city_parcel_site, _owner or _private) by object_id, so the database still repeats the route's can() check.
-- The four office roles that read parcel facts may run it; Crew and a link session may not.
create function city_parcel_at(p_lon double precision, p_lat double precision) returns setof bigint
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
    select p.object_id from city_parcel p where st_covers(p.outline, st_setsrid(st_makepoint(p_lon, p_lat), 4326)) order by p.object_id;
end
$$;
revoke all on function city_parcel_at(double precision, double precision) from public;
grant execute on function city_parcel_at(double precision, double precision) to rooftec_app;
