import type express from "express";
import type pg from "pg";

import { type Action, type Actor, can, HttpError } from "./authorize";
import type { Handler } from "./http";
import { isUuid } from "./db";
import { idParam, revision } from "./http";
import { requireAcknowledged, type Warning } from "./warnings";

/**
 * Service areas (A60a; docs/briefs/a60a-areas-foundation.md, migrations 180 and 181). A company serves one or more areas
 * ("Missoula, MT"); an area holds its map centre and zoom, its bounding box, its IANA time zone and the key of the rule set its
 * jobs follow. A null ruleSetKey means the area's legal and money rules are unknown (invariant 6): the screens say "unknown".
 *
 *   GET    /api/areas                 every member: the company's areas (rowCount, the tagged rows, only for area.manage)
 *   POST   /api/areas                 create one; area.manage. The first area of a company becomes its default
 *   PATCH  /api/areas/:id             edit name, state, timeZone, centre, zoom, bbox (with revision); area.manage.
 *                                      timeZone and state: once a project uses the area, 409 acknowledge_required (area.zone_change_moves_job_days), then it goes through
 *   POST   /api/areas/:id/default     make this the company's default (the old default is unset in the same transaction)
 *   DELETE /api/areas/:id             warns (409 acknowledge_required) for the default area and for any area a record still carries; on Acknowledge the
 *                                      records move to the company's default area (the old default hands over first) and the area is deleted.
 *                                      Body: { acknowledge?, newDefaultId? }. The company's only area stays (409 area_in_use: add another first)
 *
 * Writes need area.manage (Owner/Admin only). ruleSetKey and dataRegionKey are read-only here: a request that sends them is refused.
 * The data region is assigned by the database (migration 254, assign_area_region): an existing region whose box holds the centre, else a
 * new one; on create, and on update while it is still null. It is never changed once set (A60e).
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/**
 * Every table that carries area_id (migration 181). The delete guard counts these; the database's foreign keys (on delete
 * restrict) are the backstop for a table missing from this list, and a test compares the list with the database.
 */
export const AREA_TAGGED_TABLES = [
  "property", "project", "photo", "job_document", "job_model_file", "studio_import", "watched_address", "territory", "canvass_event",
  "city_refresh_run", "city_tag_change", "city_export_upload", "city_permit_export", "storm_day_notice_sent",
] as const;

export interface AreaView {
  id: string;
  name: string;
  state: string;
  country: string;
  timeZone: string;
  centre: { lon: number; lat: number };
  zoom: number;
  bbox: [number, number, number, number];
  isDefault: boolean;
  /** null = unknown (invariant 6). */
  ruleSetKey: string | null;
  dataRegionKey: string | null;
  revision: number;
}

interface AreaRow {
  id: string;
  name: string;
  state: string;
  country: string;
  time_zone: string;
  centre_lon: string;
  centre_lat: string;
  zoom: string;
  w: number;
  s: number;
  e: number;
  n: number;
  is_default: boolean;
  rule_set_key: string | null;
  data_region_key: string | null;
  revision: number;
}

const COLS = `id, name, state, country, time_zone, centre_lon, centre_lat, zoom, st_xmin(bbox) as w, st_ymin(bbox) as s, st_xmax(bbox) as e, st_ymax(bbox) as n,
  is_default, rule_set_key, data_region_key, revision`;

const view = (r: AreaRow): AreaView => ({
  id: r.id,
  name: r.name,
  state: r.state,
  country: r.country,
  timeZone: r.time_zone,
  centre: { lon: Number(r.centre_lon), lat: Number(r.centre_lat) },
  zoom: Number(r.zoom),
  bbox: [Number(r.w), Number(r.s), Number(r.e), Number(r.n)],
  isDefault: r.is_default,
  ruleSetKey: r.rule_set_key,
  dataRegionKey: r.data_region_key,
  revision: r.revision,
});

/** One of this company's areas, or null. For the lanes that read an area (the tenant context names the company). */
export async function getArea(c: pg.PoolClient, areaId: string): Promise<AreaView | null> {
  const { rows } = await c.query<AreaRow>(`select ${COLS} from area where company_id = app_company_id() and id = $1`, [areaId]);
  return rows[0] ? view(rows[0]) : null;
}

