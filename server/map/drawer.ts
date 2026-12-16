import {
  addressMatches, ADDRESS_NO_MATCH, BUILDING_INDEX_WORDS, classCheckWords, distinctParcels, type DrawerRoofAge, type DrawerStormDay, type DrawerWatched, formatJobNumber,
  hasPermitSource, HISTORY_UNVERIFIED, historyMessage, historyState, inCityExtent, isOwnJob, judgeCandidate, layerDay, mayReadJobAmounts, matchWords, occupiedWords,
  OUTSIDE_EXTENT, ownerSection, type OwnerSection, PARCEL_MISMATCH, type ParcelOwnerFacts, type ParcelTier, pinDistanceWords, type PropertyMatch, roofAgeLine, ROOF_AGE_WORDS,
  sizeWords, STORM_EMPTY, STORM_CREDIT, stormCoverageLine, drawerStormDayWords, stormDaysInRange, streetNameWord, useWords, isStormDay,
} from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type Action, type Actor, can, HttpError } from "../authorize";
import { USA_STRUCTURES_CREDIT } from "../buildings/import";
import { contractFigure } from "../dashboard-cards";
import { isUuid } from "../db";
import type { Handler } from "../http";
import { stripAmounts } from "../job-scope";
import { creditOf, day, type PermitDb, PERMIT_COLS, permitView, provenance, regionExtent, roofAgeOf, tagsFor } from "../city-routes";
import { permitsSourceOf } from "../public-sources";
import { sampleVisible } from "../sample-scope";
import { watchOf } from "./watched";

/**
 * A41 Maps, T3: the building drawer (docs/briefs/a41-maps.md; plan 1.4i, A41, W15, W17).
 * Shape from storm-atlas e969d5e / Storm Atlas 6a338b0 property_history.py, property-map.js; wording from permit_history.py:67-127.
 * (The storm-day shape and its empty text, the coverage line, and the "unverified is not no record" wording. No code and no data is copied.)
 *
 * GET /api/maps/buildings/:id/drawer?from=&to=&km=
 *   - the building (building_index has no address and no owner), the company's properties at it (as GET /buildings/:id), and the pin distance (W17);
 *   - the parcel whose outline covers the building's point, read through the role's own view (city_parcel_site / _owner / _private), so the
 *     database repeats the route's can() check. None, or more than one distinct parcel_id, means owner "unknown" and History "unverified";
 *   - History: the City permits at the parcel's address, each with its tag, quoted description, "City permit record", "City data as of <date>" and
 *     the credit line; a row on another parcel is listed with its flag and never dates the roof; the roof-age line is always "inferred";
 *   - owner line city.owner (Owner/Admin, Project manager, Sales); mailing address and contractor name city.private (Owner/Admin); General
 *     contractor none of the three (no key at all). Crew has no property.read and is refused;
 *   - the jobs at the building: Sales and the Project manager and the General contractor read every open job, amounts only where
 *     mayReadJobAmounts allows (permissions.md "Sales may ... see every open job, without amounts on a job that is not their own");
 *   - W15: the storm days at the building inside [from, to], newest first, with the coverage line.
 * Nothing here calls, texts or mails: the actions are "Change tag" and "Open on the City's site", for the Owner and Admins.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/** The storm search radius, in km: the default of GET /storms/history (no constant is recorded for W15). */
const STORM_KM = 5;
const MAX_PERMITS = 500;
const MAX_DAYS = 2000;

/** The storm reads are the building's own data region (A60b): its building_index.region_key. A storm day runs 12:00 UTC to 12:00 UTC and is named by the day it starts (copied from server/storm/routes.ts REPORT_DAY and NOT_SUPERSEDED). */
const REPORT_DAY = "((occurred_at at time zone 'UTC') - interval '12 hours')::date";
const NOT_SUPERSEDED = `(source <> 'spc_daily' or occurred_at >= coalesce(
  (select (holds_to + 1)::timestamp at time zone region_time_zone((select region_key from building_index where id = $1)) from storm_source_check where region_key = (select region_key from building_index where id = $1) and source = 'spc_database' and holds_to is not null),
  '-infinity'))`;

