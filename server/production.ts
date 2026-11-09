import { canonicalJson, dollars, formatDollars } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { dayField, obj, uuidField } from "./agreements";
import { type Action, type Actor, can, HttpError } from "./authorize";
import { type Handler, idParam, oneOf } from "./http";
import { keyReused } from "./job-documents";
import { idempotency, printable } from "./quotes";
import { sha256Hex } from "./quote-pdf";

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
const PERMIT_STATUSES = ["drafted", "applied", "pulled", "inspected", "completed"] as const;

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

export interface PermitRow {
  id: string;
  permit_required: "yes" | "no" | "unknown";
  status: string | null;
  authority: string | null;
  permit_number: string | null;
  fee_cents: string | null;
  applied_on: string | null;
  issued_on: string | null;
  finaled_on: string | null;
  created_by: string;
  created_at: Date;
}
export const PERMIT_COLS = `p.id, p.permit_required, p.status, p.authority, p.permit_number, p.fee_cents::text as fee_cents,
  to_char(p.applied_on, 'YYYY-MM-DD') as applied_on, to_char(p.issued_on, 'YYYY-MM-DD') as issued_on, to_char(p.finaled_on, 'YYYY-MM-DD') as finaled_on,
  p.created_by, p.created_at`;

/** The fee is money: only an actor with payment.read sees it, never a PM (decision). */
export const permitView = (p: PermitRow, actor: Actor) => ({
  id: p.id,
  permitRequired: p.permit_required,
  status: p.status,
  authority: p.authority,
  permitNumber: p.permit_number,
  ...(can(actor, "payment.read") ? { feeCents: p.fee_cents, fee: p.fee_cents === null ? null : formatDollars(BigInt(p.fee_cents)) } : {}),
  appliedOn: p.applied_on,
  issuedOn: p.issued_on,
  finaledOn: p.finaled_on,
  createdBy: p.created_by,
  createdAt: p.created_at.toISOString(),
});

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
async function keyLock(c: pg.PoolClient, key: string): Promise<void> {
  await c.query("select pg_advisory_xact_lock(hashtextextended('record:' || $1::text, 0))", [key]);
}

export function registerProductionRoutes(api: express.Router, route: Route): void {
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
    const { rows: head } = await c.query<{ id: string }>(
      `select e.id from schedule_entry e where e.project_id = $1 and e.kind = $2 and ${ENTRY_HEAD}`,
      [projectId, kind],
    );
    if ((head[0]?.id ?? null) !== expectedHead) {
      throw new HttpError(409, "schedule_moved", "The schedule changed since you read it; reload and try again.", { headEntryId: head[0]?.id ?? null });
    }
    const { rows } = await c.query<EntryRow>(
      `insert into schedule_entry (company_id, project_id, kind, starts_on, ends_on, status, crew_member_id, supersedes_id, reschedule_reason, move_group,
                                   confirmation_note, confirmation_document_id, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3::date, $4::date, $5, $6, $7, $8, $9, $10, $11, $12, $13)
       returning ${ENTRY_COLS.replace(/\be\./g, "")}`,
      [projectId, kind, startsOn, endsOn, status, crewMemberId, expectedHead, reason, moveGroup, note, documentId, key, requestSha256],
    );
    return { status: 201, body: { entry: entryView(rows[0]!) } };
  }));

  // ---------- permits: the current permit is the latest row (readiness.sign) ----------
  api.post("/projects/:id/permits", route("readiness.sign", async (req, actor, c) => {
    const projectId = idParam(req);
    const b = obj(req.body);
    for (const banned of ["owner", "ownerName", "contractor", "contractorName", "contact", "phone", "email"]) {
      if (b[banned] !== undefined) throw new HttpError(400, "invalid", "A permit record holds no owner, contractor or contact data.");
    }
    const key = idempotency(b);
    const required = oneOf(b, "permitRequired", PERMIT_REQUIRED);
    const status = required === "yes" ? oneOf(b, "status", PERMIT_STATUSES) : null;
    if (required !== "yes" && b.status !== undefined && b.status !== null) throw new HttpError(400, "invalid", "A permit status is recorded only when a permit is required.");
    const authority = optText(b, "authority", 200);
    const permitNumber = optText(b, "permitNumber", 100);
    let feeCents: string | null = null;
    if (b.fee !== undefined && b.fee !== null) {
      if (typeof b.fee !== "string") throw new HttpError(400, "invalid", 'fee is dollars as text, for example "125.00".');
      try {
        const cents = dollars(b.fee);
        if (cents < 0n) throw new RangeError("negative");
        feeCents = cents.toString();
      } catch {
        throw new HttpError(400, "invalid", "fee is dollars of zero or more with at most 2 decimals; it is never rounded.");
      }
    }
    const appliedOn = dayField(b, "appliedOn", true);
    const issuedOn = dayField(b, "issuedOn", true);
    const finaledOn = dayField(b, "finaledOn", true);
    const requestSha256 = sha256Hex(canonicalJson({ projectId, permitRequired: required, status, authority, permitNumber, feeCents, appliedOn, issuedOn, finaledOn }));

    await requireProject(c, projectId);
    await keyLock(c, key);
    const { rows: replay } = await c.query<PermitRow & { request_sha256: string; project_id: string }>(
      `select ${PERMIT_COLS}, p.request_sha256, p.project_id from permit p where p.idempotency_key = $1`,
      [key],
    );
    if (replay[0]) {
      if (replay[0].request_sha256 !== requestSha256 || replay[0].project_id !== projectId) throw keyReused();
      return { body: { permit: permitView(replay[0], actor) } };
    }
    const { rows } = await c.query<PermitRow>(
      `insert into permit (company_id, project_id, permit_required, status, authority, permit_number, fee_cents, applied_on, issued_on, finaled_on, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6::bigint, $7::date, $8::date, $9::date, $10, $11)
       returning ${PERMIT_COLS.replace(/\bp\./g, "")}`,
      [projectId, required, status, authority, permitNumber, feeCents, appliedOn, issuedOn, finaledOn, key, requestSha256],
    );
    return { status: 201, body: { permit: permitView(rows[0]!, actor) } };
  }));

  // ---------- site reviews: an attestation by the person who looked, not a certification (A20) ----------
  api.post("/projects/:id/site-reviews", route("readiness.sign", async (req, _actor, c) => {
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
    const { rows: head } = await c.query<{ id: string }>(
      `select e.id from schedule_entry e where e.project_id = $1 and e.kind = 'install' and ${ENTRY_HEAD}`,
      [projectId],
    );
    if ((head[0]?.id ?? null) !== entryId) {
      throw new HttpError(409, "schedule_moved", "A site review is of the current install entry, and the schedule has moved; reload and try again.", { headEntryId: head[0]?.id ?? null });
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
