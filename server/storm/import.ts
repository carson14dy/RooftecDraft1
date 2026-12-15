import { gunzipSync } from "node:zlib";

import type pg from "pg";

import { parseSpcDaily, parseSpcDatabase, type StormKind, type StormReport } from "@rooftec/domain";

import { readMrmsGrib2 } from "./grib2";

/**
 * Storm imports (MX3): NOAA SPC reports and MRMS MESH daily maxima, written by the migration owner into the shared
 * storm tables (db/migrations/021_storm_data.sql). Every NOAA source used here is public domain or "can be used as
 * desired" (docs/plan/map-storm-expansion.md §4.2). Only what lies inside the service area is stored.
 * Each import records what the source said in storm_source_check, so a failure shows as "unavailable", never as
 * "no storms". The User-Agent names the app and its address and no person (NWS asks for contact details).
 */

/** Sioux Falls with a margin (Carson, 2026-11-08: "Start with Sioux Falls"): about 50 by 45 km. */
export const SERVICE_AREA = { west: -97.05, south: 43.35, east: -96.45, north: 43.75 } as const;
/** The data region of the box above, kept on every row the imports write (A60a); there is no column default. */
export const SERVICE_AREA_REGION = "us-sd-sioux-falls";
export const USER_AGENT = "Rooftec storm import (app.rooftecstudio.com)";

export const SPC_DAILY = (yymmdd: string, kind: StormKind) =>
  `https://www.spc.noaa.gov/climo/reports/${yymmdd}_rpts_${kind === "tornado" ? "torn" : kind}.csv`;
export const SPC_DATABASE = (year: number, kind: StormKind) =>
  `https://www.spc.noaa.gov/wcm/data/${year}_${kind === "tornado" ? "torn" : kind}.csv`;
export const MESH_DAILY_KEY = (day: string) => {
  const d = day.replaceAll("-", "");
  return `CONUS/MESH_Max_1440min_00.50/${d}/MRMS_MESH_Max_1440min_00.50_${d}-120000.grib2.gz`;
};
export const MRMS_BUCKET = "https://noaa-mrms-pds.s3.amazonaws.com";

type Fetch = typeof fetch;
const KINDS: StormKind[] = ["hail", "wind", "tornado"];

/** One data region's import box (A60b): its key and the box its rows are cut to. */
export interface StormRegion {
  key: string;
  west: number;
  south: number;
  east: number;
  north: number;
}
/** Today's single region: what the importers use when no regions are passed (fresh database, tests, the CLI before any area). */
export const DEFAULT_STORM_REGIONS: readonly StormRegion[] = [{ key: SERVICE_AREA_REGION, ...SERVICE_AREA }];

/**
 * One data region's own box, data_region.bbox and nothing else (A60e): the Settings button fetches this, so one area with a huge box
 * cannot widen what a press downloads. null when the region does not exist.
 */
export async function ownRegionBox(pool: pg.Pool, key: string): Promise<StormRegion | null> {
  const { rows } = await pool.query<{ west: number; south: number; east: number; north: number }>(
    "select st_xmin(bbox)::float8 as west, st_ymin(bbox)::float8 as south, st_xmax(bbox)::float8 as east, st_ymax(bbox)::float8 as north from data_region where key = $1",
    [key],
  );
  const r = rows[0];
  return r ? { key, west: Number(r.west), south: Number(r.south), east: Number(r.east), north: Number(r.north) } : null;
}

/**
 * The regions to import (A60b): every data region some area (of any company) names, each with the envelope of its
 * data_region.bbox and the boxes of all areas naming it. Read by the owner login, which reads every company
 * (server/owner-reach.ts: a superuser or BYPASSRLS role; area is under forced row-level security). Only keys and boxes are read. No area naming a region: today's Sioux Falls box.
 * While any company has no areas at all, the Sioux Falls region is listed too (the notice treats such a company as Sioux Falls, as
 * before), merged with a Sioux Falls region some area names: one entry for the key, the union of the boxes.
 */
