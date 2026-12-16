import { formatDollarsGrouped, formatJobNumber, isOwnJob, mayReadJobAmounts, STEP_GROUPS, STEPS, type Step } from "@rooftec/domain";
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
  /** A SAMPLE job (migration 310): the card labels it. */
  sample?: boolean;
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
  return cents === null ? { contractCents: null, contractWord: "unknown" } : { contractCents: Number(cents), contractWord: `${formatDollarsGrouped(cents)} contract` };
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

export interface ProductivityRow { key: string; thisMonth: number; lastMonth: number }
export interface ProductivityBody {
  period: { thisStart: string; thisEnd: string; lastStart: string; lastEnd: string; dayOfMonth: number; daysInMonth: number };
  rows: ProductivityRow[];
  mine?: ProductivityRow[];
}

/**
 * The six productivity counts (A25b), in order. Each counts a job once per period where the event is a step entry, and excludes soft-deleted
 * jobs. `own` is the Sales "Yours" test: isOwnJob's rule (sold_by or accountable_user_id) on the job, or the person's own act for a proposal
 * (issued_by) and a call (by_user_id). $1 company, $2 this month's start, $3 the start of tomorrow, $4 last month's start, $5 the person.
 */
const OWN_JOB = "(p.sold_by = $5 or p.accountable_user_id = $5)";
const PRODUCTIVITY: Array<{ key: string; id: string; from: string; ts: string; where: string; own: string }> = [
  { key: "leads", id: "p.id", from: "project p", ts: "p.created_at", where: "true", own: OWN_JOB },
  { key: "inspections", id: "e.project_id", from: "project_step_entered e join project p on p.company_id = e.company_id and p.id = e.project_id", ts: "e.entered_at", where: "e.step = 'inspection'", own: OWN_JOB },
  { key: "proposals", id: "v.id", from: "estimate_version v join project p on p.company_id = v.company_id and p.id = v.project_id", ts: "v.issued_at", where: "v.amends_id is null", own: "v.issued_by = $5" },
  { key: "agreements", id: "a.id", from: "agreement a join estimate_version v on v.company_id = a.company_id and v.id = a.version_id join project p on p.company_id = a.company_id and p.id = a.project_id", ts: "a.executed_at", where: "a.executed_at is not null and v.amends_id is null", own: OWN_JOB },
  { key: "installs", id: "e.project_id", from: "project_step_entered e join project p on p.company_id = e.company_id and p.id = e.project_id", ts: "e.entered_at", where: "e.step = 'install'", own: OWN_JOB },
  { key: "calls", id: "k.id", from: "call_activity k join project p on p.company_id = k.company_id and p.id = k.project_id", ts: "k.at", where: "true", own: "k.by_user_id = $5" },
];

/** A sample job (migration 310; a practice signature, 313) stays out of these counts unless the request asks (includeSample=1). A literal: no query's parameter list changes. */
const noSample = (req: express.Request): string => (req.query.includeSample === "1" ? "" : " and not p.sample");

