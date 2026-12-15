import type pg from "pg";

import { HttpError } from "./authorize";
import { type Tenant, withTenant } from "./db";
import { assertSource, type Box, type LayerSource, namedQueryUrl, type NamedSource, PUBLIC_SOURCES, wholeSource } from "./public-sources";

/**
 * The City permit store and the City parcel store: the refresh (A15c; plan 1.4i; docs/spec/permits-lead-source.md).
 *
 * - **A person starts every refresh.** Nothing here is scheduled: no timer, no schedule, no queue entry. A refresh runs only after an Owner or
 *   an Admin presses the button (POST /city/refresh) or resumes a failed run, and it runs inside that request's process, a page at a time.
 * - **The Sioux Falls layer is copied whole** (other regions: named fields only, public-sources.ts): every field it publishes is kept in `raw`, with a typed column for each field the app reads. 1,000 rows a
 *   page, an update by key (so the same layer twice gives the same rows), resumable from the run's `resume_offset`.
 * - **An outage keeps the stored copy.** A failed page marks the run failed with a reason and changes nothing already stored.
 * - **No phone number and no email address** is kept from a public source: a key that names one is dropped from the raw record.
 * - The stores are written only by the two SECURITY DEFINER functions of migration 051, each of which checks an active Owner/Admin and the
 *   caller's own running run. Rows are read only through the role-limited views (city-routes.ts).
 * - Nothing here is requested but by the run. Tests give `fetch` a recorded synthetic layer: no test calls the City.
 */

export type CityLayer = "permits" | "parcels";
export const CITY_LAYERS: readonly CityLayer[] = ["permits", "parcels"];
export const PAGE_SIZE = 1000;

/** The data region of the City's layers: today's permit and parcel layers are the City of Sioux Falls'. Named here beside the layer addresses, never a column default (A60a). */
export const CITY_REGION = "us-sd-sioux-falls";

export interface CityDeps {
  fetch: typeof fetch;
  /** The data region the layers below belong to (a key of data_region). */
  region: string;
  /** The layer's query endpoint, from CITY_PERMITS_LAYER_URL and CITY_PARCELS_LAYER_URL (Carson sets them; tests pass a synthetic address). */
  layers: Readonly<Record<CityLayer, string | undefined>>;
  /** The named-field sources of the other data regions (A60d), by region and layer. Only `region` below may be copied whole. */
  regions?: Record<string, Partial<Record<CityLayer, NamedSource>>>;
}

/** The source a region's layer is read from: the whole Sioux Falls layer from the settings addresses, a named source from the registry, else none. */
export function sourceOf(deps: CityDeps, region: string, layer: CityLayer): LayerSource | null {
  if (region === CITY_REGION) {
    const url = deps.layers[layer];
    return url ? wholeSource(CITY_REGION, url) : null;
  }
  const named = deps.regions?.[region]?.[layer];
  return named ? assertSource(region, named) : null;
}

export function cityDepsFromEnv(env: NodeJS.ProcessEnv = process.env, fetchImpl: typeof fetch = fetch): CityDeps {
  return { fetch: fetchImpl, region: CITY_REGION, layers: { permits: env.CITY_PERMITS_LAYER_URL, parcels: env.CITY_PARCELS_LAYER_URL }, regions: { ...PUBLIC_SOURCES } };
}

// ---------- mapping a feature to a row ----------

type Attrs = Record<string, unknown>;
export interface Feature {
  attributes?: Attrs;
  geometry?: { x?: number; y?: number; rings?: number[][][] } | null;
}

/**
 * A key that names a phone number or an email address, by whole name segment (split at underscores, hyphens and lower-to-upper case changes):
 * PHONE, OWNER_EMAIL, OwnerEmail and E_MAIL are dropped; CANCELLEDDATE and MOBILEHOME are kept.
 */
const CONTACT_WORDS = new Set(["phone", "email", "fax", "cell", "cellphone", "mobile", "mobilephone", "tel", "telephone"]);
export function isContactKey(key: string): boolean {
  const parts = key.split(/[^A-Za-z0-9]+|(?<=[a-z])(?=[A-Z])/).filter(Boolean).map((p) => p.toLowerCase());
  return parts.some((p, i) => CONTACT_WORDS.has(p) || (p === "e" && parts[i + 1] === "mail"));
}

