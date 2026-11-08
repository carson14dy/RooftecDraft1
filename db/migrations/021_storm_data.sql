-- 021: storm data (MX3; plan §15 as confirmed by Carson on 2026-11-08; docs/plan/map-storm-expansion.md).
--
-- Public NOAA data, the same for every company, so these are installation-wide reference tables, not company
-- tables: the import command (the migration owner) writes them, and request SQL may only read them (granted to
-- rooftec_app, never to rooftec_web or PUBLIC: server/db-logins.ts). They hold no person: SPC comments and NCEI
-- narratives, which can name people, are never stored; of a comment only the NWS office code is kept.
--
-- Three kinds of evidence are never mixed (W11): storm_report holds reports, storm_grid holds radar estimates, and
-- forecasts and warnings come later in their own table. A missing value stays missing: MRMS −1 (no MESH) and −3 (no
-- coverage) are stored as written and never read as "no hail".

create table storm_report (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('spc_daily', 'spc_database')),
  -- Stable within its source (packages/domain/src/storm.ts): a re-import is the same row.
  source_key text not null unique check (length(source_key) between 8 and 300),
  kind text not null check (kind in ('hail', 'wind', 'tornado')),
  occurred_at timestamptz not null,
  -- Hail in inches, wind in mph; null when the source says UNK. Tornado strength is in f_scale.
  magnitude numeric(6, 2) check (magnitude is null or magnitude >= 0),
  unit text check (unit in ('in', 'mph')),
  f_scale text check (f_scale is null or f_scale ~ '^E?F[0-5]$'),
  location geography(point, 4326) not null,
  end_location geography(point, 4326),
  place text check (place is null or length(place) <= 120),
  county text check (county is null or length(county) <= 80),
  state text check (state is null or state ~ '^[A-Z]{2}$'),
  office text check (office is null or office ~ '^[A-Z]{3}$'),
  -- SPC daily files are preliminary; SPC database years are final.
  preliminary boolean not null,
  fetched_at timestamptz not null default now(),
  constraint unit_matches_kind check (
    (kind = 'hail' and unit = 'in' and f_scale is null) or
    (kind = 'wind' and unit = 'mph' and f_scale is null) or
    (kind = 'tornado' and unit is null and magnitude is null)
  )
);
create index storm_report_location_idx on storm_report using gist (location);
create index storm_report_time_idx on storm_report (occurred_at);

-- One MRMS MESH daily-maximum grid (the 24 hours ending at valid_at), cropped to the service area's box.
-- Values are millimetres row by row from the north-west cell, −1 and −3 kept as MRMS writes them.
create table storm_grid (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source = 'mrms_mesh_max_1440'),
  valid_at timestamptz not null,
  -- The NOAA object it came from (bucket key), so a stored grid can be traced and fetched again.
  file_key text not null check (length(file_key) between 10 and 300),
  north double precision not null check (north between -90 and 90),
  west double precision not null check (west between -180 and 180),
  rows integer not null check (rows between 1 and 2000),
  cols integer not null check (cols between 1 and 2000),
  di double precision not null check (di > 0),
  dj double precision not null check (dj > 0),
  values_mm real[] not null,
  max_mm real not null,
  fetched_at timestamptz not null default now(),
  unique (source, valid_at),
  constraint values_fill_grid check (cardinality(values_mm) = rows * cols)
);
create index storm_grid_valid_idx on storm_grid (valid_at);

-- What each source last said: checked when, whether it answered, through when it holds data. The screens show this
-- as freshness and coverage, so a source that failed reads "unavailable", never "no storms".
create table storm_source_check (
  source text primary key check (source in ('spc_daily', 'spc_database', 'mrms_mesh_max_1440')),
  checked_at timestamptz not null,
  ok boolean not null,
  reason text check (reason is null or length(reason) <= 500),
  holds_from date,
  holds_to date
);

grant select on storm_report, storm_grid, storm_source_check to rooftec_app;
