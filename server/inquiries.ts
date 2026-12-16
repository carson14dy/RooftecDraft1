import { businessMinutesBetween, DEFAULT_BUSINESS_HOURS, type LeadSource, validWeekHours, type WeekHours } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type Action, HttpError } from "./authorize";
import { type Handler, idParam, text } from "./http";
import { createOrOpenProject, getProject } from "./projects";
import { requireAcknowledged } from "./warnings";

/**
 * Opportunity leads and business hours (A19). An inquiry is a lead nobody has filed: no price, no job number. Filing one
 * goes through the create-or-open Project action (server/projects.ts), so it gets its P-number and its "leads" step then.
 * Nothing here creates an inquiry: there is no public intake route (the website is gone), and no storm-day job writes
 * opportunities yet; a later task inserts them.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/** The lead source a filed inquiry carries, by how it arrived. */
const SOURCE_OF: Record<string, LeadSource> = { storm_opportunity: "storm_opportunity", website_form: "website_form", booking_request: "booking" };

interface InquiryRow {
  id: string; property_id: string | null; address_line: string | null; city: string | null; source_kind: string; received_at: Date;
  notes: string | null; filed_project_id: string | null; dismissed_at: Date | null; revision: number;
}
const COLS = "id, property_id, address_line, city, source_kind, received_at, notes, filed_project_id, dismissed_at, revision";

/** The company's weekly hours and zone: its stored row, or the default reading when it has none. */
export async function hoursOf(c: pg.PoolClient): Promise<{ week: WeekHours; timeZone: string; stored: boolean; revision: number }> {
  const { rows } = await c.query<{ week: WeekHours | null; revision: number | null; time_zone: string }>(
    "select (select week from business_hours) as week, (select revision from business_hours) as revision, time_zone from company where id = app_company_id()",
  );
  return { week: rows[0]!.week ?? DEFAULT_BUSINESS_HOURS, timeZone: rows[0]!.time_zone, stored: rows[0]!.week !== null, revision: rows[0]!.revision ?? 0 };
}

