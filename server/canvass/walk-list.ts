import {
  addressMatches, distanceMetres, inCityExtent, layerDay, normalizeAddress, OPPORTUNITY_CAUTION, type OpportunityRadarGrid, type OpportunityReport, OPPORTUNITY_RULE,
  stormOpportunities,
} from "@rooftec/domain";
import {
  compareStormLeads, scoreStormLead, type StormHailInput, type StormRoofInput, type StormScore,
} from "@rooftec/domain/server";
import type express from "express";
import type pg from "pg";

import { regionFor } from "../area-region";
import { type Action, can, HttpError } from "../authorize";
import { CITY_REGION } from "../city-data";
import { addressKey, type PermitDb, PERMIT_COLS, provenance, rowFacts, tagsFor } from "../city-routes";
import { type Handler } from "../http";
import { layerZoneOf } from "../public-sources";
import { sampleVisible } from "../sample-scope";
import { SELECTION_LIMIT } from "./routes";

/**
 * The storm walk list (A42a-2; docs/briefs/a42-canvass.md): the residential buildings that met the opportunity rule on one storm day,
 * scored and ordered for a door-knocking walk. Owner/Admin only (canvass.manage).
 *
 * skip rule's idea from storm-atlas e969d5e data/storm-leads.js:191 (a building already added for a storm day is left out; shape, not code).
 * The score and its order are packages/domain/src/storm-lead-score.ts (ported from storm_leads.py).
 *
 * What it holds: the building id and point, the score's parts, the total, the tier and the hail inches, and the City's site address of the
 * parcel under the building (a parcel's address is not an owner). It holds no owner, mailing address, contractor, phone or email, and it
 * makes no contact: a score is a reason to knock, never proof of damage. Unknown is not zero: a building with any unknown part has an
 * unknown score and no tier, and sorts after every scored building.
 * The roof part reads the City permits store only when this company has a completed permits refresh run (the source was searched); without one it is
 * unknown ("City permits not loaded"). The answer carries "City data as of" (that run's day) and the City credit line, as every City read does.
 * Left out and counted: Do-not-knock buildings, buildings with an open job, buildings inside a territory made for that storm day.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/** A storm day runs 12:00 UTC to 12:00 UTC and is named by the day it starts (as server/storm/routes.ts and server/map/drawer.ts). */
const REPORT_DAY = "((occurred_at at time zone 'UTC') - interval '12 hours')::date";
const NOT_SUPERSEDED = `(source <> 'spc_daily' or occurred_at >= coalesce(
  (select (holds_to + 1)::timestamp at time zone region_time_zone($2::text) from storm_source_check where region_key = $2::text and source = 'spc_database' and holds_to is not null),
  '-infinity'))`;
const GRID_DAY = "((valid_at at time zone 'UTC') - interval '24 hours')::date";

/** The margin round the hot reports and radar cells when finding candidate buildings, in degrees (more than 1 km each way at this latitude). */
const MARGIN_DEG = 0.02;

/** A real calendar day written YYYY-MM-DD. */
export function isCalendarDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

function limitParam(q: Record<string, unknown>): number {
  if (q.limit === undefined || q.limit === "") return SELECTION_LIMIT;
  const n = Number(q.limit);
  if (!Number.isInteger(n) || n < 1) throw new HttpError(400, "invalid", `limit is a whole number from 1 to ${SELECTION_LIMIT}.`);
  return Math.min(n, SELECTION_LIMIT);
}

interface ReportRow {
  id: string;
  kind: "hail" | "wind";
  magnitude: number | null;
  lat: number;
  lon: number;
}

interface GridRow {
  north: number;
  west: number;
  rows: number;
  cols: number;
  di: number;
  dj: number;
  values_mm: number[];
}

type Box = [number, number, number, number];

