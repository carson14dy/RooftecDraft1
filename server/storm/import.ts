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

const inArea = (r: { lat: number; lon: number }) =>
  r.lat >= SERVICE_AREA.south && r.lat <= SERVICE_AREA.north && r.lon >= SERVICE_AREA.west && r.lon <= SERVICE_AREA.east;

async function get(fetchImpl: Fetch, url: string): Promise<Response> {
  return fetchImpl(url, { headers: { "user-agent": USER_AGENT }, signal: AbortSignal.timeout(60_000) });
}

async function upsertReports(pool: pg.Pool, rows: StormReport[]): Promise<number> {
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
        r.place, r.county, r.state && /^[A-Z]{2}$/.test(r.state) ? r.state : null, r.office, r.preliminary, SERVICE_AREA_REGION],
    );
    n++;
  }
  return n;
}

async function noteCheck(pool: pg.Pool, source: string, ok: boolean, reason: string | null, from?: string, to?: string) {
  await pool.query(
    `insert into storm_source_check (region_key, source, checked_at, ok, reason, holds_from, holds_to) values ($6, $1, now(), $2, $3, $4, $5)
     on conflict (region_key, source) do update set checked_at = now(), ok = excluded.ok, reason = excluded.reason,
       holds_from = least(coalesce(storm_source_check.holds_from, excluded.holds_from), coalesce(excluded.holds_from, storm_source_check.holds_from)),
       holds_to = greatest(coalesce(storm_source_check.holds_to, excluded.holds_to), coalesce(excluded.holds_to, storm_source_check.holds_to))`,
    [source, ok, reason, ok ? (from ?? null) : null, ok ? (to ?? null) : null, SERVICE_AREA_REGION],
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
export async function importSpcDay(pool: pg.Pool, day: string, fetchImpl: Fetch = fetch): Promise<ImportOutcome> {
  const yymmdd = day.slice(2).replaceAll("-", "");
  try {
    const rows: StormReport[] = [];
    for (const kind of KINDS) {
      const res = await get(fetchImpl, SPC_DAILY(yymmdd, kind));
      if (!res.ok) throw new Error(`SPC ${kind} file answered ${res.status}`);
      rows.push(...parseSpcDaily(kind, day, await res.text()).filter(inArea));
    }
    const stored = await upsertReports(pool, rows);
    await noteCheck(pool, "spc_daily", true, null, day, day);
    return { source: "spc_daily", day, ok: true, stored };
  } catch (error) {
    const reason = (error as Error).message.slice(0, 300);
    await noteCheck(pool, "spc_daily", false, reason);
    return { source: "spc_daily", day, ok: false, stored: 0, reason };
  }
}

/** One year of the SPC severe weather database (final reports). */
export async function importSpcYear(pool: pg.Pool, year: number, fetchImpl: Fetch = fetch): Promise<ImportOutcome> {
  try {
    const rows: StormReport[] = [];
    for (const kind of KINDS) {
      const res = await get(fetchImpl, SPC_DATABASE(year, kind));
      if (!res.ok) throw new Error(`SPC database ${year} ${kind} answered ${res.status}`);
      rows.push(...parseSpcDatabase(kind, await res.text()).filter(inArea));
    }
    const stored = await upsertReports(pool, rows);
    await noteCheck(pool, "spc_database", true, null, `${year}-01-01`, `${year}-12-31`);
    return { source: "spc_database", day: String(year), ok: true, stored };
  } catch (error) {
    const reason = (error as Error).message.slice(0, 300);
    await noteCheck(pool, "spc_database", false, reason);
    return { source: "spc_database", day: String(year), ok: false, stored: 0, reason };
  }
}

/** The MRMS MESH 24-hour maximum ending 12:00 UTC on `day`, cropped to the service area. */
export async function importMeshDay(pool: pg.Pool, day: string, fetchImpl: Fetch = fetch): Promise<ImportOutcome> {
  const key = MESH_DAILY_KEY(day);
  try {
    const res = await get(fetchImpl, `${MRMS_BUCKET}/${key}`);
    if (!res.ok) throw new Error(`MRMS ${day} answered ${res.status}`);
    const field = readMrmsGrib2(gunzipSync(Buffer.from(await res.arrayBuffer())), SERVICE_AREA);
    const values = Array.from(field.crop.values, (v) => Math.round(v * 10) / 10);
    const max = values.reduce((m, v) => Math.max(m, v), -3);
    await pool.query(
      `insert into storm_grid (region_key, source, valid_at, file_key, north, west, rows, cols, di, dj, values_mm, max_mm)
       values ($11, 'mrms_mesh_max_1440', $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       on conflict (region_key, source, valid_at) do update set file_key = excluded.file_key, values_mm = excluded.values_mm,
         max_mm = excluded.max_mm, north = excluded.north, west = excluded.west, rows = excluded.rows, cols = excluded.cols,
         di = excluded.di, dj = excluded.dj, fetched_at = now()`,
      [field.validAt, key, field.crop.north, field.crop.west, field.crop.rows, field.crop.cols, field.crop.di, field.crop.dj, values, max, SERVICE_AREA_REGION],
    );
    await noteCheck(pool, "mrms_mesh_max_1440", true, null, day, day);
    return { source: "mrms_mesh_max_1440", day, ok: true, stored: 1 };
  } catch (error) {
    const reason = (error as Error).message.slice(0, 300);
    await noteCheck(pool, "mrms_mesh_max_1440", false, reason);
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
