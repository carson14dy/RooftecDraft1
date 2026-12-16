import { createHmac, timingSafeEqual } from "node:crypto";

import {
  addressMatches, ADDRESS_NO_MATCH, PARCEL_MISMATCH, statusBehind, streetAskWord, streetNameWord, canonicalJson, CITY_UNAVAILABLE, cityStatusToState, hasPermitSource, isIsoDay, judgeCandidate, layerDay, NO_CITY_RECORD, NO_PERMIT_SOURCE, OUTSIDE_EXTENT,
  type PermitCityField, permitDefaultByAddress, type PermitDifference, permitDifferences, type PermitState, ROOF_AGE_WORDS, type SavedPermitFields,
} from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { obj } from "./agreements";
import type { Auth } from "./auth";
import { type Actor, type Action, HttpError } from "./authorize";
import { CITY_REGION, CityUnavailable, type CityDeps, getJson, mapPermit, type PermitRow as MappedPermit } from "./city-data";
import { creditOf, day, type PermitDb, PERMIT_COLS as CITY_COLS, permitView as cityPermitView, provenance, regionExtent, roofAgeOf, tagsFor } from "./city-routes";
import { type Handler, idParam } from "./http";
import { keyReused } from "./job-documents";
import { assertGcScope } from "./job-scope";
import { headPermit, PERMIT_COLS, type PermitRow, permitNames, permitView, keyLock } from "./production";
import { idempotency } from "./quotes";
import { sha256Hex } from "./quote-pdf";
import { assertSource, layerZoneOf, type NamedSource, permitAuthorityOf, permitsSourceOf, PUBLIC_SOURCES } from "./public-sources";

/**
 * The permit lookup and the roof history (A15d; plan 1.4g, 1.4i; docs/spec/permits-lead-source.md).
 *
 * - The lookup for one job reads the stored copy first and then, on the person's press and only then, asks the City for that one permit (a named
 *   field list, one permit number or one street number). Nothing here runs on a timer or a queue: every call is a request from a person.
 * - A lookup saves nothing. "Use these" saves the values the result held, with a source line for each ("From the City, <date>, confirmed by <name>"),
 *   and what was saved names who pressed it and when (the new permit record's author and time). The values come from a signed result token, so a
 *   value the server did not read cannot be saved as "from the City".
 * - "Check all open permits" runs the lookup for every open job that has a permit number and lists the changes; it saves nothing. "Use all" saves
 *   each change as its own permit record with its own source line.
 * - The Owner, an Admin and the General contractor run the lookup and confirm (permit.record); the Project manager and Sales are refused (they read
 *   the saved record). The database repeats it where it writes (permit_guard). No owner name, mailing address or contractor name is read here.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const TOKEN_TTL_MS = 60 * 60 * 1000;
const NUMBER = /^[A-Za-z0-9][A-Za-z0-9 _./-]{0,79}$/;
const STREET_NOT_ASKABLE = "This address cannot be asked of the City by name. Enter the permit number.";
const NO_NUMBER_RECORD = "No permit with that number in the City's data";

// ---------- the signed result ----------

interface Result {
  v: 1;
  c: string;
  p: string;
  /** The permit record this result was read against: a save is refused when the job's record has moved since. */
  head: string | null;
  exp: number;
  source: "stored" | "city";
  objectId: number;
  permitNumber: string | null;
  status: PermitState;
  appliedOn: string | null;
  issuedOn: string | null;
  finaledOn: string | null;
  /** The day the City data is from. */
  on: string;
}

const keyOf = (auth: Auth): string => {
  const secret = (auth.options as { secret?: string }).secret;
  if (!secret) throw new HttpError(500, "internal", "The server has no signing secret.");
  return secret;
};
const sign = (secret: string, body: string): string => createHmac("sha256", secret).update(`permit-lookup:${body}`).digest("base64url");
const seal = (secret: string, r: Result): string => {
  const body = Buffer.from(JSON.stringify(r)).toString("base64url");
  return `${body}.${sign(secret, body)}`;
};
function unseal(secret: string, token: unknown, now: number): Result {
  const bad = () => new HttpError(400, "invalid", "This result is not one the lookup gave, or it has expired. Look the permit up again.");
  if (typeof token !== "string" || token.length > 4000) throw bad();
  const [body, mac, extra] = token.split(".");
  if (!body || !mac || extra !== undefined) throw bad();
  const want = Buffer.from(sign(secret, body));
  const got = Buffer.from(mac);
  if (want.length !== got.length || !timingSafeEqual(want, got)) throw bad();
  let r: Result;
  try {
    r = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Result;
  } catch {
    throw bad();
  }
  if (r.v !== 1 || typeof r.exp !== "number" || r.exp < now) throw bad();
  return r;
}

