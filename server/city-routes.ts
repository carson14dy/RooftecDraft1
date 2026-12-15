import {
  CITY_CREDIT, cityAsOf, dataAsOf, type Extent, finalizedMsIn, isCompletedWorkIn, isNewHome, layerDay, NOT_COMPLETED_STATUSES, PERMIT_TAGS, type PermitTag, ROOF_AGE_WORDS, roofAge, tagPermitIn,
} from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import type { Auth } from "./auth";
import { type Actor, type Action, can, HttpError } from "./authorize";
import { type CityDeps, CITY_LAYERS, type CityLayer, CITY_REGION, driveRun, isDriving, RUN_COLS, type RunRow, sourceOf, startRun } from "./city-data";
import { cityUploadRoute } from "./city-export";
import { type Handler, idParam } from "./http";
import { layerZoneOf, MISSOULA_REGION, PUBLIC_SOURCES } from "./public-sources";

/**
 * The City's records, read by role (A15c; plan 1.4i; docs/spec/permissions.md "The City's records").
 *
 * Every answer carries "City data as of <date>" and the credit line. A role gets a column only through the database view that holds it
 * (migration 051 repeats the table of 1.4i), and the route repeats the check with can(), so a stored change that narrows a role applies here
 * and nothing widens what a view gives:
 *   permit facts  city.read     Owner/Admin, Project manager, Sales, General contractor
 *   owner names   city.owner    Owner/Admin, Project manager, Sales
 *   mailing, contractor name    city.private    Owner/Admin
 *   refresh, upload, tag change city.refresh    Owner/Admin
 * Crew and the crew phone read the job's saved permit line only (A10), never these routes.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/** The address as the store's address_key writes it: lower case, runs of other characters become one space. */
export const addressKey = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The credit line of a region's layer: the City's for Sioux Falls (and for a row that names no region), else the registry's. */
export const creditOf = (region: string | null | undefined, layer: CityLayer): string => (region && region !== CITY_REGION ? PUBLIC_SOURCES[region]?.[layer]?.credit : undefined) ?? CITY_CREDIT;

/** "City data as of <day>" with the City's credit; another source (Montana State Library, City of Missoula) reads "Data as of <day>" with its own credit (A60e). */
export const provenance = (asOf: string | null, credit: string = CITY_CREDIT) => ({ cityDataAsOf: asOf, cityDataAsOfText: credit === CITY_CREDIT ? cityAsOf(asOf) : dataAsOf(asOf), credit });

/** Why a Missoula roof age is unknown (areas 6b: its rules are set, so this replaces "the rules are not set yet"): no Roofing row reads Final or Finaled with a status date. */
export const MISSOULA_ROOF_AGE_UNKNOWN = "no City of Missoula roofing permit reads Final or Finaled with its status date; the work may be unpermitted, older or outside the City";
const REGION_KEY = /^[a-z0-9-]{3,60}$/;
/** The optional `region` of a read or a refresh: a data region's key, or null for "as today" (every region the role's views hold). */
const regionOf = (v: unknown): string | null => {
  if (v === undefined) return null;
  if (typeof v !== "string" || !REGION_KEY.test(v)) throw new HttpError(400, "invalid", "region is a data region key.");
  return v;
};

/** The box of a data region other than Sioux Falls (data_region.bbox); undefined for Sioux Falls or no region (the Sioux Falls check stays as it was). A
 *  region with no data_region row is refused, never judged against the Sioux Falls box. */
export async function regionExtent(c: pg.PoolClient, region: string | null): Promise<Extent | undefined> {
  if (region === null || region === CITY_REGION) return undefined;
  const { rows } = await c.query<{ west: number; south: number; east: number; north: number }>(
    "select st_xmin(bbox) as west, st_ymin(bbox) as south, st_xmax(bbox) as east, st_ymax(bbox) as north from data_region where key = $1", [region],
  );
  if (!rows[0]) throw new HttpError(409, "no_region_box", "This data region has no recorded box, so its permits cannot be placed.", { region });
  return rows[0];
}

