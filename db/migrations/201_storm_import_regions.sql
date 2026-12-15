-- 201: the regions the storm import covers (A60b). area is under forced row-level security, so the import's owner login, which has
-- no company, cannot read it. This function hands out only a region key and a box: for each data region that some area (of any
-- company) names, the envelope of the region's bbox and the boxes of the areas naming it. No company, area name or customer data.
-- Run by the owner (storm import CLI); not granted to the request login.
create function storm_import_regions() returns table (key text, west double precision, south double precision, east double precision, north double precision)
  language sql stable security definer set search_path = public, pg_temp
  as $$
  select dr.key,
         st_xmin(st_extent(g.b))::double precision, st_ymin(st_extent(g.b))::double precision,
         st_xmax(st_extent(g.b))::double precision, st_ymax(st_extent(g.b))::double precision
    from data_region dr
    join (select distinct a.data_region_key as k, a.bbox as b from area a where a.data_region_key is not null) ab on ab.k = dr.key
    cross join lateral (select dr.bbox as b union all select ab.b) g
   group by dr.key
$$;
revoke all on function storm_import_regions() from public;