/** The boxes (west, south, east, north) that hold every building that can meet the rule: round each qualifying report, and the radar's hot cells. */
function candidateBoxes(reports: ReportRow[], grid: GridRow | null): Box[] {
  const rule = OPPORTUNITY_RULE;
  const boxes: Box[] = [];
  const hot = reports.filter((r) => r.magnitude !== null && (r.kind === "hail" ? r.magnitude >= rule.hailMinIn - 1e-9 : r.magnitude >= rule.windMinMph - 1e-9));
  if (hot.length) {
    boxes.push([
      Math.min(...hot.map((r) => r.lon)) - MARGIN_DEG, Math.min(...hot.map((r) => r.lat)) - MARGIN_DEG,
      Math.max(...hot.map((r) => r.lon)) + MARGIN_DEG, Math.max(...hot.map((r) => r.lat)) + MARGIN_DEG,
    ]);
  }
  if (grid) {
    const minMm = rule.radarMinIn * 25.4 - 1e-6;
    let r0 = Infinity, r1 = -Infinity, c0 = Infinity, c1 = -Infinity;
    grid.values_mm.forEach((v, i) => {
      if (!(typeof v === "number" && v >= minMm)) return;
      const r = Math.floor(i / grid.cols);
      const c = i % grid.cols;
      r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c);
    });
    if (r1 >= r0) boxes.push([grid.west + (c0 - 0.5) * grid.di - MARGIN_DEG, grid.north - (r1 + 0.5) * grid.dj - MARGIN_DEG, grid.west + (c1 + 0.5) * grid.di + MARGIN_DEG, grid.north - (r0 - 0.5) * grid.dj + MARGIN_DEG]);
  }
  return boxes;
}

interface Candidate {
  id: string;
  lng: number;
  lat: number;
}

/**
 * Every row of one storm day's walk list before the limit, with the counts. Exported for the tests of the order.
 * Sample storms pair with sample buildings only and real storms with real buildings only (migration 311): the two are walked apart and merged.
 */
export async function stormWalkList(c: pg.PoolClient, day: string, withSiteAddress: boolean, region: string | null) {
  const real = await stormWalkPass(c, day, withSiteAddress, region, false);
  const hasSample = (await c.query<{ s: boolean }>(
    `select exists (select 1 from storm_report where sample and ${sampleVisible("storm_report")} and region_key = $2::text and kind in ('hail', 'wind') and ${REPORT_DAY} = $1::date and ${NOT_SUPERSEDED}) as s`, [day, region])).rows[0]!.s;
  if (!hasSample) return real;
  const sample = await stormWalkPass(c, day, withSiteAddress, region, true);
  const scored = [...real.scored, ...sample.scored];
  scored.sort((a, b) => compareStormLeads({ building: a.building, total: a.score.total, hailInches: a.hail.inches, addressKey: a.addressKey }, { building: b.building, total: b.score.total, hailInches: b.hail.inches, addressKey: b.addressKey }));
  const tiers = { A: real.counts.tiers.A + sample.counts.tiers.A, B: real.counts.tiers.B + sample.counts.tiers.B, C: real.counts.tiers.C + sample.counts.tiers.C, unknown: real.counts.tiers.unknown + sample.counts.tiers.unknown };
  const leftOut = { doNotKnock: real.counts.leftOut.doNotKnock + sample.counts.leftOut.doNotKnock, openJob: real.counts.leftOut.openJob + sample.counts.leftOut.openJob, inTerritory: real.counts.leftOut.inTerritory + sample.counts.leftOut.inTerritory };
  return {
    ...real,
    scored,
    counts: { opportunities: scored.length, tiers, leftOut },
    reportsUsed: { hail: real.reportsUsed.hail + sample.reportsUsed.hail, wind: real.reportsUsed.wind + sample.reportsUsed.wind, unknownSize: real.reportsUsed.unknownSize + sample.reportsUsed.unknownSize },
  };
}