const PARCEL_VIEW = { site: "city_parcel_site", owner: "city_parcel_owner", private: "city_parcel_private" } as const;
const SITE_COLS = "region_key, object_id, parcel_id, address, read_at, data_as_of, source_line";
const TIER_COLS: Record<ParcelTier, string> = {
  site: SITE_COLS,
  owner: `${SITE_COLS}, owner_name1, owner_name2, owner_occ_status`,
  private: `${SITE_COLS}, owner_name1, owner_name2, owner_occ_status, own_address, own_city, own_state, own_zip, own_zip2`,
};
/** The tier of the role's own view: the database's second layer behind can(). */
const tierOf = (a: Actor): ParcelTier => (can(a, "city.private") ? "private" : can(a, "city.owner") ? "owner" : "site");

interface ParcelRow {
  region_key: string;
  object_id: string;
  parcel_id: string | null;
  address: string | null;
  read_at: Date;
  data_as_of: Date | string;
  source_line: string;
  owner_name1?: string | null;
  owner_name2?: string | null;
  owner_occ_status?: string | null;
  own_address?: string | null;
  own_city?: string | null;
  own_state?: string | null;
  own_zip?: string | null;
  own_zip2?: string | null;
}

const ownerFacts = (r: ParcelRow, tier: ParcelTier): ParcelOwnerFacts => ({
  names: [r.owner_name1, r.owner_name2].filter((x): x is string => !!x),
  occupied: occupiedWords(r.owner_occ_status),
  ...(tier === "private" ? { mailing: { line: r.own_address ?? null, city: r.own_city ?? null, state: r.own_state ?? null, zip: [r.own_zip, r.own_zip2].filter((x): x is string => !!x).join("-") || null } } : {}),
});

const houseNumber = (line: string | null): string | null => /^\s*(\d[\dA-Za-z-]*)\s/.exec(line ?? "")?.[1]?.toUpperCase() ?? null;

const dayParam = (q: express.Request["query"], key: string): string | null => {
  const v = q[key];
  if (v === undefined || v === "") return null;
  if (!isStormDay(v)) throw new HttpError(400, "invalid", `${key} is a date written YYYY-MM-DD.`);
  return v;
};

interface BuildingRow {
  id: string;
  sample: boolean;
  source: string;
  sourceId: string;
  buildId: string | null;
  occupancy: string | null;
  primaryUse: string | null;
  secondaryUse: string | null;
  residential: boolean;
  sqFeet: number | null;
  validation: string | null;
  imageDate: string | null;
  productionDate: string | null;
  release: string | null;
  goneAt: Date | null;
  lat: number;
  lng: number;
}

interface PropertyRow {
  id: string;
  address_line: string | null;
  city: string | null;
  state: string | null;
  match: PropertyMatch;
  open_projects: number;
  sample: boolean;
  pin_distance_m: number | null;
}

