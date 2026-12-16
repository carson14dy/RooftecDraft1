import { createHash } from "node:crypto";

import type express from "express";
import type pg from "pg";

import { isOwnJob } from "@rooftec/domain";
import {
  DUPLICATE_RADIUS_METERS,
  formatJobNumber,
  isAddedLeadSourceKey,
  type LeadSource,
  type Step,
  STEPS,
  LEAD_CLASSES,
  type LeadClass,
  nextActionProblems,
  normalizeAddress,
  normalizeEmail,
  normalizePhone,
  normalizeUnit,
  RETIREMENT_REASONS,
  STORED_LEAD_SOURCES,
  WORK_TYPES,
} from "@rooftec/domain/server";

import { type Action, type Actor, can, canSeeCommission, HttpError, mayManageJobs, mayWorkContacts } from "./authorize";
import { isUuid } from "./db";
import { requireAcknowledged, type Warning } from "./warnings";
import { labelOf, loadLeadSources } from "./lead-sources";
import { assertStageWrite, jobFacts, SALES_NOT_YOURS } from "./job-scope";
import { recordStep, stepsOf } from "./steps";
import { type Handler, idParam, oneOf, optionalText, revision, staleOrMissing, text } from "./http";
import { registerChangeRequestRoutes } from "./change-requests";
import { registerProductionRoutes } from "./production";
import { registerSummaryRoutes } from "./project-summary";
import { registerReadinessRoutes } from "./readiness";
import { sampleVisible } from "./sample-scope";

/**
 * Leads and Projects (T7). A lead is a stage-1 Project, and New lead and + Project are this one
 * create-or-open action (Dec. 19):
 *   * the same idempotency key returns the Project it made: a double tap or a retry makes one Project;
 *   * the same address and unit is the same Property, and an open Project of the same work type on it is
 *     opened, not duplicated: two tabs make one Project (DUP-1, FX01, invariant 4);
 *   * near-duplicates (a point within DUP-2's 15 m, the same phone or email) come back as warnings and
 *     never block (DUP-2).
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const leadSources = STORED_LEAD_SOURCES;
const workTypes = Object.keys(WORK_TYPES) as (keyof typeof WORK_TYPES)[];
const retirementReasons = Object.keys(RETIREMENT_REASONS) as (keyof typeof RETIREMENT_REASONS)[];
const STAGE_STATES = ["not_started", "in_progress", "held", "done"] as const;
const CALL_OUTCOMES = ["answered", "no_answer", "left_message", "wrong_number", "call_back_requested"] as const;
const ENCOUNTERS = ["opt_out", "lost", "duplicate"] as const;
/**
 * The language a job is sold in (W40): English unless said otherwise. Whoever creates the lead (Owner/Admin, Project manager or Sales) may
 * pick it at create; changing it after create is project.manage (Owner/Admin, Project manager) and takes a note. Sales changing it on his
 * own jobs is skipped for now (Owner first, Carson 2026-12-09).
 */
const SALES_LANGUAGES = ["en", "es"] as const;
/** Sources of a stored point: a manual pin (entered) or a Census match (draft). City coordinates are never stored (F1). */
const POINT_SOURCES = ["manual_pin", "census_geocoder"] as const;

export interface DuplicateWarning {
  kind: "nearby_property" | "same_phone" | "same_email";
  propertyId?: string;
  contactId?: string;
  detail: string;
}

/**
 * A visit that has arrived happened, so cancelling or moving it afterwards is a warning (Carson, 2026-12-16): the visit stays on record as arrived, with its first
 * arrival time. The facts include the action and the new time, so a different change asks again. The database's trigger twin (360) lets the write through once the
 * press is on record.
 */
async function acknowledgeChangeAfterArrival(c: pg.PoolClient, appointmentId: string, body: unknown, change: { action: "cancel" | "reschedule"; newStart?: string }): Promise<void> {
  const { rows } = await c.query<{ arrived_at: Date | null; project_id: string }>("select arrived_at, project_id from appointment where id = $1", [appointmentId]);
  const v = rows[0];
  if (!v?.arrived_at) return;
  await requireAcknowledged(c, { table: "appointment", id: appointmentId, projectId: v.project_id }, [{
    key: "appointment.change_after_arrival",
    text: `This visit was marked arrived on ${v.arrived_at.toISOString().slice(0, 10)}, so it happened. ${change.action === "cancel" ? "Cancelling" : "Moving"} it does not remove the arrival from the job's record.`,
    values: { appointment: appointmentId, arrivedAt: v.arrived_at.toISOString(), action: change.action, ...(change.newStart ? { newStart: change.newStart } : {}) },
  }], body);
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

function point(body: Record<string, unknown>): { lat: number; lng: number } | null {
  const { lat, lng } = body;
  if (lat === undefined && lng === undefined) return null;
  if (typeof lat !== "number" || typeof lng !== "number" || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    throw new HttpError(400, "invalid", "lat and lng must be numbers in range.");
  }
  return { lat, lng };
}

function isoTime(value: unknown, key: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || Number.isNaN(Date.parse(value))) throw new HttpError(400, "invalid", `${key} must be a date and time.`);
  return new Date(value).toISOString();
}

/**
 * The accountable person must belong to this company. A member who has left (a revoked membership) is a warning, not a stop: the job may still name
 * them after Acknowledge (the column is a plain user reference). A person with no membership in this company at all stays a 400, so an Acknowledge
 * can never name another company's user.
 */
async function memberWarning(c: pg.PoolClient, userId: string): Promise<Warning | null> {
  const { rows } = await c.query<{ active: boolean }>("select (revoked_at is null) as active from membership where user_id = $1 order by revoked_at is null desc limit 1", [userId]);
  if (!rows[0]) throw new HttpError(400, "invalid", "The accountable person must be a member of your company.");
  return rows[0].active
    ? null
    : { key: "project.accountable_not_active", text: "The accountable person is no longer an active member of your company.", values: { accountableUserId: userId } };
}

/** What an open Project is missing of its accountable person, next action and due date (a bad date is a 400; a missing one is a warning). */
function openFieldsMissing(b: Record<string, unknown>, accountable: unknown): string[] {
  const missing: string[] = [];
  if (typeof accountable !== "string" || !accountable) missing.push("accountable person");
  const next = b.nextAction;
  if (next !== undefined && next !== null && typeof next !== "string") throw new HttpError(400, "invalid", "nextAction must be text.");
  if (typeof next !== "string" || !next.trim()) missing.push("next action");
  const due = b.nextActionDue;
  if (due !== undefined && due !== null && typeof due !== "string") throw new HttpError(400, "invalid", "nextActionDue must be a date such as 2026-12-30.");
  if (typeof due !== "string" || !due.trim()) missing.push("due date");
  else if (nextActionProblems({ accountableUserId: "x", nextAction: "x", nextActionDue: due }).length) throw new HttpError(400, "invalid", "nextActionDue must be a date such as 2026-12-30.");
  return missing;
}

const openWithoutText = (missing: readonly string[]) =>
  `Every open Project needs an accountable person, a next action and a due date. Not set: ${missing.join(", ")}.`;
/** What is stored where the person went on without a next action (the column cannot be empty), and the due date is the day it was saved. */
/** A reason left blank after Acknowledge (the database holds a reason for a dead lead). */
const NO_REASON = "No reason given (warning acknowledged).";
const NO_NEXT_ACTION = "No next action set (warning acknowledged).";