/** The record as published, minus any key that names a phone number or an email address (none is taken from a public source). */
export function cleanRaw(attrs: Attrs): Attrs {
  return Object.fromEntries(Object.entries(attrs).filter(([k]) => !isContactKey(k)));
}

const pick = (attrs: Attrs, ...names: string[]): unknown => {
  const keys = new Map(Object.keys(attrs).map((k) => [k.toLowerCase(), k]));
  for (const n of names) {
    const k = keys.get(n.toLowerCase());
    if (k !== undefined && attrs[k] !== null && attrs[k] !== undefined && attrs[k] !== "") return attrs[k];
  }
  return null;
};
export const str = (v: unknown): string | null => (v === null || v === undefined ? null : String(v).trim() || null);
/**
 * A finite number, from a number or a string of digits (with an optional single point), and inside the column's bound (`limit`: the absolute value
 * must be below it); anything else (a blank, "0x10", a boolean, a value too large for its column) is null, and the raw value stays in raw.
 */
const num = (v: unknown, limit = Number.MAX_SAFE_INTEGER): number | null => {
  let n: number | null = null;
  if (typeof v === "number") n = Number.isFinite(v) ? v : null;
  else if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v)) n = Number(v);
  return n !== null && Number.isFinite(n) && Math.abs(n) < limit ? n : null;
};
/** A whole number of epoch milliseconds, or an id, as the layer sent it: a whole number, or a string of digits only. Anything else is null (the raw value stays in raw_dates). */
export const epoch = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isSafeInteger(v) ? v : null;
  if (typeof v === "string" && /^-?\d{1,16}$/.test(v)) {
    const n = Number(v);
    return Number.isSafeInteger(n) ? n : null;
  }
  return null;
};

const DATE_FIELDS: Array<{ column: "applied_ms" | "issued_ms" | "finalized_ms"; names: string[] }> = [
  // The layer's own names (docs/research/city-permits.md, MR-01): APPLYDATE, ISSUEDATE and FINALIZEDATE.
  { column: "applied_ms", names: ["APPLYDATE", "APPLIEDDATE"] },
  { column: "issued_ms", names: ["ISSUEDATE", "ISSUEDDATE"] },
  { column: "finalized_ms", names: ["FINALIZEDATE", "FINALIZEDDATE", "FINALDATE"] },
];

export interface PermitRow {
  permit_number: string | null;
  object_id: number;
  dwelling_units: number | null;
  permit_type: string | null;
  work_class: string | null;
  status: string | null;
  address: string | null;
  contractor_name: string | null;
  valuation: number | null;
  applied_ms: number | null;
  issued_ms: number | null;
  finalized_ms: number | null;
  raw_dates: Record<string, unknown>;
  lon: number | null;
  lat: number | null;
  raw: Attrs;
}

/** A permit row with only its key and raw record set: a named-field source fills the columns it has a field for. */
export const blankPermit = (objectId: number, raw: Attrs): PermitRow => ({
  permit_number: null, object_id: objectId, dwelling_units: null, permit_type: null, work_class: null, status: null, address: null, contractor_name: null,
  valuation: null, applied_ms: null, issued_ms: null, finalized_ms: null, raw_dates: {}, lon: null, lat: null, raw,
});

/** A permit feature to its row, or null when it has no permit number (the key). */
export function mapPermit(f: Feature): PermitRow | null {
  const a = f.attributes ?? {};
  // The key is the layer's OBJECTID: a permit number can repeat (MR-08).
  const objectId = epoch(pick(a, "OBJECTID"));
  if (objectId === null) return null;
  const number = str(pick(a, "PERMITNUMBER", "PERMIT_NUMBER", "PERMITNO"));
  const shortNumber = number !== null && number.length <= 80 ? number : null; // longer than the column: the raw record keeps it
  const dates: Record<string, unknown> = {};
  const cols: Record<string, number | null> = { applied_ms: null, issued_ms: null, finalized_ms: null };
  for (const d of DATE_FIELDS) {
    const v = pick(a, ...d.names);
    if (v !== null) dates[d.names[0]!] = v;
    cols[d.column] = epoch(v);
  }
  const g = f.geometry;
  return {
    permit_number: shortNumber,
    object_id: objectId,
    dwelling_units: num(pick(a, "DwellingUnits"), 1e6), // numeric(8,2)
    permit_type: str(pick(a, "PERMITTYPE")),
    work_class: str(pick(a, "WORKCLASS")),
    status: str(pick(a, "PERMITSTATUS", "STATUS")),
    address: str(pick(a, "MAINADDRESS", "ADDRESS")),
    contractor_name: str(pick(a, "contractor_name", "CONTRACTORNAME")),
    valuation: num(pick(a, "VALUATION"), 1e12), // numeric(14,2)
    applied_ms: cols.applied_ms ?? null,
    issued_ms: cols.issued_ms ?? null,
    finalized_ms: cols.finalized_ms ?? null,
    raw_dates: dates,
    lon: g && typeof g.x === "number" ? g.x : null,
    lat: g && typeof g.y === "number" ? g.y : null,
    raw: cleanRaw(a),
  };
}