/** One pass of the walk list: real storms and buildings, or (sample) the sample storms and the sample buildings, which read no storm grid and no City record. */
async function stormWalkPass(c: pg.PoolClient, day: string, withSiteAddress: boolean, region: string | null, sample: boolean) {
  const reports = (await c.query<ReportRow>(
    `select id, kind, magnitude::float8 as magnitude, st_y(location::geometry) as lat, st_x(location::geometry) as lon
       from storm_report where region_key = $2::text and kind in ('hail', 'wind') and sample = $3 and ${sampleVisible("storm_report")} and ${REPORT_DAY} = $1::date and ${NOT_SUPERSEDED} order by id`,
    [day, region, sample],
  )).rows;
  const grid = sample ? null : (await c.query<GridRow>(
    `select north, west, rows, cols, di, dj, values_mm from storm_grid where region_key = $2::text and source = 'mrms_mesh_max_1440' and ${GRID_DAY} = $1::date order by valid_at desc limit 1`,
    [day, region],
  )).rows[0] ?? null;

  const boxes = candidateBoxes(reports, grid);
  const candidates: Candidate[] = boxes.length
    ? (await c.query<Candidate>(
        `select b.id, st_x(b.location) as lng, st_y(b.location) as lat from building_index b
          where b.region_key = $5::text and b.sample = $6 and ${sampleVisible("b")} and b.gone_at is null and b.residential
            and exists (select 1 from unnest($1::float8[], $2::float8[], $3::float8[], $4::float8[]) bx(w, s, e, n) where b.location && st_makeenvelope(bx.w, bx.s, bx.e, bx.n, 4326))
          order by b.id`,
        [boxes.map((x) => x[0]), boxes.map((x) => x[1]), boxes.map((x) => x[2]), boxes.map((x) => x[3]), region, sample],
      )).rows
    : [];
  const ids = candidates.map((b) => b.id);

  // The buildings left out: Do not knock (the latest status), an open job at the building (linked property or footprint), and a territory for the day.
  const dnk = new Set((await c.query<{ building_id: string }>(
    `select building_id from (select distinct on (building_id) building_id, status from canvass_event where kind = 'status' and building_id = any($1::uuid[]) order by building_id, seq desc) s
      where status = 'do_not_knock'`, [ids])).rows.map((r) => r.building_id));
  const open = new Set((await c.query<{ id: string }>(
    `select distinct bi.id from building_index bi
       join property p on p.building_id = bi.id or (p.location is not null and bi.footprint is not null and st_intersects(p.location::geometry, bi.footprint))
       join project pj on pj.property_id = p.id and pj.status = 'open' and pj.deleted_at is null
      where bi.id = any($1::uuid[])`, [ids])).rows.map((r) => r.id));
  const inTerritory = new Set((await c.query<{ id: string }>(
    `select b.id from building_index b where b.id = any($1::uuid[])
        and exists (select 1 from territory t where t.storm_day = $2::date and t.retired_at is null and st_intersects(b.location, t.area))`, [ids, day])).rows.map((r) => r.id));

  const positions = new Float64Array(candidates.length * 2);
  candidates.forEach((b, i) => { positions[2 * i] = b.lng; positions[2 * i + 1] = b.lat; });
  const radar: OpportunityRadarGrid | null = grid ? { values: grid.values_mm, west: grid.west, north: grid.north, cols: grid.cols, rows: grid.rows, di: grid.di, dj: grid.dj, units: "mm" } : null;
  const reportPoints: OpportunityReport[] = reports.map((r) => ({ id: r.id, kind: r.kind, magnitude: r.magnitude, lat: r.lat, lon: r.lon }));
  const found = stormOpportunities({
    day,
    index: { count: candidates.length, positions },
    reports: reportPoints,
    radar,
    doNotKnock: (i) => dnk.has(candidates[i]!.id),
    openJobs: (i) => (open.has(candidates[i]!.id) ? ["open job"] : null),
  });
  const territoryLeftOut = found.rows.filter((o) => inTerritory.has(candidates[o.building]!.id)).length;
  const rows = found.rows.filter((o) => !inTerritory.has(candidates[o.building]!.id));

  // The hail at each building: the larger of the largest sized hail report within 1 km and the radar estimate; unknown is never 0.
  const km = OPPORTUNITY_RULE.km * 1000;
  const hails = reportPoints.filter((r) => r.kind === "hail");
  const hailOf = (o: (typeof rows)[number]): StormHailInput => {
    let reported: number | null = null;
    let unknownSize = false;
    for (const r of hails) {
      if (distanceMetres({ lat: o.at[1], lon: o.at[0] }, r) > km) continue;
      if (r.magnitude === null) unknownSize = true;
      else reported = Math.max(reported ?? 0, r.magnitude);
    }
    const radarMm = o.reasons.find((x): x is Extract<(typeof o.reasons)[number], { kind: "radar" }> => x.kind === "radar")?.mm ?? null;
    const radarIn = radarMm === null ? null : Math.round((radarMm / 25.4) * 100) / 100;
    if (reported !== null && (radarIn === null || reported >= radarIn)) return { inches: reported, source: "reported" };
    if (radarIn !== null) return { inches: radarIn, source: "radar" };
    return { inches: null, source: "unknown", why: unknownSize ? "a hail report of unknown size" : "wind report only" };
  };

  // The roof, set-based: the parcels under all the buildings, then the Roof permits at those parcels' addresses. "No City roof record" counts only
  // when the City permits layer has been searched: the company has a completed permits refresh run (Storm Atlas gives +10 only for a searched source,
  // storm_leads.py MIN_LINKED_RECORDS). Without one the roof part is unknown.
  // The run must be of the region of the buildings: every candidate is that region's (building_index.region_key = region), so the region in hand scopes
  // the reads, and one building outside every data_region box cannot unscope them. city_regions_at is the fallback only when no region is in hand.
  const roofBuildings = rows.map((o) => ({ id: candidates[o.building]!.id, lng: o.at[0], lat: o.at[1] }));
  const regionsOf = await regionsAt(c, roofBuildings, region);
  const run = (await c.query<{ d: string | null }>(
    "select to_char(data_as_of, 'YYYY-MM-DD') as d from city_refresh_run where layer = 'permits' and state = 'done' and rows_read > 0 and ($1::text[] is null or region_key = any($1)) order by started_at desc limit 1",
    [regionsOf.all],
  )).rows[0];
  const permitsSearched = run !== undefined;
  // Which regions have a completed permits run: a building counts as searched only when a region that covers it does.
  const searchedRegions = new Set((await c.query<{ region_key: string }>("select distinct region_key from city_refresh_run where layer = 'permits' and state = 'done' and rows_read > 0")).rows.map((r) => r.region_key));
  const roofOf = await roofRecords(c, roofBuildings, day, permitsSearched, regionsOf, searchedRegions, sample);

  const scored = rows.map((o) => {
    const b = candidates[o.building]!;
    const hail = hailOf(o);
    const roof = roofOf.get(b.id)!;
    const score: StormScore = scoreStormLead({ stormDay: day, hail, roof: roof.input });
    return { building: b.id, lat: o.at[1], lng: o.at[0], hail, score, roof, addressKey: roof.address === null ? null : addressKey(roof.address) };
  });
  scored.sort((a, b) => compareStormLeads({ building: a.building, total: a.score.total, hailInches: a.hail.inches, addressKey: a.addressKey }, { building: b.building, total: b.score.total, hailInches: b.hail.inches, addressKey: b.addressKey }));

  const tiers = { A: 0, B: 0, C: 0, unknown: 0 };
  for (const s of scored) tiers[s.score.tier ?? "unknown"]++;
  return {
    scored,
    withSiteAddress,
    counts: { opportunities: scored.length, tiers, leftOut: { doNotKnock: found.leftOut.doNotKnock, openJob: found.leftOut.openJob.length, inTerritory: territoryLeftOut } },
    radarStored: found.radarStored,
    reportsUsed: { hail: found.reports.hail.length, wind: found.reports.wind.length, unknownSize: found.unknown.hail.length + found.unknown.wind.length },
    permitsSearched,
    cityDataAsOf: run?.d ?? null,
  };
}