/** The company's default area, or null when it has none. */
export async function defaultArea(c: pg.PoolClient): Promise<AreaView | null> {
  const { rows } = await c.query<AreaRow>(`select ${COLS} from area where company_id = app_company_id() and is_default`);
  return rows[0] ? view(rows[0]) : null;
}

/** The words for each kind of record that carries an area, for the delete warning. */
const KIND_WORDS: Record<(typeof AREA_TAGGED_TABLES)[number], [string, string]> = {
  property: ["property", "properties"], project: ["project", "projects"], photo: ["photo", "photos"], job_document: ["job document", "job documents"],
  job_model_file: ["model file", "model files"], studio_import: ["studio import", "studio imports"], watched_address: ["watched address", "watched addresses"],
  territory: ["territory", "territories"], canvass_event: ["canvass event", "canvass events"], city_refresh_run: ["City refresh run", "City refresh runs"],
  city_tag_change: ["permit tag change", "permit tag changes"], city_export_upload: ["City export upload", "City export uploads"],
  city_permit_export: ["permit export", "permit exports"], storm_day_notice_sent: ["storm-day notice", "storm-day notices"],
};

/** What carries one area, by table (only the tables with rows). */
async function kindCounts(c: pg.PoolClient, areaId: string): Promise<Record<string, number>> {
  const sql = AREA_TAGGED_TABLES.map((t) => `select '${t}' as t, count(*)::int as n from ${t} where area_id = $1`).join(" union all ");
  const { rows } = await c.query<{ t: string; n: number }>(sql, [areaId]);
  return Object.fromEntries(rows.filter((r) => r.n > 0).map((r) => [r.t, r.n]));
}

const kindsText = (counts: Record<string, number>): string =>
  Object.entries(counts).map(([t, n]) => `${n} ${KIND_WORDS[t as keyof typeof KIND_WORDS]?.[n === 1 ? 0 : 1] ?? t}`).join(", ");

/** Counts of the rows that carry each area, over every tagged table (RLS limits them to the company). */
async function rowCounts(c: pg.PoolClient): Promise<Map<string, number>> {
  const sql = AREA_TAGGED_TABLES.map((t) => `select area_id, count(*) as n from ${t} where area_id is not null group by area_id`).join(" union all ");
  const { rows } = await c.query<{ area_id: string; n: string }>(`select area_id, sum(n)::text as n from (${sql}) x group by area_id`);
  return new Map(rows.map((r) => [r.area_id, Number(r.n)]));
}

const bad = (message: string, field?: string) => new HttpError(400, "invalid", message, field ? { field } : {});
const num = (v: unknown, field: string, lo: number, hi: number): number => {
  if (typeof v !== "number" || !Number.isFinite(v) || v < lo || v > hi) throw bad(`${field} is a number from ${lo} to ${hi}.`, field);
  return v;
};

const WRITABLE = new Set(["name", "state", "timeZone", "centre", "zoom", "bbox", "revision", "acknowledge"]);
const READ_ONLY = new Set(["ruleSetKey", "dataRegionKey", "isDefault", "id", "country"]);

function body(req: express.Request): Record<string, unknown> {
  const b = req.body;
  if (typeof b !== "object" || b === null || Array.isArray(b)) throw bad("Send a JSON object.");
  for (const k of Object.keys(b)) {
    if (READ_ONLY.has(k)) throw new HttpError(400, "read_only", `${k} cannot be set here.`, { field: k });
    if (!WRITABLE.has(k)) throw bad(`${k} is not a field of an area.`, k);
  }
  return b as Record<string, unknown>;
}

interface Fields {
  name: string;
  state: string;
  timeZone: string;
  centre: { lon: number; lat: number };
  zoom: number;
  bbox: [number, number, number, number];
}

