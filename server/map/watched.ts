import { hailInches, isStormDay } from "@rooftec/domain";
import { SETTINGS_LIST } from "@rooftec/domain/server";
import type express from "express";
import type pg from "pg";

import { type Action, HttpError } from "../authorize";
import { type Handler, idParam } from "../http";
import { jobFacts } from "../job-scope";
import { getProjectRef } from "../measurements";
import { regionFor, LEGACY_REGION } from "../area-region";
import { notify, recipientsOf } from "../notifications";
import { storedValues } from "../settings";

/**
 * A41 Maps, T2: the watched ring and the storm-day notice (docs/briefs/a41-maps.md; migration 150).
 *
 *   GET  /api/maps/watched?day=YYYY-MM-DD   the watched addresses within the storm-alert distance of a hail report on that storm day
 *   POST /api/maps/watched                  { propertyId }: start watching an address (Owner/Admin, Sales, Project manager; A37 calls startWatch too)
 *   POST /api/maps/watched/:id/stop         { reason? }: stop watching; the history stays
 *
 * Maps "do" is the right that creates a lead from a building (lead.create), so the General contractor and Crew are refused on all three.
 * A watch is on while its newest event is "started". The distance is STM-5; the smallest hail size is STM-6. While STM-6 is unset every hail
 * report counts, an unknown size included; once it is set, only reports at or above it count and unknown sizes are listed as unknown, never counted.
 * No name, contact, amount or owner is read here: an address line and its city are the property's own.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A storm day runs 12:00 UTC to 12:00 UTC and is named by the day it starts (the same rule as server/storm/routes.ts REPORT_DAY).
 * SPC's database years replace its daily files for the years the database holds (NOT_SUPERSEDED there).
 */
const REPORT_DAY = "((r.occurred_at at time zone 'UTC') - interval '12 hours')::date";
/** `regionParam` is the placeholder (like "$4") that holds the region key: with two regions the subquery must read the one region's check. */
const notSuperseded = (regionParam: string) => `(r.source <> 'spc_daily' or r.occurred_at >= coalesce(
  (select (holds_to + 1)::timestamp at time zone region_time_zone(${regionParam}::text) from storm_source_check where region_key = ${regionParam}::text and source = 'spc_database' and holds_to is not null),
  '-infinity'))`;

