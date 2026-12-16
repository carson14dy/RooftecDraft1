import {
  PERMIT_CITY_FIELDS,
  PERMIT_STATES,
  type PermitCityField,
  canonicalJson,
  dollars,
  formatDollars,
  isIsoDay,
  permitDefaultForJob,
  permitExpiry,
  permitSourceLine,
} from "@rooftec/domain";
import { permitSettingsFromConstants } from "@rooftec/domain/server";
import type express from "express";
import type pg from "pg";

import { dayField, memberNames, obj, uuidField } from "./agreements";
import { type Action, type Actor, can, HttpError } from "./authorize";
import { isUuid } from "./db";
import { type Handler, idParam, oneOf } from "./http";
import { jobFacts } from "./job-scope";
import { keyReused } from "./job-documents";
import { type MaybeView, maybeView } from "./measurements";
import { permitAuthorityOf } from "./public-sources";
import { idempotency, printable } from "./quotes";
import { sha256Hex } from "./quote-pdf";
import { requireAcknowledged, type Warning } from "./warnings";

/**
 * Production records (T15, migration 029): the install and delivery schedule, the permit and the site review. Each is an
 * append-only row; a change is a new row. Readiness reads these records and nothing else (server/readiness.ts); a stage
 * status is never an input. The database guards (029) are the backstop for every refusal here.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const KINDS = ["install", "delivery"] as const;
const STATUSES = ["tentative", "confirmed", "cancelled"] as const;
const REASONS = ["weather", "crew", "materials", "customer"] as const;
const PERMIT_REQUIRED = ["yes", "no", "unknown"] as const;
const INSPECTION_RESULTS = ["scheduled", "passed", "failed"] as const;

// Gates 3 (Carson, 2026-12-16: "Nothing for the owner should be blocked"): a blank reason or note that a rule asks for is warned about, and once
// acknowledged is stored as this text where the database needs some text (the schedule reason column is a fixed list, so it stays blank).
const NO_REASON = "No reason given (warning acknowledged).";

export interface EntryRow {
  id: string;
  kind: "install" | "delivery";
  starts_on: string;
  ends_on: string;
  status: "tentative" | "confirmed" | "cancelled";
  crew_member_id: string | null;
  supersedes_id: string | null;
  reschedule_reason: string | null;
  move_group: string | null;
  confirmation_note: string | null;
  confirmation_document_id: string | null;
  created_by: string;
  created_at: Date;
  request_sha256?: string;
}
export const ENTRY_COLS = `e.id, e.kind, to_char(e.starts_on, 'YYYY-MM-DD') as starts_on, to_char(e.ends_on, 'YYYY-MM-DD') as ends_on, e.status, e.crew_member_id,
  e.supersedes_id, e.reschedule_reason, e.move_group, e.confirmation_note, e.confirmation_document_id, e.created_by, e.created_at`;
export const ENTRY_HEAD = "not exists (select 1 from schedule_entry n where n.company_id = e.company_id and n.supersedes_id = e.id)";

export const entryView = (e: EntryRow) => ({
  id: e.id,
  kind: e.kind,
  startsOn: e.starts_on,
  endsOn: e.ends_on,
  status: e.status,
  crewMemberId: e.crew_member_id,
  supersedesId: e.supersedes_id,
  rescheduleReason: e.reschedule_reason,
  moveGroup: e.move_group,
  confirmationNote: e.confirmation_note,
  confirmationDocumentId: e.confirmation_document_id,
  createdBy: e.created_by,
  createdAt: e.created_at.toISOString(),
});

export interface InspectionEntry {
  name: string;
  on: string | null;
  result: (typeof INSPECTION_RESULTS)[number];
  note: string | null;
}
type PermitSources = Partial<Record<PermitCityField, { on: string; confirmedBy: string }>>;

export interface PermitRow {
  id: string;
  permit_required: "yes" | "no" | "unknown";
  no_permit_reason: string | null;
  status: string | null;
  authority: string | null;
  permit_number: string | null;
  fee_cents: string | null;
  card_fee_cents: string | null;
  applied_on: string | null;
  issued_on: string | null;
  finaled_on: string | null;
  inspections: InspectionEntry[];
  posted_card_photo_id: string | null;
  file_ids: string[];
  sources: PermitSources;
  created_by: string;
  created_at: Date;
}
export const PERMIT_COLS = `p.id, p.permit_required, p.no_permit_reason, p.status, p.authority, p.permit_number, p.fee_cents::text as fee_cents,
  p.card_fee_cents::text as card_fee_cents,
  to_char(p.applied_on, 'YYYY-MM-DD') as applied_on, to_char(p.issued_on, 'YYYY-MM-DD') as issued_on, to_char(p.finaled_on, 'YYYY-MM-DD') as finaled_on,
  p.inspections, p.posted_card_photo_id, p.file_ids, p.sources, p.created_by, p.created_at`;

/**
 * The fee and the card fee are job costs (1.4g, W46): the Owner and Admins see them; Sales only with "Sees internal costs"
 * (cost.read); the Project manager never, with or without that grant. The Project manager is the Estimator role with the
 * readiness grant until A14 names the roles, so that grant closes the fee. "Not entered" until typed, never zero.
 */