interface RoofRecord {
  input: StormRoofInput;
  /** The parcel's City site address, when there is exactly one parcel with one. */
  address: string | null;
}

interface BuildingRegions {
  /** Each building's data regions, by id; null when it lies in none. */
  each: Map<string, string[] | null>;
  /** The regions that cover the buildings together; the region in hand when there is one, else null when any building lies in none (the reads then stay unscoped). */
  all: string[] | null;
}

async function regionsAt(c: pg.PoolClient, buildings: Array<{ id: string; lng: number; lat: number }>, region: string | null): Promise<BuildingRegions> {
  if (region !== null) return { each: new Map(buildings.map((b) => [b.id, [region]] as const)), all: [region] };
  if (!buildings.length) return { each: new Map(), all: null };
  const lists = (await c.query<{ r: string[] | null }>(
    "select city_regions_at(b.lng, b.lat) as r from unnest($1::float8[], $2::float8[]) as b(lng, lat)", [buildings.map((b) => b.lng), buildings.map((b) => b.lat)])).rows;
  const each = new Map(buildings.map((b, i) => [b.id, lists[i]?.r ?? null] as const));
  return { each, all: lists.some((x) => x.r === null) ? null : [...new Set(lists.flatMap((x) => x.r!))] };
}

/** The roof record of each building: the latest completed Roof permit at its one parcel's address and on that parcel, none at a known address, or unknown. */
async function roofRecords(c: pg.PoolClient, buildings: Array<{ id: string; lng: number; lat: number }>, stormDay: string, permitsSearched: boolean, regionsOf: BuildingRegions, searchedRegions: Set<string>, sample = false): Promise<Map<string, RoofRecord>> {
  const out = new Map<string, RoofRecord>();
  if (!buildings.length) return out;
  // A sample building (migration 311) joins no parcel and no permit: its roof record is unknown, as when nothing matches.
  if (sample) {
    for (const b of buildings) out.set(b.id, { input: { kind: "unknown", why: "a sample building has no City record" }, address: null });
    return out;
  }
  // The City permits layer has not been refreshed to the end by this company: nothing was searched, so no roof part is known (never "none", never 0).
  if (!permitsSearched) {
    for (const b of buildings) out.set(b.id, { input: { kind: "unknown", why: "City permits not loaded" }, address: null });
    return out;
  }
  // One query: the parcels' (region, object_id) keys under every building (city_parcel_keys_at, migration 220), then the role's own view by key.
  const parcelRows = (await c.query<{ building_id: string; region_key: string; object_id: string; parcel_id: string | null; address: string | null }>(
    `select a.id as building_id, v.region_key, v.object_id, v.parcel_id, v.address
       from unnest($1::uuid[], $2::float8[], $3::float8[]) as a(id, lng, lat)
       cross join lateral city_parcel_keys_at(a.lng, a.lat) as at(region_key, object_id)
       join city_parcel_site v on v.region_key = at.region_key and v.object_id = at.object_id
      order by a.id, v.object_id, v.region_key`,
    [buildings.map((b) => b.id), buildings.map((b) => b.lng), buildings.map((b) => b.lat)],
  )).rows;
  const byBuilding = new Map<string, typeof parcelRows>();
  for (const r of parcelRows) byBuilding.set(r.building_id, [...(byBuilding.get(r.building_id) ?? []), r]);

  // The one parcel of a building: more than one distinct parcel (by parcel_id, else object_id) is unknown, as the drawer reads it.
  const parcelOf = (id: string) => {
    const list = byBuilding.get(id) ?? [];
    const distinct = new Set(list.map((p) => p.parcel_id ?? `object:${p.object_id}`));
    return { count: distinct.size, one: distinct.size === 1 ? list[0]! : null };
  };
  const addresses = new Set<string>();
  for (const b of buildings) {
    const { one } = parcelOf(b.id);
    if (one && (one.address ?? "").trim() !== "") addresses.add(one.address!);
  }

  // One query for the permits at those addresses: the house number opens the match, the drawer's addressMatches then decides.
  const regions = regionsOf.all;
  // A permit's key is its region and OBJECTID: two regions' layers can number a permit the same.
  const keyOf = (p: PermitDb) => `${p.region_key ?? CITY_REGION}:${p.object_id}`;
  const patterns = [...new Set([...addresses].map((a) => addressKey(a).split(" ")[0]).filter((h): h is string => !!h && /^[a-z0-9]+$/.test(h)).map((h) => `${h} %`))];
  const permits = patterns.length
    ? (await c.query<PermitDb>(`select ${PERMIT_COLS} from city_permit_facts where address_key like any($1::text[]) and ($2::text[] is null or region_key = any($2)) order by issued_ms desc nulls last, object_id`, [patterns, regions])).rows
    : [];
  const tags = await tagsFor(c, permits);
  const roofPermits = permits.filter((p) => { const f = rowFacts(p); return f.completed && (tags(p)?.tag ?? f.auto.tag) === "Roof"; });
  // Each Roof permit's point against the parcels (city_parcel_keys_at, set-based, as the drawer's city_same_parcel): the region and object_id of the parcels that cover it.
  // A permit whose point lies on none of the building's parcels, or outside the City's extent, is flagged and never dates the roof; a permit with no point
  // is "parcel not checked" and still counts, as in the drawer (server/map/drawer.ts).
  const pointed = roofPermits.filter((p) => p.lat !== null && p.lon !== null);
  const permitParcels = new Map<string, Set<string>>();
  if (pointed.length) {
    const rows = (await c.query<{ permit_id: string; object_id: string }>(
      `select a.id as permit_id, at.region_key || ':' || at.object_id::text as object_id
         from unnest($1::text[], $2::float8[], $3::float8[]) as a(id, lon, lat) cross join lateral city_parcel_keys_at(a.lon, a.lat) as at(region_key, object_id)`,
      [pointed.map(keyOf), pointed.map((p) => p.lon), pointed.map((p) => p.lat)],
    )).rows;
    for (const r of rows) permitParcels.set(r.permit_id, (permitParcels.get(r.permit_id) ?? new Set()).add(r.object_id));
  }
  const dated = roofPermits.flatMap((p) => {
    const zone = layerZoneOf(p.region_key);
    const d = layerDay(rowFacts(p).finalizedMs, zone) ?? layerDay(p.issued_ms === null ? null : Number(p.issued_ms), zone);
    const point = p.lat !== null && p.lon !== null ? { lat: p.lat, lon: p.lon } : null;
    // A42a-2 review: a Roof permit with no date is still a record. It makes the roof part unknown, never "no City roof record".
    return [{ address: p.address, day: d ? d.day : null, point, parcels: permitParcels.get(keyOf(p)) ?? new Set<string>() }];
  });

  // A permit can match an address only with the same first word of the normalized form (the house number), so the permits are grouped by it:
  // each building tests its own few permits, not every permit (3,000 buildings by 1,000 permits took 5 s).
  const firstWord = (a: string | null) => normalizeAddress(a)?.split(" ")[0] ?? null;
  const byHouse = new Map<string, typeof dated>();
  for (const p of dated) {
    const k = firstWord(p.address);
    if (k !== null) byHouse.set(k, [...(byHouse.get(k) ?? []), p]);
  }

  for (const b of buildings) {
    const { count, one } = parcelOf(b.id);
    const own = regionsOf.each.get(b.id) ?? null;
    // A building in a known region other than Sioux Falls: that region's permit rules are not set, so its roof record is unknown, never "none".
    if (own !== null && !own.includes(CITY_REGION)) out.set(b.id, { input: { kind: "unknown", why: "no permit rules are set for this building's data region" }, address: null });
    else if (own !== null && !own.some((r) => searchedRegions.has(r))) out.set(b.id, { input: { kind: "unknown", why: "City permits not loaded" }, address: null });
    else if (count > 1) out.set(b.id, { input: { kind: "unknown", why: "more than one parcel under the building" }, address: null });
    else if (!one) out.set(b.id, { input: { kind: "unknown", why: "no City parcel at the building" }, address: null });
    else if ((one.address ?? "").trim() === "") out.set(b.id, { input: { kind: "unknown", why: "the parcel has no site address" }, address: null });
    else {
      const mine = new Set((byBuilding.get(b.id) ?? []).map((r) => `${r.region_key}:${r.object_id}`));
      const onParcel = (p: (typeof dated)[number]) => p.point === null || (inCityExtent(p.point) !== false && [...p.parcels].some((o) => mine.has(o)));
      const here = (byHouse.get(firstWord(one.address) ?? "") ?? []).filter((p) => addressMatches(one.address, p.address) && onParcel(p));
      const latest = here.map((p) => p.day).filter((d): d is string => d !== null).sort().pop();
      const undated = here.some((p) => p.day === null);
      // An undated on-parcel Roof permit may be newer than any dated one, so it makes the roof unknown, unless a dated one is already after the storm day (-40 stands whatever the undated one is).
      const input: StormRoofInput = undated && !(latest && latest > stormDay) ? { kind: "unknown", why: "a City Roof permit with no date" } : latest ? { kind: "permit", date: latest } : { kind: "none" };
      out.set(b.id, {
        input,
        address: one.address,
      });
    }
  }
  return out;
}