// ---------- the job ----------

interface Job {
  id: string;
  jobNumber: number;
  status: string;
  line: string | null;
  city: string | null;
  state: string | null;
  point: { lat: number; lon: number } | null;
  /** The data region of the job's area (area.data_region_key); null when the job has no area or its area names none (the stored reads stay unscoped). */
  region: string | null;
  /** The property is a sample (migration 310): it never joins to a real permit, by address or by point. */
  sample: boolean;
}

async function jobOf(c: pg.PoolClient, projectId: string): Promise<Job> {
  const { rows } = await c.query<{ id: string; job_number: number; status: string; address_line: string | null; city: string | null; state: string | null; lat: number | null; lon: number | null; region: string | null; sample: boolean }>(
    `select p.id, p.job_number, p.status, pr.address_line, pr.city, pr.state, st_y(pr.location::geometry) as lat, st_x(pr.location::geometry) as lon, pr.sample,
            (select ar.data_region_key from area ar where ar.id = p.area_id) as region
       from project p join property pr on pr.id = p.property_id where p.id = $1`,
    [projectId],
  );
  const r = rows[0];
  if (!r) throw new HttpError(404, "not_found", "Not found.");
  return { id: r.id, jobNumber: r.job_number, status: r.status, line: r.address_line, city: r.city, state: r.state, point: r.lat !== null && r.lon !== null ? { lat: r.lat, lon: r.lon } : null, region: r.region, sample: r.sample };
}

/**
 * What the City is asked, by address: the street number and one word of the street's name, both plain A to Z and 0 to 9 (an odd character, a very long
 * line or no name word is not asked). The City's own spelling of South or Avenue is unknown, so the direction and the suffix are not in the question;
 * addressMatches judges what comes back.
 */
const askOf = (line: string | null): { house: string; word: string } | null => {
  const house = houseNumber(line);
  const word = streetAskWord(line);
  return house && word && (line ?? "").length <= 80 && /^[A-Z0-9-]{1,20}$/.test(house) && /^[A-Z0-9]{1,40}$/.test(word) ? { house, word } : null;
};
const houseNumber = (line: string | null): string | null => /^\s*(\d[\dA-Za-z-]*)\s/.exec(line ?? "")?.[1]?.toUpperCase() ?? null;

// ---------- reading the stored copy and the City ----------

const NO_AREA_PERMITS_SOURCE = "This job's area has no permit source yet, so nothing was asked of a City. The stored copy for this job's area was read.";
export const CITY_FIELDS = "OBJECTID,PERMITNUMBER,PERMITTYPE,PERMITSTATUS,WORKCLASS,APPLYDATE,ISSUEDATE,FINALIZEDATE,VALUATION,DwellingUnits,MAINADDRESS";

type Source = "stored" | "city";
interface Row {
  source: Source;
  db: PermitDb;
}

type By = { number: string } | { house: string; word: string | null; ask: { house: string; word: string } | null };

async function storedRows(c: pg.PoolClient, by: By, region: string | null): Promise<PermitDb[]> {
  const regions = region === null ? null : [region];
  if ("number" in by) return (await c.query<PermitDb>(`select ${CITY_COLS} from city_permit_facts where permit_number = $1 and ($2::text[] is null or region_key = any($2)) order by object_id`, [by.number, regions])).rows;
  // The street's name word is in the question to the database too, so the house number alone cannot fill the page; a street whose word has a letter the store's key drops is read by house number.
  const word = by.word !== null && /^[A-Za-z0-9]+$/.test(by.word) ? by.word.toLowerCase() : null;
  return (await c.query<PermitDb>(
    `select ${CITY_COLS} from city_permit_facts where address_key like $1 || ' %' and ($2::text is null or strpos(address_key, $2) > 0) and ($3::text[] is null or region_key = any($3)) order by issued_ms desc nulls last, object_id limit 3000`,
    [by.house.toLowerCase(), word, regions],
  )).rows;
}