const numberIn = (text: string | null | undefined): number | null => {
  const m = /^\s*(\d+(?:\.\d+)?)/.exec(text ?? "");
  const n = m ? Number(m[1]) : NaN;
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** STM-5, in km: the signed list's value. A value that does not read as a positive number is a missing setting, not a distance of 0. */
export function alertKm(): number {
  const km = numberIn(SETTINGS_LIST.find((e) => e.id === "STM-5")?.value);
  if (km === null) throw new Error("STM-5 (storm alert distance) is not a number in constants.md");
  return km;
}

/** STM-6, in inches: unset (null) until the Owner types a value. Text that does not read as a size is left unset. */
export async function alertMinHail(c: pg.PoolClient): Promise<number | null> {
  const signed = SETTINGS_LIST.find((e) => e.id === "STM-6");
  const text = signed && signed.signed !== "Unset" ? signed.value : (await storedValues(c)).typed["STM-6"];
  return hailInches(text);
}

export interface RingAddress {
  watchedId: string;
  propertyId: string;
  addressLine: string;
  city: string | null;
  /** Hail reports inside the distance that count (all of them while STM-6 is unset). */
  reports: number;
  /** Of those, how many have no size: shown as unknown, never as 0. */
  unknownSizeReports: number;
  /** The largest reported size inside the distance, in inches; null when none has a size. */
  largestInches: number | null;
  nearestKm: number;
}

export interface Ring {
  day: string;
  km: number;
  /** STM-6 in inches, or null while it is unset. */
  minHailInches: number | null;
  addresses: RingAddress[];
  /** With STM-6 set: watched addresses near a hail report of unknown size only. They do not count; they are listed as unknown. */
  unknownSize: RingAddress[];
}

export interface RingScope {
  /** The public-data region whose reports count. Left out: the request's region (regionFor: the default area, or Sioux Falls for a company with no areas). null: an area with no data region, which has no storm data (empty ring, never Sioux Falls). */
  region?: string | null;
  /** Only the watched addresses tagged with this area. Left out: every watched address of the company. */
  areaId?: string;
  /** With areaId: also the addresses not tagged with any area (a property never located in a box). The region's hail-ring distance decides; regions do not overlap. */
  includeUntagged?: boolean;
}

/**
 * The watched addresses (on) of the company in the transaction, inside the distance of a hail report of `day`, counting only the reports
 * of one region (A60b). An area with no data region has no storm data: the ring is empty.
 */
export async function ringOf(c: pg.PoolClient, day: string, km: number = alertKm(), scope: RingScope = {}): Promise<Ring> {
  const min = await alertMinHail(c);
  const region = scope.region === undefined ? await regionFor(c) : scope.region;
  if (region === null) return { day, km, minHailInches: min, addresses: [], unknownSize: [] };
  const { rows } = await c.query<{
    watched_id: string; property_id: string; address_line: string; city: string | null;
    sized: string; unknown: string; largest: string | null; nearest_m: number | null; nearest_unknown_m: number | null;
  }>(
    `select wa.id as watched_id, wa.property_id, p.address_line, p.city,
            count(r.id) filter (where r.magnitude is not null and ($3::numeric is null or r.magnitude >= $3::numeric)) as sized,
            count(r.id) filter (where r.magnitude is null) as unknown,
            max(r.magnitude) filter (where $3::numeric is null or r.magnitude >= $3::numeric) as largest,
            min(st_distance(p.location, r.location)) filter (where r.magnitude is not null and ($3::numeric is null or r.magnitude >= $3::numeric)) as nearest_m,
            min(st_distance(p.location, r.location)) filter (where r.magnitude is null) as nearest_unknown_m
       from watched_address wa
       join property p on p.company_id = wa.company_id and p.id = wa.property_id and p.location is not null
       join storm_report r on r.region_key = $4::text and r.kind = 'hail' and st_dwithin(p.location, r.location, $2::float8 * 1000) and r.sample = p.sample and (not r.sample or r.sample_company_id = p.company_id) and ${REPORT_DAY} = $1::date and ${notSuperseded("$4")}
      where ($5::uuid is null or wa.area_id = $5::uuid or ($6::boolean and wa.area_id is null))
        and (select e.kind from watched_address_event e where e.watched_address_id = wa.id order by e.seq desc limit 1) = 'started'
      group by wa.id, wa.property_id, p.address_line, p.city
      order by p.address_line, wa.id`,
    [day, km, min, region, scope.areaId ?? null, scope.includeUntagged === true],
  );
  const view = (r: (typeof rows)[number], withUnknown: boolean): RingAddress => {
    const sized = Number(r.sized);
    const unknown = Number(r.unknown);
    const near = [r.nearest_m, withUnknown ? r.nearest_unknown_m : null].filter((m): m is number => m !== null);
    return {
      watchedId: r.watched_id,
      propertyId: r.property_id,
      addressLine: r.address_line,
      city: r.city,
      reports: withUnknown ? sized + unknown : sized,
      unknownSizeReports: unknown,
      largestInches: r.largest === null ? null : Number(r.largest),
      nearestKm: Math.round((Math.min(...near) / 1000) * 100) / 100,
    };
  };
  // STM-6 unset: every hail report counts, an unknown size included. Set: only sized reports at or above it count.
  const counted = min === null ? rows : rows.filter((r) => Number(r.sized) > 0);
  const unknownOnly = min === null ? [] : rows.filter((r) => Number(r.sized) === 0 && Number(r.unknown) > 0);
  return {
    day,
    km,
    minHailInches: min,
    addresses: counted.map((r) => view(r, min === null)),
    unknownSize: unknownOnly.map((r) => ({ ...view(r, true), reports: 0 })),
  };
}

/** Whether a property is watched now, the watch's id, since when and by whom (the user id of the newest "started" event). The drawer reads this. */
export async function watchOf(c: pg.PoolClient, propertyId: string): Promise<{ watching: boolean; id: string | null; since: string | null; by: string | null }> {
  const { rows } = await c.query<{ id: string; kind: string; at: Date; by_user: string | null }>(
    `select wa.id, e.kind, e.at, e.by_user
       from watched_address wa join watched_address_event e on e.watched_address_id = wa.id
      where wa.property_id = $1 order by e.seq desc limit 1`,
    [propertyId],
  );
  const head = rows[0];
  if (!head || head.kind !== "started") return { watching: false, id: null, since: null, by: null };
  return { watching: true, id: head.id, since: head.at.toISOString(), by: head.by_user };
}

/**
 * Starts a watch on a property of the company in the transaction (the Owner or an Admin by hand until A37; closeout calls it then).
 * One row per property: watching again after a stop adds a "started" event to the same row. Watching an address already watched changes nothing.
 */
export async function startWatch(c: pg.PoolClient, propertyId: string): Promise<{ id: string; started: boolean }> {
  if (!UUID.test(propertyId)) throw new HttpError(400, "invalid", "propertyId is a property id.");
  const prop = await c.query("select 1 from property where id = $1", [propertyId]);
  if (!prop.rows[0]) throw new HttpError(404, "not_found", "Not found.");
  const made = await c.query<{ id: string }>(
    "insert into watched_address (company_id, property_id) values (app_company_id(), $1) on conflict (company_id, property_id) do nothing returning id",
    [propertyId],
  );
  const id = made.rows[0]?.id ?? (await c.query<{ id: string }>("select id from watched_address where property_id = $1", [propertyId])).rows[0]!.id;
  await c.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [id]); // one event at a time per watch (the role may not lock rows)
  const head = await c.query<{ kind: string }>("select kind from watched_address_event where watched_address_id = $1 order by seq desc limit 1", [id]);
  if (head.rows[0]?.kind === "started") return { id, started: false };
  await c.query("insert into watched_address_event (company_id, watched_address_id, kind) values (app_company_id(), $1, 'started')", [id]);
  return { id, started: true };
}