export interface PermitDb {
  object_id: string;
  permit_number: string | null;
  permit_type: string | null;
  work_class: string | null;
  status: string | null;
  address: string | null;
  valuation: string | null;
  dwelling_units: string | null;
  applied_ms: string | null;
  issued_ms: string | null;
  finalized_ms: string | null;
  lat: number | null;
  lon: number | null;
  description: string | null;
  description_source: string | null;
  read_at: Date;
  data_as_of: Date | string;
  source_line: string;
  contractor_name?: string | null;
  region_key?: string;
  /** The layer's date values as it sent them (a City of Missoula row's RecordStatusDate dates its "Final", areas 6b). */
  raw_dates?: Record<string, unknown> | null;
}

/** A stored row's tag, completion and finalize instant by its region (areas 6b: a City of Missoula row reads "Final", Roofing and RecordStatusDate). */
export function rowFacts(r: PermitDb) {
  const region = r.region_key ?? null;
  const completed = isCompletedWorkIn(r.status, region);
  return {
    auto: tagPermitIn({ workClass: r.work_class, description: r.description, permitType: r.permit_type }, region),
    completed,
    finalizedMs: finalizedMsIn({ finalizedMs: ms(r.finalized_ms), status: r.status, rawDates: r.raw_dates }, region),
  };
}

export const day = (v: Date | string): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10));
const ms = (v: string | null): number | null => (v === null ? null : Number(v));
const shown = (v: string | null, zone?: string) => {
  const d = layerDay(ms(v), zone);
  return d ? d.day : null;
};

const NOT_COMPLETED_WORDS = "Not completed work";

export type TagChange = { tag: PermitTag; by: string; at: string; note: string | null };

/**
 * The tag change in force for a row: the latest change of this company that names the row's number and either no address (it covers every row with
 * the number) or the row's own address (permit numbers repeat across rows, so a tag may be set for one row only).
 */
export async function tagsFor(c: pg.PoolClient, rows: PermitDb[]): Promise<(r: PermitDb) => TagChange | undefined> {
  const numbers = [...new Set(rows.map((r) => r.permit_number).filter((n): n is string => n !== null))];
  if (!numbers.length) return () => undefined;
  const { rows: changes } = await c.query<{ permit_number: string; address_key: string | null; tag: PermitTag; created_by: string; created_at: Date; note: string | null }>(
    "select permit_number, address_key, tag, created_by, created_at, note from city_tag_change where permit_number = any($1) order by seq desc",
    [numbers],
  );
  return (r) => {
    const key = addressKey(r.address ?? "");
    const hit = changes.find((x) => x.permit_number === r.permit_number && (x.address_key === null || x.address_key === key));
    return hit ? { tag: hit.tag, by: hit.created_by, at: hit.created_at.toISOString(), note: hit.note } : undefined;
  };
}