export async function listStormRegions(pool: pg.Pool): Promise<StormRegion[]> {
  const { rows } = await pool.query<{ key: string; west: number; south: number; east: number; north: number }>(
    `select dr.key,
            st_xmin(st_extent(g.b))::float8 as west, st_ymin(st_extent(g.b))::float8 as south,
            st_xmax(st_extent(g.b))::float8 as east, st_ymax(st_extent(g.b))::float8 as north
       from data_region dr
       join (select distinct a.data_region_key as k, a.bbox as b from area a where a.data_region_key is not null) ab on ab.k = dr.key
       cross join lateral (select dr.bbox as b union all select ab.b) g
      group by dr.key
      order by dr.key`,
  );
  if (rows.length === 0) return DEFAULT_STORM_REGIONS.map((r) => ({ ...r }));
  const regions = rows.map((r) => ({ key: r.key, west: Number(r.west), south: Number(r.south), east: Number(r.east), north: Number(r.north) }));
  const { rows: bare } = await pool.query<{ any: boolean }>(
    "select exists (select 1 from company c where not exists (select 1 from area a where a.company_id = c.id)) as any",
  );
  if (bare[0]?.any === true) {
    const sf = regions.find((r) => r.key === SERVICE_AREA_REGION);
    if (sf === undefined) {
      regions.push({ key: SERVICE_AREA_REGION, ...SERVICE_AREA });
      regions.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    } else {
      sf.west = Math.min(sf.west, SERVICE_AREA.west);
      sf.south = Math.min(sf.south, SERVICE_AREA.south);
      sf.east = Math.max(sf.east, SERVICE_AREA.east);
      sf.north = Math.max(sf.north, SERVICE_AREA.north);
    }
  }
  return regions;
}

const inBox = (r: { lat: number; lon: number }, b: StormRegion) =>
  r.lat >= b.south && r.lat <= b.north && r.lon >= b.west && r.lon <= b.east;

async function get(fetchImpl: Fetch, url: string): Promise<Response> {
  return fetchImpl(url, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(60_000) });
}

/** Anything that runs a query: the pool, or one client inside a transaction (the sample job writes its storm report in one). */
export interface Queryable {
  query(text: string, values?: unknown[]): Promise<unknown>;
}

export async function upsertReports(pool: Queryable, rows: StormReport[], region: string): Promise<number> {
  let n = 0;
  for (const r of rows) {
    const end = r.endLat !== null && r.endLon !== null ? `SRID=4326;POINT(${r.endLon} ${r.endLat})` : null;
    await pool.query(
      `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, f_scale, location, end_location,
                                 place, county, state, office, preliminary)
       values ($15, $1, $2, $3, $4, $5, $6, $7, $8::geography, $9::geography, $10, $11, $12, $13, $14)
       on conflict (region_key, source_key) do update set occurred_at = excluded.occurred_at, magnitude = excluded.magnitude,
         f_scale = excluded.f_scale, location = excluded.location, end_location = excluded.end_location,
         place = excluded.place, county = excluded.county, preliminary = excluded.preliminary, fetched_at = now()`,
      [r.source, r.sourceKey, r.kind, r.occurredAt, r.magnitude, r.unit, r.fScale, `SRID=4326;POINT(${r.lon} ${r.lat})`, end,
        r.place, r.county, r.state && /^[A-Z]{2}$/.test(r.state) ? r.state : null, r.office, r.preliminary, region],
    );
    n++;
  }
  return n;
}

async function noteCheck(pool: pg.Pool, region: string, source: string, ok: boolean, reason: string | null, from?: string, to?: string) {
  await pool.query(
    `insert into storm_source_check (region_key, source, checked_at, ok, reason, holds_from, holds_to) values ($6, $1, now(), $2, $3, $4, $5)
     on conflict (region_key, source) do update set checked_at = now(), ok = excluded.ok, reason = excluded.reason,
       holds_from = least(coalesce(storm_source_check.holds_from, excluded.holds_from), coalesce(excluded.holds_from, storm_source_check.holds_from)),
       holds_to = greatest(coalesce(storm_source_check.holds_to, excluded.holds_to), coalesce(excluded.holds_to, storm_source_check.holds_to))`,
    [source, ok, reason, ok ? (from ?? null) : null, ok ? (to ?? null) : null, region],
  );
}

export interface ImportOutcome {
  source: string;
  day: string;
  ok: boolean;
  stored: number;
  reason?: string;
}

/** One SPC daily file set (hail, wind, tornado) for the report day that starts at 1200 UTC on `day`. */
export async function importSpcDay(pool: pg.Pool, day: string, fetchImpl: Fetch = fetch, regions: readonly StormRegion[] = DEFAULT_STORM_REGIONS): Promise<ImportOutcome> {
  const yymmdd = day.slice(2).replaceAll("-", "");
  try {
    const rows: StormReport[] = [];
    for (const kind of KINDS) {
      const res = await get(fetchImpl, SPC_DAILY(yymmdd, kind));
      if (!res.ok) throw new Error(`SPC ${kind} file answered ${res.status}`);
      rows.push(...parseSpcDaily(kind, day, await res.text()));
    }
    let stored = 0;
    for (const region of regions) {
      stored += await upsertReports(pool, rows.filter((r) => inBox(r, region)), region.key);
      await noteCheck(pool, region.key, "spc_daily", true, null, day, day);
    }
    return { source: "spc_daily", day, ok: true, stored };
  } catch (error) {
    const reason = (error as Error).message.slice(0, 300);
    for (const region of regions) await noteCheck(pool, region.key, "spc_daily", false, reason);
    return { source: "spc_daily", day, ok: false, stored: 0, reason };
  }
}