export function registerDrawerRoutes(api: express.Router, route: Route): void {
  api.get("/maps/buildings/:id/drawer", route("property.read", async (req, a, c) => {
    const id = req.params.id;
    if (typeof id !== "string" || !isUuid(id)) throw new HttpError(404, "not_found", "Not found.");
    const from = dayParam(req.query, "from");
    const to = dayParam(req.query, "to");
    if (from !== null && to !== null && from > to) throw new HttpError(400, "invalid", "from must not be after to.");
    const km = req.query.km === undefined ? STORM_KM : Number(req.query.km);
    if (!(km > 0 && km <= 50)) throw new HttpError(400, "invalid", "km is a distance from 0 to 50.");

    const b = (await c.query<BuildingRow>(
      `select id, source, source_id as "sourceId", build_id as "buildId", occupancy, primary_use as "primaryUse", secondary_use as "secondaryUse", residential,
              sq_feet as "sqFeet", validation, to_char(image_date, 'YYYY-MM-DD') as "imageDate", to_char(production_date, 'YYYY-MM-DD') as "productionDate",
              release, gone_at as "goneAt", st_y(location) as lat, st_x(location) as lng, sample
         from building_index b where id = $1 and ${sampleVisible("b")}`, [id])).rows[0];
    if (!b) throw new HttpError(404, "not_found", "Not found.");

    // The company's properties at the building (row-level security leaves only this company's): linked, inside the footprint, or within 15 m.
    // W17: each pin's distance to the nearest building outline; the nearest few by index, then the least true distance. No location is "unknown".
    const props = (await c.query<PropertyRow>(
      `select p.id, p.address_line, p.city, p.state, p.sample,
              case when p.building_id = bi.id then 'linked' when st_intersects(p.location::geometry, bi.footprint) then 'inside_footprint' else 'within_15_m' end as match,
              (select count(*)::int from project pj where pj.property_id = p.id and pj.status = 'open' and pj.deleted_at is null) as open_projects,
              (select min(st_distance(p.location, f.footprint::geography))::float8
                 from (select footprint from building_index x where x.gone_at is null and ${sampleVisible("x")} and x.footprint is not null order by x.footprint <-> p.location::geometry limit 5) f
                where p.location is not null) as pin_distance_m
         from property p, building_index bi
        where bi.id = $1
          and (p.building_id = bi.id or (p.location is not null and (st_intersects(p.location::geometry, bi.footprint) or st_dwithin(p.location, bi.location::geography, 15))))
        order by case when p.building_id = bi.id then 0 when st_intersects(p.location::geometry, bi.footprint) then 1 else 2 end, p.created_at limit 10`, [id])).rows;

    const city = can(a, "city.read") ? await cityPart(c, a, id, b, props) : null;
    const jobs = can(a, "project.read") ? await jobsAt(c, a, props.map((p) => p.id)) : [];
    const storm = can(a, "storm.read") ? await stormPart(c, id, km, from, to) : null;

    return {
      body: {
        building: {
          id: b.id, source: b.source, sourceId: b.sourceId, buildId: b.buildId, occupancy: b.occupancy, primaryUse: b.primaryUse, secondaryUse: b.secondaryUse,
          residential: b.residential, sqFeet: b.sqFeet, validation: b.validation, imageDate: b.imageDate, productionDate: b.productionDate, release: b.release,
          goneAt: b.goneAt, lat: b.lat, lng: b.lng,
          words: { use: useWords(b.occupancy, b.primaryUse), classCheck: classCheckWords(b.validation), size: sizeWords(b.sqFeet), ...BUILDING_INDEX_WORDS },
          credit: USA_STRUCTURES_CREDIT,
        },
        properties: props.map((p) => ({
          id: p.id, addressLine: p.address_line, match: p.match, matchWords: matchWords(p.match), openProjects: p.open_projects,
          pinDistanceM: p.pin_distance_m, pinDistanceWords: pinDistanceWords(p.pin_distance_m), sample: p.sample,
        })),
        // W17, for the first (best-matched) property pin: "unknown" with no pin or no outline. No warning here beyond STM-4.
        pinDistance: pinDistanceWords(props[0]?.pin_distance_m ?? null),
        // The "Watched since..." spot: T2's watchOf() for the best-matched property. Null with no property, not watched, or no lead.create (the General contractor).
        watched: await watchedOf(c, a, props[0]?.id ?? null),
        jobs,
        ...(city ? { parcel: city.parcel, ...(city.owner ? { owner: city.owner } : {}), history: city.history } : {}),
        storm,
        // Owner/Admin only. No action here calls, texts or mails anyone.
        actions: can(a, "city.refresh") ? [{ id: "change_tag", label: "Change tag" }, { id: "open_city_site", label: "Open on the City’s site" }] : [],
      },
    };
  }));
}