export const canSeePermitFee = (actor: Actor): boolean => can(actor, "permit.fee");

const feeView = (cents: string | null): MaybeView<string> => maybeView(cents === null ? { known: false as const, reason: "not entered" } : { known: true as const, value: BigInt(cents) }, formatDollars);

/** The record as a reader sees it: each value's source line, Expires from PRM-1 (unknown while unset), and the fee only for those who may see it. */
export function permitView(p: PermitRow, actor: Actor, names: ReadonlyMap<string, string>) {
  const settings = permitSettingsFromConstants();
  const expiry = permitExpiry({ issuedOn: p.issued_on as never, expiryDays: settings.expiryDays, warningDays: settings.warningDays });
  const sources: Record<string, { kind: "city"; on: string; confirmedBy: string; line: string }> = {};
  for (const field of PERMIT_CITY_FIELDS) {
    const src = p.sources[field];
    if (!src) continue;
    const confirmedBy = names.get(src.confirmedBy) ?? "a company member";
    sources[field] = { kind: "city", on: src.on, confirmedBy, line: permitSourceLine({ on: src.on as never, confirmedBy }) };
  }
  return {
    id: p.id,
    permitRequired: p.permit_required,
    noPermitReason: p.no_permit_reason,
    status: p.status,
    authority: p.authority,
    permitNumber: p.permit_number,
    ...(canSeePermitFee(actor)
      ? { feeCents: p.fee_cents, fee: feeView(p.fee_cents), cardFeeCents: p.card_fee_cents, cardFee: feeView(p.card_fee_cents) }
      : {}),
    appliedOn: p.applied_on,
    issuedOn: p.issued_on,
    finaledOn: p.finaled_on,
    inspections: p.inspections,
    postedCardPhotoId: p.posted_card_photo_id,
    fileIds: p.file_ids,
    // A value with no entry here was typed by a person.
    sources,
    expires: maybeView(expiry.expires, (d) => d),
    warnFrom: maybeView(expiry.warnFrom, (d) => d),
    createdBy: p.created_by,
    createdAt: p.created_at.toISOString(),
  };
}

export interface ReviewRow {
  id: string;
  schedule_entry_id: string;
  weather_ok: boolean;
  site_ok: boolean;
  safety_note: string | null;
  created_by: string;
  created_at: Date;
}
export const REVIEW_COLS = "r.id, r.schedule_entry_id, r.weather_ok, r.site_ok, r.safety_note, r.created_by, r.created_at";
export const reviewView = (r: ReviewRow) => ({
  id: r.id,
  scheduleEntryId: r.schedule_entry_id,
  weatherOk: r.weather_ok,
  siteOk: r.site_ok,
  safetyNote: r.safety_note,
  createdBy: r.created_by,
  createdAt: r.created_at.toISOString(),
});

const optText = (b: Record<string, unknown>, key: string, max: number): string | null => {
  const v = b[key];
  if (v === undefined || v === null) return null;
  if (typeof v !== "string" || !v.trim() || v.trim().length > max) throw new HttpError(400, "invalid", `${key} is text of 1 to ${max} characters.`);
  return printable(v.trim(), key);
};