/** Near-duplicates of a property and contact details: warnings only (DUP-2). */
export async function duplicateWarnings(
  c: pg.PoolClient,
  input: { propertyId?: string; at?: { lat: number; lng: number } | null; phone?: string | null; email?: string | null },
): Promise<DuplicateWarning[]> {
  const warnings: DuplicateWarning[] = [];
  if (input.at) {
    const { rows } = await c.query<{ id: string; address_line: string | null; meters: number }>(
      `select id, address_line, round(st_distance(location, st_setsrid(st_makepoint($2, $1), 4326)::geography))::int as meters
       from property
       where location is not null and ($3::uuid is null or id <> $3)
         and st_dwithin(location, st_setsrid(st_makepoint($2, $1), 4326)::geography, $4)
       order by meters`,
      [input.at.lat, input.at.lng, input.propertyId ?? null, DUPLICATE_RADIUS_METERS],
    );
    for (const r of rows) {
      warnings.push({ kind: "nearby_property", propertyId: r.id, detail: `${r.address_line ?? "A pinned property"} is ${r.meters} m away` });
    }
  }
  for (const [kind, value] of [["phone", input.phone], ["email", input.email]] as const) {
    if (!value) continue;
    const { rows } = await c.query<{ contact_id: string; name: string }>(
      `select distinct cp.contact_id, ct.name from contact_point cp join contact ct on ct.id = cp.contact_id
       where cp.kind = $1 and cp.normalized = $2`,
      [kind, value],
    );
    for (const r of rows) {
      warnings.push({ kind: kind === "phone" ? "same_phone" : "same_email", contactId: r.contact_id, detail: `${r.name} has the same ${kind}` });
    }
  }
  return warnings;
}

const PROJECT_COLUMNS = `p.id, p.property_id, p.work_type, p.repeat_of, p.lead_source, p.lead_source_other, p.status, p.lead_class,
  p.lead_class_reason, p.accountable_user_id, p.next_action, to_char(p.next_action_due, 'YYYY-MM-DD') as next_action_due,
  p.job_number, p.sales_language, p.inquiry_received_at, p.first_contact_at, p.retirement_reason, p.retired_at, p.revision,
  pr.address_line, pr.unit, pr.city,
  coalesce((select a.time_zone from area a where a.id = p.area_id), (select time_zone from company)) as time_zone, p.sample`;

const withStep = <T extends { id: string; job_number: number }>(rows: T[], steps: Map<string, Step>) =>
  rows.map((r) => ({ ...r, jobNumber: formatJobNumber(r.job_number), step: steps.get(r.id)! }));

/**
 * One Project. "Lead from" (W53) is added only for the Owner or an Admin: it names the commission rate that applies, so it is the commission
 * basis's reader and nobody else (canSeeCommission). Widening it to the Project manager or Sales is an open item for Carson.
 */