/** Stops a watch. The events stay: a stop is one more row. A watch that is not on stays as it is and answers the same success. */
export async function stopWatch(c: pg.PoolClient, watchedId: string, reason: string | null): Promise<void> {
  if (!UUID.test(watchedId)) throw new HttpError(404, "not_found", "Not found.");
  const found = await c.query("select id from watched_address where id = $1", [watchedId]);
  if (!found.rows[0]) throw new HttpError(404, "not_found", "Not found.");
  await c.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [watchedId]);
  const head = await c.query<{ kind: string }>("select kind from watched_address_event where watched_address_id = $1 order by seq desc limit 1", [watchedId]);
  if (head.rows[0]?.kind !== "started") return; // Gates 3: nothing is wrong when the watch is already off; the answer is the same success and no stop row is written
  await c.query("insert into watched_address_event (company_id, watched_address_id, kind, reason) values (app_company_id(), $1, 'stopped', $2)", [watchedId, reason]);
}

export function registerWatchedRoutes(api: express.Router, route: Route): void {
  api.get("/maps/watched", route("lead.create", async (req, _a, c) => {
    const day = req.query.day;
    if (typeof day !== "string" || !isStormDay(day)) throw new HttpError(400, "invalid", "day is a date written YYYY-MM-DD.");
    return { body: await ringOf(c, day, alertKm(), { region: await regionFor(c, req.query.area) }) };
  }));

  // A37: whether the job's property is watched now (the Closeout page's storm-watch line). The same gate as starting and stopping a watch.
  api.get("/projects/:id/watch", route("lead.create", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    await jobFacts(c, actor, project.id); // A47: 404 for a deleted job the role may not open, as the job's other reads answer (jobScopeFor asks the same by path)
    const { watching, id, since } = await watchOf(c, project.property_id);
    return { body: { propertyId: project.property_id, watching, id, since } };
  }));

  api.post("/maps/watched", route("lead.create", async (req, _a, c) => {
    const propertyId = (req.body as { propertyId?: unknown } | undefined)?.propertyId;
    if (typeof propertyId !== "string") throw new HttpError(400, "invalid", "propertyId is a property id.");
    const out = await startWatch(c, propertyId);
    return { status: out.started ? 201 : 200, body: { ...(await watchOf(c, propertyId)), id: out.id } };
  }));

  api.post("/maps/watched/:id/stop", route("lead.create", async (req, _a, c) => {
    const raw = (req.body as { reason?: unknown } | undefined)?.reason;
    if (raw !== undefined && raw !== null && (typeof raw !== "string" || raw.trim().length < 1 || raw.length > 500)) throw new HttpError(400, "invalid", "reason is text up to 500 characters.");
    const id = String(req.params.id);
    await stopWatch(c, id, typeof raw === "string" ? raw.trim() : null);
    return { body: { id, watching: false } };
  }));
}