/** The fields sent, checked on their own; the cross-field rule (the centre lies inside the box) is checked on the merged whole. */
function checked(b: Record<string, unknown>): Partial<Fields> {
  const out: Partial<Fields> = {};
  if (b.name !== undefined) {
    if (typeof b.name !== "string" || b.name.trim().length < 1 || b.name.trim().length > 80) throw bad("name is text of 1 to 80 characters.", "name");
    out.name = b.name.trim();
  }
  if (b.state !== undefined) {
    if (typeof b.state !== "string" || !/^[A-Z]{2}$/.test(b.state)) throw bad("state is two capital letters, such as MT.", "state");
    out.state = b.state;
  }
  if (b.timeZone !== undefined) {
    if (typeof b.timeZone !== "string" || b.timeZone.length < 1 || b.timeZone.length > 60) throw bad("timeZone is an IANA time zone name, such as America/Denver.", "timeZone");
    out.timeZone = b.timeZone;
  }
  if (b.centre !== undefined) {
    const k = b.centre as { lon?: unknown; lat?: unknown } | null;
    if (typeof k !== "object" || k === null) throw bad("centre is {lon, lat}.", "centre");
    out.centre = { lon: num(k.lon, "centre.lon", -180, 180), lat: num(k.lat, "centre.lat", -90, 90) };
  }
  if (b.zoom !== undefined) out.zoom = num(b.zoom, "zoom", 0, 22);
  if (b.bbox !== undefined) {
    if (!Array.isArray(b.bbox) || b.bbox.length !== 4) throw bad("bbox is [west, south, east, north].", "bbox");
    const [w, s, e, n] = b.bbox as unknown[];
    const box: [number, number, number, number] = [num(w, "bbox west", -180, 180), num(s, "bbox south", -90, 90), num(e, "bbox east", -180, 180), num(n, "bbox north", -90, 90)];
    if (!(box[0] < box[2]) || !(box[1] < box[3])) throw bad("bbox needs west below east and south below north.", "bbox");
    out.bbox = box;
  }
  return out;
}

function whole(f: Partial<Fields>): Fields {
  for (const k of ["name", "state", "timeZone", "centre", "zoom", "bbox"] as const) if (f[k] === undefined) throw bad(`${k} is required.`, k);
  const { centre: c, bbox: b } = f as Fields;
  if (c.lon < b[0] || c.lon > b[2] || c.lat < b[1] || c.lat > b[3]) throw bad("centre must lie inside bbox.", "centre");
  return f as Fields;
}

/** A whole set of area fields, checked (the bootstrap command uses it): throws HttpError 400 on a bad value. */
export function areaFields(input: Record<string, unknown>): Fields {
  return whole(checked(input));
}

export type { Fields as AreaFields };

/** Inserts one area for the company, as the database owner's bootstrap does (no tenant context). Returns its id. */
export async function insertArea(c: pg.PoolClient, companyId: string, f: Fields, isDefault: boolean): Promise<string> {
  const { rows } = await c.query("select 1 from pg_timezone_names where name = $1", [f.timeZone]);
  if (!rows[0]) throw bad(`${f.timeZone} is not an IANA time zone name.`, "timeZone");
  const out = await c.query<{ id: string }>(
    `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, data_region_key)
     values ($1, $2, $3, $4, $5, $6, $7, st_makeenvelope($8, $9, $10, $11, 4326), $12,
             assign_area_region($2, $3, $5::numeric, $6::numeric, st_makeenvelope($8, $9, $10, $11, 4326), $4)) returning id`,
    [companyId, f.name, f.state, f.timeZone, f.centre.lon, f.centre.lat, f.zoom, ...f.bbox, isDefault],
  );
  return out.rows[0]!.id;
}

async function checkZone(c: pg.PoolClient, zone: string): Promise<void> {
  const { rows } = await c.query("select 1 from pg_timezone_names where name = $1", [zone]);
  if (!rows[0]) throw bad(`${zone} is not an IANA time zone name.`, "timeZone");
}

/** A foreign-key stop on a delete: some record still carries the area. */
const inUse = (rows: number) => new HttpError(409, "area_in_use", rows > 0 ? `${rows} record${rows === 1 ? "" : "s"} still carry this area, so it is kept.` : "This area is still in use, so it is kept.");