export function permitView(r: PermitDb, change: TagChange | undefined, withContractor: boolean) {
  const { auto, completed, finalizedMs } = rowFacts(r);
  const zone = layerZoneOf(r.region_key);
  const finalized = layerDay(finalizedMs, zone);
  const issued = layerDay(ms(r.issued_ms), zone);
  // A Finaled row with no finalize date shows the issue date and a flag (LP2).
  const completedOn = completed ? (finalized?.day ?? issued?.day ?? null) : null;
  return {
    objectId: Number(r.object_id),
    permitNumber: r.permit_number,
    permitType: r.permit_type,
    workClass: r.work_class,
    status: r.status,
    // Issued, Cancelled, Withdrawn, Expired, Void and Denied never show as completed work.
    completedWork: completed,
    completedOn,
    completedFlag: completed && !finalized ? "No finalize date: the issue date is shown" : null,
    statusNote: !completed && r.status && (NOT_COMPLETED_STATUSES as readonly string[]).some((s) => s.toLowerCase() === r.status!.trim().toLowerCase()) ? NOT_COMPLETED_WORDS : null,
    address: r.address,
    valuation: r.valuation === null ? null : Number(r.valuation),
    appliedOn: shown(r.applied_ms, zone),
    issuedOn: shown(r.issued_ms, zone),
    finalizedOn: shown(r.finalized_ms, zone),
    description: r.description,
    descriptionSource: r.description_source,
    tag: change?.tag ?? auto.tag,
    tagReason: change ? `set by Owner/Admin on ${change.at.slice(0, 10)}` : auto.reason,
    tagMarked: change !== undefined,
    point: r.lat !== null && r.lon !== null ? { lat: r.lat, lon: r.lon } : null,
    readAt: r.read_at.toISOString(),
    sourceLine: r.source_line,
    ...(r.region_key && r.region_key !== CITY_REGION ? { regionKey: r.region_key } : {}),
    ...provenance(day(r.data_as_of), creditOf(r.region_key, "permits")),
    ...(withContractor ? { contractorName: r.contractor_name ?? null } : {}),
  };
}

/** The roof age from stored rows at one property: inferred, never zero, and unknown (with its reason) when no row counts. */
export function roofAgeOf(rows: readonly PermitDb[], tags: (r: PermitDb) => TagChange | undefined) {
  return roofAge(
    rows.map((r) => {
      const change = tags(r);
      const facts = rowFacts(r);
      return {
        permitNumber: r.permit_number ?? `OBJECTID ${r.object_id}`,
        status: r.status,
        tag: change?.tag ?? facts.auto.tag,
        marked: change !== undefined,
        newHome: isNewHome({ workClass: r.work_class, permitType: r.permit_type, dwellingUnits: r.dwelling_units === null ? null : Number(r.dwelling_units) }),
        finalizedMs: facts.finalizedMs,
        issuedMs: ms(r.issued_ms),
        timeZone: layerZoneOf(r.region_key),
        regionKey: r.region_key ?? null,
      };
    }),
    new Date().getUTCFullYear(),
  );
}

export const PERMIT_COLS = `object_id, permit_number, permit_type, work_class, status, address, valuation, dwelling_units, applied_ms, issued_ms, finalized_ms, raw_dates, lat, lon, description,
  description_source, read_at, data_as_of, source_line, region_key`;

/** The view the actor reads: the private one for Owner/Admin (city.private), the facts for the rest. The view filters rows by role as well. */
const permitSource = (a: Actor) => (can(a, "city.private") ? "city_permit_private" : "city_permit_facts");

interface ParcelDb {
  object_id: string;
  parcel_id: string | null;
  address: string | null;
  outline: string | null;
  read_at: Date;
  data_as_of: Date | string;
  source_line: string;
  region_key?: string;
  owner_name1?: string | null;
  owner_name2?: string | null;
  owner_occ_status?: string | null;
  own_address?: string | null;
  own_city?: string | null;
  own_state?: string | null;
  own_zip?: string | null;
  own_zip2?: string | null;
}

const OWNER_OCC = (v: string | null | undefined): "Owner occupied" | "Not owner occupied" | null => {
  const s = (v ?? "").trim().toLowerCase();
  if (!s) return null;
  return /^(o|y|owner|yes)/.test(s) && !/not|non|no\b/.test(s) ? "Owner occupied" : "Not owner occupied";
};