/** One year of the SPC severe weather database (final reports). */
export async function importSpcYear(pool: pg.Pool, year: number, fetchImpl: Fetch = fetch, regions: readonly StormRegion[] = DEFAULT_STORM_REGIONS): Promise<ImportOutcome> {
  try {
    const rows: StormReport[] = [];
    for (const kind of KINDS) {
      const res = await get(fetchImpl, SPC_DATABASE(year, kind));
      if (!res.ok) throw new Error(`SPC database ${year} ${kind} answered ${res.status}`);
      rows.push(...parseSpcDatabase(kind, await res.text()));
    }
    let stored = 0;
    for (const region of regions) {
      stored += await upsertReports(pool, rows.filter((r) => inBox(r, region)), region.key);
      await noteCheck(pool, region.key, "spc_database", true, null, `${year}-01-01`, `${year}-12-31`);
    }
    return { source: "spc_database", day: String(year), ok: true, stored };
  } catch (error) {
    const reason = (error as Error).message.slice(0, 300);
    for (const region of regions) await noteCheck(pool, region.key, "spc_database", false, reason);
    return { source: "spc_database", day: String(year), ok: false, stored: 0, reason };
  }
}

/** The MRMS MESH 24-hour maximum ending 12:00 UTC on `day`, cropped to the service area. */
export async function importMeshDay(pool: pg.Pool, day: string, fetchImpl: Fetch = fetch, regions: readonly StormRegion[] = DEFAULT_STORM_REGIONS): Promise<ImportOutcome> {
  const key = MESH_DAILY_KEY(day);
  try {
    const res = await get(fetchImpl, `${MRMS_BUCKET}/${key}`);
    if (!res.ok) throw new Error(`MRMS ${day} answered ${res.status}`);
    const grib = gunzipSync(Buffer.from(await res.arrayBuffer()));
    let stored = 0;
    const failed: string[] = [];
    for (const region of regions) {
      try {
        const field = readMrmsGrib2(grib, region);
        const values = Array.from(field.crop.values, (v) => Math.round(v * 10) / 10);
        const max = values.reduce((m, v) => Math.max(m, v), -3);
        await pool.query(
          `insert into storm_grid (region_key, source, valid_at, file_key, north, west, rows, cols, di, dj, values_mm, max_mm)
           values ($11, 'mrms_mesh_max_1440', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           on conflict (region_key, source, valid_at) do update set file_key = excluded.file_key, values_mm = excluded.values_mm,
             max_mm = excluded.max_mm, north = excluded.north, west = excluded.west, rows = excluded.rows, cols = excluded.cols,
             di = excluded.di, dj = excluded.dj, fetched_at = now()`,
          [field.validAt, key, field.crop.north, field.crop.west, field.crop.rows, field.crop.cols, field.crop.di, field.crop.dj, values, max, region.key],
        );
        await noteCheck(pool, region.key, "mrms_mesh_max_1440", true, null, day, day);
        stored++;
      } catch (error) {
        const reason = (error as Error).message.slice(0, 300);
        await noteCheck(pool, region.key, "mrms_mesh_max_1440", false, reason);
        failed.push(`${region.key}: ${reason}`);
      }
    }
    if (failed.length > 0) return { source: "mrms_mesh_max_1440", day, ok: false, stored, reason: failed.join("; ").slice(0, 300) };
    return { source: "mrms_mesh_max_1440", day, ok: true, stored };
  } catch (error) {
    const reason = (error as Error).message.slice(0, 300);
    for (const region of regions) await noteCheck(pool, region.key, "mrms_mesh_max_1440", false, reason);
    return { source: "mrms_mesh_max_1440", day, ok: false, stored: 0, reason };
  }
}

/** Every day from `from` to `to`, inclusive, as YYYY-MM-DD. */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += 86_400_000) out.push(new Date(t).toISOString().slice(0, 10));
  if (Number.isNaN(end) || out.length === 0) throw new Error(`no days between ${from} and ${to}`);
  return out;
}
