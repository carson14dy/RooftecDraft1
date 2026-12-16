import { formatJobNumber, isOwnJob, mayReadJobAmounts, deriveStep, planMove, RETIREMENT_REASONS, STEP_GROUPS, STEP_LABELS, STEPS, type MoveWarning, type Step } from "@rooftec/domain";
import { type QuoteState, type StageState } from "@rooftec/domain";
import type express from "express";

import { type Action, can, HttpError } from "./authorize";
import { contractFigure, countSteps, type GroupCount, pipelineGroups } from "./dashboard-cards";
import { type Handler, idParam, oneOf, revision } from "./http";
import { assertGcScope, assertMoveFrom, assertMoveTarget, assertStageWrite, stripAmounts } from "./job-scope";
import { recordStep, stepsOf } from "./steps";
import { requireAcknowledged, type Warning } from "./warnings";

/**
 * The Pipeline page's list (A27a): the strip's counts, the chip counts and the jobs, all worked out for the person looking.
 *
 * Readings (2026-12-10):
 *   - The list is the open jobs that are not deleted. Every role with project.read sees every such job (job scope narrows writes and
 *     amounts, not the list); the General contractor sees all of them with no amount.
 *   - mine: the job's sold_by or accountable_user_id is the viewer. There is no Project-manager assignment column.
 *   - wait ("Waiting on Carson"): the job has a quote or change-order version in state draft, awaiting an Owner, Admin or Project
 *     manager approval (permissions.md). A change order is an estimate_version with amends_id set, so one query covers both.
 *   - overdue: next_action_due is before today's date in the company's own time zone.
 *   - held: any stage of the job is in stage state held. There is no Hold table.
 *   - Last activity: the newest updated_at of the job row, its stages and its quote versions. A write that changes none of them
 *     (a photo, a call) does not move it; the audit log is not scanned per job.
 *   - The strip counts every job that is not deleted, retired ones included (Follow Up, Lost & Dead), plus open storm inquiries as
 *     Opportunity Leads, so it equals the Dashboard strip. The chips count the open list only, before the chip filter.
 *   - A job's customer name follows customer.read, as server/customers.ts reads it: the Owner/Admin, the Project manager and the General
 *     contractor (read only) see it on every job unless their customers area was cut; Sales see it on a job they sold or are accountable
 *     for (isOwnJob) and not on another's; Crew has no project.read. Where it is withheld the key is absent and customerWithheld is set,
 *     the way the amount is (never null, never "unknown").
 *   - ?archive=1 lists the retired jobs (Follow Up, Lost & Dead) instead of the open ones, with chip counts over that list; the default list and
 *     its chip counts never hold a retired job.
 *   - A job's amount is the contract figure, per job: withheld keys are absent and amountsWithheld is set. Nothing is summed.
 */

/** The retire without a reason: the retirement reason is a fixed list, so the job is kept as "Other" and the words go in the job's reason note. */
const NO_REASON = "No reason given (warning acknowledged).";
const MOVE_KEYS: Record<MoveWarning["code"], string> = {
  retired: "pipeline.move_retired_job",
  needs_retire: "pipeline.move_to_lost_without_reason",
  closeout_step: "pipeline.move_to_follow_up_before_closeout",
  resets_stage: "pipeline.move_resets_stage",
};
const moveWarning = (w: MoveWarning): Warning => ({ key: MOVE_KEYS[w.code], text: w.message, values: w.values });

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const CHIPS = ["all", "mine", "wait", "overdue", "held"] as const;
type Chip = (typeof CHIPS)[number];
const SORTS = ["due", "last", "step"] as const;
type Sort = (typeof SORTS)[number];

export interface PipelineRow {
  id: string;
  jobNumber: string;
  address: string | null;
  unit: string | null;
  city: string | null;
  /** The primary contact's name; absent (with customerWithheld) where the viewer may not read the customer. */
  customer?: string | null;
  customerWithheld?: true;
  workType: string;
  step: Step;
  nextAction: string | null;
  nextActionDue: string | null;
  accountableUserId: string | null;
  /** ISO time of the newest change to the job, its stages or its quote versions. */
  lastActivityAt: string;
  /** The token a move sends back as its revision: the job's revision plus its stages' revisions. Every write to either moves it. */
  moveRevision?: number;
  /** A SAMPLE job (migration 310): the card labels it. */
  sample?: boolean;
  /** The Leads steps only: the latest call logged (ISO), and the next open appointment (ISO); null when there is none. */
  lastContactAt?: string | null;
  nextVisitAt?: string | null;
  flags: { mine: boolean; wait: boolean; overdue: boolean; held: boolean };
  contractCents?: number | null;
  contractWord?: string;
  amountsWithheld?: true;
}

