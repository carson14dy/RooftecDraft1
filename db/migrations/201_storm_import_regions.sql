-- 201: the regions the storm import covers (A60b). This function answers the import with one query: for each data region that some
-- area (of any company) names, the region key and the envelope of the region's bbox and the boxes of the areas naming it. It returns
-- no company, area name or customer data. It is security definer, but that does not by itself get past row-level security: area is
-- under forced row-level security, and a function owned by the same role is subject to it too unless the owner is a superuser or has
-- BYPASSRLS. The owner login reads every company as owner (server/owner-reach.ts checks that it is such a login), and that is what
-- lets this query see every company's areas. Run by the owner (storm import CLI); not granted to the request login.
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
