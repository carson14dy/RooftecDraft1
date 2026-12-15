-- 252: the parcels at a point, scoped to one data region (A60e; docs/briefs/a60e-missoula-follow-ups.md).
--
-- city_parcel_at(lon, lat) (151) reads every region's parcels: a Missoula point and a Sioux Falls point never share a parcel, but the store now holds
-- both regions, and a caller that knows the region should ask only that region's. This overload takes the region key and returns that region's
-- object_id values only (no owner, no name, no address). It repeats 151's role check; the unscoped form stays as it was.
create function city_parcel_at(p_lon double precision, p_lat double precision, p_region text) returns setof bigint
  language plpgsql stable security definer set search_path = public, pg_temp
  as $$
begin
  if not is_active_member((select app_company_id()), array['owner_admin', 'project_manager', 'estimator', 'general_contractor']::member_role[]) then
    raise exception 'only the office roles that read City parcel facts look up a parcel' using errcode = 'insufficient_privilege';
  end if;
  if p_lon is null or p_lat is null or p_region is null then
    return;
  end if;
  return query
    select p.object_id from city_parcel p
     where p.region_key = p_region and st_covers(p.outline, st_setsrid(st_makepoint(p_lon, p_lat), 4326)) order by p.object_id;
end
$$;
revoke all on function city_parcel_at(double precision, double precision, text) from public;
grant execute on function city_parcel_at(double precision, double precision, text) to rooftec_app;
