import type express from "express";

import { MESH_ARCHIVE_START, MESH_GAP_WORDS, meshWindow, outageFor, radarWords, STORM_CREDIT } from "@rooftec/domain";

/** The hail-size bins (WX-1) are unset in docs/spec/constants.md, so a radar value is only "above zero". */
const RADAR = radarWords(null);

import { regionFor } from "../area-region";
import { type Action, HttpError } from "../authorize";
import type { Handler } from "../http";
import { sampleVisible } from "../sample-scope";
import { SERVICE_AREA } from "./import";

/**
 * The storm API (MX3): reads only, from the shared storm tables, for Owner/Admin and Estimators (storm.read).
 * Reports, radar estimates and source checks come back apart, each with its source, time and freshness; nothing
 * here says a roof was damaged (W11), and a day with no stored grid reads "no radar estimate stored", never "no hail".
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const KINDS = new Set(["hail", "wind", "tornado"]);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function bbox(q: express.Request["query"]) {
  const v = ["west", "south", "east", "north"].map((k) => Number(q[k]));
  if (v.some((n) => !Number.isFinite(n))) return { ...SERVICE_AREA };
  const [west, south, east, north] = v as [number, number, number, number];
  if (west >= east || south >= north || east - west > 5 || north - south > 5) {
    throw new HttpError(400, "invalid", "The map box must be west < east and south < north, at most 5 degrees each way.");
  }
  return { west, south, east, north };
}

function dayParam(q: express.Request["query"], key: string, fallback: string): string {
  const v = q[key];
  if (v === undefined) return fallback;
  if (typeof v !== "string" || !DAY.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`))) {
    throw new HttpError(400, "invalid", `${key} is a date written YYYY-MM-DD.`);
  }
  return v;
}

/**
 * SPC's daily files and its database carry the same reports; the database is final. For every year the database
 * holds (storm_source_check.holds_to), its rows are used and the daily rows are left out; the daily files fill in
 * only after its last year. Without a database import, the daily rows stand. The check is the region's own (A60b): `region` is the
 * placeholder of the request's region, so two regions' checks never return two rows.
 */
const notSuperseded = (region: string) => `(source <> 'spc_daily' or occurred_at >= coalesce(
  (select (holds_to + 1)::timestamp at time zone region_time_zone(${region}::text) from storm_source_check where region_key = ${region}::text and source = 'spc_database' and holds_to is not null),
  '-infinity'))`;

/**
 * A storm day runs 12:00 UTC to 12:00 UTC (6 or 7 a.m. in Sioux Falls), as SPC's report files and MRMS's daily grids
 * do, and is named by the day it starts: an evening storm, its overnight reports and the grid ending the next morning
 * all fall on one storm day.
 */
const REPORT_DAY = "((occurred_at at time zone 'UTC') - interval '12 hours')::date";
const GRID_DAY = "((valid_at at time zone 'UTC') - interval '24 hours')::date";

const today = () => new Date().toISOString().slice(0, 10);
const yearsAgo = (n: number) => `${new Date().getUTCFullYear() - n}-01-01`;

