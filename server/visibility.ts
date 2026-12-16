import type express from "express";
import type pg from "pg";

import type { RevenueSwitch } from "../app/lib/viewer";
import { type Action, type Actor, HttpError, type Role } from "./authorize";
import { type Handler, oneOf } from "./http";

/**
 * Show revenue totals (A16a; plan 1.4, 1.4a, W3). One switch per role, stored on the server, off for every role until the Owner or an
 * Admin turns it on, except the Owner's own, which is always on (Carson, 2026-12-16): a role with no row in revenue_visibility (migration 045) is off, and Crew are never on.
 * The Owner and an Admin share the Owner's row. The newest row for a role is its value, read inside the request's tenant transaction, so
 * a change applies at the next action.
 *
 *   GET  /api/company/revenue-switch   the four rows (role, on or off, who holds it): Owner/Admin (company.configure)
 *   POST /api/company/revenue-switch   { role, on, confirmed }: turning a role on needs the confirm of the design's sheet (P-118)
 *
 * A company total is a figure that adds up across jobs (paid, outstanding, revenue; the Dashboard and Reports, plan 1.4a item 6). Every
 * route that answers one is written `route(action, totals(handler))`: the switch is checked first, and a role with it off gets 403, never
 * a zero. A figure for one job is not a company total; it follows the job's own rules (job-scope.ts). The A15 sweeps call every
 * registered route with every switch off and fail on COMPANY_TOTAL_KEY in any answer, so a route that returns one without `totals` fails.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

export const REVENUE_ROLES = ["owner_admin", "project_manager", "estimator", "general_contractor"] as const;
type RevenueRole = RevenueSwitch["role"];

/** The keys a company total goes by in an answer: the sweeps look for these. */
export const COMPANY_TOTAL_KEY = /^(companyTotal\w*|revenueTotal\w*|pipelineTotal\w*|paidTotal\w*|outstandingTotal\w*)$/i;

/** The sentence for a role with its switch off; the word files carry it as app.company-totals-are-off-for-your-role. */
export const REVENUE_OFF = "Company totals are off for your role. The Owner or an Admin turns them on in Settings.";

/** Every role's switch, with the members who hold it. A role with no row is off. */
export async function revenueSwitches(c: pg.PoolClient): Promise<RevenueSwitch[]> {
  const stored = await c.query<{ role: RevenueRole; shown: boolean }>("select distinct on (role) role, shown from revenue_visibility where company_id = app_company_id() order by role, seq desc");
  const people = await c.query<{ role: RevenueRole; who: string }>(
    `select m.role, string_agg(n.name, ', ' order by n.name) as who
       from membership m join company_member_names() n on n.user_id = m.user_id
      where m.company_id = app_company_id() and m.revoked_at is null group by m.role`,
  );
  return REVENUE_ROLES.map((role) => ({
    role,
    on: role === "owner_admin" || stored.rows.find((r) => r.role === role)?.shown === true,
    who: people.rows.find((r) => r.role === role)?.who ?? "",
  }));
}

/** Whether company totals are on for this role. Crew never. */
export async function revenueTotalsOn(c: pg.PoolClient, role: Role): Promise<boolean> {
  if (!(REVENUE_ROLES as readonly string[]).includes(role)) return false;
  // Carson, 2026-12-16: "Nothing for the owner should be blocked." The Owner (and an Admin, who shares the row) always sees company totals.
  if (role === "owner_admin") return true;
  const { rows } = await c.query<{ shown: boolean }>("select shown from revenue_visibility where company_id = app_company_id() and role = $1 order by seq desc limit 1", [role]);
  return rows[0]?.shown === true;
}

/** Throws 403 unless company totals are on for the actor's role. */
export async function requireRevenueTotals(c: pg.PoolClient, actor: Actor): Promise<void> {
  if (!(await revenueTotalsOn(c, actor.role))) throw new HttpError(403, "revenue_totals_off", REVENUE_OFF);
}

/** Wraps a handler that answers a company total: the switch is checked before anything is read. */
export const totals =
  (handler: Handler): Handler =>
  async (req, actor, c) => {
    await requireRevenueTotals(c, actor);
    return handler(req, actor, c);
  };

export function registerVisibilityRoutes(api: express.Router, route: Route): void {
  api.get("/company/revenue-switch", route("company.configure", async (_req, _a, c) => ({ body: { switches: await revenueSwitches(c) } })));

  api.post("/company/revenue-switch", route("company.configure", async (req, _a, c) => {
    const role = oneOf(req.body, "role", REVENUE_ROLES);
    const on = (req.body as Record<string, unknown> | undefined)?.on;
    if (typeof on !== "boolean") throw new HttpError(400, "invalid", "on is true or false.");
    // The design's confirm (P-118) stands in front of turning a role on; turning one off needs none.
    if (on && (req.body as Record<string, unknown>).confirmed !== true) throw new HttpError(400, "confirm_required", "Confirm before turning company totals on for a role.");
    // One change at a time per company and role, so two requests cannot both read the old value and write twice.
    await c.query("select pg_advisory_xact_lock(hashtextextended('revenue:' || app_company_id()::text || $1, 0))", [role]);
    // The Owner's row is always on (revenueTotalsOn), so a change to it stores nothing.
    if (role !== "owner_admin" && (await revenueTotalsOn(c, role)) !== on) await c.query("insert into revenue_visibility (company_id, role, shown, created_by) values (app_company_id(), $1, $2, app_user_id())", [role, on]);
    return { body: { switches: await revenueSwitches(c) } };
  }));
}