/** "Watched since..." for one property. The watched list is Maps' own (lead.create): the General contractor, who reads the drawer, is not told. */
async function watchedOf(c: pg.PoolClient, a: Actor, propertyId: string | null): Promise<(DrawerWatched & { id: string }) | null> {
  if (propertyId === null || !can(a, "lead.create")) return null;
  const w = await watchOf(c, propertyId);
  return w.watching && w.since !== null && w.id !== null ? { id: w.id, since: w.since, by: w.by } : null;
}

// ---------- the City's records at the building ----------

async function cityPart(c: pg.PoolClient, a: Actor, buildingId: string, b: BuildingRow, props: PropertyRow[]) {
  const tier = tierOf(a);
  // The parcels at the building's point: city_parcel_keys_at (migration 220) finds their (region, object_id) keys on the base table's spatial index and
  // returns nothing else (two regions may use the same OBJECTID). The owner fields are then read only through the view this role has, by key, so the database repeats can().
  // A sample building (migration 311) sits on no parcel of the City's: it reads as nothing matched (no parcel, owner or permit).
  const parcels = b.sample ? [] : (await c.query<ParcelRow>(
    `select ${TIER_COLS[tier]} from ${PARCEL_VIEW[tier]} v
      where (v.region_key, v.object_id) in (select k.region_key, k.object_id from city_parcel_keys_at($1::float8, $2::float8) k)
      order by v.object_id, v.region_key`, [b.lng, b.lat])).rows;
  // The building's own data region (building_index.region_key) scopes the permit reads; only without one, the regions whose box covers the point
  // (city_regions_at), and null when none (the reads then stay unscoped, as before).
  const own = (await c.query<{ r: string | null }>("select region_key as r from building_index where id = $1", [buildingId])).rows[0]?.r ?? null;
  const regions = own !== null
    ? [own]
    : ((await c.query<{ r: string[] | null }>("select city_regions_at($1::float8, $2::float8) as r", [b.lng, b.lat])).rows[0]?.r ?? null);
  const count = distinctParcels(parcels.map((r) => ({ parcelId: r.parcel_id, objectId: Number(r.object_id) })));
  const one = count === 1 ? parcels[0]! : null;

  const owner: OwnerSection | null = tier === "site" ? null : ownerSection(tier, count, one ? ownerFacts(one, tier) : null);

  // The address: the parcel's site address, else the company's own property at the building (a Sioux Falls one, the only City permits there are).
  // The credit and the "as of" words are the one region's when the building has exactly one; else the City's, as before.
  const creditRegion = own ?? (regions?.length === 1 ? regions[0]! : null);
  const regionHasPermits = (regions ?? []).some((r) => permitsSourceOf(r) !== null);
  // A sample property (migration 310) never lends its address to a real parcel's permits.
  const fallback = props.find((p) => !p.sample && (p.address_line ?? "").trim() !== "" && hasPermitSource({ city: p.city, state: p.state }, regionHasPermits));
  const address = one ? ((one.address ?? "").trim() !== "" ? one.address : (fallback?.address_line ?? null)) : null;

  let rows: PermitDb[] = [];
  if (one && address) {
    const house = houseNumber(address);
    const word = streetNameWord(address);
    if (house) {
      const w = word !== null && /^[A-Za-z0-9]+$/.test(word) ? word.toLowerCase() : null;
      const contractor = can(a, "city.private");
      rows = (await c.query<PermitDb>(
        `select ${PERMIT_COLS}${contractor ? ", contractor_name" : ""} from ${contractor ? "city_permit_private" : "city_permit_facts"}
          where address_key like $1 || ' %' and ($2::text is null or strpos(address_key, $2) > 0) and ($3::text[] is null or region_key = any($3))
          order by issued_ms desc nulls last, object_id limit ${MAX_PERMITS}`, [house.toLowerCase(), w, regions])).rows.filter((r) => addressMatches(address, r.address));
    }
  }

  // A building of another data region is judged against that region's box, not the Sioux Falls one (A60e).
  const extent = creditRegion !== null ? await regionExtent(c, creditRegion) : undefined;
  // Each row's point against the building's parcel (city_same_parcel, migration 052); a row on another parcel is listed with its flag, never dates the roof.
  const judged = [];
  for (const r of rows) {
    const point = r.lat !== null && r.lon !== null ? { lat: r.lat, lon: r.lon } : null;
    const parcel = point ? ((await c.query<{ p: "same" | "different" | "unknown" }>("select city_same_parcel($1, $2, $3, $4) as p", [b.lng, b.lat, point.lon, point.lat])).rows[0]?.p ?? "unknown") : "unknown";
    const verdict = judgeCandidate({ jobAddress: address, permitAddress: r.address, permitPoint: point, parcel, status: r.status, extent });
    judged.push({ r, verdict, outside: inCityExtent(point, extent) === false });
  }
  // A point outside the City's extent is flagged and counted, never listed (as the permit history does).
  const listed = judged.filter((j) => !j.outside && j.verdict.refusal !== ADDRESS_NO_MATCH && j.verdict.refusal !== OUTSIDE_EXTENT);
  const otherParcel = new Set(listed.filter((j) => j.verdict.refusal === PARCEL_MISMATCH).map((j) => j.r));
  const dbRows = listed.map((j) => j.r);
  const tags = await tagsFor(c, dbRows);

  const state = historyState({ parcels: count, addressKnown: address !== null, permits: dbRows.length });
  const age = state === "unverified" ? null : roofAgeOf(dbRows.filter((r) => !otherParcel.has(r)), tags);
  const roofAge: DrawerRoofAge | null = age && age.known ? { roofYear: age.value.value.roofYear, ageYears: age.value.value.ageYears, basis: age.value.value.basis } : null;
  // "unverified" never claims "no City record": the line says unknown, inferred, and why.
  const reason = state === "unverified" ? HISTORY_UNVERIFIED : age && !age.known ? age.reason : undefined;

  const asOf = dbRows[0] ? day(dbRows[0].data_as_of) : (one ? day(one.data_as_of) : ((await c.query<{ d: string | null }>("select to_char(max(data_as_of), 'YYYY-MM-DD') as d from city_permit_facts where ($1::text[] is null or region_key = any($1))", [regions])).rows[0]?.d ?? null));
  const permits = listed.map((j) => {
    const v = permitView(j.r, tags(j.r), can(a, "city.private"));
    return {
      ...v,
      record: "City permit record",
      descriptionQuoted: v.description ? `“${v.description}”` : null,
      flags: j.verdict.flags,
      datesRoof: !otherParcel.has(j.r),
    };
  });

  return {
    parcel: { count, parcelId: one?.parcel_id ?? null, address: one?.address ?? null, ...provenance(one ? day(one.data_as_of) : asOf, creditOf(creditRegion, "parcels")) },
    owner,
    history: {
      state,
      message: historyMessage(state),
      address,
      permits,
      flaggedOutsideExtent: judged.filter((j) => j.outside).length,
      label: "inferred",
      words: ROOF_AGE_WORDS,
      roofAge: roofAge === null ? null : { ...roofAge, label: "inferred" },
      roofAgeLine: roofAgeLine(roofAge, reason),
      ...provenance(asOf, creditOf(creditRegion, "permits")),
    },
  };
}