export function registerStormRoutes(api: express.Router, route: Route): void {
  // Reports inside a map box and a range of storm days, optionally by kind and least hail size.
  api.get("/storms/reports", route("storm.read", async (req, _a, c) => {
    const region = await regionFor(c, req.query.area);
    const box = bbox(req.query);
    const from = dayParam(req.query, "from", yearsAgo(5));
    const to = dayParam(req.query, "to", today());
    if (from > to) throw new HttpError(400, "invalid", "from must not be after to.");
    const kinds = typeof req.query.kinds === "string" ? req.query.kinds.split(",").filter((k) => KINDS.has(k)) : [...KINDS];
    const minHail = req.query.minHail === undefined ? null : Number(req.query.minHail);
    if (minHail !== null && !(minHail >= 0 && minHail <= 10)) throw new HttpError(400, "invalid", "minHail is inches from 0 to 10.");
    const { rows } = await c.query(
      `select id, source, kind, occurred_at as "occurredAt", magnitude::float8 as magnitude, unit, f_scale as "fScale",
              st_y(location::geometry) as lat, st_x(location::geometry) as lon,
              st_y(end_location::geometry) as "endLat", st_x(end_location::geometry) as "endLon",
              place, county, state, office, preliminary, sample,
              to_char(${REPORT_DAY}, 'YYYY-MM-DD') as "stormDay"
       from storm_report
       where location && st_makeenvelope($1, $2, $3, $4, 4326)::geography
         and ${REPORT_DAY} between $5::date and $6::date
         and kind = any($7)
         and ($8::numeric is null or kind <> 'hail' or magnitude >= $8)
         and region_key = $9::text and ${sampleVisible("storm_report")}
         and ${notSuperseded("$9")}
       order by occurred_at desc limit 5000`,
      [box.west, box.south, box.east, box.north, from, to, kinds, minHail, region],
    );
    return { body: { evidence: "reported", from, to, reports: rows, truncated: rows.length === 5000, credit: STORM_CREDIT } };
  }));

  // Storm days for the date tiles: each local day with reports inside the map box (the service area unless given),
  // or a stored radar estimate above zero.
  api.get("/storms/days", route("storm.read", async (req, _a, c) => {
    const region = await regionFor(c, req.query.area);
    const box = bbox(req.query);
    const from = dayParam(req.query, "from", yearsAgo(5));
    const to = dayParam(req.query, "to", today());
    const { rows } = await c.query(
      `with r as (
         select ${REPORT_DAY} as day,
                count(*) filter (where kind = 'hail')::int as hail, count(*) filter (where kind = 'wind')::int as wind,
                count(*) filter (where kind = 'tornado')::int as tornado,
                max(magnitude) filter (where kind = 'hail')::float8 as "largestHail"
         from storm_report where ${REPORT_DAY} between $1::date and $2::date
           and location && st_makeenvelope($3, $4, $5, $6, 4326)::geography and region_key = $7::text and ${sampleVisible("storm_report")} and ${notSuperseded("$7")} group by 1),
       g as (
         select ${GRID_DAY} as day, valid_at, round(max_mm::numeric, 1)::float8 as max_mm
         from storm_grid where region_key = $7::text and ${GRID_DAY} between $1::date and $2::date)
       select to_char(coalesce(r.day, g.day), 'YYYY-MM-DD') as day, coalesce(r.hail, 0) as hail, coalesce(r.wind, 0) as wind,
              coalesce(r.tornado, 0) as tornado, r."largestHail", g.valid_at as "radarValidAt", g.max_mm as "radarMaxMm"
       from r full join g on g.day = r.day
       where coalesce(r.hail, 0) + coalesce(r.wind, 0) + coalesce(r.tornado, 0) > 0 or g.max_mm > 0
       order by 1 desc limit 2000`,
      [from, to, box.west, box.south, box.east, box.north, region],
    );
    return { body: { from, to, days: rows } };
  }));

  // One stored MESH grid. The values are millimetres, row by row from the north-west cell; −1 and −3 as written.
  api.get("/storms/radar", route("storm.read", async (req, _a, c) => {
    const region = await regionFor(c, req.query.area);
    const validAt = typeof req.query.validAt === "string" ? req.query.validAt : "";
    if (Number.isNaN(Date.parse(validAt))) throw new HttpError(400, "invalid", "validAt is a time, such as 2025-07-10T12:00:00Z.");
    const { rows } = await c.query(
      `select valid_at as "validAt", to_char(${GRID_DAY}, 'YYYY-MM-DD') as "stormDay", file_key as "fileKey", north, west, rows, cols, di, dj, values_mm as values,
              round(max_mm::numeric, 1)::float8 as "maxMm", fetched_at as "fetchedAt"
       from storm_grid where region_key = $2::text and source = 'mrms_mesh_max_1440' and valid_at = $1`,
      [validAt, region],
    );
    const grid = rows[0];
    if (!grid) throw new HttpError(404, "not_found", "No radar estimate is stored for that time.");
    const end = new Date(grid.validAt).toISOString();
    return {
      body: {
        evidence: "radar_estimated",
        ...RADAR,
        source: "NOAA MRMS MESH, 24-hour maximum",
        window: meshWindow(end),
        resolution: "about 1 km (0.01°)",
        outage: outageFor(end.slice(0, 10)),
        credit: "Derived from NOAA MRMS. Not endorsed by NOAA.",
        ...grid,
      },
    };
  }));

  // A point's storm history: reports within a distance, and the stored radar estimate at its cell, day by day.
  api.get("/storms/history", route("storm.read", async (req, _a, c) => {
    const region = await regionFor(c, req.query.area);
    const lat = Number(req.query.lat);
    const lng = Number(req.query.lng);
    const km = req.query.km === undefined ? 5 : Number(req.query.km);
    if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) throw new HttpError(400, "invalid", "lat and lng are a point.");
    if (!(km > 0 && km <= 50)) throw new HttpError(400, "invalid", "km is a distance from 0 to 50.");
    const from = dayParam(req.query, "from", yearsAgo(5));
    const point = `SRID=4326;POINT(${lng} ${lat})`;
    const reports = await c.query(
      `select id, source, kind, occurred_at as "occurredAt", magnitude::float8 as magnitude, unit, f_scale as "fScale",
              place, office, preliminary, sample, round(st_distance(location, $1::geography))::int as "metres",
              to_char(${REPORT_DAY}, 'YYYY-MM-DD') as "stormDay"
       from storm_report
       where st_dwithin(location, $1::geography, $2) and ${REPORT_DAY} >= $3::date
         and region_key = $4::text and ${sampleVisible("storm_report")} and ${notSuperseded("$4")}
       order by occurred_at desc limit 500`,
      [point, km * 1000, from, region],
    );
    // The cell holding the point in each stored grid; outside a grid's box the value is null ("not stored").
    const radar = await c.query(
      `select valid_at as "validAt", to_char(${GRID_DAY}, 'YYYY-MM-DD') as "stormDay",
              case when r between 0 and rows - 1 and col between 0 and cols - 1 then round(values_mm[r * cols + col + 1]::numeric, 1)::float8 end as mm
       from (select valid_at, rows, cols, values_mm,
                    floor((north - $1) / dj + 0.5)::int as r, floor(($2 - west) / di + 0.5)::int as col
             from storm_grid where region_key = $4::text and source = 'mrms_mesh_max_1440' and ${GRID_DAY} >= $3::date) g
       order by valid_at desc`,
      [lat, lng, from, region],
    );
    // −1 is "no estimate computed here" (no qualifying radar echo in the window), most days of the year: counted, not
    // listed, and never read as "no hail". −3 is "outside radar coverage": listed, because it is a gap in the record.
    const estimates = radar.rows.filter((d) => d.mm !== null && d.mm > 0);
    const noCoverage = radar.rows.filter((d) => d.mm === -3).map((d) => d.stormDay);
    const count = (test: (mm: number | null) => boolean) => radar.rows.filter((d) => test(d.mm)).length;
    const checks = await c.query(`select source, checked_at as "checkedAt", ok, reason, holds_from as "holdsFrom", holds_to as "holdsTo" from storm_source_check where region_key = $1::text order by source`, [region]);
    return {
      body: {
        point: { lat, lng },
        from,
        reports: { evidence: "reported", withinKm: km, rows: reports.rows },
        radar: {
          evidence: "radar_estimated",
          ...RADAR,
          storedDays: radar.rows.length,
          estimates,
          noCoverage,
          noEstimateDays: count((mm) => mm === -1),
          zeroDays: count((mm) => mm === 0),
          outsideStoredArea: count((mm) => mm === null),
          archiveStart: MESH_ARCHIVE_START,
          gap: MESH_GAP_WORDS,
        },
        sources: checks.rows,
        credit: STORM_CREDIT,
      },
    };
  }));

  api.get("/storms/sources", route("storm.read", async (req, _a, c) => {
    const region = await regionFor(c, req.query.area);
    const { rows } = await c.query(`select source, checked_at as "checkedAt", ok, reason, holds_from as "holdsFrom", holds_to as "holdsTo" from storm_source_check where region_key = $1::text order by source`, [region]);
    return { body: { sources: rows, serviceArea: SERVICE_AREA, credit: STORM_CREDIT } };
  }));
}