export interface PipelineListBody {
  rows: PipelineRow[];
  steps: { groups: GroupCount[] };
  chips: Record<Chip, number>;
  today: string;
}

const pick = <T extends string>(v: unknown, allowed: readonly T[], fallback: T, name: string): T => {
  if (v === undefined || v === "") return fallback;
  if (typeof v === "string" && (allowed as readonly string[]).includes(v)) return v as T;
  throw new HttpError(400, "invalid", `${name} must be one of ${allowed.join(", ")}.`);
};

const LEAD_STEPS: ReadonlySet<Step> = new Set(STEP_GROUPS[0].steps);

const OPEN_STORM = "source_kind = 'storm_opportunity' and filed_project_id is null and dismissed_at is null";

export function registerPipelineRoutes(api: express.Router, route: Route): void {
  api.get("/pipeline", route("project.read", async (req, actor, c) => {
    const chip = pick<Chip>(req.query.chip, CHIPS, "all", "chip");
    const sort = pick<Sort>(req.query.sort, SORTS, "due", "sort");
    const archive = req.query.archive === "1";
    const stepKey = req.query.step === undefined || req.query.step === "" ? null : pick<Step>(req.query.step, STEPS, "leads", "step");

    // company_id is named beside row-level security (defence in depth): $1 is the viewer's company.
    const today = (await c.query<{ today: string }>("select to_char((now() at time zone time_zone)::date, 'YYYY-MM-DD') as today from company where id = $1", [actor.companyId])).rows[0]!.today;

    const { rows } = await c.query<{
      id: string; job_number: number; address_line: string | null; unit: string | null; city: string | null; customer: string | null; work_type: string;
      next_action: string | null; next_action_due: string | null; accountable_user_id: string | null; sold_by: string | null; sample: boolean; last_at: Date;
      wait: boolean; held: boolean; contract: string | null; move_revision: number; last_contact: Date | null; next_visit: Date | null;
    }>(
      `select p.id, p.job_number, pr.address_line, pr.unit, pr.city, p.work_type::text as work_type, p.next_action,
              to_char(p.next_action_due, 'YYYY-MM-DD') as next_action_due, p.accountable_user_id, p.sold_by, p.sample,
              (select ct.name from project_contact pc join contact ct on ct.id = pc.contact_id and ct.company_id = $1 where pc.project_id = p.id and pc.company_id = $1 order by pc.is_primary desc, ct.name limit 1) as customer,
              greatest(p.updated_at, (select max(s.updated_at) from project_stage_status s where s.project_id = p.id),
                       (select max(v.updated_at) from estimate_version v where v.project_id = p.id)) as last_at,
              (p.revision + coalesce((select sum(s.revision) from project_stage_status s where s.project_id = p.id), 0))::int as move_revision,
              (select max(ca.at) from call_activity ca where ca.project_id = p.id and ca.company_id = $1) as last_contact,
              (select min(ap.starts_at) from appointment ap where ap.project_id = p.id and ap.company_id = $1 and ap.state in ('proposed', 'confirmed') and ap.starts_at >= now()) as next_visit,
              exists (select 1 from estimate_version v where v.project_id = p.id and v.state = 'draft') as wait,
              exists (select 1 from project_stage_status s where s.project_id = p.id and s.state = 'held') as held,
              (select contract_total_cents(app_company_id(), a.id)::text from agreement a where a.project_id = p.id and a.state = 'executed' order by a.executed_at desc nulls last, a.created_at desc limit 1) as contract
         from project p join property pr on pr.id = p.property_id
        where p.company_id = $1 and pr.company_id = $1 and p.status = ${archive ? "'retired'" : "'open'"} and p.deleted_at is null
        order by p.next_action_due, p.created_at`,
      [actor.companyId],
    );

    // The strip: every job that is not deleted (retired ones too), as the Dashboard counts, plus the open storm inquiries.
    const all = (await c.query<{ id: string }>("select id from project where company_id = $1 and deleted_at is null", [actor.companyId])).rows.map((r) => r.id);
    const steps = await stepsOf(c, all);
    const counted = countSteps(steps.values());
    counted["opportunity-leads"] = (await c.query<{ n: number }>(`select count(*)::int as n from inquiry where company_id = $1 and ${OPEN_STORM}`, [actor.companyId])).rows[0]!.n;

    const removed = actor.stored?.roleChanges?.amounts === "none";
    const built: PipelineRow[] = rows.map((r) => {
      const job = {
        id: r.id, jobNumber: formatJobNumber(r.job_number), address: r.address_line, unit: r.unit, city: r.city, customer: r.customer, workType: r.work_type,
        step: steps.get(r.id)!, nextAction: r.next_action, nextActionDue: r.next_action_due, accountableUserId: r.accountable_user_id,
        lastActivityAt: new Date(r.last_at).toISOString(),
        moveRevision: r.move_revision,
        sample: r.sample,
        ...(LEAD_STEPS.has(steps.get(r.id)!)
          ? { lastContactAt: r.last_contact ? new Date(r.last_contact).toISOString() : null, nextVisitAt: r.next_visit ? new Date(r.next_visit).toISOString() : null }
          : {}),
        flags: {
          mine: r.sold_by === actor.userId || r.accountable_user_id === actor.userId,
          wait: r.wait,
          overdue: r.next_action_due !== null && r.next_action_due < today,
          held: r.held,
        },
        ...contractFigure(r.contract === null ? null : BigInt(r.contract)),
      };
      const own = isOwnJob(actor.role, actor.userId, { soldBy: r.sold_by, accountableUserId: r.accountable_user_id });
      // The same rule as server/customers.ts: customer.read, and for Sales (estimator) only a customer on a job of their own.
      const customerOk = can(actor, "customer.read") && (actor.role !== "estimator" || own);
      const { customer, ...noName } = job;
      const shown = customerOk ? job : { ...noName, customerWithheld: true as const };
      return mayReadJobAmounts(actor.role, own, can(actor, "amounts.read"), removed) ? shown : ({ ...(stripAmounts(shown) as object), amountsWithheld: true } as PipelineRow);
    });

    const chips = Object.fromEntries(CHIPS.map((k) => [k, k === "all" ? built.length : built.filter((r) => r.flags[k]).length])) as Record<Chip, number>;

    const order = new Map<string, number>(STEPS.map((s, i) => [s, i]));
    const due = (a: PipelineRow, b: PipelineRow) => (a.nextActionDue ?? "9999").localeCompare(b.nextActionDue ?? "9999");
    let list = built.filter((r) => (chip === "all" || r.flags[chip]) && (stepKey === null || r.step === stepKey));
    // The SQL order is due date then created_at, and Array.sort is stable, so each sort keeps it as its tie-break.
    if (sort === "last") list = [...list].sort((a, b) => b.lastActivityAt.localeCompare(a.lastActivityAt));
    else if (sort === "step") list = [...list].sort((a, b) => order.get(a.step)! - order.get(b.step)! || due(a, b));
    else list = [...list].sort(due);

    return { body: { rows: list, steps: { groups: pipelineGroups(counted) }, chips, today } satisfies PipelineListBody };
  }));

  // A27b: move a job to a step. The step is never stored: the move writes the stage statuses that make the job derive to it (planMove, in
  // packages/domain; earlier stages are left as they are and listed as staysOpen), in one transaction, through the same role gate as the stage route (assertStageWrite), logs the step once, derives
  // again and rolls back unless the job is at the target. It creates no evidence, photo or document.
  api.post("/pipeline/:id/move", route("project.manage", async (req, actor, c) => {
    const id = idParam(req);
    const target = oneOf(req.body, "step", STEPS);
    const token = revision(req.body);
    assertMoveTarget(actor, target);
    // Lock the job, then its stage rows (the stage route locks the job first too), and only then read the token and the stages: a stage write
    // that was already in flight finishes first and this read sees it, so the token check below answers 409 instead of planning on a stale state.
    const locked = await c.query("select 1 from project where id = $1 and company_id = $2 and deleted_at is null for update", [id, actor.companyId]);
    if (!locked.rowCount) throw new HttpError(404, "not_found", "Not found.");
    await c.query("select 1 from project_stage_status where project_id = $1 order by stage_key for update", [id]);
    const job = await c.query<{ revision: number; stages: Record<string, StageState>; quote_states: QuoteState[]; completions: string[]; retired_reason: string | null }>(
      `select p.revision + coalesce((select sum(s.revision) from project_stage_status s where s.project_id = p.id), 0) as revision,
              (select coalesce(json_object_agg(s.stage_key, s.state), '{}') from project_stage_status s where s.project_id = p.id) as stages,
              (select coalesce(array_agg(distinct v.state::text), '{}') from estimate_version v where v.project_id = p.id) as quote_states,
              (select coalesce(array_agg(distinct r.kind), '{}') from completion_record r where r.project_id = p.id) as completions,
              case when p.status = 'retired' then p.retirement_reason::text end as retired_reason
         from project p where p.id = $1 and p.company_id = $2 and p.deleted_at is null for update of p`,
      [id, actor.companyId],
    );
    const j = job.rows[0];
    if (!j) throw new HttpError(404, "not_found", "Not found.");
    if (actor.role === "general_contractor") await assertGcScope(c, actor, id);
    const now = Number(j.revision);
    if (now !== token) throw new HttpError(409, "stale_revision", `This job changed since you read it; it is now at revision ${now}.`, { revision: now });
    const input = { stages: j.stages, quoteStates: j.quote_states, physicalComplete: j.completions.includes("physical"), closed: j.completions.includes("closed"), retiredReason: j.retired_reason };
    assertMoveFrom(actor, deriveStep(input));
    // A retire needs a reason; one the request carries is used (and then Lost & Dead has nothing to warn about).
    const named = (req.body as { reason?: unknown } | null)?.reason;
    if (named !== undefined && named !== null && !(typeof named === "string" && Object.hasOwn(RETIREMENT_REASONS, named))) throw new HttpError(400, "invalid", "reason is not one of the retirement reasons.", { field: "reason" });
    const reasonKey = typeof named === "string" ? named : null;
    const plan = planMove(input, target, reasonKey !== null);
    if ("refused" in plan) throw new HttpError(422, "move_refused", plan.refused.message, { reason: plan.refused.code, ...(plan.refused.stage ? { stage: plan.refused.stage } : {}) });
    for (const w of plan.writes) assertStageWrite(actor, w.stage);
    // The retire route's rule (server/projects.ts): an executed agreement keeps the job open. Migration 101 refuses it again. It is answered before any
    // acknowledgement is asked for, so the Owner is never asked to acknowledge a move that then fails.
    if (plan.retire && (await c.query("select 1 from agreement where project_id = $1 and state = 'executed'", [id])).rowCount) {
      throw new HttpError(409, "agreement_executed", "This job has an executed agreement, so it cannot be retired. Cancel the agreement first.");
    }
    // Carson, 2026-12-16: a move of a retired job, to Lost & Dead without a reason, to Follow Up before the closeout, or back over a done or held
    // stage warns and asks for Acknowledge; it never stops the Owner. Nothing is written before the acknowledgement is in.
    const warnings: Warning[] = (plan.warnings ?? []).map(moveWarning);
    const shown = warnings.length ? await requireAcknowledged(c, { table: "project", id, projectId: id }, warnings, req.body) : [];
    if (plan.restore) {
      // The restore route's own writes (server/projects.ts), so the audit trail and the step log show the restore and then the move.
      await c.query(
        `update project set status = 'open', retirement_reason = null, retired_at = null, lead_class = 'active', lead_class_reason = $1
         where id = $2 and status = 'retired' and deleted_at is null`,
        ["Restored by a move (warning acknowledged).", id],
      );
      await recordStep(c, id);
    }
    for (const w of plan.writes) {
      // Guarded by the state the plan started from: a stage that is no longer in it is a change this move did not see, never overwritten.
      const done = await c.query("update project_stage_status set state = $1 where project_id = $2 and stage_key = $3 and state = $4 returning 1", [w.state, id, w.stage, j.stages[w.stage]]);
      if (!done.rowCount) throw new HttpError(409, "stale_revision", "This job changed since you read it; read it again and retry.");
    }
    if (plan.retire) {
      const why = plan.retire === "completed" ? "completed" : reasonKey ?? "other";
      await c.query(
        "update project set status = 'retired', retirement_reason = $1, retired_at = now(), lead_class_reason = coalesce($2, lead_class_reason) where id = $3 and status = 'open'",
        [why, plan.retire === "reason" && reasonKey === null ? NO_REASON : null, id],
      );
    }
    const changed = plan.writes.length > 0 || !!plan.restore || !!plan.retire;
    const step = changed ? await recordStep(c, id) : (await stepsOf(c, [id])).get(id)!;
    // The second check: the stored facts, not the plan, say where the job is. Anything but the target rolls the writes back.
    if (step !== target) {
      throw new HttpError(422, "move_refused", `A record keeps this job at ${STEP_LABELS[step]} (an issued or accepted quote, a closeout record or a closed job), so it was not moved.`, { reason: "pinned", step });
    }
    const after = await c.query<{ revision: number }>(
      "select p.revision + coalesce((select sum(s.revision) from project_stage_status s where s.project_id = p.id), 0) as revision from project p where p.id = $1",
      [id],
    );
    return { body: { step, moved: changed, writes: plan.writes, staysOpen: plan.staysOpen, moveRevision: Number(after.rows[0]!.revision), ...(shown.length ? { warnings: shown } : {}) } };
  }));
}