export interface ParcelRow {
  parcel_id: string | null;
  object_id: number;
  county_id: string | null;
  county: string | null;
  legal: string | null;
  form_signedby: string | null;
  form_comments: string | null;
  address: string | null;
  owner_name1: string | null;
  owner_name2: string | null;
  own_address: string | null;
  own_city: string | null;
  own_state: string | null;
  own_zip: string | null;
  own_zip2: string | null;
  owner_occ_status: string | null;
  outline: string | null;
  raw: Attrs;
}

const area = (ring: number[][]): number => {
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) s += ring[i]![0]! * ring[i + 1]![1]! - ring[i + 1]![0]! * ring[i]![1]!;
  return s / 2;
};

/** ArcGIS rings to a GeoJSON multipolygon: a clockwise ring is an outer ring, a counter-clockwise ring is a hole in the last outer ring. */
export function ringsToGeoJson(rings: number[][][] | undefined): string | null {
  if (!rings || rings.length === 0) return null;
  const polygons: number[][][][] = [];
  for (const ring of rings) {
    if (ring.length < 4) continue;
    if (area(ring) <= 0 || polygons.length === 0) polygons.push([ring]);
    else polygons[polygons.length - 1]!.push(ring);
  }
  return polygons.length ? JSON.stringify({ type: "MultiPolygon", coordinates: polygons }) : null;
}

/** A parcel row with only its key and raw record set (the mailing columns stay null: a named-field source never keeps them). */
export const blankParcel = (objectId: number, raw: Attrs): ParcelRow => ({
  parcel_id: null, object_id: objectId, county_id: null, county: null, legal: null, form_signedby: null, form_comments: null, address: null, owner_name1: null,
  owner_name2: null, own_address: null, own_city: null, own_state: null, own_zip: null, own_zip2: null, owner_occ_status: null, outline: null, raw,
});

export function mapParcel(f: Feature): ParcelRow | null {
  const a = f.attributes ?? {};
    // The key is the layer's OBJECTID; the TAG can repeat.
  const objectId = epoch(pick(a, "OBJECTID"));
  if (objectId === null) return null;
  return {
    parcel_id: ((t) => (t !== null && t.length <= 80 ? t : null))(str(pick(a, "TAG"))),
    object_id: objectId,
    county_id: str(pick(a, "COUNTYID")),
    county: str(pick(a, "COUNTY")),
    legal: str(pick(a, "LEGAL")),
    form_signedby: str(pick(a, "FORM_SIGNEDBY")),
    form_comments: str(pick(a, "FORM_COMMENTS")),
    // No address field is recorded for the parcel layer; one is kept if the layer publishes it under a common name.
    address: str(pick(a, "MAINADDRESS", "ADDRESS", "SITEADDRESS", "PROPADDRESS")),
    owner_name1: str(pick(a, "OWNNAME1")),
    owner_name2: str(pick(a, "OWNNAME2")),
    own_address: str(pick(a, "OWNADDRESS")),
    own_city: str(pick(a, "OWNCITY")),
    own_state: str(pick(a, "OWNSTATE")),
    own_zip: str(pick(a, "OWNZIP")),
    own_zip2: str(pick(a, "OWNZIP2")),
    owner_occ_status: str(pick(a, "OWNEROCCSTATUS")),
    outline: ringsToGeoJson(f.geometry?.rings),
    raw: cleanRaw(a),
  };
}