async function requireProject(c: pg.PoolClient, projectId: string): Promise<void> {
  const { rows } = await c.query("select 1 from project where id = $1", [projectId]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
}

/** Concurrent requests with one idempotency key run one after the other, so the second finds the first's row and replays it. */
export async function keyLock(c: pg.PoolClient, key: string): Promise<void> {
  await c.query("select pg_advisory_xact_lock(hashtextextended('record:' || $1::text, 0))", [key]);
}

/** The value a prior record holds for a field the City can give. */
function priorValue(p: PermitRow, field: PermitCityField): string | null {
  switch (field) {
    case "permitNumber": return p.permit_number;
    case "status": return p.status;
    case "appliedOn": return p.applied_on;
    case "issuedOn": return p.issued_on;
    case "finaledOn": return p.finaled_on;
  }
}

/** The names a permit record shows: who wrote it and who confirmed each City value. */
export const permitNames = (c: pg.PoolClient, rows: readonly PermitRow[]) =>
  memberNames(c, rows.flatMap((r) => [r.created_by, ...Object.values(r.sources).map((x) => x?.confirmedBy ?? null)]));

/** The project's current permit record: the one nothing supersedes. */
export async function headPermit(c: pg.PoolClient, projectId: string): Promise<PermitRow | null> {
  const { rows } = await c.query<PermitRow>(`select ${PERMIT_COLS} from permit p where p.project_id = $1 and not exists (select 1 from permit n where n.company_id = p.company_id and n.supersedes_id = p.id) limit 1`, [projectId]);
  return rows[0] ?? null;
}

export function registerProductionRoutes(api: express.Router, route: Route): void {
  // ---------- schedule entries: the whole chain of the job, newest first (permit.read, the Production area's read) ----------
  // Read as the readiness read is: the General contractor's count rule binds writes only, and Sales read another seller's job (A15, without amounts).
  // jobFacts answers 404 for another company's job and for a deleted job to everyone but the Owner or an Admin. The body carries no amount and no contact.
  api.get("/projects/:id/schedule-entries", route("permit.read", async (req, actor, c) => {
    const projectId = idParam(req);
    await jobFacts(c, actor, projectId);
    const { rows } = await c.query<EntryRow & { is_head: boolean; crew_member_name: string | null }>(
      `select ${ENTRY_COLS}, (${ENTRY_HEAD}) as is_head, m.display_name as crew_member_name
         from schedule_entry e left join crew_member m on m.company_id = e.company_id and m.id = e.crew_member_id
        where e.project_id = $1 order by e.created_at desc, e.created_xact desc, e.id desc`,
      [projectId],
    );
    const names = await memberNames(c, rows.map((e) => e.created_by));
    // The crew member's name comes with the entry: a display name is not a rate, and Sales and the Project manager have no read that resolves the id.
    const entries = rows.map((e) => ({ ...entryView(e), isHead: e.is_head, crewMemberName: e.crew_member_name, createdByName: names.get(e.created_by) ?? null }));
    const head = (kind: string) => entries.find((e) => e.isHead && e.kind === kind)?.id ?? null;
    return { body: { entries, heads: { install: head("install"), delivery: head("delivery") } } };
  }));

  // ---------- schedule entries: a new row supersedes the head of its kind (Owner/Admin) ----------
  api.post("/projects/:id/schedule-entries", route("schedule.manage", async (req, _actor, c) => {
    const projectId = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const kind = oneOf(b, "kind", KINDS);
    const expected = b.expectedHeadEntryId;
    if (expected === undefined || (expected !== null && typeof expected !== "string")) {
      throw new HttpError(400, "invalid", "expectedHeadEntryId is the latest entry's id of this kind, or null for the first.");
    }
    const expectedHead = expected === null ? null : uuidField(b, "expectedHeadEntryId");
    const startsOn = dayField(b, "startsOn")!;
    const endsOn = dayField(b, "endsOn")!;
    if (startsOn > endsOn) throw new HttpError(400, "invalid", "startsOn is on or before endsOn.");
    const status = oneOf(b, "status", STATUSES);
    const crewMemberId = b.crewMemberId === undefined || b.crewMemberId === null ? null : uuidField(b, "crewMemberId");
    const reason = b.rescheduleReason === undefined || b.rescheduleReason === null ? null : oneOf(b, "rescheduleReason", REASONS);
    const moveGroup = b.moveGroup === undefined || b.moveGroup === null ? null : uuidField(b, "moveGroup");
    const note = optText(b, "confirmationNote", 500);
    const documentId = b.confirmationDocumentId === undefined || b.confirmationDocumentId === null ? null : uuidField(b, "confirmationDocumentId");
    if (status === "confirmed" && note === null) {
      throw new HttpError(400, "invalid", "A confirmed date records how it was confirmed (evidence, not a colour).", { field: "confirmationNote" });
    }
    const requestSha256 = sha256Hex(canonicalJson({ projectId, kind, expectedHeadEntryId: expectedHead, startsOn, endsOn, status, crewMemberId, rescheduleReason: reason, moveGroup, confirmationNote: note, confirmationDocumentId: documentId }));

    await requireProject(c, projectId);
    await keyLock(c, key);
    const { rows: replay } = await c.query<EntryRow & { request_sha256: string; project_id: string }>(
      `select ${ENTRY_COLS}, e.request_sha256, e.project_id from schedule_entry e where e.idempotency_key = $1`,
      [key],
    );
    if (replay[0]) {
      if (replay[0].request_sha256 !== requestSha256 || replay[0].project_id !== projectId) throw keyReused();
      return { body: { entry: entryView(replay[0]) } };
    }
    const { rows: head } = await c.query<{ id: string; starts_on: string; ends_on: string; crew_member_id: string | null; status: string }>(
      `select e.id, to_char(e.starts_on, 'YYYY-MM-DD') as starts_on, to_char(e.ends_on, 'YYYY-MM-DD') as ends_on, e.crew_member_id, e.status
         from schedule_entry e where e.project_id = $1 and e.kind = $2 and ${ENTRY_HEAD}`,
      [projectId, kind],
    );
    if ((head[0]?.id ?? null) !== expectedHead) {
      throw new HttpError(409, "schedule_moved", "The schedule changed since you read it; reload and try again.", { headEntryId: head[0]?.id ?? null });
    }
    // The database guard (029) is the backstop; the route names the field. A move of the dates or crew, a cancellation, or the
    // return of a cancelled entry names its reason; any other entry has none.
    const h = head[0];
    const changed = h !== undefined && (startsOn !== h.starts_on || endsOn !== h.ends_on || crewMemberId !== h.crew_member_id || status === "cancelled" || h.status === "cancelled");
    if (!changed && reason !== null) {
      throw new HttpError(400, "invalid", "A first entry or a confirmation of the same dates and crew has no reschedule reason.", { field: "rescheduleReason" });
    }
    const warnings: Warning[] = [];
    if (changed && reason === null) {
      warnings.push({
        key: "schedule.reason_missing",
        text: "A move of the dates or crew, a cancellation, or the return of a cancelled entry names its reason, and none is given.",
        values: { kind, startsOn, endsOn, status },
      });
    }
    // The crew member is checked when the crew changes and the entry is not a cancellation (the guard's own rule).
    if (crewMemberId !== null && status !== "cancelled" && (h === undefined || crewMemberId !== h.crew_member_id || h.status === "cancelled")) {
      const { rows: cm } = await c.query<{ display_name: string; active: boolean }>("select display_name, active from crew_member where id = $1", [crewMemberId]);
      if (cm[0] && !cm[0].active) warnings.push({ key: "schedule.crew_inactive", text: `${cm[0].display_name} is inactive.`, values: { crewMemberId } });
    }
    await requireAcknowledged(c, { table: "project", id: projectId, projectId }, warnings, req.body);
    const { rows } = await c.query<EntryRow>(
      `insert into schedule_entry (company_id, project_id, kind, starts_on, ends_on, status, crew_member_id, supersedes_id, reschedule_reason, move_group,
                                   confirmation_note, confirmation_document_id, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3::date, $4::date, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       returning ${ENTRY_COLS.replace(/\be\./g, "")}`,
      [projectId, kind, startsOn, endsOn, status, crewMemberId, expectedHead, reason, moveGroup, note, documentId, key, requestSha256],
    );
    return { status: 201, body: { entry: entryView(rows[0]!) } };
  }));

  // ---------- permits: the current permit is the latest row; each write is the whole record (permit.record) ----------
  /** The Required line a new record starts with, by the job's address (1.4g). */
  async function addressDefault(c: pg.PoolClient, projectId: string) {
    const { rows } = await c.query<{ city: string | null; state: string | null; region: string | null }>(
      `select pr.city, pr.state, (select ar.data_region_key from area ar where ar.id = p.area_id) as region
         from project p join property pr on pr.id = p.property_id where p.id = $1`,
      [projectId],
    );
    const byAddress = permitDefaultForJob({ city: rows[0]?.city ?? null, state: rows[0]?.state ?? null, regionKey: rows[0]?.region ?? null });
    // A job in a data region with a permits source takes that region's authority (A60e). Required is the job default: Yes for a Sioux Falls address
    // and, from areas 6b, for a Montana address in the Missoula area; Unknown elsewhere. A saved record keeps its own value.
    return { required: byAddress.required, authority: permitAuthorityOf(rows[0]?.region) ?? byAddress.authority };
  }

  const money = (b: Record<string, unknown>, key: string): string | null => {
    if (b[key] === undefined || b[key] === null) return null;
    if (typeof b[key] !== "string") throw new HttpError(400, "invalid", `${key} is dollars as text, for example "125.00".`);
    try {
      const cents = dollars(b[key] as string);
      if (cents < 0n) throw new RangeError("negative");
      return cents.toString();
    } catch {
      throw new HttpError(400, "invalid", `${key} is dollars of zero or more with at most 2 decimals; it is never rounded.`);
    }
  };

  const inspectionsOf = (b: Record<string, unknown>): InspectionEntry[] => {
    if (b.inspections === undefined || b.inspections === null) return [];
    if (!Array.isArray(b.inspections) || b.inspections.length > 50) throw new HttpError(400, "invalid", "inspections is a list of at most 50 entries.");
    return b.inspections.map((raw: unknown, n: number) => {
      const e = obj(raw);
      for (const k of Object.keys(e)) if (!["name", "on", "result", "note"].includes(k)) throw new HttpError(400, "invalid", `inspections[${n}] has no field ${k}.`);
      const name = optText(e, "name", 100);
      if (name === null) throw new HttpError(400, "invalid", `inspections[${n}].name is text of 1 to 100 characters.`);
      if (e.on !== undefined && e.on !== null && !isIsoDay(e.on)) throw new HttpError(400, "invalid", `inspections[${n}].on is a day, YYYY-MM-DD.`);
      return { name, on: (e.on ?? null) as string | null, result: oneOf(e, "result", INSPECTION_RESULTS), note: optText(e, "note", 500) };
    });
  };

  /** Which values came from the City: a marked field takes this actor as the one who confirmed it; an unchanged value keeps the source it had; a typed value has none. */
  const sourcesOf = (b: Record<string, unknown>, actor: Actor, prior: PermitRow | null, now: Record<PermitCityField, string | null>): PermitSources => {
    const marked = b.cityValues === undefined || b.cityValues === null ? {} : obj(b.cityValues);
    for (const k of Object.keys(marked)) {
      if (!(PERMIT_CITY_FIELDS as readonly string[]).includes(k)) throw new HttpError(400, "invalid", `cityValues names a value the City can give: ${PERMIT_CITY_FIELDS.join(", ")}.`);
    }
    const out: PermitSources = {};
    for (const field of PERMIT_CITY_FIELDS) {
      if (marked[field] !== undefined) {
        if (now[field] === null) throw new HttpError(400, "invalid", `cityValues.${field} marks a value that is not recorded.`);
        const on = obj(marked[field]).on;
        if (!isIsoDay(on)) throw new HttpError(400, "invalid", `cityValues.${field}.on is the day the City was read, YYYY-MM-DD.`);
        out[field] = { on, confirmedBy: actor.userId };
      } else if (prior?.sources[field] && now[field] !== null && priorValue(prior, field) === now[field]) {
        out[field] = prior.sources[field];
      }
    }
    return out;
  };

  api.post("/projects/:id/permits", route("permit.record", async (req, actor, c) => {
    const projectId = idParam(req);
    const b = obj(req.body);
    for (const banned of ["owner", "ownerName", "contractor", "contractorName", "holder", "permitHolder", "contact", "phone", "email"]) {
      if (b[banned] !== undefined) throw new HttpError(400, "invalid", "A permit record holds no permit holder, owner, contractor or contact data.");
    }
    const key = idempotency(b);
    // The record this save is based on: its id, or null for the project's first. A stale one is a 409, never a silent loss.
    const expected = b.expectedCurrentPermitId;
    if (expected === undefined || (expected !== null && typeof expected !== "string")) {
      throw new HttpError(400, "invalid", "expectedCurrentPermitId is the current permit record's id, or null for the first.");
    }
    const expectedCurrent = expected === null ? null : uuidField(b, "expectedCurrentPermitId");
    // The fingerprint is of what was sent, so a replay finds the same request however the record's defaults have moved since.
    const { idempotencyKey: _sent, acknowledge: _ack, ...submitted } = b;
    const requestSha256 = sha256Hex(canonicalJson({ projectId, submitted }));
    await requireProject(c, projectId);
    await keyLock(c, key);
    const { rows: replay } = await c.query<PermitRow & { request_sha256: string; project_id: string }>(
      `select ${PERMIT_COLS}, p.request_sha256, p.project_id from permit p where p.idempotency_key = $1`,
      [key],
    );
    if (replay[0]) {
      if (replay[0].request_sha256 !== requestSha256 || replay[0].project_id !== projectId) throw keyReused();
      return { body: { permit: permitView(replay[0], actor, await permitNames(c, replay)) } };
    }
    const prior = await headPermit(c, projectId);
    if ((prior?.id ?? null) !== expectedCurrent) {
      throw new HttpError(409, "permit_moved", "The permit record changed since you read it; reload and save again.", { currentPermitId: prior?.id ?? null });
    }
    const defaults = prior === null ? await addressDefault(c, projectId) : null;

    const required = b.permitRequired === undefined ? (defaults?.required ?? null) : oneOf(b, "permitRequired", PERMIT_REQUIRED);
    if (required === null) throw new HttpError(400, "invalid", "permitRequired is yes, no or unknown.");
    // "No permit needed" takes the Owner or an Admin and a reason, and is kept in history (1.4g, PRM-3).
    let noReason: string | null = null;
    if (required === "no") {
      if (actor.role !== "owner_admin") throw new HttpError(403, "forbidden", 'Only the Owner or an Admin records "No permit needed".');
      noReason = optText(b, "noPermitReason", 500);
      if (noReason === null) {
        // `request` is this save's own key: the project is long-lived, so without it one Acknowledge would cover every later reasonless "No permit needed".
        // The database's twin (warning_acknowledged, subject + key) stays as it is; the route always asks first.
        await requireAcknowledged(c, { table: "project", id: projectId, projectId }, [
          { key: "permit.no_permit_reason_missing", text: '"No permit needed" is kept with a reason, and none is given.', values: { request: key } },
        ], b);
        noReason = NO_REASON;
      }
    } else if (b.noPermitReason !== undefined && b.noPermitReason !== null) {
      throw new HttpError(400, "invalid", "A reason is recorded only with \"No permit needed\".");
    }
    const status = required === "yes" ? (b.status === undefined ? "drafted" : oneOf(b, "status", PERMIT_STATES)) : null;
    if (required !== "yes" && b.status !== undefined && b.status !== null) throw new HttpError(400, "invalid", "A permit status is recorded only when a permit is required.");
    const authority = b.authority === undefined && required === "yes" ? (defaults?.authority ?? null) : optText(b, "authority", 200);
    const permitNumber = optText(b, "permitNumber", 100);
    const feeCents = money(b, "fee");
    const cardFeeCents = money(b, "cardFee");
    const appliedOn = dayField(b, "appliedOn", true);
    const issuedOn = dayField(b, "issuedOn", true);
    const finaledOn = dayField(b, "finaledOn", true);
    const inspections = inspectionsOf(b);
    const photoId = b.postedCardPhotoId === undefined || b.postedCardPhotoId === null ? null : uuidField(b, "postedCardPhotoId");
    if (b.fileIds !== undefined && (!Array.isArray(b.fileIds) || b.fileIds.length > 50)) throw new HttpError(400, "invalid", "fileIds is a list of at most 50 file ids.");
    const fileIds = [...new Set(((b.fileIds ?? []) as unknown[]).map((id) => {
      if (!isUuid(id)) throw new HttpError(400, "invalid", "fileIds are file ids.");
      return id.toLowerCase();
    }))];
    const sources = sourcesOf(b, actor, prior, { permitNumber, status, appliedOn, issuedOn, finaledOn });
    const { rows } = await c.query<PermitRow>(
      `insert into permit (company_id, project_id, permit_required, no_permit_reason, status, authority, permit_number, fee_cents, card_fee_cents,
                           applied_on, issued_on, finaled_on, inspections, posted_card_photo_id, file_ids, sources, supersedes_id, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7::bigint, $8::bigint, $9::date, $10::date, $11::date, $12::jsonb, $13, $14::uuid[], $15::jsonb, $16, $17, $18)
       returning ${PERMIT_COLS.replace(/\bp\./g, "")}`,
      [projectId, required, noReason, status, authority, permitNumber, feeCents, cardFeeCents, appliedOn, issuedOn, finaledOn, JSON.stringify(inspections), photoId, fileIds, JSON.stringify(sources), expectedCurrent, key, requestSha256],
    );
    return { status: 201, body: { permit: permitView(rows[0]!, actor, await permitNames(c, rows)) } };
  }));

  // The permit record, read by the Owner, Admins, the Project manager and Sales (permit.read); the record is null until one is written.
  api.get("/projects/:id/permit", route("permit.read", async (req, actor, c) => {
    const projectId = idParam(req);
    await requireProject(c, projectId);
    const head = await headPermit(c, projectId);
    const defaults = await addressDefault(c, projectId);
    const settings = permitSettingsFromConstants();
    return {
      body: {
        permit: head ? permitView(head, actor, await permitNames(c, [head])) : null,
        defaults: { permitRequired: defaults.required, authority: defaults.authority },
        // Expires reads "unknown" for as long as PRM-1 and PRM-2 are unset.
        expiry: { expiryDaysSet: settings.expiryDays !== null, warningDaysSet: settings.warningDays !== null },
      },
    };
  }));

  // ---------- site reviews: an attestation by the person who looked, not a certification (A20) ----------
  api.post("/projects/:id/site-reviews", route("sitereview.record", async (req, _actor, c) => {
    const projectId = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const entryId = uuidField(b, "scheduleEntryId");
    if (typeof b.weatherOk !== "boolean" || typeof b.siteOk !== "boolean") throw new HttpError(400, "invalid", "weatherOk and siteOk are each true or false.");
    const note = optText(b, "safetyNote", 500);
    const requestSha256 = sha256Hex(canonicalJson({ projectId, scheduleEntryId: entryId, weatherOk: b.weatherOk, siteOk: b.siteOk, safetyNote: note }));

    await requireProject(c, projectId);
    await keyLock(c, key);
    const { rows: replay } = await c.query<ReviewRow & { request_sha256: string; project_id: string }>(
      `select ${REVIEW_COLS}, r.request_sha256, r.project_id from site_review r where r.idempotency_key = $1`,
      [key],
    );
    if (replay[0]) {
      if (replay[0].request_sha256 !== requestSha256 || replay[0].project_id !== projectId) throw keyReused();
      return { body: { siteReview: reviewView(replay[0]) } };
    }
    const { rows: head } = await c.query<{ id: string; status: string }>(
      `select e.id, e.status from schedule_entry e where e.project_id = $1 and e.kind = 'install' and ${ENTRY_HEAD}`,
      [projectId],
    );
    if ((head[0]?.id ?? null) !== entryId) {
      throw new HttpError(409, "schedule_moved", "A site review is of the current install entry, and the schedule has moved; reload and try again.", { headEntryId: head[0]?.id ?? null });
    }
    if (head[0]!.status === "cancelled") {
      await requireAcknowledged(c, { table: "project", id: projectId, projectId }, [
        { key: "site_review.cancelled_entry", text: "A site review is of an install entry that is not cancelled, and this install entry is cancelled.", values: { scheduleEntryId: entryId } },
      ], b);
    }
    const { rows } = await c.query<ReviewRow>(
      `insert into site_review (company_id, project_id, schedule_entry_id, weather_ok, site_ok, safety_note, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7)
       returning ${REVIEW_COLS.replace(/\br\./g, "")}`,
      [projectId, entryId, b.weatherOk, b.siteOk, note, key, requestSha256],
    );
    return { status: 201, body: { siteReview: reviewView(rows[0]!) } };
  }));
}