function parcelView(r: ParcelDb, tier: "site" | "owner" | "private") {
  return {
    objectId: Number(r.object_id),
    parcelId: r.parcel_id,
    address: r.address,
    outline: r.outline ? JSON.parse(r.outline) : null,
    readAt: r.read_at.toISOString(),
    sourceLine: r.source_line,
    ...(r.region_key && r.region_key !== CITY_REGION ? { regionKey: r.region_key } : {}),
    ...provenance(day(r.data_as_of), creditOf(r.region_key, "parcels")),
    ...(tier !== "site" ? { ownerNames: [r.owner_name1, r.owner_name2].filter((x): x is string => !!x), ownerOccupied: OWNER_OCC(r.owner_occ_status) } : {}),
    ...(tier === "private" ? { mailingAddress: { line: r.own_address ?? null, city: r.own_city ?? null, state: r.own_state ?? null, zip: [r.own_zip, r.own_zip2].filter((x): x is string => !!x).join("-") || null } } : {}),
  };
}

const parcelTier = (a: Actor): "site" | "owner" | "private" => (can(a, "city.private") ? "private" : can(a, "city.owner") ? "owner" : "site");
const PARCEL_VIEW = { site: "city_parcel_site", owner: "city_parcel_owner", private: "city_parcel_private" } as const;

const searchLimit = (req: express.Request): number => {
  const n = Number(req.query.limit ?? 50);
  return Number.isInteger(n) && n >= 1 && n <= 200 ? n : 50;
};
const addressParam = (req: express.Request): string => {
  const q = typeof req.query.address === "string" ? addressKey(req.query.address) : "";
  if (q.length < 3) throw new HttpError(400, "invalid", "address is at least 3 letters or digits.");
  return q;
};

