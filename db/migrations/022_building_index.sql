-- 022: the shared building index (MX1; docs/plan/map-storm-expansion.md §4.1).
--
-- One row per structure from FEMA / ORNL USA Structures (CC BY 4.0), the same for every company: an installation-wide
-- reference table written by the import command (the migration owner) and readable by request SQL (granted to
-- rooftec_app only). It is kept apart from every company's private properties, leads and projects: a dot is an index
-- entry, never a lead, and it says nothing about damage.
--
-- What it does not hold, on purpose: no address (the source's address fields are the City of Sioux Falls' data via the
-- NAD, not cleared), no owner, contact or population field, no roof age. A footprint is the source's outline of the
-- structure, not a roof outline; one structure can hold several units, and one parcel several structures.

create table building_index (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source = 'usa_structures'),
  -- The source's own stable id (USA Structures UUID) and its BUILD_ID.
  source_id text not null check (source_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  build_id bigint,
  -- The source's occupancy class and uses, as the source gives them (partly assigned from a commercial parcel
  -- overlay, so shown as the source's class, never as fact).
  occupancy text check (occupancy is null or length(occupancy) <= 80),
  primary_use text check (primary_use is null or length(primary_use) <= 80),
  secondary_use text check (secondary_use is null or length(secondary_use) <= 80),
  residential boolean generated always as (occupancy = 'Residential') stored,
  sq_feet integer check (sq_feet is null or sq_feet > 0),
  image_date date,
  production_date date,
  -- How the source validated the class: Manual, Spatial Intersect, Automated or Unverified.
  validation text check (validation is null or length(validation) <= 40),
  location geometry(point, 4326) not null,
  location_3857 geometry(point, 3857) generated always as (st_transform(location, 3857)) stored,
  footprint geometry(multipolygon, 4326),
  release text not null check (length(release) between 4 and 80),
  seen_at timestamptz not null,
  -- Set when a later import no longer returns the structure: kept so links still resolve, no longer drawn.
  gone_at timestamptz,
  unique (source, source_id)
);
create index building_index_location_idx on building_index using gist (location);
create index building_index_tile_idx on building_index using gist (location_3857) where gone_at is null;
create index building_index_footprint_idx on building_index using gist (footprint);

-- What each building source last said: its release, when it was read, how many rows were stored or refused, and
-- its credit line, shown with the dots.
create table building_source (
  source text primary key check (source = 'usa_structures'),
  release text not null,
  checked_at timestamptz not null,
  ok boolean not null,
  reason text check (reason is null or length(reason) <= 500),
  stored integer not null default 0 check (stored >= 0),
  refused integer not null default 0 check (refused >= 0),
  credit text not null check (length(credit) between 10 and 300)
);

grant select on building_index, building_source to rooftec_app;
