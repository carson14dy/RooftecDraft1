-- 250: the data region's own time zone (A60e). The storm readers cut over from the SPC daily files to the SPC database at midnight
-- the day after the database check holds to; that midnight is the region's own, not always Central. data_region stays global and
-- migration-written (grants as in 180). region_time_zone() answers America/Chicago for an unknown region or a region with no zone,
-- as the readers did before.

alter table data_region add column time_zone text check (time_zone is null or length(time_zone) between 1 and 60);

update data_region set time_zone = 'America/Chicago' where key = 'us-sd-sioux-falls';
update data_region set time_zone = 'America/Denver' where key = 'us-mt-missoula';

-- An IANA name only, checked against pg_timezone_names like area_guard (180).
create function data_region_guard() returns trigger
  language plpgsql set search_path = public, pg_temp
  as $$
begin
  if new.time_zone is not null and not exists (select 1 from pg_timezone_names z where z.name = new.time_zone) then
    raise exception 'time_zone_unknown: % is not an IANA time zone name', new.time_zone using errcode = 'check_violation';
  end if;
  return new;
end
$$;
create trigger data_region_guard before insert or update on data_region for each row execute function data_region_guard();

create function region_time_zone(key text) returns text
  language sql stable set search_path = public, pg_temp
  as $$ select coalesce((select r.time_zone from data_region r where r.key = region_time_zone.key), 'America/Chicago') $$;
grant execute on function region_time_zone(text) to rooftec_app;
