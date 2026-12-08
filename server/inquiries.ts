import { businessMinutesBetween, DEFAULT_BUSINESS_HOURS, type LeadSource, validWeekHours, type WeekHours } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type Action, HttpError } from "./authorize";
import { type Handler, idParam, text } from "./http";
import { createOrOpenProject, getProject } from "./projects";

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
export async function hoursOf(c: pg.PoolClient): Promise<{ week: WeekHours; timeZone: string; stored: boolean }> {
  const { rows } = await c.query<{ week: WeekHours | null; time_zone: string }>(
    "select (select week from business_hours) as week, time_zone from company where id = app_company_id()",
  );
  return { week: rows[0]!.week ?? DEFAULT_BUSINESS_HOURS, timeZone: rows[0]!.time_zone, stored: rows[0]!.week !== null };
}

export function registerInquiryRoutes(api: express.Router, route: Route): void {
  // Open inquiries, oldest first, each with how long it has waited in business minutes (worked out now, no background job).
  api.get("/inquiries", route("lead.create", async (_req, _a, c) => {
    const { rows } = await c.query<InquiryRow>(
      `select ${COLS} from inquiry where filed_project_id is null and dismissed_at is null order by received_at, id`,
    );
    const { week, timeZone } = await hoursOf(c);
    const now = new Date();
    return {
      body: rows.map((r) => ({
        id: r.id, propertyId: r.property_id, addressLine: r.address_line, city: r.city, sourceKind: r.source_kind,
        receivedAt: r.received_at.toISOString(), notes: r.notes, revision: r.revision,
        waitBusinessMinutes: businessMinutesBetween(r.received_at, now, week, timeZone),
      })),
    };
  }));

  // File as a lead. The row lock makes a second or concurrent file wait, then return the Project the first one made.
  api.post("/inquiries/:id/file", route("lead.create", async (req, actor, c) => {
    const id = idParam(req);
    const { rows } = await c.query<InquiryRow>(`select ${COLS} from inquiry where id = $1 for update`, [id]);
    const q = rows[0];
    if (!q) throw new HttpError(404, "not_found", "Not found.");
    if (q.dismissed_at) throw new HttpError(409, "dismissed", "This inquiry was dismissed.");
    if (q.filed_project_id) return { body: { created: false, reason: "already_filed", project: await getProject(c, q.filed_project_id) } };
    const b = (req.body ?? {}) as Record<string, unknown>;
    const out = await createOrOpenProject(c, actor, {
      workType: b.workType, nextAction: b.nextAction, nextActionDue: b.nextActionDue, accountableUserId: b.accountableUserId,
      idempotencyKey: `inquiry-${q.id}`,
      leadSource: SOURCE_OF[q.source_kind],
      inquiryReceivedAt: q.received_at.toISOString(),
      property: q.property_id ? { id: q.property_id } : { addressLine: q.address_line, city: q.city },
    });
    await c.query("update inquiry set filed_project_id = $2 where id = $1", [id, out.project.id]);
    return { status: out.created ? 201 : 200, body: out };
  }));

  api.post("/inquiries/:id/dismiss", route("lead.create", async (req, actor, c) => {
    const reason = text(req.body, "reason", 500);
    const { rowCount } = await c.query(
      `update inquiry set dismissed_at = now(), dismissed_by = $2, dismissed_reason = $3
        where id = $1 and filed_project_id is null and dismissed_at is null`,
      [idParam(req), actor.userId, reason],
    );
    if (!rowCount) {
      const there = await c.query("select 1 from inquiry where id = $1", [idParam(req)]);
      if (!there.rowCount) throw new HttpError(404, "not_found", "Not found.");
      throw new HttpError(409, "closed", "This inquiry is already filed or dismissed.");
    }
    return { body: { dismissed: true } };
  }));

  api.get("/company/business-hours", route("company.configure", async (_req, _a, c) => ({ body: await hoursOf(c) })));

  api.put("/company/business-hours", route("company.configure", async (req, _a, c) => {
    const week = (req.body as Record<string, unknown> | undefined)?.week;
    if (!validWeekHours(week)) throw new HttpError(400, "invalid", "week must be seven days (Sunday first), each null or an open and close time as HH:MM, open before close.");
    await c.query(
      "insert into business_hours (company_id, week) values (app_company_id(), $1) on conflict (company_id) do update set week = excluded.week",
      [JSON.stringify(week)],
    );
    return { body: await hoursOf(c) };
  }));
}