/** A mapped permit as the stored copy's row, read live: nothing about it is saved until a person presses "Use these". */
function liveRow(m: MappedPermit, readOn: string, sourceLine: string, region: string): PermitDb {
  return {
    object_id: String(m.object_id), permit_number: m.permit_number, permit_type: m.permit_type, work_class: m.work_class, status: m.status, address: m.address,
    valuation: m.valuation === null ? null : String(m.valuation), dwelling_units: m.dwelling_units === null ? null : String(m.dwelling_units),
    applied_ms: m.applied_ms === null ? null : String(m.applied_ms), issued_ms: m.issued_ms === null ? null : String(m.issued_ms), finalized_ms: m.finalized_ms === null ? null : String(m.finalized_ms),
    lat: m.lat, lon: m.lon, description: null, description_source: null, read_at: new Date(), data_as_of: readOn, source_line: sourceLine, region_key: region,
    raw_dates: m.raw_dates ?? null,
  };
}

const quote = (s: string) => s.replace(/'/g, "''");

/** Asks the City for one permit number, or for the permits at one street number. Named fields only, never the whole record. */
async function cityRows(deps: CityDeps, by: By, readOn: string): Promise<PermitDb[]> {
  const base = deps.layers.permits;
  if (!base) throw new CityUnavailable("the permits layer address is not set");
  // By address the street is in the question (a house number alone matches the whole city and would pass the page limit); a street with an odd character is not asked.
  if (!("number" in by) && by.ask === null) throw new CityUnavailable("this street cannot be asked by name");
  const where = "number" in by ? `PERMITNUMBER = '${quote(by.number)}'` : `UPPER(MAINADDRESS) LIKE '${by.ask!.house} %' AND UPPER(MAINADDRESS) LIKE '%${by.ask!.word}%'`;
  const u = new URL(`${base.replace(/\/+$/, "")}/query`);
  u.search = new URLSearchParams({ where, outFields: CITY_FIELDS, returnGeometry: "true", outSR: "4326", f: "json", resultRecordCount: "200" }).toString();
  const body = await getJson(deps, u.toString());
  // More than one page: the job's own permit may be on the next one, so this is no answer.
  if (body?.exceededTransferLimit === true) throw new CityUnavailable("the City's answer was longer than one page");
  const features: unknown[] = Array.isArray(body?.features) ? body.features : [];
  const out: PermitDb[] = [];
  for (const f of features) {
    const m = mapPermit(f as never);
    if (!m) continue;
    out.push(liveRow(m, readOn, `City of Sioux Falls Building Permits layer, read ${readOn} (one permit, asked on a person's request)`, CITY_REGION));
  }
  return out;
}

/**
 * The same ask of another region's own permits source (A60e): that source's address, its named fields only (never outFields=*), its own service filter
 * AND the one permit number or street, and its own mapper. Never the Sioux Falls address.
 */
async function regionRows(deps: CityDeps, region: string, source: NamedSource, by: By, readOn: string): Promise<PermitDb[]> {
  assertSource(region, source);
  const ask = source.askFields;
  if (!ask) throw new CityUnavailable("this source cannot be asked for one permit");
  if (!("number" in by) && by.ask === null) throw new CityUnavailable("this street cannot be asked by name");
  const one = "number" in by ? `${ask.number} = '${quote(by.number)}'` : `UPPER(${ask.address}) LIKE '${by.ask!.house} %' AND UPPER(${ask.address}) LIKE '%${by.ask!.word}%'`;
  const where = source.where ? `(${source.where}) AND ${one}` : one;
  const u = new URL(`${source.url.replace(/\/+$/, "")}/query`);
  u.search = new URLSearchParams({ where, outFields: source.fields.join(","), returnGeometry: "true", outSR: "4326", f: "json", resultRecordCount: "200" }).toString();
  const body = await getJson(deps, u.toString());
  if (body?.exceededTransferLimit === true) throw new CityUnavailable("the answer was longer than one page");
  const features: unknown[] = Array.isArray(body?.features) ? body.features : [];
  const authority = source.authority ?? source.credit;
  const out: PermitDb[] = [];
  for (const f of features) {
    const m = source.map(f as never) as MappedPermit | null;
    if (!m) continue;
    out.push(liveRow(m, readOn, `${authority} permits layer, read ${readOn} (one permit, asked on a person's request)`, region));
  }
  return out;
}

// ---------- judging and describing a result ----------

const savedFields = (p: PermitRow | null): SavedPermitFields => ({ permitNumber: p?.permit_number ?? null, status: p?.status ?? null, appliedOn: p?.applied_on ?? null, issuedOn: p?.issued_on ?? null, finaledOn: p?.finaled_on ?? null });

const dayOf = (ms: string | null, zone?: string): string | null => layerDay(ms === null ? null : Number(ms), zone)?.day ?? null;

/** What a result would write on the record: the signed state, and the three days (the finaled day only when the City published one). */
function proposedOf(r: PermitDb): SavedPermitFields | null {
  const status = cityStatusToState(r.status);
  if (status === null) return null;
  const zone = layerZoneOf(r.region_key);
  return { permitNumber: r.permit_number, status, appliedOn: dayOf(r.applied_ms, zone), issuedOn: dayOf(r.issued_ms, zone), finaledOn: dayOf(r.finalized_ms, zone) };
}

interface Judged {
  row: Row;
  usable: boolean;
  refusal: string | null;
  flags: string[];
  proposed: SavedPermitFields | null;
  token: string | null;
}

async function judge(c: pg.PoolClient, secret: string, actor: Actor, job: Job, head: PermitRow | null, rows: Row[], now: number): Promise<Judged[]> {
  const out: Judged[] = [];
  // A region other than Sioux Falls is judged against its own box, never the Sioux Falls one (A60e).
  const extent = await regionExtent(c, job.region);
  for (const row of rows) {
    const r = row.db;
    const point = r.lat !== null && r.lon !== null ? { lat: r.lat, lon: r.lon } : null;
    const parcel = job.point && point
      ? ((await c.query<{ p: "same" | "different" | "unknown" }>("select city_same_parcel($1, $2, $3, $4) as p", [job.point.lon, job.point.lat, point.lon, point.lat])).rows[0]?.p ?? "unknown")
      : "unknown";
    const verdict = judgeCandidate({ jobAddress: job.line, permitAddress: r.address, permitPoint: point, parcel, status: r.status, extent });
    const proposed = verdict.usable ? proposedOf(r) : null;
    const flags = [...verdict.flags];
    if (cityStatusToState(r.status) === "completed" && layerDay(r.finalized_ms === null ? null : Number(r.finalized_ms), layerZoneOf(r.region_key)) === null) flags.push("No finalize date: the issue date is shown");
    let token: string | null = null;
    if (verdict.usable && proposed && proposed.status !== null) {
      token = seal(secret, {
        v: 1, c: actor.companyId, p: job.id, head: head?.id ?? null, exp: now + TOKEN_TTL_MS, source: row.source, objectId: Number(r.object_id), permitNumber: proposed.permitNumber,
        status: proposed.status as PermitState, appliedOn: proposed.appliedOn, issuedOn: proposed.issuedOn, finaledOn: proposed.finaledOn, on: day(r.data_as_of),
      });
    }
    out.push({ row, usable: verdict.usable, refusal: verdict.refusal, flags, proposed, token });
  }
  return out;
}

async function describe(c: pg.PoolClient, judged: Judged[], head: PermitRow | null) {
  const tags = await tagsFor(c, judged.map((j) => j.row.db));
  return judged.map((j, n) => {
    const view = cityPermitView(j.row.db, tags(j.row.db), false);
    const changes: PermitDifference[] = j.proposed ? permitDifferences(savedFields(head), j.proposed) : [];
    return {
      n: n + 1,
      source: j.row.source,
      ...view,
      // The signed state the City's word maps to; null when the word is no state.
      savedAs: cityStatusToState(j.row.db.status),
      usable: j.usable,
      refusal: j.refusal,
      flags: [...j.flags],
      changes,
      token: j.token,
    };
  });
}

// ---------- the lookup ----------

interface Lookup {
  state: "no_permit_source" | "unavailable" | "unaskable" | "none" | "found" | "several";
  message: string | null;
  cityNote: string | null;
  /** Set when the street cannot be asked of the City by name (the stored copy was still read). */
  askNote?: string | null;
  results: Awaited<ReturnType<typeof describe>>;
  judged: Judged[];
}

/** Stored copy first; then, when `askCity`, the City for that one permit. Merged by the layer's OBJECTID, the City's fresh row winning. Saves nothing. */
async function lookup(c: pg.PoolClient, deps: CityDeps, secret: string, actor: Actor, job: Job, head: PermitRow | null, number: string | null, askCity: boolean, now: Date): Promise<Lookup> {
  const empty: Pick<Lookup, "results" | "judged"> = { results: [], judged: [] };
  // A job whose data region has a permits source of its own (Missoula) has a permit source, whatever its city text; else the Sioux Falls address rule.
  const live = permitsSourceOf(job.region, deps.regions ?? PUBLIC_SOURCES);
  if (!hasPermitSource({ city: job.city, state: job.state }, live !== null)) return { state: "no_permit_source", message: NO_PERMIT_SOURCE, cityNote: null, ...empty };
  // A sample property never joins to a real City permit, by address or by number: nothing stored is read and the City is not asked.
  if (job.sample) return { state: "none", message: number === null ? NO_CITY_RECORD : NO_NUMBER_RECORD, cityNote: null, ...empty };
  const by: By | null = number !== null ? { number } : ((h) => (h ? { house: h, word: streetNameWord(job.line), ask: askOf(job.line) } : null))(houseNumber(job.line));
  if (by === null) return { state: "none", message: NO_CITY_RECORD, cityNote: null, ...empty };
  const readOn = now.toISOString().slice(0, 10);
  // Keyed by region and OBJECTID: two regions' layers can number a permit the same.
  const mergeKey = (r: PermitDb) => `${r.region_key ?? CITY_REGION}:${r.object_id}`;
  const merged = new Map<string, Row>();
  for (const r of await storedRows(c, by, job.region)) merged.set(mergeKey(r), { source: "stored", db: r });
  let cityNote: string | null = null;
  let askNote: string | null = null;
  // The live ask is the job's own region's: Sioux Falls asks its layer as it always did; another region asks its own permits source; a region with none
  // reads its stored copy only and says so (nothing is fetched, and never the Sioux Falls layer).
  if (askCity && job.region !== null && job.region !== CITY_REGION && live === null) askNote = NO_AREA_PERMITS_SOURCE;
  else if (askCity && !("number" in by) && by.ask === null) askNote = STREET_NOT_ASKABLE;
  else if (askCity) {
    try {
      const fresh = live !== null && job.region !== null && job.region !== CITY_REGION ? await regionRows(deps, job.region, live, by, readOn) : await cityRows(deps, by, readOn);
      for (const r of fresh) merged.set(mergeKey(r), { source: "city", db: r });
    } catch (e) {
      if (!(e instanceof CityUnavailable)) throw e;
      cityNote = CITY_UNAVAILABLE;
    }
  }
  // By address, only a row at the job's address is a result; by number, every row with the number comes back and a row elsewhere is refused.
  let rows = [...merged.values()];
  if (number === null) rows = rows.filter((r) => addressMatches(job.line, r.db.address));
  if (rows.length === 0) {
    if (cityNote) return { state: "unavailable", message: CITY_UNAVAILABLE, cityNote, ...empty };
    if (askNote) return { state: "unaskable", message: askNote, cityNote: null, askNote, ...empty };
    return { state: "none", message: number === null ? NO_CITY_RECORD : NO_NUMBER_RECORD, cityNote: null, ...empty };
  }
  const judged = await judge(c, secret, actor, job, head, rows, now.getTime());
  return { state: judged.length === 1 ? "found" : "several", message: null, cityNote, askNote, results: await describe(c, judged, head), judged };
}

// ---------- saving ----------

type Sources = Partial<Record<PermitCityField, { on: string; confirmedBy: string }>>;

/** The next permit record: the current one with the City's values on it, each City value with its source line; other fields stay as they were. */
async function saveResult(c: pg.PoolClient, actor: Actor, r: Result, key: string): Promise<PermitRow> {
  if (r.c !== actor.companyId) throw new HttpError(400, "invalid", "This result is not for this company.");
  await keyLock(c, key);
  const requestSha256 = sha256Hex(canonicalJson({ projectId: r.p, result: r }));
  const replay = await c.query<PermitRow & { request_sha256: string; project_id: string }>(`select ${PERMIT_COLS}, p.request_sha256, p.project_id from permit p where p.idempotency_key = $1`, [key]);
  if (replay.rows[0]) {
    if (replay.rows[0].request_sha256 !== requestSha256 || replay.rows[0].project_id !== r.p) throw keyReused();
    return replay.rows[0];
  }
  const job = await jobOf(c, r.p);
  const prior = await headPermit(c, r.p);
  if ((prior?.id ?? null) !== r.head) throw new HttpError(409, "permit_moved", "The permit record changed since this result was read; look it up again.", { currentPermitId: prior?.id ?? null });
  const defaults = permitDefaultByAddress({ city: job.city, state: job.state });
  // A lookup never moves a permit backwards: a City status behind the saved one leaves the saved status (and its source) as it was.
  const behind = statusBehind(prior?.status ?? null, r.status);
  const next = {
    permitNumber: r.permitNumber ?? prior?.permit_number ?? null,
    status: behind ? prior!.status! : r.status,
    appliedOn: r.appliedOn ?? prior?.applied_on ?? null,
    issuedOn: r.issuedOn ?? prior?.issued_on ?? null,
    finaledOn: r.finaledOn ?? prior?.finaled_on ?? null,
  };
  for (const d of [next.appliedOn, next.issuedOn, next.finaledOn]) if (d !== null && !isIsoDay(d)) throw new HttpError(400, "invalid", "This result holds a day that is not a calendar day.");
  // Each value the City gave keeps its source line; a value the City left blank keeps the one it had.
  const sources: Sources = {};
  const kept = (field: PermitCityField, now: string | null, was: string | null) => {
    if (prior?.sources[field] && now !== null && was === now) sources[field] = prior.sources[field];
  };
  kept("permitNumber", next.permitNumber, prior?.permit_number ?? null);
  kept("status", next.status, prior?.status ?? null);
  kept("appliedOn", next.appliedOn, prior?.applied_on ?? null);
  kept("issuedOn", next.issuedOn, prior?.issued_on ?? null);
  kept("finaledOn", next.finaledOn, prior?.finaled_on ?? null);
  const from = { on: r.on, confirmedBy: actor.userId };
  if (r.permitNumber !== null) sources.permitNumber = from;
  if (!behind) sources.status = from;
  if (r.appliedOn !== null) sources.appliedOn = from;
  if (r.issuedOn !== null) sources.issuedOn = from;
  if (r.finaledOn !== null) sources.finaledOn = from;
  const { rows } = await c.query<PermitRow>(
    `insert into permit (company_id, project_id, permit_required, no_permit_reason, status, authority, permit_number, fee_cents, card_fee_cents,
                         applied_on, issued_on, finaled_on, inspections, posted_card_photo_id, file_ids, sources, supersedes_id, idempotency_key, request_sha256)
     values (app_company_id(), $1, 'yes', null, $2, $3, $4, $5::bigint, $6::bigint, $7::date, $8::date, $9::date, $10::jsonb, $11, $12::uuid[], $13::jsonb, $14, $15, $16)
     returning ${PERMIT_COLS.replace(/\bp\./g, "")}`,
    [r.p, next.status, prior?.authority ?? permitAuthorityOf(job.region) ?? defaults.authority ?? "City of Sioux Falls", next.permitNumber, prior?.fee_cents ?? null, prior?.card_fee_cents ?? null, next.appliedOn, next.issuedOn, next.finaledOn,
      JSON.stringify(prior?.inspections ?? []), prior?.posted_card_photo_id ?? null, prior?.file_ids ?? [], JSON.stringify(sources), prior?.id ?? null, key, requestSha256],
  );
  return rows[0]!;
}

// ---------- the routes ----------

export function registerPermitLookupRoutes(api: express.Router, route: Route, deps: { auth: Auth; city: CityDeps }): void {
  const secret = () => keyOf(deps.auth);
  const body = (req: express.Request): Record<string, unknown> => (req.body === undefined || req.body === null ? {} : obj(req.body));
  // A number sent (even blank, which means "by the address") is the sheet's field; with none sent the saved record's number is used.
  const numberOf = (b: Record<string, unknown>, saved: PermitRow | null): string | null => {
    const v = b.permitNumber === undefined ? (saved?.permit_number ?? null) : b.permitNumber;
    if (v === null || v === "") return null;
    if (typeof v !== "string" || !NUMBER.test(v.trim())) throw new HttpError(400, "invalid", "permitNumber is 1 to 80 letters, digits, spaces and . _ / -.");
    return v.trim();
  };

  // Look up one job's permit: the stored copy, then the City for that one permit. It saves nothing.
  api.post("/projects/:id/permit-lookup", route("permit.record", async (req, actor, c) => {
    const projectId = idParam(req);
    const b = body(req);
    const job = await jobOf(c, projectId);
    const head = await headPermit(c, projectId);
    const result = await lookup(c, deps.city, secret(), actor, job, head, numberOf(b, head), b.storedOnly !== true, new Date());
    const asOf = result.judged[0] ? day(result.judged[0].row.db.data_as_of) : null;
    return {
      body: {
        projectId, state: result.state, message: result.message, cityNote: result.cityNote, askNote: result.askNote ?? null,
        saved: head ? { permitNumber: head.permit_number, status: head.status } : null,
        results: result.results, ...provenance(asOf, creditOf(job.region, "permits")),
      },
    };
  }));

  // "Use these": save the values of one result on the job's permit record, each with its source line. The person who presses it is the one who confirmed.
  api.post("/projects/:id/permit-lookup/use", route("permit.record", async (req, actor, c) => {
    const projectId = idParam(req);
    const b = body(req);
    const key = idempotency(b);
    const r = unseal(secret(), b.token, Date.now());
    if (r.p !== projectId) throw new HttpError(400, "invalid", "This result is for another job.");
    const saved = await saveResult(c, actor, r, key);
    return { status: 201, body: { permit: permitView(saved, actor, await permitNames(c, [saved])) } };
  }));

  // Check all open permits: the lookup for every open job with a permit number. It lists the changes and saves nothing.
  api.post("/permit-checks", route("permit.record", async (_req, actor, c) => {
    const { rows: jobs } = await c.query<{ id: string }>(
      `select p.id from project p join permit h on h.project_id = p.id and h.company_id = p.company_id
        where p.status = 'open' and h.permit_required = 'yes' and h.permit_number is not null
          and not exists (select 1 from permit n where n.company_id = h.company_id and n.supersedes_id = h.id)
        order by p.job_number`,
    );
    const now = new Date();
    const changes: unknown[] = [];
    const same: Array<{ projectId: string; jobNumber: number; permitNumber: string; cityNote: string | null }> = [];
    const notes: Array<{ projectId: string; jobNumber: number; permitNumber: string | null; outcome: string; message: string }> = [];
    let unavailable = false;
    let checked = 0;
    const inScope: Array<{ id: string; jobNumber: number; permitNumber: string | null }> = [];
    for (const { id } of jobs) {
      try {
        await assertGcScope(c, actor, id);
      } catch {
        continue; // a job that is not his to write is not his to check, and is not counted
      }
      const job = await jobOf(c, id);
      inScope.push({ id, jobNumber: job.jobNumber, permitNumber: (await headPermit(c, id))?.permit_number ?? null });
    }
    for (const [i, mine] of inScope.entries()) {
      const id = mine.id;
      const job = await jobOf(c, id);
      const head = await headPermit(c, id);
      const number = head?.permit_number ?? null;
      const found = await lookup(c, deps.city, secret(), actor, job, head, number, true, now);
      // Only a job the lookup really answered for is counted: not one the City was not asked about (no permit source) and not an outage.
      if (found.state !== "unavailable" && found.state !== "no_permit_source") checked += 1;
      // The City cannot be reached, with or without stored rows to show: the rest are not asked, and say so.
      if (found.state === "unavailable" || found.cityNote) unavailable = true;
      const usable = found.results.filter((x) => x.usable);
      if (usable.length === 1) {
        const hit = usable[0]!;
        if (hit.changes.length === 0) same.push({ projectId: id, jobNumber: job.jobNumber, permitNumber: number!, cityNote: found.cityNote });
        else changes.push({ projectId: id, jobNumber: job.jobNumber, permitNumber: number, saved: savedFields(head), result: hit, cityNote: found.cityNote });
      } else if (found.state === "no_permit_source") {
        notes.push({ projectId: id, jobNumber: job.jobNumber, permitNumber: number, outcome: "no_permit_source", message: found.message ?? NO_PERMIT_SOURCE });
      } else if (found.state !== "unavailable") {
        notes.push({ projectId: id, jobNumber: job.jobNumber, permitNumber: number, outcome: usable.length === 0 ? "no_match" : "several", message: usable.length === 0 ? (found.results[0]?.refusal ?? NO_NUMBER_RECORD) : "Several results; look this one up on its own sheet" });
      } else {
        notes.push({ projectId: id, jobNumber: job.jobNumber, permitNumber: number, outcome: "unavailable", message: CITY_UNAVAILABLE });
      }
      if (unavailable) {
        for (const rest of inScope.slice(i + 1)) notes.push({ projectId: rest.id, jobNumber: rest.jobNumber, permitNumber: rest.permitNumber, outcome: "not_checked", message: `Not checked: ${CITY_UNAVAILABLE}` });
        break;
      }
    }
    return {
      body: {
        checked, changes, unchanged: same, notes, unavailable, message: unavailable ? CITY_UNAVAILABLE : null,
        saved: false, ...provenance(null),
      },
    };
  }));

  // "Use all": each change saved as its own permit record with its own source line. One that cannot be saved (the record moved, the job is not his) is listed and the rest go on.
  api.post("/permit-checks/use-all", route("permit.record", async (req, actor, c) => {
    const b = body(req);
    const key = idempotency(b);
    if (!Array.isArray(b.tokens) || b.tokens.length === 0 || b.tokens.length > 200) throw new HttpError(400, "invalid", "tokens is a list of 1 to 200 results from a check.");
    const saved: unknown[] = [];
    const skipped: Array<{ n: number; reason: string }> = [];
    let n = 0;
    for (const token of b.tokens as unknown[]) {
      n += 1;
      await c.query("savepoint use_all");
      try {
        const r = unseal(secret(), token, Date.now());
        await assertGcScope(c, actor, r.p);
        const row = await saveResult(c, actor, r, `${sha256Hex(key)}:${n}`);
        saved.push({ projectId: r.p, permit: permitView(row, actor, await permitNames(c, [row])) });
        await c.query("release savepoint use_all");
      } catch (e) {
        await c.query("rollback to savepoint use_all");
        skipped.push({ n, reason: e instanceof HttpError ? e.message : (e as Error).message.replace(/^[a-z_0-9]+: /, "").slice(0, 200) });
      }
    }
    return { status: 201, body: { saved, skipped } };
  }));

  // The permit history and the roof-age line for one job's property, from the stored copy only (no call to the City). Facts only: no owner, mailing address or contractor.
  api.get("/projects/:id/permit-history", route("city.read", async (req, actor, c) => {
    const projectId = idParam(req);
    const job = await jobOf(c, projectId);
    if (!hasPermitSource({ city: job.city, state: job.state }, permitsSourceOf(job.region, deps.city.regions ?? PUBLIC_SOURCES) !== null)) {
      return { body: { projectId, state: "no_permit_source", message: NO_PERMIT_SOURCE, permits: [], roofAge: null, roofAgeLine: null, ...provenance(null) } };
    }
    const house = houseNumber(job.line);
    // A sample property never joins to a real permit: no stored row is read for it.
    const stored = house && !job.sample ? await storedRows(c, { house, word: streetNameWord(job.line), ask: null }, job.region) : [];
    const rows = stored.filter((r) => addressMatches(job.line, r.address));
    const judged = await judge(c, secret(), actor, job, null, rows.map((db) => ({ source: "stored" as const, db })), Date.now());
    // Every row at this address is history (a Cancelled one included); a row on another parcel or outside the City's extent never is.
    const mine = judged.filter((j) => j.refusal === null || (j.refusal !== ADDRESS_NO_MATCH && j.refusal !== OUTSIDE_EXTENT));
    const otherParcel = new Set(judged.filter((j) => j.refusal === PARCEL_MISMATCH).map((j) => j.row.db));
    const outside = judged.filter((j) => j.refusal === OUTSIDE_EXTENT && addressMatches(job.line, j.row.db.address));
    const dbRows = mine.map((j) => j.row.db);
    const tags = await tagsFor(c, dbRows);
    // A row on another parcel is listed with its flag but does not date the roof.
    const age = roofAgeOf(dbRows.filter((r) => !otherParcel.has(r)), tags);
    // With no row, the newest read of the job's own region (unscoped when the job has none).
    const asOf = dbRows[0] ? day(dbRows[0].data_as_of) : ((await c.query<{ d: string | null }>("select to_char(max(data_as_of), 'YYYY-MM-DD') as d from city_permit_facts where ($1::text is null or region_key = $1)", [job.region])).rows[0]?.d ?? null);
    const permits = dbRows.map((r) => ({ ...cityPermitView(r, tags(r), false), flags: mine.find((j) => j.row.db === r)!.flags }));
    return {
      body: {
        projectId,
        state: permits.length ? "found" : "none",
        message: permits.length ? null : NO_CITY_RECORD,
        permits,
        // Rows at this address whose point is outside the City's extent: flagged, listed by count, never matched.
        flaggedOutsideExtent: outside.length,
        label: "inferred",
        words: ROOF_AGE_WORDS,
        roofAge: age.known ? { roofYear: age.value.value.roofYear, ageYears: age.value.value.ageYears, basis: age.value.value.basis, permitNumber: age.value.value.permitNumber, flag: age.value.value.flag } : null,
        roofAgeLine: age.known ? `${ROOF_AGE_WORDS}: ${age.value.value.roofYear}, ${age.value.value.ageYears} years` : age.reason,
        ...provenance(asOf, creditOf(job.region, "permits")),
      },
    };
  }));
}