export function registerDashboardCardRoutes(api: express.Router, route: Route): void {
  // Month bounds in the company's time zone (company.time_zone): the month starts at local midnight, and "this month so far" runs to the end
  // of today (local). project.read, like the other /home routes: every office role (the General contractor through the pipeline area), never Crew.
  api.get("/home/productivity", route("project.read", async (req, actor, c) => {
    const b = (await c.query<{ ts: Date; te: Date; ls: Date; this_start: string; today: string; last_start: string; last_end: string; dom: number; dim: number }>(
      `with z as (select time_zone as tz, (now() at time zone time_zone) as local from company where id = $1),
            m as (select tz, local, date_trunc('month', local) as ms from z)
       select (ms at time zone tz) as ts, ((local::date + 1)::timestamp at time zone tz) as te, ((ms - interval '1 month') at time zone tz) as ls,
              to_char(ms, 'YYYY-MM-DD') as this_start, to_char(local, 'YYYY-MM-DD') as today,
              to_char(ms - interval '1 month', 'YYYY-MM-DD') as last_start, to_char(ms - interval '1 day', 'YYYY-MM-DD') as last_end,
              extract(day from local)::int as dom, extract(day from (ms + interval '1 month' - interval '1 day'))::int as dim
         from m`,
      [actor.companyId],
    )).rows[0]!;
    const count = async (own: boolean): Promise<ProductivityRow[]> => {
      const out: ProductivityRow[] = [];
      for (const q of PRODUCTIVITY) {
        const r = (await c.query<{ this_n: number; last_n: number }>(
          `select count(distinct ${q.id}) filter (where ${q.ts} >= $2 and ${q.ts} < $3)::int as this_n,
                  count(distinct ${q.id}) filter (where ${q.ts} >= $4 and ${q.ts} < $2)::int as last_n
             from ${q.from} where p.company_id = $1 and p.deleted_at is null${noSample(req)} and ${q.where}${own ? ` and ${q.own}` : ""}`,
          own ? [actor.companyId, b.ts, b.te, b.ls, actor.userId] : [actor.companyId, b.ts, b.te, b.ls],
        )).rows[0]!;
        out.push({ key: q.key, thisMonth: r.this_n, lastMonth: r.last_n });
      }
      return out;
    };
    const body: ProductivityBody = {
      period: { thisStart: b.this_start, thisEnd: b.today, lastStart: b.last_start, lastEnd: b.last_end, dayOfMonth: b.dom, daysInMonth: b.dim },
      rows: await count(false),
    };
    if (actor.role === "estimator") body.mine = await count(true);
    return { body };
  }));

  api.get("/home/pipeline", route("project.read", async (req, _a, c) => {
    const { rows } = await c.query<{ id: string }>(`select p.id from project p where p.deleted_at is null${noSample(req)}`);
    const counted = countSteps((await stepsOf(c, rows.map((r) => r.id))).values());
    // Opportunity Leads is an unfiled inquiry with no job (A19): it counts inquiries, never a job.
    counted["opportunity-leads"] = (await c.query<{ n: number }>(`select count(*)::int as n from inquiry where ${OPEN_STORM}`)).rows[0]!.n;
    return { body: { groups: pipelineGroups(counted) } };
  }));

  // "Your last" jobs read this person's own audit rows from the last 90 days only (the table grows without bound and the card shows six
  // jobs): a job last worked on longer ago than that is not listed. A time bound, no migration (A25a review).
  api.get("/home/projects", route("project.read", async (_req, actor, c) => {
    const { rows } = await c.query<{ id: string; job_number: number; address_line: string | null; unit: string | null; sold_by: string | null; accountable_user_id: string | null; customer: string | null; contract: string | null; sample: boolean; last_at: Date }>(
      `with mine as (
         select pid, max(at) as at from (
           select at, case when table_name = 'project' then record_id else after->>'project_id' end as pid
             from audit_event where actor_user_id = $1 and at > now() - interval '90 days') w
          where pid ~ '${UUID}' group by pid)
       select p.id, p.job_number, p.sample, mine.at as last_at, pr.address_line, pr.unit, p.sold_by, p.accountable_user_id,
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
        id: r.id, jobNumber: formatJobNumber(r.job_number), address: r.address_line, unit: r.unit, customer: r.customer, step: steps.get(r.id)!, lastWorkedAt: new Date(r.last_at).toISOString(), sample: r.sample,
        ...contractFigure(r.contract === null ? null : BigInt(r.contract)),
      };
      // The same left-out keys the job read routes use, decided per job: Sales keep the figure on their own jobs, the General contractor has none.
      const own = isOwnJob(actor.role, actor.userId, { soldBy: r.sold_by, accountableUserId: r.accountable_user_id });
      return mayReadJobAmounts(actor.role, own, can(actor, "amounts.read"), removed) ? job : { ...(stripAmounts(job) as object), amountsWithheld: true };
    });
    return { body: { projects: body } };
  }));

  api.get("/home/leads", route("lead.create", async (req, _a, c) => {
    const opportunities = (await c.query<{ n: number }>(`select count(*)::int as n from inquiry where ${OPEN_STORM}`)).rows[0]!.n;
    const inLeads = (await c.query<{ n: number }>(`select count(*)::int as n from project p where ${IN_LEADS}${noSample(req)}`)).rows[0]!.n;
    return { body: { opportunities, inLeads } };
  }));
}
