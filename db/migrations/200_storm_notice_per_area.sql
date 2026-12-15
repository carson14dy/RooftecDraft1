-- 200: the storm-day notice is kept per area (A60b). A company with two areas ("Missoula, MT", "Sioux Falls, SD") is told once for each
-- area and day, and counts only the watched addresses tagged with that area (area_id, migration 181).
--
-- The key moves from (company_id, storm_day) to (company_id, area_id, storm_day). It is NULLS NOT DISTINCT, so a company with no areas
-- (area_id null) is still told once a day, as before. Existing rows keep the area_id that migration 181 gave them; none repeats a
-- (company_id, storm_day) pair, so the wider key cannot be violated by what is already stored. Nothing is updated, so no trigger is touched.

-- The old key is found by its columns, not by the name PostgreSQL gave it in 150.
do $$
declare k text;
begin
  select c.conname into strict k
    from pg_constraint c
   where c.conrelid = 'storm_day_notice_sent'::regclass and c.contype = 'u'
     and (select array_agg(a.attname::text order by a.attname) from pg_attribute a
           where a.attrelid = c.conrelid and a.attnum = any (c.conkey)) = array['company_id', 'storm_day'];
  execute format('alter table storm_day_notice_sent drop constraint %I', k);
end
$$;
alter table storm_day_notice_sent
  add constraint storm_day_notice_sent_company_area_day_key unique nulls not distinct (company_id, area_id, storm_day);