export function registerWalkListRoutes(api: express.Router, route: Route): void {
  api.get("/canvass/storm-walk-list", route("canvass.manage", async (req, a, c) => {
    const day = req.query.day;
    if (!isCalendarDay(day)) throw new HttpError(400, "invalid", "day is a calendar day, YYYY-MM-DD.");
    const limit = limitParam(req.query);
    // The region is the request's area, else the default area; an area with no data region has no storms or buildings (A60b).
    const region = await regionFor(c, req.query.area);
    const list = await stormWalkList(c, day, can(a, "city.private"), region);
    const shown = list.scored.slice(0, limit);
    return {
      body: {
        day,
        limit,
        total: list.counts.opportunities,
        shown: shown.length,
        counts: list.counts,
        radarStored: list.radarStored,
        reportsUsed: list.reportsUsed,
        permitsSearched: list.permitsSearched,
        rows: shown.map((s, i) => ({
          rank: i + 1,
          buildingId: s.building,
          lat: s.lat,
          lng: s.lng,
          score: s.score.total,
          tier: s.score.tier,
          hailInches: s.hail.inches,
          parts: s.score.parts.map((p) => ({ id: p.id, label: p.label, points: p.points })),
          // The parcel's City site address, for Owner/Admin only (city.private). Never an owner, mailing address, contractor, phone or email.
          ...(list.withSiteAddress && s.roof.address !== null ? { siteAddress: s.roof.address } : {}),
        })),
        words: { caution: OPPORTUNITY_CAUTION, unknown: "A building with any unknown part has an unknown score and no tier; unknown is never 0." },
        // The City data the roof part read, as every City read gives it (server/city-routes.ts provenance): its day and the City's credit line.
        ...provenance(list.cityDataAsOf),
      },
    };
  }));
}