export function registerInquiryRoutes(api: express.Router, route: Route): void {
  // Open inquiries, oldest first, each with how long it has waited in business minutes (worked out now, no background job).
  api.get("/inquiries", route("lead.create", async (_req, _a, c) => {
    const { rows } = await c.query<InquiryRow>(
      `select ${COLS} from inquiry where filed_project_id is null and dismissed_at is null order by received_at, id`,
    );
    const { week, timeZone } = await hoursOf(c);
    const now = new Date();
    // An unusable stored zone leaves the wait unknown, never zero (invariant 6).
    const wait = (from: Date) => { try { return businessMinutesBetween(from, now, week, timeZone); } catch (e) { if (e instanceof RangeError) return null; throw e; } };
    return {
      body: rows.map((r) => ({
        id: r.id, propertyId: r.property_id, addressLine: r.address_line, city: r.city, sourceKind: r.source_kind,
        inquiryReceivedAt: r.received_at.toISOString(), notes: r.notes, revision: r.revision,
        waitBusinessMinutes: wait(r.received_at),
      })),
    };
  }));

  // File as a lead. The row lock makes a second or concurrent file wait, then return the Project the first one made.
  api.post("/inquiries/:id/file", route("lead.create", async (req, actor, c) => {
    const id = idParam(req);
    const { rows } = await c.query<InquiryRow>(`select ${COLS} from inquiry where id = $1 for update`, [id]);
    const q = rows[0];
    if (!q) throw new HttpError(404, "not_found", "Not found.");
    const b = (req.body ?? {}) as Record<string, unknown>;
    if (q.dismissed_at) {
      // A dismissed inquiry is filed only after the dismissal is cleared (the database keeps filed and dismissed apart): one step, after Acknowledge.
      await requireAcknowledged(c, { table: "inquiry", id, projectId: null }, [{
        key: "inquiry.dismissed",
        text: `This inquiry was dismissed on ${q.dismissed_at.toISOString().slice(0, 10)}. Filing it clears the dismissal and files it as a lead.`,
        values: { inquiry: id, dismissedAt: q.dismissed_at.toISOString() },
      }], b);
      await c.query("update inquiry set dismissed_at = null, dismissed_by = null, dismissed_reason = null where id = $1", [id]);
    }
    if (q.filed_project_id) return { body: { created: false, reason: "already_filed", project: await getProject(c, q.filed_project_id, actor), warnings: [] } };
    const out = await createOrOpenProject(c, actor, {
      workType: b.workType, nextAction: b.nextAction, nextActionDue: b.nextActionDue, accountableUserId: b.accountableUserId,
      idempotencyKey: `inquiry-${q.id}`,
      // The create's own warnings (no next action, a left accountable person) ask the same way; the press is on the key `inquiry-<id>`, stable across retries.
      acknowledge: b.acknowledge,
      leadSource: SOURCE_OF[q.source_kind],
      inquiryReceivedAt: q.received_at.toISOString(),
      property: q.property_id ? { id: q.property_id } : { addressLine: q.address_line, city: q.city },
    }, true);
    // Reading, 2026-12-08: an open project on the same house and work type is linked, first source wins (its lead source is not changed).
    await c.query("update inquiry set filed_project_id = $2 where id = $1", [id, out.project.id]);
    return { status: out.created ? 201 : 200, body: { created: out.created, reason: out.created ? "created" : out.reason, project: out.project, warnings: out.warnings } };
  }));

  api.post("/inquiries/:id/dismiss", route("lead.create", async (req, actor, c) => {
    const reason = text(req.body, "reason", 500);
    const id = idParam(req);
    const cur = await c.query<{ filed_project_id: string | null; dismissed_at: Date | null }>("select filed_project_id, dismissed_at from inquiry where id = $1 for update", [id]);
    if (!cur.rows[0]) throw new HttpError(404, "not_found", "Not found.");
    // Dismissing again: the earlier dismissal is replaced by this one, after Acknowledge. A filed inquiry cannot also be dismissed (the database keeps
    // the two apart), so that refusal stays: the job it became is the record.
    if (cur.rows[0].dismissed_at && !cur.rows[0].filed_project_id) {
      await requireAcknowledged(c, { table: "inquiry", id, projectId: null }, [{
        key: "inquiry.already_dismissed",
        text: `This inquiry was already dismissed on ${cur.rows[0].dismissed_at.toISOString().slice(0, 10)}. Dismissing it again replaces that dismissal and its reason.`,
        values: { inquiry: id, dismissedAt: cur.rows[0].dismissed_at.toISOString() },
      }], req.body);
      await c.query("update inquiry set dismissed_at = null, dismissed_by = null, dismissed_reason = null where id = $1", [id]);
    }
    const { rowCount } = await c.query(
      `update inquiry set dismissed_at = now(), dismissed_by = $2, dismissed_reason = $3
        where id = $1 and filed_project_id is null and dismissed_at is null`,
      [id, actor.userId, reason],
    );
    if (!rowCount) {
      throw new HttpError(409, "closed", "This inquiry is already filed or dismissed.");
    }
    return { body: { dismissed: true } };
  }));

  api.get("/company/business-hours", route("company.configure", async (_req, _a, c) => ({ body: await hoursOf(c) })));

  api.put("/company/business-hours", route("company.configure", async (req, _a, c) => {
    const week = (req.body as Record<string, unknown> | undefined)?.week;
    const rev = (req.body as Record<string, unknown> | undefined)?.revision;
    if (!Number.isInteger(rev) || (rev as number) < 0) throw new HttpError(400, "invalid", "revision is required: the revision you read (0 when no hours are stored yet).");
    if (!validWeekHours(week)) throw new HttpError(400, "invalid", "week must be seven days (Sunday first), each null or an open and close time as HH:MM, open before close.");
    const saved = rev === 0
      ? await c.query("insert into business_hours (company_id, week) values (app_company_id(), $1) on conflict do nothing", [JSON.stringify(week)])
      : await c.query("update business_hours set week = $1 where revision = $2", [JSON.stringify(week), rev]);
    if (!saved.rowCount) throw new HttpError(409, "stale_revision", `The hours changed since you read them; they are now at revision ${(await hoursOf(c)).revision}.`);
    return { body: await hoursOf(c) };
  }));
}
