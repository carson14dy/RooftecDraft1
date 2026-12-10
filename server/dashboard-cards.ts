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
 *   - "Worked on last" is the jobs the person's own writes touched most recently (audit_event by actor): per job, the newest of those writes.
 *     Only job ids leave the query.
 *   - A retired job is not an open job, so Projects skips it; the strip still counts it: reason "completed" in Follow Up, any other in Lost & Dead.
 *   - amountsWithheld is decided per job, not per request: one person can read the figure on their own jobs and not on others.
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

/** One job on the Projects card. With amounts withheld the contract keys are gone and amountsWithheld is set (per job). */
export interface HomeProject {
  id: string;
  jobNumber: string;
  address: string | null;
  unit: string | null;
  customer: string | null;
  step: Step;
  /** The newest of the person's own writes on the job (ISO time): what "Last worked" is drawn from. */
  lastWorkedAt: string;
  contractCents?: number | null;
  contractWord?: string;
  amountsWithheld?: true;
}
export interface PipelineBody { groups: GroupCount[] }
export interface ProjectsBody { projects: HomeProject[] }
export interface LeadsBody { opportunities: number; inLeads: number }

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
/**
 * Jobs in the Leads step, in SQL: the negation of every other branch of deriveStep (packages/domain/src/steps.ts). Not retired (a retired
 * job without a reason is not retired to deriveStep), no stage past Leads (Paid counts only when done), no quote version, no physical completion.
 */
const IN_LEADS = `(p.status <> 'retired' or p.retirement_reason is null)
  and not exists (select 1 from project_stage_status s where s.project_id = p.id
        and ((s.stage_key in ('inspection', 'quote', 'agreement', 'materials', 'install', 'closeout') and s.state::text <> 'not_started')
          or (s.stage_key = 'paid' and s.state::text = 'done')))
  and not exists (select 1 from estimate_version v where v.project_id = p.id)
  and not exists (select 1 from completion_record r where r.project_id = p.id and r.kind = 'physical')`;

export function registerDashboardCardRoutes(api: express.Router, route: Route): void {
  api.get("/home/pipeline", route("project.read", async (_req, _a, c) => {
    const { rows } = await c.query<{ id: string }>("select id from project where deleted_at is null");
    const counted = countSteps((await stepsOf(c, rows.map((r) => r.id))).values());
    // Opportunity Leads is an unfiled inquiry with no job (A19): it counts inquiries, never a job.
    counted["opportunity-leads"] = (await c.query<{ n: number }>(`select count(*)::int as n from inquiry where ${OPEN_STORM}`)).rows[0]!.n;
    return { body: { groups: pipelineGroups(counted) } };
  }));

  // "Your last" jobs read this person's own audit rows from the last 90 days only (the table grows without bound and the card shows six
  // jobs): a job last worked on longer ago than that is not listed. A time bound, no migration (A25a review).
  api.get("/home/projects", route("project.read", async (_req, actor, c) => {
    const { rows } = await c.query<{ id: string; job_number: number; address_line: string | null; unit: string | null; sold_by: string | null; accountable_user_id: string | null; customer: string | null; contract: string | null; last_at: Date }>(
      `with mine as (
         select pid, max(at) as at from (
           select at, case when table_name = 'project' then record_id else after->>'project_id' end as pid
             from audit_event where actor_user_id = $1 and at > now() - interval '90 days') w
          where pid ~ '${UUID}' group by pid)
       select p.id, p.job_number, mine.at as last_at, pr.address_line, pr.unit, p.sold_by, p.accountable_user_id,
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
        id: r.id, jobNumber: formatJobNumber(r.job_number), address: r.address_line, unit: r.unit, customer: r.customer, step: steps.get(r.id)!, lastWorkedAt: new Date(r.last_at).toISOString(),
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
    const inLeads = (await c.query<{ n: number }>(`select count(*)::int as n from project p where ${IN_LEADS}`)).rows[0]!.n;
    return { body: { opportunities, inLeads } };
  }));
}