// ---------- the jobs at the building (A15's scope) ----------

/**
 * The jobs the viewer's scope reads. Deleted jobs go to the Owner and Admins only (A47); amounts only where mayReadJobAmounts allows (A15).
 * Sales and the General contractor read the open jobs only, as the Pipeline and Dashboard lists do (permissions.md: "see every open job"): a closed
 * or retired job's status, work type and number stay with the Owner, the Admins and the Project manager, whose reading of the building is unchanged.
 */
async function jobsAt(c: pg.PoolClient, a: Actor, propertyIds: string[]) {
  if (!propertyIds.length) return [];
  const { rows } = await c.query<{ id: string; job_number: number; status: string; work_type: string; address_line: string | null; sold_by: string | null; accountable_user_id: string | null; contract: string | null; sample: boolean }>(
    `select p.id, p.job_number, p.status, p.work_type::text as work_type, pr.address_line, p.sold_by, p.accountable_user_id, p.sample,
            (select contract_total_cents(app_company_id(), g.id)::text from agreement g where g.project_id = p.id and g.state = 'executed' order by g.executed_at desc nulls last, g.created_at desc limit 1) as contract
       from project p join property pr on pr.id = p.property_id
      where p.property_id = any($1::uuid[]) and ($2 or p.deleted_at is null) and ($3 or p.status = 'open')
      order by p.job_number desc`, [propertyIds, a.role === "owner_admin", a.role === "owner_admin" || a.role === "project_manager"]);
  const removed = a.stored?.roleChanges?.amounts === "none";
  return rows.map((r) => {
    const own = isOwnJob(a.role, a.userId, { soldBy: r.sold_by, accountableUserId: r.accountable_user_id });
    const job = { id: r.id, jobNumber: formatJobNumber(r.job_number), status: r.status, workType: r.work_type, address: r.address_line, ...contractFigure(r.contract === null ? null : BigInt(r.contract)), sample: r.sample };
    // stripAmounts is applied to the job item only: on the whole body it would take the City credit line out.
    return mayReadJobAmounts(a.role, own, can(a, "amounts.read"), removed) ? job : { ...(stripAmounts(job) as object), amountsWithheld: true };
  });
}

