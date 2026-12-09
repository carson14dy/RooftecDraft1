import { formatDollars, formatJobNumber, isOwnJob, mayReadJobAmounts, STEP_GROUPS, STEPS, type Step } from "@rooftec/domain";
import type express from "express";

import { type Action, type Actor, can } from "./authorize";
import { type Handler } from "./http";
import { stripAmounts } from "./job-scope";
import { stepsOf } from "./steps";

/**
 * The Dashboard's three cards (A25a): the pipeline strip, Projects and Opportunity leads. The routes sit under /home, not /dashboard: they
 * answer counts and one job's own figure, never a figure added up across jobs, so the revenue switch (A16a) does not gate them. A route here
 * that adds money across jobs must be written `route(action, totals(handler))` (server/visibility.ts).
 *
 * Readings (2026-12-09, from the design, Artboard-brj7.logic.ts):
 *   - The strip's "now" count (pgTops) is the jobs in each step now, and does not change with the period button; only the "entered this
 *     period" count does, and that is A17's log, which the page already reads from GET /api/steps/entered. This route gives "now" only.
 *   - Opportunity Leads is the open (unfiled, undismissed) storm-opportunity inquiries (Carson, 2026-11-29: "Opportunity Leads hold only
 *     storm opportunities"). "In Leads" is the jobs whose step is Leads.
 *   - "Worked on last" is the jobs the person's own writes touched most recently (audit_event by actor). Only job ids leave the query.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

export interface GroupCount {
  key: string;
  label: string;
  /** Jobs in the group now: the sum of its steps. */
  now: number;
  /** Jobs in each step of the group now. A list, not a map by step id: the step "paid" is a count, and a key named paid reads as money (A15's sweep). */
  steps: Array<{ step: string; jobs: number }>;
}

/** The strip: each stage group's count from the count of each step. Pure. */
export function pipelineGroups(byStep: Partial<Record<Step, number>>): GroupCount[] {
  return STEP_GROUPS.map((g) => {
    const steps = g.steps.map((s) => ({ step: s as string, jobs: byStep[s] ?? 0 }));
    return { key: g.key, label: g.label, now: steps.reduce((a, x) => a + x.jobs, 0), steps };
  });
}

/** How many jobs are in each step, from each job's step. Pure. */
export function countSteps(steps: Iterable<Step>): Record<Step, number> {
  const out = Object.fromEntries(STEPS.map((s) => [s, 0])) as Record<Step, number>;
  for (const s of steps) out[s] += 1;
  return out;
}

/** A job's own figure: the contract in force as dollars with a word, or null and "unknown" (invariant 6). Never summed. */
export function contractFigure(cents: bigint | null): { contractCents: number | null; contractWord: string } {
  return cents === null ? { contractCents: null, contractWord: "unknown" } : { contractCents: Number(cents), contractWord: `$${formatDollars(cents)} contract` };
}

const OPEN_STORM = "source_kind = 'storm_opportunity' and filed_project_id is null and dismissed_at is null";
const UUID = "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$";
/** The newest of the person's own writes looked at: a bound on the cost of the audit read. */
const RECENT_WRITES = 2000;

export function registerDashboardCardRoutes(api: express.Router, route: Route): void {
  api.get("/home/pipeline", route("project.read", async (_req, _a, c) => {
    const { rows } = await c.query<{ id: string }>("select id from project");
    const counted = countSteps((await stepsOf(c, rows.map((r) => r.id))).values());
    // Opportunity Leads is an unfiled inquiry with no job (A19): it counts inquiries, never a job.
    counted["opportunity-leads"] = (await c.query<{ n: number }>(`select count(*)::int as n from inquiry where ${OPEN_STORM}`)).rows[0]!.n;
    return { body: { groups: pipelineGroups(counted) } };
  }));

  api.get("/home/projects", route("project.read", async (_req, actor, c) => {
    const { rows } = await c.query<{ id: string; job_number: number; address_line: string | null; unit: string | null; sold_by: string | null; accountable_user_id: string | null; customer: string | null; contract: string | null }>(
      `with mine as (
         select pid, max(at) as at from (
           select at, case when table_name = 'project' then record_id else after->>'project_id' end as pid
             from audit_event where actor_user_id = $1 order by at desc, id desc limit ${RECENT_WRITES}) w
          where pid ~ '${UUID}' group by pid)
       select p.id, p.job_number, pr.address_line, pr.unit, p.sold_by, p.accountable_user_id,
              (select ct.name from project_contact pc join contact ct on ct.id = pc.contact_id where pc.project_id = p.id order by pc.is_primary desc, ct.name limit 1) as customer,
              (select contract_total_cents(app_company_id(), a.id)::text from agreement a where a.project_id = p.id and a.state = 'executed' order by a.executed_at desc nulls last, a.created_at desc limit 1) as contract
         from mine join project p on p.id = mine.pid::uuid join property pr on pr.id = p.property_id
        where p.status = 'open' order by mine.at desc, p.job_number desc limit 6`,
      [actor.userId],
    );
    const steps = await stepsOf(c, rows.map((r) => r.id));
    const removed = actor.stored?.roleChanges?.amounts === "none";
    const body = rows.map((r) => {
      const job = {
        id: r.id, jobNumber: formatJobNumber(r.job_number), address: r.address_line, unit: r.unit, customer: r.customer, step: steps.get(r.id)!,
        ...contractFigure(r.contract === null ? null : BigInt(r.contract)),
      };
      // The same left-out keys the job read routes use, decided per job: Sales keep the figure on their own jobs, the General contractor has none.
      const own = isOwnJob(actor.role, actor.userId, { soldBy: r.sold_by, accountableUserId: r.accountable_user_id });
      return mayReadJobAmounts(actor.role, own, can(actor, "amounts.read"), removed) ? job : { ...(stripAmounts(job) as object), amountsWithheld: true };
    });
    return { body: { projects: body } };
  }));

  api.get("/home/leads", route("lead.create", async (_req, _a, c) => {
    const opportunities = (await c.query<{ n: number }>(`select count(*)::int as n from inquiry where ${OPEN_STORM}`)).rows[0]!.n;
    const { rows } = await c.query<{ id: string }>("select id from project");
    const inLeads = [...(await stepsOf(c, rows.map((r) => r.id))).values()].filter((s) => s === "leads").length;
    return { body: { opportunities, inLeads } };
  }));
}