/**
 * The storm-day notice, after a daily-source day is imported (server/app.ts importStorms; a person starts every import).
 * For each company, and for each of its areas that names a data region (A60b), in its own tenant transaction: count the watched addresses
 * tagged with that area, or tagged with none, inside the distance of a hail report of the day in that area's region; with at least one and at least one Owner or
 * Admin to tell, record storm_day_notice_sent (one row per company, area and day) and tell them only when the row is new. A company with
 * no areas at all is handled once as before (Sioux Falls region, area_id null, every watched address). An area with no data region has no
 * storm data and is not told. The row is kept only when a notice was delivered, in the same transaction.
 * Returns the number of notices sent (one per company and area). `pool` is the owner's pool (it reads every company, server/owner-reach.ts).
 */
export async function noticeStormDay(pool: pg.Pool, day: string): Promise<number> {
  if (!isStormDay(day)) throw new Error("noticeStormDay needs a storm day written YYYY-MM-DD");
  const targets = (await pool.query<{ company_id: string; area_id: string | null; area_name: string | null; region: string }>(
    `select c.id as company_id, a.id as area_id, a.name as area_name, a.data_region_key as region
       from company c join area a on a.company_id = c.id and a.data_region_key is not null
     union all
     select c.id, null, null, $1::text from company c where not exists (select 1 from area a where a.company_id = c.id)
     order by company_id, area_name nulls first, area_id`,
    [LEGACY_REGION],
  )).rows;
  let told = 0;
  for (const t of targets) {
    const companyId = t.company_id;
    const c = await pool.connect();
    try {
      await c.query("begin isolation level read committed read write");
      await c.query("set local role rooftec_app");
      await c.query("select set_config('app.company_id', $1, true)", [companyId]);
      const ring = await ringOf(c, day, alertKm(), t.area_id === null ? { region: t.region } : { region: t.region, areaId: t.area_id, includeUntagged: true });
      let sent = false;
      if (ring.addresses.length > 0) {
        // A company with nobody to tell (no active Owner or Admin) is left unmarked, so a later import of the day tells it once someone is there.
        const to = await recipientsOf(c, companyId, "storm_day");
        if (to.length > 0) {
          await c.query("savepoint notice");
          // The marker and the notices commit together or not at all: a crash cannot mark the day sent without a notice, or send it twice.
          const first = await c.query(
            "insert into storm_day_notice_sent (company_id, area_id, storm_day, watched_count) values (app_company_id(), $3::uuid, $1::date, $2) on conflict (company_id, area_id, storm_day) do nothing returning id",
            [day, ring.addresses.length, t.area_id],
          );
          if (first.rows[0]) {
            const payload = { day, count: ring.addresses.length, km: ring.km, ...(t.area_name === null ? {} : { area: t.area_name }) };
            const delivered = await notify(c, { companyId, kind: "storm_day", recipients: to, payload });
            if (delivered > 0) sent = true;
            else await c.query("rollback to savepoint notice");
          }
        }
      }
      await c.query("commit");
      if (sent) told += 1;
    } catch (error) {
      await c.query("rollback").catch(() => undefined);
      throw error;
    } finally {
      c.release();
    }
  }
  return told;
}