// ---------- talking to the layer ----------

export class CityUnavailable extends Error {}

/** The layer's "data as of" day: its last edit date when it says one, else the day it was read. */
export function asOfDay(meta: unknown, readAt: Date): string {
  const edited = (meta as { editingInfo?: { lastEditDate?: unknown; dataLastEditDate?: unknown } } | null)?.editingInfo;
  const ms = num(edited?.dataLastEditDate ?? edited?.lastEditDate);
  return new Date(ms ?? readAt.getTime()).toISOString().slice(0, 10);
}

export async function getJson(deps: CityDeps, url: string): Promise<any> {
  let res: Response;
  try {
    res = await deps.fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(60_000) });
  } catch (e) {
    throw new CityUnavailable(`the City did not answer (${(e as Error).message.slice(0, 120)})`);
  }
  if (!res.ok) throw new CityUnavailable(`the City answered ${res.status}`);
  let body: any;
  try {
    body = await res.json();
  } catch {
    throw new CityUnavailable("the City's answer was not readable");
  }
  if (body && typeof body === "object" && body.error) throw new CityUnavailable(`the City's service reported an error (${String(body.error.code ?? "")})`);
  return body;
}

/** One page, in OBJECTID order. A resume asks for OBJECTID greater than the last one stored, so an edit between a failure and the resume cannot skip or repeat a row. */
const queryUrl = (base: string, after: number | null): string => {
  const u = new URL(base.replace(/\/+$/, "") + "/query");
  u.search = new URLSearchParams({
    where: after === null ? "1=1" : `OBJECTID > ${after}`, outFields: "*", returnGeometry: "true", outSR: "4326", f: "json", orderByFields: "OBJECTID",
    resultRecordCount: String(PAGE_SIZE),
  }).toString();
  return u.toString();
};
const metaUrl = (base: string): string => `${base.replace(/\/+$/, "")}?f=json`;

// ---------- the run ----------

export interface RunRow {
  id: string;
  layer: CityLayer;
  state: "running" | "done" | "failed";
  pages: number;
  rowsRead: number;
  rowsNew: number;
  rowsChanged: number;
  resumeOffset: number;
  resumeAfter: string | null;
  dataAsOf: string | null;
  startedAt: string;
  finishedAt: string | null;
  failure: string | null;
  startedBy: string;
  resumedBy: string | null;
  resumedAt: string | null;
}

export const RUN_COLS = `id, layer, state, pages, rows_read as "rowsRead", rows_new as "rowsNew", rows_changed as "rowsChanged", resume_offset as "resumeOffset", resume_after::text as "resumeAfter",
  to_char(data_as_of, 'YYYY-MM-DD') as "dataAsOf", started_at as "startedAt", finished_at as "finishedAt", failure, started_by as "startedBy", resumed_by as "resumedBy", resumed_at as "resumedAt"`;

/** Runs this process is driving now, so a "running" row nobody drives (the server restarted) can be resumed. */
const driving = new Map<string, Promise<void>>();
export const isDriving = (runId: string): boolean => driving.has(runId);
/** Tests: wait until every refresh this process started has stopped. */
export const settleCityRuns = async (): Promise<void> => {
  await Promise.allSettled([...driving.values()]);
};

const failedWords = (reason: string): string => reason.slice(0, 480);

/**
 * Starts a run for the layer of a data region (the default is `deps.region`): refused when the region has no source for it, when another region's
 * name is no area of the company's, or when a run of the layer is already running. Returns the new run.
 */
export async function startRun(c: pg.PoolClient, deps: CityDeps, layer: CityLayer, region: string = deps.region): Promise<RunRow> {
  if (!sourceOf(deps, region, layer)) {
    throw new HttpError(409, "not_configured", region === CITY_REGION
      ? `The City's ${layer} layer address is not set (CITY_${layer.toUpperCase()}_LAYER_URL).`
      : `No ${layer} source is set for the region ${region}.`);
  }
  if (region !== deps.region) {
    const named = await c.query("select 1 from area where company_id = app_company_id() and data_region_key = $1 limit 1", [region]);
    if (!named.rows[0]) throw new HttpError(409, "not_configured", `No area of this company names the region ${region}.`);
  }
  const running = await c.query<{ id: string }>("select id from city_refresh_run where layer = $1 and region_key = $2 and state = 'running'", [layer, region]);
  if (running.rows[0]) throw new HttpError(409, "already_running", `A ${layer} refresh is already running.`, { runId: running.rows[0].id });
  const { rows } = await c.query<RunRow>(`insert into city_refresh_run (company_id, layer, region_key, area_id, started_by)
     values (app_company_id(), $1, $2, (select a.id from area a where a.company_id = app_company_id() and a.data_region_key = $2 order by a.name, a.id limit 1), app_user_id())
     returning ${RUN_COLS}`,
    [layer, region],
  );
  return rows[0]!;
}