// ---------- W15: the storm days at the building ----------

async function stormPart(c: pg.PoolClient, buildingId: string, km: number, from: string | null, to: string | null) {
  const { rows } = await c.query<{ day: string; hail: number; wind: number; tornado: number; largest: number | null; unknown_size: number; preliminary: boolean }>(
    `select to_char(d, 'YYYY-MM-DD') as day, count(*) filter (where kind = 'hail')::int as hail, count(*) filter (where kind = 'wind')::int as wind,
            count(*) filter (where kind = 'tornado')::int as tornado, max(magnitude) filter (where kind = 'hail')::float8 as largest,
            count(*) filter (where kind = 'hail' and magnitude is null)::int as unknown_size, bool_or(preliminary) as preliminary
       from (select ${REPORT_DAY} as d, kind, magnitude, preliminary from storm_report
              where sample = (select sample from building_index where id = $1) and sample_company_id is not distinct from (select sample_company_id from building_index where id = $1) and region_key = (select region_key from building_index where id = $1) and st_dwithin(location, (select location::geography from building_index where id = $1), $2) and ${NOT_SUPERSEDED}) r
      where ($3::date is null or d >= $3::date) and ($4::date is null or d <= $4::date)
      group by d order by d desc limit ${MAX_DAYS}`, [buildingId, km * 1000, from, to]);
  const days: DrawerStormDay[] = rows.map((r) => ({ day: r.day, hail: r.hail, wind: r.wind, tornado: r.tornado, largestHailIn: r.largest, hailSizeUnknown: r.unknown_size, preliminary: r.preliminary }));
  const inRange = stormDaysInRange(days, from, to);
  // The coverage is the storm tables' own: what the sources last said they hold (storm_source_check). Nothing recorded reads "unknown".
  const cov = (await c.query<{ start: string | null; end: string | null }>(
    "select to_char(min(holds_from), 'YYYY-MM-DD') as start, to_char(max(holds_to), 'YYYY-MM-DD') as end from storm_source_check where ok and region_key = (select region_key from building_index where id = $1)", [buildingId])).rows[0];
  const start = cov?.start ?? null;
  const end = cov?.end ?? null;
  return {
    evidence: "reported",
    withinKm: km,
    from: from ?? start,
    to: to ?? end,
    coverage: { start, end },
    coverageLine: stormCoverageLine(start, end),
    count: inRange.length,
    days: inRange.map((d) => ({ ...d, largestHailIn: d.largestHailIn, words: drawerStormDayWords(d) })),
    emptyText: inRange.length ? null : STORM_EMPTY,
    credit: STORM_CREDIT,
  };
}
