import type express from "express";
import type pg from "pg";

import {
  deriveStep,
  DUPLICATE_RADIUS_METERS,
  formatJobNumber,
  type QuoteState,
  type StageState,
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

import { type Action, type Actor, HttpError } from "./authorize";
import { isUuid } from "./db";
import { type Handler, idParam, oneOf, optionalText, revision, staleOrMissing, text } from "./http";
import { registerProductionRoutes } from "./production";
import { registerSummaryRoutes } from "./project-summary";
import { registerReadinessRoutes } from "./readiness";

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
/** Sources of a stored point: a manual pin (entered) or a Census match (draft). City coordinates are never stored (F1). */
const POINT_SOURCES = ["manual_pin", "census_geocoder"] as const;

export interface DuplicateWarning {
  kind: "nearby_property" | "same_phone" | "same_email";
  propertyId?: string;
  contactId?: string;
  detail: string;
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

async function assertMember(c: pg.PoolClient, userId: string): Promise<void> {
  const { rowCount } = await c.query("select 1 from membership where user_id = $1 and revoked_at is null", [userId]);
  if (!rowCount) throw new HttpError(400, "invalid", "The accountable person must be an active member of your company.");
}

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
  p.job_number, p.inquiry_received_at, p.first_contact_at, p.retirement_reason, p.retired_at, p.revision,
  pr.address_line, pr.unit, pr.city`;

/** The step of each job (A17), worked out from its stages, quote versions, closeout records and retirement. */
async function stepsOf(c: pg.PoolClient, ids: string[]): Promise<Map<string, Step>> {
  const { rows } = await c.query<{ id: string; retired_reason: string | null; stages: Record<string, StageState>; quote_states: QuoteState[]; completions: string[] }>(
    `select p.id, case when p.status = 'retired' then p.retirement_reason::text end as retired_reason,
       (select coalesce(json_object_agg(s.stage_key, s.state), '{}') from project_stage_status s where s.project_id = p.id) as stages,
       (select coalesce(array_agg(distinct v.state::text), '{}') from estimate_version v where v.project_id = p.id) as quote_states,
       (select coalesce(array_agg(distinct r.kind), '{}') from completion_record r where r.project_id = p.id) as completions
     from project p where p.id = any($1::uuid[])`,
    [ids],
  );
  return new Map(rows.map((r) => [r.id, deriveStep({
    stages: r.stages, quoteStates: r.quote_states, physicalComplete: r.completions.includes("physical"), closed: r.completions.includes("closed"), retiredReason: r.retired_reason,
  })]));
}

const withStep = <T extends { id: string; job_number: number }>(rows: T[], steps: Map<string, Step>) =>
  rows.map((r) => ({ ...r, jobNumber: formatJobNumber(r.job_number), step: steps.get(r.id)! }));

/**
 * Logs the step a job is in when it differs from the last one logged (the "entered this period" count). The server calls it after
 * the writes in this file; a quote or closeout write elsewhere is logged at the job's next write here, shortcut: log it
 * from those writes too when a report needs the exact moment.
 */
export async function recordStep(c: pg.PoolClient, projectId: string): Promise<Step> {
  const step = (await stepsOf(c, [projectId])).get(projectId)!;
  await c.query(
    `insert into project_step_entered (company_id, project_id, step)
     select app_company_id(), $1, $2 where (select step from project_step_entered where project_id = $1 order by seq desc limit 1) is distinct from $2`,
    [projectId, step],
  );
  return step;
}

async function getProject(c: pg.PoolClient, id: string) {
  const { rows } = await c.query(`select ${PROJECT_COLUMNS} from project p join property pr on pr.id = p.property_id where p.id = $1`, [id]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  return withStep(rows, await stepsOf(c, [id]))[0]!;
}

/** The create-or-open action. */
export async function createOrOpenProject(c: pg.PoolClient, actor: Actor, body: unknown) {
  const b = obj(body);
  const key = text(b, "idempotencyKey", 200);
  if (key.length < 8) throw new HttpError(400, "invalid", "idempotencyKey must be at least 8 characters.");

  // 1. The same request again: return what it made.
  const again = await c.query<{ id: string }>("select id from project where idempotency_key = $1", [key]);
  if (again.rows[0]) return { created: false, reason: "same_request", project: await getProject(c, again.rows[0].id), warnings: [] };

  // 2. Validate before writing anything.
  const workType = oneOf(b, "workType", workTypes);
  const leadSource = oneOf(b, "leadSource", leadSources);
  const leadSourceOther = optionalText(b, "leadSourceOther", 200);
  if (leadSource === "other" && !leadSourceOther) throw new HttpError(400, "invalid", "Name the lead source when it is Other.");
  const accountable = typeof b.accountableUserId === "string" ? b.accountableUserId : actor.userId;
  const problems = nextActionProblems({ accountableUserId: accountable, nextAction: b.nextAction, nextActionDue: b.nextActionDue });
  if (problems.length) throw new HttpError(400, "invalid", `Every open Project needs ${problems.join(", ")}.`);
  await assertMember(c, accountable);
  const inquiryAt = isoTime(b.inquiryReceivedAt, "inquiryReceivedAt");
  const repeatOf = b.repeatOf === undefined ? null : b.repeatOf;
  if (repeatOf !== null && !isUuid(repeatOf)) throw new HttpError(400, "invalid", "repeatOf must be a Project id.");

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
    if (buildingId !== null) {
      const known = await c.query("select 1 from building_index where id = $1 and gone_at is null", [buildingId]);
      if (!known.rows[0]) throw new HttpError(400, "invalid", "That building is not in the building index.");
    }
    const byBuilding = async () =>
      buildingId === null
        ? null
        : (await c.query<{ id: string; lat: number | null; lng: number | null }>(
            "select id, st_y(location::geometry) as lat, st_x(location::geometry) as lng from property where building_id = $1",
            [buildingId],
          )).rows[0] ?? null;
    const linked = await byBuilding();
    const citySourceId = optionalText(p, "citySourceId", 100) ?? null;
    if (!normalized && !at) throw new HttpError(400, "invalid", "A Property needs an address or a pin.");
    if (p.locationSource === "city_locator" && at) throw new HttpError(400, "invalid", "City coordinates are a display value and are not stored (F1).");
    const source = at ? oneOf({ s: p.locationSource ?? "manual_pin" }, "s", POINT_SOURCES) : citySourceId ? "city_locator" : "none";
    const label = at ? (source === "census_geocoder" ? "draft" : "entered") : null;
    const values = [line ?? null, unit ?? null, city ?? null, optionalText(p, "state", 40) ?? null, optionalText(p, "postalCode", 20) ?? null,
      normalized, normalizedUnit, at?.lng ?? null, at?.lat ?? null, source, label, citySourceId, buildingId];
    const insertSql = `insert into property (company_id, address_line, unit, city, state, postal_code, normalized_address, normalized_unit, location,
        location_source, location_label, city_source_id, city_source_at, building_id)
      values (app_company_id(), $1, $2, $3, $4, $5, $6, $7,
              case when $8::float8 is null then null else st_setsrid(st_makepoint($8::float8, $9::float8), 4326)::geography end,
              $10, $11, $12, case when $12::text is null then null else now() end, $13)`;
    if (linked) {
      // The building already has this company's property: open it, as the same address would.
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
        propertyId = again!.id;
        at = again!.lat === null || again!.lng === null ? null : { lat: again!.lat, lng: again!.lng };
        propertyReused = true;
      }
    } else {
      propertyId = (await c.query<{ id: string }>(`${insertSql} returning id`, values)).rows[0]!.id;
    }
  }

  if (repeatOf) {
    const r = await c.query("select 1 from project where id = $1 and property_id = $2", [repeatOf, propertyId]);
    if (!r.rowCount) throw new HttpError(400, "invalid", "A repeat job repeats a Project on the same Property.");
  }

  const warnings = await duplicateWarnings(c, { propertyId, at, phone, email });

  // 4. The Project: ON CONFLICT covers the idempotency key and DUP-1 at once, so concurrent creates settle here.
  const inserted = await c.query<{ id: string }>(
    `insert into project (company_id, property_id, work_type, repeat_of, idempotency_key, lead_source, lead_source_other,
       accountable_user_id, next_action, next_action_due, inquiry_received_at)
     values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8, $9, coalesce($10::timestamptz, now()))
     on conflict do nothing returning id`,
    [propertyId, workType, repeatOf, key, leadSource, leadSourceOther ?? null, accountable, String(b.nextAction).trim(), b.nextActionDue, inquiryAt ?? null],
  );
  if (!inserted.rows[0]) {
    const sameKey = await c.query<{ id: string }>("select id from project where idempotency_key = $1", [key]);
    if (sameKey.rows[0]) return { created: false, reason: "same_request", project: await getProject(c, sameKey.rows[0].id), warnings };
    const open = await c.query<{ id: string }>(
      "select id from project where property_id = $1 and work_type = $2 and status = 'open' and repeat_of is null",
      [propertyId, workType],
    );
    return { created: false, reason: "open_project_exists", project: await getProject(c, open.rows[0]!.id), warnings };
  }
  const projectId = inserted.rows[0].id;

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
    if (phone) {
      await c.query(
        `insert into contact_point (company_id, contact_id, kind, value, normalized, consent_call, consent_text)
         values (app_company_id(), $1, 'phone', $2, $3, $4, $5)`,
        [contactId, String(contactIn!.phone).trim(), phone, contactIn!.consentCall === true, contactIn!.consentText === true],
      );
    }
    if (email) {
      await c.query(
        `insert into contact_point (company_id, contact_id, kind, value, normalized, consent_email)
         values (app_company_id(), $1, 'email', $2, $3, $4)`,
        [contactId, String(contactIn!.email).trim(), email, contactIn!.consentEmail === true],
      );
    }
    await c.query(
      "insert into project_contact (company_id, project_id, contact_id, role, is_primary) values (app_company_id(), $1, $2, 'owner', true)",
      [projectId, contactId],
    );
  }
  return { created: true, project: await getProject(c, projectId), propertyReused, warnings };
}

export function registerProjectRoutes(api: express.Router, route: Route): void {
  api.post("/projects", route("lead.create", async (req, actor, c) => {
    const out = await createOrOpenProject(c, actor, req.body);
    return { status: out.created ? 201 : 200, body: out };
  }));

  api.get("/projects", route("project.read", async (req, _a, c) => {
    const status = req.query.status === "retired" ? "retired" : "open";
    const { rows } = await c.query(
      `select ${PROJECT_COLUMNS} from project p join property pr on pr.id = p.property_id where p.status = $1
       order by p.next_action_due, p.created_at`,
      [status],
    );
    return { body: withStep(rows, await stepsOf(c, rows.map((r) => r.id))) };
  }));

  // "Entered this period": how many jobs entered each step between two dates (A17). `to` is exclusive.
  api.get("/steps/entered", route("project.read", async (req, _a, c) => {
    const date = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
    const [from, to] = [date(req.query.from), date(req.query.to)];
    if (!from || !to) throw new HttpError(400, "invalid", "from and to must be dates.");
    const { rows } = await c.query<{ step: Step; jobs: number }>(
      "select step, count(distinct project_id)::int as jobs from project_step_entered where entered_at >= $1 and entered_at < $2 group by step",
      [from, to],
    );
    return { body: Object.fromEntries(STEPS.map((k) => [k, rows.find((r) => r.step === k)?.jobs ?? 0])) };
  }));

  api.get("/projects/:id", route("project.read", async (req, _a, c) => {
    const id = idParam(req);
    const project = await getProject(c, id);
    const q = async (sql: string) => (await c.query(sql, [id])).rows;
    return {
      body: {
        ...project,
        stages: await q(`select s.stage_key as key, d.label, d.position, s.state, s.revision from project_stage_status s
                         join stage_definition d on d.key = s.stage_key where s.project_id = $1 order by d.position`),
        contacts: await q(`select ct.id, ct.name, pc.role, pc.is_primary,
                             coalesce(json_agg(json_build_object('kind', cp.kind, 'value', cp.value, 'call', cp.consent_call,
                               'text', cp.consent_text, 'email', cp.consent_email)) filter (where cp.id is not null), '[]') as points
                           from project_contact pc join contact ct on ct.id = pc.contact_id
                           left join contact_point cp on cp.contact_id = ct.id
                           where pc.project_id = $1 group by ct.id, ct.name, pc.role, pc.is_primary`),
        calls: await q("select id, at, by_user_id, outcome, note from call_activity where project_id = $1 order by at desc"),
        appointments: await q(`select id, starts_at, ends_at, state, rescheduled_from, cancel_reason, revision from appointment
                               where project_id = $1 order by starts_at`),
        outcomes: await q("select id, kind, appointment_id, note, at, by_user_id from encounter_outcome where project_id = $1 order by at"),
      },
    };
  }));

  // Accountability (A18): the person, the next action and its due date.
  api.patch("/projects/:id", route("project.manage", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const problems = nextActionProblems(b);
    if (problems.length) throw new HttpError(400, "invalid", `Every open Project needs ${problems.join(", ")}.`);
    await assertMember(c, String(b.accountableUserId));
    const { rows } = await c.query(
      `update project set accountable_user_id = $1, next_action = $2, next_action_due = $3
       where id = $4 and revision = $5 returning id`,
      [b.accountableUserId, String(b.nextAction).trim(), b.nextActionDue, id, revision(b)],
    );
    return rows[0] ? { body: await getProject(c, id) } : staleOrMissing(c, "project", id);
  }));

  // Stage-1 action classes with a reason; leaving "dead" is a restore and needs one too (A18/S13).
  api.post("/projects/:id/lead-class", route("project.manage", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const leadClass = oneOf(b, "leadClass", LEAD_CLASSES) as LeadClass;
    const reason = optionalText(b, "reason", 500);
    const current = await getProject(c, id);
    if ((leadClass === "dead" || current.lead_class === "dead") && !reason) {
      throw new HttpError(400, "invalid", "Marking a lead dead, or restoring it, needs a reason.");
    }
    const { rows } = await c.query(
      "update project set lead_class = $1, lead_class_reason = $2 where id = $3 and revision = $4 returning id",
      [leadClass, reason ?? null, id, revision(b)],
    );
    return rows[0] ? { body: await getProject(c, id) } : staleOrMissing(c, "project", id);
  }));

  // A stage status is a status: it never creates a Project or any evidence (CG1, invariant 10).
  api.post("/projects/:id/stages/:key", route("project.manage", async (req, _a, c) => {
    const id = idParam(req);
    const state = oneOf(req.body, "state", STAGE_STATES);
    const stageKey = String(req.params.key);
    const b = obj(req.body);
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
  api.post("/projects/:id/retire", route("project.manage", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const { rows } = await c.query(
      "update project set status = 'retired', retirement_reason = $1, retired_at = now() where id = $2 and revision = $3 and status = 'open' returning id",
      [oneOf(b, "reason", retirementReasons), id, revision(b)],
    );
    if (rows[0]) await recordStep(c, id);
    return rows[0] ? { body: await getProject(c, id) } : staleOrMissing(c, "project", id);
  }));
  api.post("/projects/:id/restore", route("project.manage", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const { rows } = await c.query(
      `update project set status = 'open', retirement_reason = null, retired_at = null, lead_class = 'active', lead_class_reason = $1
       where id = $2 and revision = $3 and status = 'retired' returning id`,
      [text(b, "reason", 500), id, revision(b)],
    );
    if (rows[0]) await recordStep(c, id);
    return rows[0] ? { body: await getProject(c, id) } : staleOrMissing(c, "project", id);
  }));

  // Call activity is a log (append-only); the first answered call stamps first contact (W1).
  api.post("/projects/:id/calls", route("project.manage", async (req, a, c) => {
    const id = idParam(req);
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
  api.post("/projects/:id/appointments", route("project.manage", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    await getProject(c, id);
    const { rows } = await c.query(
      `insert into appointment (company_id, project_id, starts_at, ends_at) values (app_company_id(), $1, $2, $3)
       returning id, starts_at, ends_at, state, revision`,
      [id, isoTime(b.startsAt, "startsAt") ?? (() => { throw new HttpError(400, "invalid", "startsAt is required."); })(), isoTime(b.endsAt, "endsAt") ?? null],
    );
    return { status: 201, body: rows[0] };
  }));
  api.post("/appointments/:id/confirm", route("project.manage", async (req, _a, c) => {
    const id = idParam(req);
    const { rows } = await c.query(
      "update appointment set state = 'confirmed' where id = $1 and revision = $2 and state = 'proposed' returning id, state, revision",
      [id, revision(req.body)],
    );
    return rows[0] ? { body: rows[0] } : staleOrMissing(c, "appointment", id);
  }));
  api.post("/appointments/:id/cancel", route("project.manage", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const { rows } = await c.query(
      "update appointment set state = 'cancelled', cancel_reason = $1 where id = $2 and revision = $3 and state <> 'cancelled' returning id, state, revision",
      [text(b, "reason", 500), id, revision(b)],
    );
    return rows[0] ? { body: rows[0] } : staleOrMissing(c, "appointment", id);
  }));
  // A reschedule cancels the old time and links the new one, so anything tied to the old time can be suppressed.
  api.post("/appointments/:id/reschedule", route("project.manage", async (req, _a, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const startsAt = isoTime(b.startsAt, "startsAt");
    if (!startsAt) throw new HttpError(400, "invalid", "startsAt is required.");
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
  api.post("/projects/:id/outcomes", route("project.manage", async (req, a, c) => {
    const id = idParam(req);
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
  registerReadinessRoutes(api, route);
  // The project summary (A12a).
  registerSummaryRoutes(api, route);
}