export function registerAreaRoutes(api: express.Router, route: Route): void {
  // Every signed-in member reads the list; only a holder of area.manage sees the counts the delete guard uses.
  api.get("/areas", route("company.read", async (_req, actor: Actor, c) => {
    const { rows } = await c.query<AreaRow>(`select ${COLS} from area where company_id = app_company_id() order by is_default desc, lower(name), id`);
    if (!can(actor, "area.manage")) return { body: { areas: rows.map(view) } };
    const counts = await rowCounts(c);
    return { body: { areas: rows.map((r) => ({ ...view(r), rowCount: counts.get(r.id) ?? 0 })) } };
  }));

  api.post("/areas", route("area.manage", async (req, _a, c) => {
    const f = whole(checked(body(req)));
    await checkZone(c, f.timeZone);
    // One writer at a time per company, so the first area and the default cannot race.
    await c.query("select pg_advisory_xact_lock(hashtextextended('areas:' || app_company_id()::text, 0))");
    const first = !(await defaultArea(c));
    const { rows } = await c.query<AreaRow>(
      `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, data_region_key)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, st_makeenvelope($7, $8, $9, $10, 4326), $11,
               assign_area_region($1, $2, $4::numeric, $5::numeric, st_makeenvelope($7, $8, $9, $10, 4326), $3)) returning ${COLS}`,
      [f.name, f.state, f.timeZone, f.centre.lon, f.centre.lat, f.zoom, ...f.bbox, first],
    );
    return { status: 201, body: { area: view(rows[0]!) } };
  }));

  api.patch("/areas/:id", route("area.manage", async (req, _a, c) => {
    const id = idParam(req);
    const b = body(req);
    const rev = revision(b);
    const sent = checked(b);
    if (Object.keys(sent).length === 0) throw bad("Send at least one field to change.");
    // FOR UPDATE conflicts with the key-share lock a new project's foreign key takes on this row: a job made meanwhile is either
    // counted below or pinned after this change commits, never between the count and the change.
    await c.query("select 1 from area where company_id = app_company_id() and id = $1 for update", [id]);
    const current = await getArea(c, id);
    if (!current) throw new HttpError(404, "not_found", "Not found.");
    if (current.revision !== rev) throw new HttpError(409, "stale_revision", `This area changed since you read it; it is now at revision ${current.revision}.`);
    const f = whole({ name: current.name, state: current.state, timeZone: current.timeZone, centre: current.centre, zoom: current.zoom, bbox: current.bbox, ...sent });
    if (sent.timeZone !== undefined) await checkZone(c, f.timeZone);
    // A job keeps the rule set it was pinned with (181), but its deadline days are counted in its area's zone as it is now (251): a change of zone
    // moves those jobs' days. Carson, 2026-12-16: warn, acknowledge, then it goes through.
    if (f.timeZone !== current.timeZone || f.state !== current.state) {
      const { rows: used } = await c.query<{ n: number }>("select count(*)::int as n from project where company_id = app_company_id() and area_id = $1", [id]);
      const n = used[0]!.n;
      if (n > 0) {
        await requireAcknowledged(c, { table: "area", id, projectId: null }, [{
          key: "area.zone_change_moves_job_days",
          text: `${n} project${n === 1 ? "" : "s"} use${n === 1 ? "s" : ""} ${current.name}. Each keeps the rule set it was created with, but its deadline days are counted in the area's current time zone, so changing the time zone or state (${current.timeZone}, ${current.state} to ${f.timeZone}, ${f.state}) moves those days.`,
          values: { areaId: id, projects: n, from: { timeZone: current.timeZone, state: current.state }, to: { timeZone: f.timeZone, state: f.state } },
        }], req.body);
      }
    }
    const { rows } = await c.query<AreaRow>(
      `update area set name = $2, state = $3, time_zone = $4, centre_lon = $5, centre_lat = $6, zoom = $7, bbox = st_makeenvelope($8, $9, $10, $11, 4326),
              data_region_key = coalesce(data_region_key, assign_area_region($2, $3, $5::numeric, $6::numeric, st_makeenvelope($8, $9, $10, $11, 4326), $4))
        where company_id = app_company_id() and id = $1 and revision = $12 returning ${COLS}`,
      [id, f.name, f.state, f.timeZone, f.centre.lon, f.centre.lat, f.zoom, ...f.bbox, rev],
    );
    if (!rows[0]) throw new HttpError(409, "stale_revision", "This area changed since you read it.");
    return { body: { area: view(rows[0]) } };
  }));

  // The old default is unset first, then the new one is set: the one-default index holds at every step, in this transaction.
  api.post("/areas/:id/default", route("area.manage", async (req, _a, c) => {
    const id = idParam(req);
    await c.query("select pg_advisory_xact_lock(hashtextextended('areas:' || app_company_id()::text, 0))");
    const target = await getArea(c, id);
    if (!target) throw new HttpError(404, "not_found", "Not found.");
    if (!target.isDefault) {
      await c.query("update area set is_default = false where company_id = app_company_id() and is_default");
      await c.query("update area set is_default = true where company_id = app_company_id() and id = $1", [id]);
    }
    return { body: { area: (await getArea(c, id))! } };
  }));

  api.delete("/areas/:id", route("area.manage", async (req, _a, c) => {
    const id = idParam(req);
    // The lock the default route takes: a delete and a change of default cannot cross, so the company never ends with no default.
    await c.query("select pg_advisory_xact_lock(hashtextextended('areas:' || app_company_id()::text, 0))");
    const area = await getArea(c, id);
    if (!area) throw new HttpError(404, "not_found", "Not found.");
    const warnings: Warning[] = [];
    // Where the records go: the company's default area, or the one that takes over when this is the default.
    let target: AreaView | null = null;
    if (area.isDefault) {
      const named = (req.body as { newDefaultId?: unknown } | undefined)?.newDefaultId;
      if (named !== undefined && (typeof named !== "string" || !isUuid(named))) throw bad("newDefaultId is the id of another area.", "newDefaultId");
      const { rows } = await c.query<{ id: string }>(
        "select id from area where company_id = app_company_id() and id <> $1 and ($2::uuid is null or id = $2::uuid) order by created_at, id limit 1",
        [id, named ?? null],
      );
      if (!rows[0]) {
        // Exception 3: impossible, so there is nothing to acknowledge.
        if (named !== undefined) throw bad("newDefaultId is not another area of this company.", "newDefaultId");
        throw new HttpError(409, "area_in_use", "This is the company's only area, so it is kept. Add another area first.");
      }
      target = (await getArea(c, rows[0].id))!;
      warnings.push({
        key: "area.delete_default",
        text: `${area.name} is the company's default area. ${target.name} becomes the default area first.`,
        values: { areaId: id, newDefaultId: target.id, newDefaultName: target.name },
      });
    }
    const counts = await kindCounts(c, id);
    if (Object.keys(counts).length > 0) {
      target ??= (await defaultArea(c));
      if (!target) throw new HttpError(409, "area_in_use", "This area has no other area to hand its records to. Add another area first.");
      const total = Object.values(counts).reduce((a, b) => a + b, 0);
      warnings.push({
        key: "area.delete_moves_records",
        text: `${total} record${total === 1 ? "" : "s"} still carry ${area.name} (${kindsText(counts)}). They move to ${target.name}, the default area; jobs keep their rule set, and their deadline days follow ${target.name}'s time zone (${target.timeZone}).${counts.storm_day_notice_sent ? ` A storm-day notice that ${target.name} already has for the same day is kept once.` : ""}`,
        values: { areaId: id, counts, moveToId: target.id, moveToName: target.name, moveToTimeZone: target.timeZone },
      });
    }
    const acknowledged = warnings.length ? await requireAcknowledged(c, { table: "area", id, projectId: null }, warnings, req.body) : [];
    try {
      await c.query("savepoint area_delete");
      if (area.isDefault) {
        // The old default is unset first, then the new one is set: the one-default index holds at every step.
        await c.query("update area set is_default = false where company_id = app_company_id() and id = $1", [id]);
        await c.query("update area set is_default = true where company_id = app_company_id() and id = $1", [target!.id]);
      }
      let moved: Record<string, number> = {};
      if (Object.keys(counts).length > 0) {
        moved = (await c.query<{ m: Record<string, number> }>("select area_move_records($1, $2) as m", [id, target!.id])).rows[0]!.m;
      }
      // `not is_default` holds the rule in the statement itself: no row deleted means the area became the default or is gone.
      const gone = await c.query("delete from area where company_id = app_company_id() and id = $1 and not is_default", [id]);
      if (gone.rowCount === 0) throw new HttpError(409, "area_in_use", "This area became the default area meanwhile. Try again.");
      return { body: { deleted: true, id, moved, ...(target ? { movedTo: target.id } : {}), warnings: acknowledged } };
    } catch (error) {
      // A table missing from the list above still stops the delete here (foreign key, on delete restrict).
      // PostgreSQL 18 reports ON DELETE RESTRICT as restrict_violation (23001); earlier versions as foreign_key_violation (23503).
      const code = (error as { code?: string }).code;
      if (code === "23503" || code === "23001") {
        await c.query("rollback to savepoint area_delete");
        throw inUse(0);
      }
      throw error;
    }
  }));
}
