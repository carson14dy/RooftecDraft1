-- 052: the permit lookup's parcel check (A15d; plan 1.4g, 1.4i; docs/spec/permits-lead-source.md "Matching": "LP2 matches by normalized address, then checks
-- that the permit point falls in the parcel (PostGIS); a mismatch is flagged").
--
-- One function, no table. It answers 'same' (the job's point and the permit's point sit in one stored parcel), 'different' (the job's point is in a
-- stored parcel and the permit's is not in it) or 'unknown' (a point is missing, or no stored parcel holds the job's point). It returns no owner, no
-- name and no parcel row. The four office roles that read permit facts may run it; Crew and a link session may not.
create function city_same_parcel(p_job_lon double precision, p_job_lat double precision, p_lon double precision, p_lat double precision) returns text
  language plpgsql stable security definer set search_path = public, pg_temp
  as $$
declare
  job geometry;
  pt geometry;
begin
  if not is_active_member((select app_company_id()), array['owner_admin', 'project_manager', 'estimator', 'general_contractor']::member_role[]) then
    raise exception 'only the office roles that read City permit facts check a parcel' using errcode = 'insufficient_privilege';
  end if;
  if p_job_lon is null or p_job_lat is null or p_lon is null or p_lat is null then
    return 'unknown';
  end if;
  job := st_setsrid(st_makepoint(p_job_lon, p_job_lat), 4326);
  pt := st_setsrid(st_makepoint(p_lon, p_lat), 4326);
  if not exists (select 1 from city_parcel where st_covers(outline, job)) then
    return 'unknown';
  end if;
  if exists (select 1 from city_parcel where st_covers(outline, job) and st_covers(outline, pt)) then
    return 'same';
  end if;
  return 'different';
end
$$;
revoke all on function city_same_parcel(double precision, double precision, double precision, double precision) from public;
grant execute on function city_same_parcel(double precision, double precision, double precision, double precision) to rooftec_app;