/** Drives a running run from its resume point to the end or to the first failure, one tenant transaction a page. */
export function driveRun(db: pg.Pool, deps: CityDeps, tenant: Tenant, runId: string): Promise<void> {
  const existing = driving.get(runId);
  if (existing) return existing;
  const p = (async () => {
    try {
      await drive(db, deps, tenant, runId);
    } finally {
      driving.delete(runId);
    }
  })();
  driving.set(runId, p);
  return p;
}

async function drive(db: pg.Pool, deps: CityDeps, tenant: Tenant, runId: string): Promise<void> {
  const run = await withTenant(db, tenant, async (c) => (await c.query<{ layer: CityLayer; region: string; offset: number; after: string | null; state: string }>("select layer, region_key as region, resume_offset as offset, resume_after::text as after, state from city_refresh_run where id = $1", [runId])).rows[0]);
  if (!run || run.state !== "running") return;
  try {
    const source = sourceOf(deps, run.region, run.layer);
    if (!source) throw new CityUnavailable("the layer address is not set");
    // The region's box, read from the database, only for a source that is cut to it; no box means no request, never an unbounded one.
    const box: Box | null = source.kind === "named" && source.inBox
      ? await withTenant(db, tenant, async (c) => (await c.query<Box>("select st_xmin(bbox) as west, st_ymin(bbox) as south, st_xmax(bbox) as east, st_ymax(bbox) as north from data_region where key = $1", [run.region])).rows[0] ?? null)
      : null;
    if (source.kind === "named" && source.inBox && box === null) throw new CityUnavailable("the region's box is not known");
    const asOf = asOfDay(await getJson(deps, metaUrl(source.url)), new Date());
    let offset = run.offset;
    let after = run.after === null ? null : Number(run.after);
    for (;;) {
      const body = await getJson(deps, source.kind === "whole" ? queryUrl(source.url, after) : namedQueryUrl(source, after, box, PAGE_SIZE));
      const features: Feature[] = Array.isArray(body?.features) ? body.features : [];
      const map = source.kind === "named" ? source.map : run.layer === "permits" ? mapPermit : mapParcel;
      const rows = features.map((f) => map(f)).filter((r) => r !== null);
      const last = rows.reduce((m, r) => Math.max(m, r!.object_id), Number.NEGATIVE_INFINITY);
      // A named source (another region's layer) ends only on an empty page: a short page without exceededTransferLimit never ends the run, so the
      // end-of-run delete of unseen rows (city_finish_page) cannot fire early. The Sioux Falls whole-layer rule is unchanged.
      const done = features.length === 0 || (source.kind === "whole" && features.length < PAGE_SIZE && body?.exceededTransferLimit !== true);
      const fn = run.layer === "permits" ? "city_store_permit_page" : "city_store_parcel_page";
      if (!done && !(last > (after ?? Number.NEGATIVE_INFINITY))) throw new CityUnavailable("a page of the layer has no OBJECTID past the last one stored");
      await withTenant(db, tenant, (c) => c.query(`select * from ${fn}($1, $2::jsonb, $3, $4, $5::date)`, [runId, JSON.stringify(rows), offset + features.length, done, asOf]));
      if (done) return;
      offset += features.length;
      after = last;
    }
  } catch (error) {
    // The stored copy stays as it was: a page that did not commit changed nothing, and the pages before it are kept for the resume.
    const reason = error instanceof CityUnavailable ? error.message : `the refresh stopped (${(error as Error).message})`;
    await withTenant(db, tenant, (c) => c.query("update city_refresh_run set state = 'failed', failure = $2 where id = $1 and state = 'running'", [runId, failedWords(reason)])).catch(() => undefined);
  }
}