export function registerCityRoutes(api: express.Router, route: Route, deps: { db: pg.Pool; auth: Auth; city: CityDeps }): void {
  const tenantOf = (a: Actor) => ({ companyId: a.companyId, userId: a.userId });

  // ---------- reads ----------
  api.get("/city/permits", route("city.read", async (req, a, c) => {
    const number = typeof req.query.number === "string" ? req.query.number.trim() : "";
    const region = regionOf(req.query.region);
    let rows: PermitDb[];
    if (number) {
      rows = (await c.query<PermitDb>(`select ${PERMIT_COLS}${can(a, "city.private") ? ", contractor_name" : ""} from ${permitSource(a)} where permit_number = $1 and ($2::text is null or region_key = $2) order by object_id`, [number, region])).rows;
    } else {
      const q = addressParam(req);
      rows = (await c.query<PermitDb>(
        `select ${PERMIT_COLS}${can(a, "city.private") ? ", contractor_name" : ""} from ${permitSource(a)} where address_key like $1 || '%' and ($3::text is null or region_key = $3) order by issued_ms desc nulls last, permit_number limit $2`,
        [q, searchLimit(req), region],
      )).rows;
    }
    const tags = await tagsFor(c, rows);
    const asOf = rows[0] ? day(rows[0].data_as_of) : ((await c.query<{ d: string | null }>("select to_char(max(data_as_of), 'YYYY-MM-DD') as d from city_permit_facts where ($1::text is null or region_key = $1)", [region])).rows[0]?.d ?? null);
    return { body: { permits: rows.map((r) => permitView(r, tags(r), can(a, "city.private"))), ...provenance(asOf, creditOf(region ?? rows[0]?.region_key, "permits")) } };
  }));

  api.get("/city/permits/:number", route("city.read", async (req, a, c) => {
    // Permit numbers repeat across rows (MR-08, cause unexplained): every row with this number comes back (`permits`), the first as `permit`.
    const region = regionOf(req.query.region);
    const { rows } = await c.query<PermitDb>(`select ${PERMIT_COLS}${can(a, "city.private") ? ", contractor_name" : ""} from ${permitSource(a)} where permit_number = $1 and ($2::text is null or region_key = $2) order by object_id`, [req.params.number, region]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    const tags = await tagsFor(c, rows);
    const views = rows.map((r) => permitView(r, tags(r), can(a, "city.private")));
    return { body: { permit: views[0], permits: views, ...provenance(day(rows[0].data_as_of), creditOf(rows[0].region_key, "permits")) } };
  }));

  api.get("/city/permits/:number/tags", route("city.read", async (req, _a, c) => {
    const { rows } = await c.query<{ tag: PermitTag; note: string | null; address_key: string | null; created_by: string; created_at: Date }>(
      "select tag, note, address_key, created_by, created_at from city_tag_change where permit_number = $1 order by seq desc", [req.params.number]);
    const asOf = (await c.query<{ d: string | null }>("select to_char(max(data_as_of), 'YYYY-MM-DD') as d from city_permit_facts")).rows[0]?.d ?? null;
    return { body: { permitNumber: req.params.number, changes: rows.map((r) => ({ tag: r.tag, note: r.note, addressKey: r.address_key, by: r.created_by, at: r.created_at.toISOString() })), ...provenance(asOf) } };
  }));

  api.get("/city/parcels", route("city.read", async (req, a, c) => {
    const tier = parcelTier(a);
    const region = regionOf(req.query.region);
    // By the layer's TAG (the parcel key), or by address when the layer publishes one.
    const tag = typeof req.query.tag === "string" ? req.query.tag.trim() : "";
    const { rows } = tag
      ? await c.query<ParcelDb>(`select * from ${PARCEL_VIEW[tier]} where parcel_id = $1 and ($2::text is null or region_key = $2) order by object_id, region_key`, [tag, region])
      : await c.query<ParcelDb>(`select * from ${PARCEL_VIEW[tier]} where address_key like $1 || '%' and ($3::text is null or region_key = $3) order by object_id, region_key limit $2`, [addressParam(req), searchLimit(req), region]);
    const asOf = rows[0] ? day(rows[0].data_as_of) : ((await c.query<{ d: string | null }>("select to_char(max(data_as_of), 'YYYY-MM-DD') as d from city_parcel_site where ($1::text is null or region_key = $1)", [region])).rows[0]?.d ?? null);
    return { body: { parcels: rows.map((r) => parcelView(r, tier)), ...provenance(asOf, creditOf(region ?? rows[0]?.region_key, "parcels")) } };
  }));

  api.get("/city/parcels/:parcelId", route("city.read", async (req, a, c) => {
    const tier = parcelTier(a);
    // A TAG can repeat: every parcel with it comes back (`parcels`), the first as `parcel`.
    const region = regionOf(req.query.region);
    const { rows } = await c.query<ParcelDb>(`select * from ${PARCEL_VIEW[tier]} where parcel_id = $1 and ($2::text is null or region_key = $2) order by object_id, region_key`, [req.params.parcelId, region]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    return { body: { parcel: parcelView(rows[0], tier), parcels: rows.map((r) => parcelView(r, tier)), ...provenance(day(rows[0].data_as_of), creditOf(rows[0].region_key, "parcels")) } };
  }));

  // The roof age at an address, read from the stored permits (inferred, never a customer figure). A15d builds the History and the lookup on it.
  api.get("/city/roof-age", route("city.read", async (req, _a, c) => {
    const q = addressParam(req);
    const region = regionOf(req.query.region);
    const { rows } = await c.query<PermitDb>(`select ${PERMIT_COLS} from city_permit_facts where address_key = $1 and ($2::text is null or region_key = $2) order by issued_ms desc nulls last`, [q, region]);
    const tags = await tagsFor(c, rows);
    const age = roofAgeOf(rows, tags);
    const asOf = rows[0] ? day(rows[0].data_as_of) : ((await c.query<{ d: string | null }>("select to_char(max(data_as_of), 'YYYY-MM-DD') as d from city_permit_facts where ($1::text is null or region_key = $1)", [region])).rows[0]?.d ?? null);
    return {
      body: {
        address: q,
        // Always "inferred": the print rule keeps it off every customer document (R8).
        label: "inferred",
        words: ROOF_AGE_WORDS,
        roofAge: age.known ? { roofYear: age.value.value.roofYear, ageYears: age.value.value.ageYears, basis: age.value.value.basis, permitNumber: age.value.value.permitNumber, flag: age.value.value.flag } : null,
        unknownReason: age.known ? null : ((region ?? rows[0]?.region_key) === MISSOULA_REGION ? MISSOULA_ROOF_AGE_UNKNOWN : age.reason),
        permitsRead: rows.length,
        ...provenance(asOf, creditOf(region ?? rows[0]?.region_key, "permits")),
      },
    };
  }));

  // ---------- the Owner's and an Admin's: refresh, upload, tag change ----------
  const runOf = async (c: pg.PoolClient, id: string): Promise<RunRow> => {
    const { rows } = await c.query<RunRow>(`select ${RUN_COLS} from city_refresh_run where id = $1`, [id]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    return rows[0];
  };

  api.get("/city/status", route("city.refresh", async (req, _a, c) => {
    const region = regionOf(req.query.region) ?? deps.city.region;
    const out: Record<string, unknown> = {};
    for (const layer of CITY_LAYERS) {
      const store = (await c.query("select to_char(data_as_of, 'YYYY-MM-DD') as \"dataAsOf\", last_read_at as \"lastReadAt\", row_count::int as \"rowCount\", stored_rows::int as \"storedRows\" from city_store_status where layer = $1 and region_key = $2", [layer, region])).rows[0] ?? null;
      const last = (await c.query<RunRow>(`select ${RUN_COLS} from city_refresh_run where layer = $1 and region_key = $2 order by started_at desc limit 1`, [layer, region])).rows[0] ?? null;
      const unavailable = last?.state === "failed";
      out[layer] = {
        store,
        lastRun: last,
        message: unavailable ? `City data unavailable. The stored copy from ${store?.dataAsOf ?? "no date"} stays in use.` : last?.state === "done" ? `Updated: ${last.rowsNew} new, ${last.rowsChanged} changed` : null,
      };
    }
    const upload = (await c.query("select id, uploaded_at as \"uploadedAt\", file_sha256 as \"fileSha256\", rows_in_file as \"rowsInFile\", matched, unmatched from city_export_upload_log order by uploaded_at desc limit 1")).rows[0] ?? null;
    return { body: { ...out, lastUpload: upload, schedule: null, credit: creditOf(region, "permits") } };
  }));

  api.post("/city/refresh", route("city.refresh", async (req, a, c) => {
    const layer = (req.body as { layer?: unknown } | undefined)?.layer;
    if (typeof layer !== "string" || !(CITY_LAYERS as readonly string[]).includes(layer)) throw new HttpError(400, "invalid", "layer is permits or parcels.");
    const region = regionOf((req.body as { region?: unknown } | undefined)?.region) ?? deps.city.region;
    const run = await startRun(c, deps.city, layer as CityLayer, region);
    return { status: 202, body: { run }, afterCommit: async () => void driveRun(deps.db, deps.city, tenantOf(a), run.id) };
  }));

  api.get("/city/refresh/:id", route("city.refresh", async (req, _a, c) => ({ body: { run: await runOf(c, idParam(req)) } })));

  api.post("/city/refresh/:id/resume", route("city.refresh", async (req, a, c) => {
    const run = await runOf(c, idParam(req));
    if (run.state === "done") throw new HttpError(409, "finished", "This refresh has finished.");
    if (run.state === "running" && isDriving(run.id)) throw new HttpError(409, "already_running", "This refresh is still running.");
    // The run's own region decides the source: a Missoula run resumes against the Missoula source, never the Sioux Falls layer.
    const runRegion = (await c.query<{ region_key: string }>("select region_key from city_refresh_run where id = $1", [run.id])).rows[0]!.region_key;
    if (!sourceOf(deps.city, runRegion, run.layer)) throw new HttpError(409, "not_configured", `The ${runRegion} ${run.layer} source is not set.`);
    // Any Owner or Admin may resume; the database keeps who resumed it beside who started it.
    await c.query("update city_refresh_run set state = 'running' where id = $1", [run.id]);
    return { status: 202, body: { run: await runOf(c, run.id) }, afterCommit: async () => void driveRun(deps.db, deps.city, tenantOf(a), run.id) };
  }));

  api.post("/city/export-uploads", cityUploadRoute({ db: deps.db, auth: deps.auth, region: deps.city.region }));

  api.get("/city/export-uploads", route("city.refresh", async (_req, _a, c) => {
    const { rows } = await c.query(
      "select id, uploaded_by as \"uploadedBy\", uploaded_at as \"uploadedAt\", file_name as \"fileName\", file_sha256 as \"fileSha256\", rows_in_file as \"rowsInFile\", matched, unmatched, has_contractor_column as \"hasContractorColumn\" from city_export_upload_log order by uploaded_at desc limit 100");
    return { body: { uploads: rows } };
  }));

  api.get("/city/export-uploads/:id", route("city.refresh", async (req, _a, c) => {
    const { rows } = await c.query(
      "select id, uploaded_by as \"uploadedBy\", uploaded_at as \"uploadedAt\", file_name as \"fileName\", file_sha256 as \"fileSha256\", rows_in_file as \"rowsInFile\", matched, unmatched, has_contractor_column as \"hasContractorColumn\", unmatched_rows as \"unmatchedRows\" from city_export_upload_log where id = $1", [idParam(req)]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    return { body: { upload: rows[0] } };
  }));

  api.post("/city/permits/:number/tag", route("city.refresh", async (req, _a, c) => {
    const body = (req.body ?? {}) as { tag?: unknown; note?: unknown; objectId?: unknown };
    if (typeof body.tag !== "string" || !(PERMIT_TAGS as readonly string[]).includes(body.tag)) throw new HttpError(400, "invalid", `tag is one of ${PERMIT_TAGS.join(", ")}.`);
    const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 300) : null;
    // Permit numbers repeat across rows. Without objectId the tag covers every row with the number; with it, only the row at that row's address.
    let addressKey: string | null = null;
    // The area the change is kept under is the one of the permit row's own region (the default region's row first when a number is in two).
    let region = deps.city.region;
    if (body.objectId !== undefined) {
      if (!Number.isSafeInteger(body.objectId)) throw new HttpError(400, "invalid", "objectId is the whole number of the row tagged.");
      const row = await c.query<{ address_key: string | null; region_key: string }>("select address_key, region_key from city_permit_private where permit_number = $1 and object_id = $2 order by (region_key = $3) desc, region_key limit 1", [req.params.number, body.objectId, deps.city.region]);
      if (!row.rows[0]) throw new HttpError(404, "not_found", "Not found.");
      addressKey = row.rows[0].address_key;
      region = row.rows[0].region_key;
    } else {
      const exists = await c.query<{ region_key: string }>("select region_key from city_permit_private where permit_number = $1 order by (region_key = $2) desc, region_key limit 1", [req.params.number, deps.city.region]);
      if (!exists.rows[0]) throw new HttpError(404, "not_found", "Not found.");
      region = exists.rows[0].region_key;
    }
    const { rows } = await c.query<{ id: string; created_by: string; created_at: Date }>(
      "insert into city_tag_change (company_id, area_id, permit_number, address_key, tag, note, created_by) values (app_company_id(), (select a.id from area a where a.company_id = app_company_id() and a.data_region_key = $5 order by a.name, a.id limit 1), $1, $2, $3, $4, app_user_id()) returning id, created_by, created_at",
      [req.params.number, addressKey, body.tag, note, region]);
    return { status: 201, body: { id: rows[0]!.id, permitNumber: req.params.number, tag: body.tag, by: rows[0]!.created_by, at: rows[0]!.created_at.toISOString() } };
  }));
}