export async function getProject(c: pg.PoolClient, id: string, actor?: Actor) {
  const { rows } = await c.query(`select ${PROJECT_COLUMNS} from project p join property pr on pr.id = p.property_id where p.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  const stepped = withStep(rows, await stepsOf(c, [id]))[0]!;
  // The source as the company words it: the key is project.lead_source, its label comes from the list, so a rename shows on old projects.
  const leadSourceKey: string = stepped.lead_source;
  const project = { ...stepped, leadSourceKey, leadSourceLabel: labelOf(await loadLeadSources(c), leadSourceKey) };
  if (!actor || !canSeeCommission(actor)) return project;
  const lead = await c.query<{ lead_type: "company" | "found" }>("select lead_type from project_lead_type where project_id = $1 order by seq desc limit 1", [id]);
  // A29 G5: who sold the job, by name, beside "Lead from" (the Owner or an Admin read it already).
  const sold = (await c.query<{ sold_by: string | null }>("select sold_by from project where id = $1", [id])).rows[0]?.sold_by ?? null;
  return { ...project, leadFrom: lead.rows[0]?.lead_type ?? ("company" as const), soldBy: sold, soldByName: sold ? (await namesOf(c, [sold])).get(sold) ?? null : null };
}

/** Member names for who-lines (company_member_names(): this company's members only). */
async function namesOf(c: pg.PoolClient, ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const wanted = [...new Set(ids.filter((x): x is string => typeof x === "string"))];
  if (wanted.length === 0) return new Map();
  const { rows } = await c.query<{ user_id: string; name: string }>("select user_id, name from company_member_names() where user_id = any($1)", [wanted]);
  return new Map(rows.map((r) => [r.user_id, r.name]));
}

/**
 * A29 G2: what this person may do on this job, decided here so the screen never guesses. Each flag is the answer the matching write gives
 * (project.manage routes: the General contractor is refused every one but a stage move, job-scope.ts; consent is the Owner's or an Admin's;
 * "Lead from" is the commission lock; do-not-contact follows customers.ts: Sales only on a job they own).
 */
export function mayOnJob(actor: Actor, own: boolean) {
  const manage = mayManageJobs(actor);
  return {
    manage,
    consent: manage && actor.role === "owner_admin",
    // Present only when true: the word stays out of every answer to a role that may not change "Lead from" (the commission tests forbid it).
    ...(can(actor, "commission.manage") ? { leadType: true } : {}),
    language: manage && (actor.role === "owner_admin" || actor.role === "project_manager"),
    historyConfirm: can(actor, "history.confirm"),
    movePin: can(actor, "property.manage"),
    dnc: can(actor, "customer.stop") && can(actor, "customer.read") && (actor.role !== "estimator" || own),
    logCall: mayWorkContacts(actor, own),
    bookVisit: mayWorkContacts(actor, own),
  };
}

/** The route's side of mayWorkContacts: a job named by its id, refused 403 with the plain reason where the person may not. */
async function assertWorkContacts(c: pg.PoolClient, actor: Actor, projectId: string): Promise<void> {
  const f = await jobFacts(c, actor, projectId);
  if (mayWorkContacts(actor, f.own)) return;
  if (actor.role === "estimator") throw new HttpError(403, "not_your_job", SALES_NOT_YOURS);
  throw new HttpError(403, "forbidden", "Your role does not allow this.");
}

/** The same for a visit named by its own id: the job it belongs to decides. A missing visit is a 404. */
async function assertWorkContactsOfVisit(c: pg.PoolClient, actor: Actor, appointmentId: string): Promise<void> {
  const { rows } = await c.query<{ project_id: string }>("select project_id from appointment where id = $1", [appointmentId]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  await assertWorkContacts(c, actor, rows[0].project_id);
}

/** The create-or-open action. */
export async function createOrOpenProject(c: pg.PoolClient, actor: Actor, body: unknown, internal = false) {
  const b = obj(body);
  const key = text(b, "idempotencyKey", 200);
  if (key.length < 8) throw new HttpError(400, "invalid", "idempotencyKey must be at least 8 characters.");

  // 1. The same request again: return what it made.
  const again = await c.query<{ id: string }>("select id from project where idempotency_key = $1", [key]);
  if (again.rows[0]) return { created: false, reason: "same_request", project: await getProject(c, again.rows[0].id, actor), warnings: [] };

  // 2. Validate before writing anything.
  const salesLanguage = b.salesLanguage === undefined ? "en" : oneOf(b, "salesLanguage", SALES_LANGUAGES);
  const workType = oneOf(b, "workType", workTypes);
  // The source is a key of the company's list (owner-finish-lead-sources). A retired one is refused for a person's new lead; the server's own
  // creators (a filed inquiry) keep their built-in keys whether retired or not. An added source is stored as its own key (custom_...) with
  // no "other" name; the "Other is named" check applies to the built-in Other only.
  const sourceKey = typeof b.leadSource === "string" ? b.leadSource : "";
  const warns: Warning[] = [];
  const retiredSource = () => warns.push({ key: "project.lead_source_retired", text: "That lead source is retired. The Owner took it out of the list.", values: { leadSource: sourceKey } });
  let leadSource: string;
  let leadSourceOther: string | undefined;
  if (leadSources.includes(sourceKey as LeadSource)) {
    leadSource = sourceKey as LeadSource;
    if (!internal && (await loadLeadSources(c)).find((e) => e.key === sourceKey)?.retired) retiredSource();
    leadSourceOther = optionalText(b, "leadSourceOther", 200);
    if (leadSource === "other" && !leadSourceOther) throw new HttpError(400, "invalid", "Name the lead source when it is Other.");
  } else {
    const entry = isAddedLeadSourceKey(sourceKey) ? (await loadLeadSources(c)).find((e) => e.key === sourceKey) : undefined;
    if (!entry) throw new HttpError(400, "invalid", `leadSource must be one of ${leadSources.join(", ")} or a source the Owner added.`, { field: "leadSource" });
    if (entry.retired) retiredSource();
    leadSource = entry.key;
    leadSourceOther = undefined;
  }
  // No accountable person named means the person entering the lead (never blank: the column needs a person).
  const accountable = typeof b.accountableUserId === "string" && b.accountableUserId ? b.accountableUserId : actor.userId;
  const missing = openFieldsMissing(b, accountable);
  if (missing.length) warns.push({ key: "project.open_without_next_action", text: openWithoutText(missing), values: { missing } });
  const notActive = await memberWarning(c, accountable);
  if (notActive) warns.push(notActive);
  const inquiryAt = isoTime(b.inquiryReceivedAt, "inquiryReceivedAt");
  const repeatOf = b.repeatOf === undefined ? null : b.repeatOf;
  if (repeatOf !== null && !isUuid(repeatOf)) throw new HttpError(400, "invalid", "repeatOf must be a Project id.");

  // A60b: the area the user was working in. It tags a new property only when the point and state place it nowhere; never the default area.
  const chosenAreaId = b.areaId === undefined || b.areaId === null ? null : b.areaId;
  if (chosenAreaId !== null) {
    if (!isUuid(chosenAreaId)) throw new HttpError(400, "invalid", "areaId must be one of this company's areas.");
    const known = await c.query("select 1 from area where company_id = app_company_id() and id = $1", [chosenAreaId]);
    if (!known.rows[0]) throw new HttpError(400, "invalid", "areaId must be one of this company's areas.");
  }

  const contactIn = b.contact === undefined ? null : obj(b.contact);
  const phone = contactIn && typeof contactIn.phone === "string" && contactIn.phone.trim() ? normalizePhone(contactIn.phone) : null;
  const email = contactIn && typeof contactIn.email === "string" && contactIn.email.trim() ? normalizeEmail(contactIn.email) : null;
  if (contactIn?.phone && !phone) throw new HttpError(400, "invalid", "phone must be a ten-digit US number.");
  if (contactIn?.email && !email) throw new HttpError(400, "invalid", "email is not an email address.");
  const contactName = contactIn ? text(contactIn, "name") : null;

  // 3. The Property: an existing one, the same address and unit, or a new pin-only one (A9, A23).
  const p = obj(b.property);
  let propertyId: string;
  let at: { lat: number; lng: number } | null;
  let propertyReused = false;
  if (p.id !== undefined) {
    if (!isUuid(p.id)) throw new HttpError(404, "not_found", "Property not found.");
    const found = await c.query<{ id: string; lat: number | null; lng: number | null }>(
      "select id, st_y(location::geometry) as lat, st_x(location::geometry) as lng from property where id = $1",
      [p.id],
    );
    if (!found.rows[0]) throw new HttpError(404, "not_found", "Property not found.");
    propertyId = found.rows[0].id;
    at = found.rows[0].lat === null || found.rows[0].lng === null ? null : { lat: found.rows[0].lat, lng: found.rows[0].lng };
    propertyReused = true;
  } else {
    const line = optionalText(p, "addressLine", 200);
    const unit = optionalText(p, "unit", 40);
    const city = optionalText(p, "city", 100);
    const normalized = normalizeAddress(line, city);
    const normalizedUnit = normalizeUnit(unit);
    at = point(p);
    // A lead from a dot (MX2): the shared index building it was started from. One property per building per company
    // (migration 023), so a second tap, a retry or a second tab opens the first property instead of making another.
    const buildingId = p.buildingId === undefined || p.buildingId === null ? null : p.buildingId;
    if (buildingId !== null && !isUuid(buildingId)) throw new HttpError(400, "invalid", "buildingId must be a building id.");
    let buildingSample = false;
    if (buildingId !== null) {
      const known = await c.query<{ sample: boolean }>(`select sample from building_index b where id = $1 and gone_at is null and ${sampleVisible("b")}`, [buildingId]);
      if (!known.rows[0]) throw new HttpError(400, "invalid", "That building is not in the building index.");
      // A sample building (migration 311): what is made on it is a sample too, the contact included (the transaction is the request's).
      buildingSample = known.rows[0].sample;
      if (buildingSample) await c.query("select set_config('rooftec_sample.add', 'on', true)");
    }
    // A sample building and a real property (or the reverse) never meet: neither is linked to the other, and nothing is made on the pair, so Remove never meets a real job.
    const sameKind = async (id: string): Promise<void> => {
      if (buildingId === null) return;
      const propertySample = (await c.query<{ sample: boolean }>("select sample from property where id = $1", [id])).rows[0]?.sample === true;
      if (propertySample === buildingSample) return;
      throw new HttpError(
        409,
        buildingSample ? "sample_address_is_real" : "sample_address_is_sample",
        buildingSample ? "This address already belongs to a real property, so the sample building cannot be used for it." : "This building is a real one; the sample address cannot be placed on it.",
      );
    };
    const byBuilding = async () =>
      buildingId === null
        ? null
        : (await c.query<{ id: string; lat: number | null; lng: number | null }>(
            "select id, st_y(location::geometry) as lat, st_x(location::geometry) as lng from property where building_id = $1",
            [buildingId],
          )).rows[0] ?? null;
    const linked = await byBuilding();
    const citySourceId = optionalText(p, "citySourceId", 100) ?? null;
    if (!normalized && !at) throw new HttpError(400, "invalid", "A Property needs an address or a pin. Add a street address and city, or drop a pin on the map.");
    if (p.locationSource === "city_locator" && at) throw new HttpError(400, "invalid", "City coordinates are a display value and are not stored (F1).");
    const source = at ? oneOf({ s: p.locationSource ?? "manual_pin" }, "s", POINT_SOURCES) : citySourceId ? "city_locator" : "none";
    const label = at ? (source === "census_geocoder" ? "draft" : "entered") : null;
    const values = [line ?? null, unit ?? null, city ?? null, optionalText(p, "state", 40) ?? null, optionalText(p, "postalCode", 20) ?? null,
      normalized, normalizedUnit, at?.lng ?? null, at?.lat ?? null, source, label, citySourceId, buildingId];
    // Only a point or state that places the property nowhere falls back to the area the user chose (area_at never guesses); null stays unknown.
    const placed = await c.query<{ id: string | null }>(
      "select area_at(app_company_id(), case when $1::float8 is null then null else st_setsrid(st_makepoint($1::float8, $2::float8), 4326) end, $3::text) as id",
      [at?.lng ?? null, at?.lat ?? null, optionalText(p, "state", 40) ?? null],
    );
    values.push(placed.rows[0]?.id ?? chosenAreaId);
    const insertSql = `insert into property (company_id, address_line, unit, city, state, postal_code, normalized_address, normalized_unit, location,
        location_source, location_label, city_source_id, city_source_at, building_id, area_id)
      values (app_company_id(), $1, $2, $3, $4, $5, $6, $7,
              case when $8::float8 is null then null else st_setsrid(st_makepoint($8::float8, $9::float8), 4326)::geography end,
              $10, $11, $12, case when $12::text is null then null else now() end, $13, $14)`;
    if (linked) {
      // The building already has this company's property: open it, as the same address would.
      await sameKind(linked.id);
      propertyId = linked.id;
      at = linked.lat === null || linked.lng === null ? null : { lat: linked.lat, lng: linked.lng };
      propertyReused = true;
    } else if (normalized) {
      const inserted = await c.query<{ id: string }>(
        `${insertSql} on conflict (company_id, normalized_address, coalesce(normalized_unit, '')) where normalized_address is not null do nothing returning id`,
        values,
      );
      if (inserted.rows[0]) propertyId = inserted.rows[0].id;
      else {
        const existing = await c.query<{ id: string }>(
          "select id from property where normalized_address = $1 and coalesce(normalized_unit, '') = coalesce($2, '')",
          [normalized, normalizedUnit],
        );
        propertyId = existing.rows[0]!.id;
        await sameKind(propertyId);
        propertyReused = true;
        // The same address already has a property: link it to the building if it has none yet.
        if (buildingId !== null) await c.query("update property set building_id = $1 where id = $2 and building_id is null", [buildingId, propertyId]);
      }
    } else if (buildingId !== null) {
      // Two taps at once: the second insert meets the first's building and opens it.
      const inserted = await c.query<{ id: string }>(`${insertSql} on conflict (company_id, building_id) where building_id is not null do nothing returning id`, values);
      if (inserted.rows[0]) propertyId = inserted.rows[0].id;
      else {
        const again = await byBuilding();
        await sameKind(again!.id);
        propertyId = again!.id;
        at = again!.lat === null || again!.lng === null ? null : { lat: again!.lat, lng: again!.lng };
        propertyReused = true;
      }
    } else {
      propertyId = (await c.query<{ id: string }>(`${insertSql} returning id`, values)).rows[0]!.id;
    }
  }

  // A sample property found or made above (an address, a building, an id): the project and the contact are samples too (migration 311).
  if ((await c.query("select 1 from property where id = $1 and sample", [propertyId])).rows[0]) await c.query("select set_config('rooftec_sample.add', 'on', true)");

  if (repeatOf) {
    const r = await c.query("select 1 from project where id = $1 and property_id = $2", [repeatOf, propertyId]);
    if (!r.rowCount) throw new HttpError(400, "invalid", "A repeat job repeats a Project on the same Property.");
  }

  const warnings = await duplicateWarnings(c, { propertyId, at, phone, email });

  // Warnings that do not stop the lead (Carson, 2026-12-16): asked once, after every check that is a real stop, and before the Project is written.
  // The subject is this request's idempotency key (the Project does not exist yet), so the same request sent again with the fingerprints goes through.
  // A refused call rolls the whole create back.
  if (warns.length) {
    await requireAcknowledged(c, { table: "project", id: key.length <= 80 ? key : createHash("sha256").update(key).digest("hex"), projectId: null }, warns, body);
  }

  // 4. The Project: ON CONFLICT covers the idempotency key and DUP-1 at once, so concurrent creates settle here.
  const inserted = await c.query<{ id: string }>(
    `insert into project (company_id, property_id, work_type, repeat_of, idempotency_key, lead_source, lead_source_other,
       accountable_user_id, next_action, next_action_due, inquiry_received_at, sold_by, sales_language)
     values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, coalesce($9::date, (now() at time zone (select time_zone from company))::date), coalesce($10::timestamptz, now()), $11, $12)
     on conflict do nothing returning id`,
    // A15: a lead a Sales person enters himself is his sale from the start (own job); the Owner or an Admin names any other seller later.
    [propertyId, workType, repeatOf, key, leadSource, leadSourceOther ?? null, accountable, missing.includes("next action") ? NO_NEXT_ACTION : String(b.nextAction).trim(), missing.includes("due date") ? null : b.nextActionDue, inquiryAt ?? null, actor.role === "estimator" ? actor.userId : null, salesLanguage],
  );
  if (!inserted.rows[0]) {
    const sameKey = await c.query<{ id: string }>("select id from project where idempotency_key = $1", [key]);
    if (sameKey.rows[0]) return { created: false, reason: "same_request", project: await getProject(c, sameKey.rows[0].id, actor), warnings };
    const open = await c.query<{ id: string }>(
      "select id from project where property_id = $1 and work_type = $2 and status = 'open' and repeat_of is null",
      [propertyId, workType],
    );
    return { created: false, reason: "open_project_exists", project: await getProject(c, open.rows[0]!.id, actor), warnings };
  }
  const projectId = inserted.rows[0].id;
  // A15b (W51): a lead a Sales person enters himself is found by him; every other lead reads as a company lead until the Owner or an Admin changes it.
  if (actor.role === "estimator") {
    await c.query(
      "insert into project_lead_type (company_id, project_id, previous_lead_type, lead_type, reason, changed_by) values (app_company_id(), $1, null, 'found', 'Entered by the seller', app_user_id())",
      [projectId],
    );
  }

  // 5. Eight independent stage statuses, the lead stage in progress.
  await c.query(
    `insert into project_stage_status (company_id, project_id, stage_key, state)
     select app_company_id(), $1, key, case when position = 1 then 'in_progress'::stage_state else 'not_started'::stage_state end
     from stage_definition`,
    [projectId],
  );

  await recordStep(c, projectId);

  // 6. The person, with consent per channel (G9).
  if (contactName) {
    const contactId = (await c.query<{ id: string }>("insert into contact (company_id, name) values (app_company_id(), $1) returning id", [contactName])).rows[0]!.id;
    // An unanswered choice stays unknown: the point is stamped (who, when) only when the request sent an explicit yes or no for it (057).
    const answered = (...keys: string[]) => keys.some((k) => typeof contactIn![k] === "boolean");
    if (phone) {
      await c.query("select set_config('rooftec.consent_answered', $1, true)", [answered("consentCall", "consentText") ? "on" : "off"]);
      await c.query(
        `insert into contact_point (company_id, contact_id, kind, value, normalized, consent_call, consent_text)
         values (app_company_id(), $1, 'phone', $2, $3, $4, $5)`,
        [contactId, String(contactIn!.phone).trim(), phone, contactIn!.consentCall === true, contactIn!.consentText === true],
      );
    }
    if (email) {
      await c.query("select set_config('rooftec.consent_answered', $1, true)", [answered("consentEmail") ? "on" : "off"]);
      await c.query(
        `insert into contact_point (company_id, contact_id, kind, value, normalized, consent_email)
         values (app_company_id(), $1, 'email', $2, $3, $4)`,
        [contactId, String(contactIn!.email).trim(), email, contactIn!.consentEmail === true],
      );
    }
    await c.query("select set_config('rooftec.consent_answered', 'off', true)");
    await c.query(
      "insert into project_contact (company_id, project_id, contact_id, role, is_primary) values (app_company_id(), $1, $2, 'owner', true)",
      [projectId, contactId],
    );
  }
  return { created: true, project: await getProject(c, projectId, actor), propertyReused, warnings };
}

export function registerProjectRoutes(api: express.Router, route: Route): void {
  api.post("/projects", route("lead.create", async (req, actor, c) => {
    const out = await createOrOpenProject(c, actor, req.body);
    return { status: out.created ? 201 : 200, body: out };
  }));

  api.get("/projects", route("project.read", async (req, a, c) => {
    const status = req.query.status === "retired" ? "retired" : "open";
    const { rows } = await c.query(
      `select ${PROJECT_COLUMNS}, p.sold_by from project p join property pr on pr.id = p.property_id where p.status = $1 and p.deleted_at is null
       order by p.next_action_due, p.created_at`,
      [status],
    );
    // mayLog: the job's logCall flag (mayWorkContacts), so the New menu's Log a contact lists only the jobs the server would accept a call on.
    // sold_by is read for that and left out of the answer (the list never named the seller).
    return { body: withStep(rows.map(({ sold_by, ...r }) => ({ ...r, mayLog: mayWorkContacts(a, isOwnJob(a.role, a.userId, { soldBy: sold_by, accountableUserId: r.accountable_user_id })) })), await stepsOf(c, rows.map((r) => r.id))) };
  }));

  // "Entered this period": how many jobs entered each step from the start of `from` up to the start of `to`, both YYYY-MM-DD,
  // midnight in the company's own time zone (Sioux Falls: America/Chicago).
  api.get("/steps/entered", route("project.read", async (req, _a, c) => {
    const day = (v: unknown) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && new Date(v).toISOString().startsWith(v) ? v : null);
    const [from, to] = [day(req.query.from), day(req.query.to)];
    if (!from || !to || from >= to) throw new HttpError(400, "invalid", "from and to must be days such as 2026-12-01, with from before to.");
    const { rows } = await c.query<{ step: Step; jobs: number }>(
      `select step, count(distinct project_id)::int as jobs from project_step_entered
        where entered_at >= ($1::date)::timestamp at time zone (select time_zone from company)
          and entered_at < ($2::date)::timestamp at time zone (select time_zone from company)
          and not exists (select 1 from project d where d.id = project_step_entered.project_id and d.deleted_at is not null) group by step`,
      [from, to],
    );
    return { body: Object.fromEntries(STEPS.map((k) => [k, rows.find((r) => r.step === k)?.jobs ?? 0])) };
  }));

  api.get("/projects/:id", route("project.read", async (req, a, c) => {
    const id = idParam(req);
    const project = await getProject(c, id, a);
    const q = async (sql: string) => (await c.query(sql, [id])).rows;
    const contacts = await q(`select ct.id, ct.name, ct.revision, pc.role, pc.is_primary,
                             coalesce(json_agg(json_build_object('id', cp.id, 'kind', cp.kind, 'value', cp.value, 'call', cp.consent_call,
                               'text', cp.consent_text, 'email', cp.consent_email, 'revision', cp.revision,
                               -- Text is offered only with the person's text consent and while no opt-out is recorded for that person
                               -- or number on any job of the company (058).
                               'mayText', contact_point_may_contact(cp.id, 'text', $1),
                               -- Null for a point made before the record existed: the page reads "not recorded".
                               'consentRecordedAt', cp.consent_recorded_at, 'consentRecordedBy', cp.consent_recorded_by)
                               -- Oldest first, the order POST /projects/:id/contact edits in, so the page's first phone or email is the one the route changes.
                               order by cp.created_at, cp.id) filter (where cp.id is not null), '[]') as points
                           from project_contact pc join contact ct on ct.id = pc.contact_id
                           left join contact_point cp on cp.contact_id = ct.id and cp.normalized <> ''
                           where pc.project_id = $1 group by ct.id, ct.name, ct.revision, pc.role, pc.is_primary`);
    const f = await jobFacts(c, a, id);
    const [history, calls, appointments, outcomes] = [
      await q(`select h.id, h.previous_language as previous, h.new_language as language, h.note, h.changed_by as "changedBy",
                 h.changed_at as "changedAt" from project_sales_language_change h where h.project_id = $1 order by h.seq desc`),
      await q("select id, at, by_user_id, outcome, note from call_activity where project_id = $1 order by at desc"),
      await q(`select id, starts_at, ends_at, state, rescheduled_from, cancel_reason, arrived_at, arrived_by, confirm_note, revision from appointment
               where project_id = $1 order by starts_at`),
      await q("select id, kind, appointment_id, note, at, by_user_id from encounter_outcome where project_id = $1 order by at"),
    ];
    // A29 G3: names beside the ids (the ids stay).
    const names = await namesOf(c, [
      ...history.map((h) => h.changedBy), ...calls.map((x) => x.by_user_id), ...appointments.map((x) => x.arrived_by),
      ...contacts.flatMap((ct: { points: { consentRecordedBy: string | null }[] }) => ct.points.map((p) => p.consentRecordedBy)),
    ]);
    const nameOf = (id: string | null) => (id ? names.get(id) ?? null : null);
    return {
      body: {
        ...project,
        may: mayOnJob(a, f.own),
        mayText: contacts.some((ct: { points: { mayText: boolean }[] }) => ct.points.some((p) => p.mayText)),
        salesLanguageHistory: history.map((h) => ({ ...h, changedByName: nameOf(h.changedBy) })),
        stages: await q(`select s.stage_key as key, d.label, d.position, s.state, s.revision from project_stage_status s
                         join stage_definition d on d.key = s.stage_key where s.project_id = $1 order by d.position`),
        contacts: contacts.map((ct: { points: { consentRecordedBy: string | null }[] }) => ({ ...ct, points: ct.points.map((p) => ({ ...p, consentRecordedByName: nameOf(p.consentRecordedBy) })) })),
        calls: calls.map((x) => ({ ...x, byName: nameOf(x.by_user_id) })),
        appointments: appointments.map((x) => ({ ...x, arrivedByName: nameOf(x.arrived_by) })),
        outcomes,
      },
    };
  }));

  // Accountability (A18): the person, the next action and its due date.
  api.patch("/projects/:id", route("project.manage", async (req, a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const missing = openFieldsMissing(b, b.accountableUserId);
    const warns: Warning[] = [];
    // What is not given stays as it is on the job (the columns cannot be empty); the warning names what is missing.
    if (missing.length) warns.push({ key: "project.open_without_next_action", text: openWithoutText(missing), values: { missing } });
    if (!missing.includes("accountable person")) {
      const notActive = await memberWarning(c, String(b.accountableUserId));
      if (notActive) warns.push(notActive);
    }
    if (warns.length) await requireAcknowledged(c, { table: "project", id, projectId: id }, warns, b);
    const { rows } = await c.query(
      `update project set accountable_user_id = coalesce($1::text, accountable_user_id), next_action = coalesce($2::text, next_action),
         next_action_due = coalesce($3::date, next_action_due)
       where id = $4 and revision = $5 returning id`,
      [missing.includes("accountable person") ? null : b.accountableUserId, missing.includes("next action") ? null : String(b.nextAction).trim(), missing.includes("due date") ? null : b.nextActionDue, id, revision(b)],
    );
    return rows[0] ? { body: await getProject(c, id, a) } : staleOrMissing(c, "project", id);
  }));

  // Stage-1 action classes with a reason; leaving "dead" is a restore and needs one too (A18/S13).
  api.post("/projects/:id/lead-class", route("project.manage", async (req, a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const leadClass = oneOf(b, "leadClass", LEAD_CLASSES) as LeadClass;
    const reason = optionalText(b, "reason", 500);
    const current = await getProject(c, id);
    const needsReason = leadClass === "dead" || current.lead_class === "dead";
    if (needsReason && !reason) {
      await requireAcknowledged(c, { table: "project", id, projectId: id }, [{
        key: "project.lead_class_without_reason",
        text: leadClass === "dead" ? "Marking a lead dead needs a reason, and none was given." : "Restoring a dead lead needs a reason, and none was given.",
        values: { from: current.lead_class, to: leadClass },
      }], b);
    }
    const { rows } = await c.query(
      "update project set lead_class = $1, lead_class_reason = $2 where id = $3 and revision = $4 returning id",
      [leadClass, reason ?? (needsReason ? NO_REASON : null), id, revision(b)],
    );
    return rows[0] ? { body: await getProject(c, id, a) } : staleOrMissing(c, "project", id);
  }));

  // A stage status is a status: it never creates a Project or any evidence (CG1, invariant 10).
  // A27b: the role gate asks the decoded :key here (assertStageWrite), the one gate a Pipeline move asks too; no path pattern stands in for it.
  // The job row is locked first, as a Pipeline move locks it before its stage rows, so the two never wait on each other in a circle.
  api.post("/projects/:id/stages/:key", route("project.manage", async (req, actor, c) => {
    const id = idParam(req);
    const state = oneOf(req.body, "state", STAGE_STATES);
    const stageKey = String(req.params.key);
    assertStageWrite(actor, stageKey);
    const b = obj(req.body);
    await c.query("select 1 from project where id = $1 for update", [id]);
    const { rows } = await c.query(
      "update project_stage_status set state = $1 where project_id = $2 and stage_key = $3 and revision = $4 returning stage_key as key, state, revision",
      [state, id, stageKey, revision(b)],
    );
    if (rows[0]) return { body: { ...rows[0], step: await recordStep(c, id) } };
    const exists = await c.query<{ revision: number }>("select revision from project_stage_status where project_id = $1 and stage_key = $2", [id, stageKey]);
    if (!exists.rows[0]) throw new HttpError(404, "not_found", "Not found.");
    throw new HttpError(409, "stale_revision", `This stage changed since you read it; it is now at revision ${exists.rows[0].revision}.`);
  }));

  // Retirement with a reason, and the archive (S44).
  api.post("/projects/:id/retire", route("project.manage", async (req, a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const reason = oneOf(b, "reason", retirementReasons);
    // A28: a job with an executed agreement that is not cancelled is not retired (migration 101 refuses it again).
    if ((await c.query("select 1 from agreement where project_id = $1 and state = 'executed'", [id])).rowCount) {
      throw new HttpError(409, "agreement_executed", "This job has an executed agreement, so it cannot be retired. Cancel the agreement first.");
    }
    const { rows } = await c.query(
      "update project set status = 'retired', retirement_reason = $1, retired_at = now() where id = $2 and revision = $3 and status = 'open' returning id",
      [reason, id, revision(b)],
    );
    if (rows[0]) await recordStep(c, id);
    return rows[0] ? { body: await getProject(c, id, a) } : staleOrMissing(c, "project", id);
  }));
  api.post("/projects/:id/restore", route("project.manage", async (req, a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    // A47: a deleted job is restored from the Index (index.manage), back to the Archive; it is not un-retired here.
    const gone = await c.query("select 1 from project where id = $1 and deleted_at is not null", [id]);
    if (gone.rowCount) throw new HttpError(409, "deleted", "This job is deleted. The Owner or an Admin restores it from the Index.");
    const { rows } = await c.query(
      `update project set status = 'open', retirement_reason = null, retired_at = null, lead_class = 'active', lead_class_reason = $1
       where id = $2 and revision = $3 and status = 'retired' and deleted_at is null returning id`,
      [text(b, "reason", 500), id, revision(b)],
    );
    if (rows[0]) await recordStep(c, id);
    return rows[0] ? { body: await getProject(c, id, a) } : staleOrMissing(c, "project", id);
  }));

  // Call activity is a log (append-only); the first answered call stamps first contact (W1).
  api.post("/projects/:id/calls", route("project.read", async (req, a, c) => {
    const id = idParam(req);
    await assertWorkContacts(c, a, id);
    const b = obj(req.body);
    const outcome = oneOf(b, "outcome", CALL_OUTCOMES);
    await getProject(c, id);
    const { rows } = await c.query(
      "insert into call_activity (company_id, project_id, by_user_id, outcome, note) values (app_company_id(), $1, $2, $3, $4) returning id, at, outcome",
      [id, a.userId, outcome, optionalText(b, "note", 1000) ?? null],
    );
    if (outcome === "answered") {
      await c.query("update project set first_contact_at = $1 where id = $2 and first_contact_at is null", [rows[0].at, id]);
    }
    return { status: 201, body: rows[0] };
  }));

  // Appointments and encounter outcomes are separate records (CG1).
  api.post("/projects/:id/appointments", route("project.read", async (req, a, c) => {
    const id = idParam(req);
    await assertWorkContacts(c, a, id);
    const b = obj(req.body);
    await getProject(c, id);
    const { rows } = await c.query(
      `insert into appointment (company_id, project_id, starts_at, ends_at) values (app_company_id(), $1, $2, $3)
       returning id, starts_at, ends_at, state, revision`,
      [id, isoTime(b.startsAt, "startsAt") ?? (() => { throw new HttpError(400, "invalid", "startsAt is required."); })(), isoTime(b.endsAt, "endsAt") ?? null],
    );
    return { status: 201, body: rows[0] };
  }));
  api.post("/appointments/:id/confirm", route("project.read", async (req, a, c) => {
    const id = idParam(req);
    await assertWorkContactsOfVisit(c, a, id);
    const b = obj(req.body);
    const { rows } = await c.query(
      "update appointment set state = 'confirmed', confirm_note = $3 where id = $1 and revision = $2 and state = 'proposed' returning id, state, confirm_note, revision",
      [id, revision(b), optionalText(b, "note", 500) ?? null],
    );
    return rows[0] ? { body: rows[0] } : staleOrMissing(c, "appointment", id);
  }));
  // "Arrived": the person at the visit presses it once. The time is the server's (migration 057 stamps it; the request cannot name it) and
  // never changes. A second press changes nothing and returns the first answer. The revision is optional because the answer cannot differ.
  // Legal audit: the arrived time is a server timestamp that may later be used as evidence of the day of the visit; it records the press,
  // not that the person was at the address (no location is taken).
  api.post("/appointments/:id/arrived", route("project.read", async (req, a, c) => {
    const id = idParam(req);
    await assertWorkContactsOfVisit(c, a, id);
    const b = obj(req.body);
    const cur = (await c.query<{ state: string; arrived_at: Date | null; arrived_by: string | null; revision: number; project_id: string; cancel_reason: string | null }>(
      "select state, arrived_at, arrived_by, revision, project_id, cancel_reason from appointment where id = $1 for update",
      [id],
    )).rows[0];
    if (!cur) throw new HttpError(404, "not_found", "Not found.");
    const view = (r: { arrived_at: Date | null; arrived_by: string | null; revision: number }, changed: boolean) =>
      ({ body: { id, arrivedAt: r.arrived_at, arrivedBy: r.arrived_by, revision: r.revision, changed } });
    if (cur.arrived_at) return view(cur, false);
    if (b.revision !== undefined && revision(b) !== cur.revision) return staleOrMissing(c, "appointment", id);
    // A cancelled visit that someone arrived at is a warning, not a stop (Carson, 2026-12-16): after Acknowledge the visit is booked again and the arrival is
    // recorded, so it is never both cancelled and arrived (the database's trigger twin, 360, does the same).
    if (cur.state === "cancelled") {
      await requireAcknowledged(c, { table: "appointment", id, projectId: cur.project_id }, [{
        key: "appointment.arrive_after_cancel",
        text: "This visit was cancelled. Marking it arrived books it again and records that it happened.",
        values: { appointment: id, cancelReason: cur.cancel_reason },
      }], b);
    }
    const { rows } = await c.query("update appointment set arrived_at = now() where id = $1 returning arrived_at, arrived_by, revision", [id]);
    return { status: 201, ...view(rows[0], true) };
  }));
  api.post("/appointments/:id/cancel", route("project.read", async (req, a, c) => {
    const id = idParam(req);
    await assertWorkContactsOfVisit(c, a, id);
    const b = obj(req.body);
    const reason = text(b, "reason", 500);
    await acknowledgeChangeAfterArrival(c, id, b, { action: "cancel" });
    const { rows } = await c.query(
      "update appointment set state = 'cancelled', cancel_reason = $1 where id = $2 and revision = $3 and state <> 'cancelled' returning id, state, revision",
      [reason, id, revision(b)],
    );
    return rows[0] ? { body: rows[0] } : staleOrMissing(c, "appointment", id);
  }));
  // A reschedule cancels the old time and links the new one, so anything tied to the old time can be suppressed.
  api.post("/appointments/:id/reschedule", route("project.read", async (req, a, c) => {
    const id = idParam(req);
    await assertWorkContactsOfVisit(c, a, id);
    const b = obj(req.body);
    const startsAt = isoTime(b.startsAt, "startsAt");
    if (!startsAt) throw new HttpError(400, "invalid", "startsAt is required.");
    await acknowledgeChangeAfterArrival(c, id, b, { action: "reschedule", newStart: startsAt });
    const old = await c.query<{ project_id: string }>(
      "update appointment set state = 'cancelled', cancel_reason = 'rescheduled' where id = $1 and revision = $2 and state <> 'cancelled' returning project_id",
      [id, revision(b)],
    );
    if (!old.rows[0]) return staleOrMissing(c, "appointment", id);
    const { rows } = await c.query(
      `insert into appointment (company_id, project_id, starts_at, ends_at, rescheduled_from) values (app_company_id(), $1, $2, $3, $4)
       returning id, starts_at, ends_at, state, rescheduled_from, revision`,
      [old.rows[0].project_id, startsAt, isoTime(b.endsAt, "endsAt") ?? null, id],
    );
    return { status: 201, body: rows[0] };
  }));
  api.post("/projects/:id/outcomes", route("project.read", async (req, a, c) => {
    const id = idParam(req);
    await assertWorkContacts(c, a, id);
    const b = obj(req.body);
    await getProject(c, id);
    const appointmentId = b.appointmentId === undefined ? null : b.appointmentId;
    if (appointmentId !== null && !isUuid(appointmentId)) throw new HttpError(400, "invalid", "appointmentId must be an appointment id.");
    const { rows } = await c.query(
      `insert into encounter_outcome (company_id, project_id, appointment_id, kind, note, by_user_id)
       values (app_company_id(), $1, $2, $3, $4, $5) returning id, kind, appointment_id, at`,
      [id, appointmentId, oneOf(b, "kind", ENCOUNTERS), optionalText(b, "note", 1000) ?? null, a.userId],
    );
    return { status: 201, body: rows[0] };
  }));

  // Consent per channel (G9): the Owner or an Admin records it; the database holds the same line (013) and stamps who and when (057).
  // Legal audit: this records the choices the Owner or an Admin was told, not the words that were said; the wording and scope of what a
  // customer agreed to is for the lawyer, and text is offered only while the text choice is yes (mayText on the project read).
  api.post("/contact-points/:id/consent", route("project.manage", async (req, a, c) => {
    if (a.role !== "owner_admin") throw new HttpError(403, "forbidden", "Your role does not allow this.");
    const id = idParam(req);
    const b = obj(req.body);
    const choice = (key: string): boolean | null => {
      if (b[key] === undefined) return null;
      if (typeof b[key] !== "boolean") throw new HttpError(400, "invalid", `${key} must be true or false.`);
      return b[key] as boolean;
    };
    const [call, textOk, email] = [choice("consentCall"), choice("consentText"), choice("consentEmail")];
    if (call === null && textOk === null && email === null) throw new HttpError(400, "invalid", "Send at least one of consentCall, consentText and consentEmail.");
    const point = (await c.query<{ kind: "phone" | "email" }>("select kind from contact_point where id = $1", [id])).rows[0];
    if (!point) throw new HttpError(404, "not_found", "Not found.");
    if (point.kind === "email" && (call !== null || textOk !== null)) throw new HttpError(400, "invalid", "An email address holds only the email choice.");
    if (point.kind === "phone" && email !== null) throw new HttpError(400, "invalid", "A phone number holds only the call and text choices.");
    await c.query("select set_config('rooftec.consent_answered', 'on', true)");
    const { rows } = await c.query(
      `update contact_point set consent_call = coalesce($2, consent_call), consent_text = coalesce($3, consent_text), consent_email = coalesce($4, consent_email)
       where id = $1 and revision = $5
       returning id, kind, consent_call as "consentCall", consent_text as "consentText", consent_email as "consentEmail",
         consent_recorded_by as "consentRecordedBy", consent_recorded_at as "consentRecordedAt", revision`,
      [id, call, textOk, email, revision(b)],
    );
    await c.query("select set_config('rooftec.consent_answered', 'off', true)");
    return rows[0] ? { body: rows[0] } : staleOrMissing(c, "contact_point", id);
  }));

  // The lead's primary contact: name, phone, email (Owner/Admin). Consent belongs to a number or address, so a changed or added phone/email starts with
  // no consent: the choices for that point go to false in the same UPDATE (never true, even briefly), and the point keeps its id so a delivery queued
  // to the old value fails its pre-send recheck (recipient_changed). Do-not-contact and opt-outs are untouched; clearing a value is not offered.
  // The stamp: migration 190's trigger clears consent_recorded_by/at when the value changes (Carson, 2026-12-14), so the page reads "not recorded" for the new
  // value; the audit trail still names who changed it. Recording consent later (the consent route) stamps afresh. Same number written differently keeps its stamp.
  api.post("/projects/:id/contact", route("project.manage", async (req, a, c) => {
    if (a.role !== "owner_admin") throw new HttpError(403, "forbidden", "Your role does not allow this.");
    const id = idParam(req);
    const b = obj(req.body);
    await getProject(c, id, a);
    const name = b.name === undefined ? null : text(b, "name");
    // An empty string clears the value (after Acknowledge: the consent goes with it). Anything else that is not text is a 400.
    const given = (key: "phone" | "email"): string | null => {
      if (b[key] === undefined) return null;
      if (typeof b[key] !== "string") throw new HttpError(400, "invalid", `${key} must be text. Send an empty string to clear it.`);
      return (b[key] as string).trim();
    };
    const [rawPhone, rawEmail] = [given("phone"), given("email")];
    const [clearPhone, clearEmail] = [rawPhone === "", rawEmail === ""];
    const [phoneIn, emailIn] = [clearPhone ? null : rawPhone, clearEmail ? null : rawEmail];
    if (name === null && rawPhone === null && rawEmail === null) throw new HttpError(400, "invalid", "Send at least one of name, phone and email.");
    const phoneNorm = phoneIn === null ? null : normalizePhone(phoneIn);
    const emailNorm = emailIn === null ? null : normalizeEmail(emailIn);
    if (phoneIn !== null && !phoneNorm) throw new HttpError(400, "invalid", "phone must be a ten-digit US number.");
    if (emailIn !== null && !emailNorm) throw new HttpError(400, "invalid", "email is not an email address.");
    const person = (await c.query<{ id: string; name: string; revision: number }>(
      `select ct.id, ct.name, ct.revision from project_contact pc join contact ct on ct.id = pc.contact_id
        where pc.project_id = $1 order by pc.is_primary desc, pc.id limit 1 for update of ct`,
      [id],
    )).rows[0];
    if (!person) throw new HttpError(409, "no_contact", "This lead has no customer on file to edit. A customer is added by giving a name when the lead is created (New lead, Name); to add one to this lead, create the lead again with the name, phone or email.");
    type Point = { id: string; value: string; normalized: string; revision: number };
    // The point the page shows: the first with a value (the page and every reader skip blank ones). A blank row is reused only when it is the only
    // row of its kind; otherwise a new value is added as a new point, so an edit never lands on a row the page does not show.
    const pointOf = async (kind: "phone" | "email"): Promise<Point | null> => {
      const rows = (await c.query<Point>("select id, value, normalized, revision from contact_point where contact_id = $1 and kind = $2 order by (normalized = ''), created_at, id for update", [person.id, kind])).rows;
      return rows.find((r) => r.normalized !== "") ?? (rows.length === 1 ? rows[0]! : null);
    };
    const [phone, email] = [await pointOf("phone"), await pointOf("email")];
    // Every revision is checked before anything is written; a mismatch is the stale answer for that row.
    if (name !== null && revision(b) !== person.revision) return staleOrMissing(c, "contact", person.id);
    const rev = (key: string): number => {
      const v = b[key];
      if (!Number.isInteger(v) || (v as number) < 1) throw new HttpError(400, "invalid", `${key} is required: the revision you read.`);
      return v as number;
    };
    if ((phoneIn !== null || clearPhone) && phone && rev("phoneRevision") !== phone.revision) return staleOrMissing(c, "contact_point", phone.id);
    if ((emailIn !== null || clearEmail) && email && rev("emailRevision") !== email.revision) return staleOrMissing(c, "contact_point", email.id);
    // Clearing a phone number or an email address: the consent chosen for it goes with it (migration 190 clears the choices and the stamp when the
    // value changes). The row stays, with an empty value: contact_point is never deleted.
    const clears = ([["phone", clearPhone, phone], ["email", clearEmail, email]] as const).filter(([, want, cur]) => want && cur && cur.normalized !== "");
    if (clears.length) {
      const text = clears.map(([k]) => (k === "phone" ? "phone number" : "email address")).join(" and ");
      await requireAcknowledged(c, { table: "contact", id: person.id, projectId: id }, [{
        key: "contact.clear_value",
        text: `Clearing the ${text} also clears its consent.`,
        values: { cleared: clears.map(([k]) => k), contactPointIds: clears.map(([, , cur]) => cur!.id) },
      }], b);
    }
    const reset: string[] = [];
    await c.query("select set_config('rooftec.consent_answered', 'off', true)");
    for (const [kind, , cur] of clears) {
      const choices = kind === "phone" ? "consent_call = false, consent_text = false" : "consent_email = false";
      const r = await c.query(`update contact_point set value = '', normalized = '', ${choices} where id = $1 and revision = $2`, [cur!.id, cur!.revision]);
      if (!r.rowCount) return staleOrMissing(c, "contact_point", cur!.id);
      reset.push(kind);
    }
    if (name !== null && name !== person.name) {
      const r = await c.query("update contact set name = $1 where id = $2 and revision = $3", [name, person.id, person.revision]);
      if (!r.rowCount) return staleOrMissing(c, "contact", person.id);
    }
    const apply = async (kind: "phone" | "email", value: string | null, norm: string | null, cur: Point | null) => {
      if (value === null || norm === null) return;
      if (!cur) {
        // Added: a new point starts with no consent and no stamp (057 insert branch, consent_answered off).
        await c.query("insert into contact_point (company_id, contact_id, kind, value, normalized) values (app_company_id(), $1, $2, $3, $4)", [person.id, kind, value, norm]);
        reset.push(kind);
      } else if (norm !== cur.normalized) {
        const choices = kind === "phone" ? "consent_call = false, consent_text = false" : "consent_email = false";
        const r = await c.query(`update contact_point set value = $1, normalized = $2, ${choices} where id = $3 and revision = $4`, [value, norm, cur.id, cur.revision]);
        if (!r.rowCount) return staleOrMissing(c, "contact_point", cur.id);
        reset.push(kind);
      } else if (value !== cur.value) {
        // Same number or address, written differently: the consent still belongs to it.
        const r = await c.query("update contact_point set value = $1 where id = $2 and revision = $3", [value, cur.id, cur.revision]);
        if (!r.rowCount) return staleOrMissing(c, "contact_point", cur.id);
      }
    };
    await apply("phone", phoneIn, phoneNorm, phone);
    await apply("email", emailIn, emailNorm, email);
    const view = async (kind: "phone" | "email") =>
      (await c.query(
        `select id, value, revision, consent_call as "consentCall", consent_text as "consentText", consent_email as "consentEmail",
                consent_recorded_by as "consentRecordedBy", consent_recorded_at as "consentRecordedAt"
           from contact_point where contact_id = $1 and kind = $2 and normalized <> '' order by created_at, id limit 1`,
        [person.id, kind],
      )).rows[0] ?? null;
    const now = (await c.query<{ name: string; revision: number }>("select name, revision from contact where id = $1", [person.id])).rows[0]!;
    return { body: { id: person.id, name: now.name, revision: now.revision, phone: await view("phone"), email: await view("email"), consentReset: reset } };
  }));

  // The sales language (W40): a change after the first save takes a note and is kept in history (A29, fifteenth round). Set at create.
  api.post("/projects/:id/sales-language", route("project.manage", async (req, a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const language = oneOf(b, "salesLanguage", SALES_LANGUAGES);
    const note = text(b, "note", 300);
    const rev = revision(b);
    const cur = (await c.query<{ revision: number; sales_language: (typeof SALES_LANGUAGES)[number] }>("select revision, sales_language from project where id = $1 for update", [id])).rows[0];
    if (!cur) throw new HttpError(404, "not_found", "Not found.");
    if (cur.revision !== rev) return staleOrMissing(c, "project", id);
    if (cur.sales_language === language) return { body: { ...(await getProject(c, id, a)), changed: false } };
    // The history row first: the project's language moves only with it (058).
    await c.query(
      "insert into project_sales_language_change (company_id, project_id, previous_language, new_language, note, changed_by) values (app_company_id(), $1, $2, $3, $4, app_user_id())",
      [id, cur.sales_language, language, note],
    );
    await c.query("update project set sales_language = $1 where id = $2 and revision = $3", [language, id, rev]);
    return { status: 201, body: { ...(await getProject(c, id, a)), changed: true } };
  }));

  // A preview of DUP-2 warnings before a create (the create returns them too).
  api.get("/duplicates", route("project.read", async (req, _a, c) => {
    const q = req.query as Record<string, string | undefined>;
    const at = q.lat && q.lng ? point({ lat: Number(q.lat), lng: Number(q.lng) }) : null;
    const warnings = await duplicateWarnings(c, {
      at,
      phone: q.phone ? normalizePhone(q.phone) : null,
      email: q.email ? normalizeEmail(q.email) : null,
    });
    const normalized = normalizeAddress(q.addressLine, q.city);
    const same = normalized
      ? (await c.query<{ id: string }>("select id from property where normalized_address = $1 and coalesce(normalized_unit, '') = coalesce($2, '')", [normalized, normalizeUnit(q.unit)])).rows
      : [];
    return { body: { sameAddressPropertyId: same[0]?.id ?? null, warnings } };
  }));

  // Production records: the schedule, the permit and site reviews (A10).
  registerProductionRoutes(api, route);
  // The change request: the General contractor's scope, quantities and costs of a change, with no price (A36b).
  registerChangeRequestRoutes(api, route);
  registerReadinessRoutes(api, route);
  // The project summary (A12a).
  registerSummaryRoutes(api, route);
}
