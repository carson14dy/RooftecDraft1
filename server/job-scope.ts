import {
  balanceWord,
  type BalanceState,
  type ChangedPrice,
  formatDollars,
  gcMayWriteAssigned,
  gcMayWriteJob,
  INSTALLMENT_KINDS,
  isOwnJob,
  JOB_NOT_ASSIGNED,
  mayReadJobAmounts,
  mayReadScheduleAmounts,
  withoutAmounts,
  withoutCompareAmounts,
  type VersionComparison,
} from "@rooftec/domain";
import type { Request } from "express";
import type express from "express";
import type pg from "pg";

import { memberNames } from "./agreements";
import { AMOUNT_BEARING, type Action, type Actor, can, HttpError } from "./authorize";
import { isUuid } from "./db";
import { type Handler, idParam } from "./http";
import { getProjectRef } from "./measurements";
import { loadLedgerIfKnown } from "./payment-ledger";

// A15 (plan 1.4, 1.4a): own jobs for Sales, assigned jobs for the General contractor, and the money each role gets. The routes ask
// these questions of the database's facts and the database asks them again (migration 042). Money is left out by the server: a
// refused read answers 403 with one plain reason, and an answer that is sent carries only what the role may see.

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const SALES_JOB_ACTIONS: ReadonlySet<Action> = new Set<Action>(["estimate.prepare", "delivery.handover", "estimate.accept", "agreement.manage"]);
export const SALES_NOT_YOURS = "This job is not yours: you act on a job you sold.";

// A27b: who may write which stage. The General contractor moves a job between Materials, Install and Closeout; Sales (estimator, with their
// Pipeline area at Full) move a job up to Agreement and never past it. The stage route (jobScopeFor) and a Pipeline move (server/pipeline.ts)
// both ask these two functions, so the rule is written once.
const GC_STAGES: ReadonlySet<string> = new Set(["materials", "install", "closeout"]);
const SALES_PAST_AGREEMENT_STAGES: ReadonlySet<string> = new Set(["materials", "install", "closeout", "paid"]);
const SALES_PAST_AGREEMENT_STEPS: ReadonlySet<string> = new Set(["materials", "install", "closeout", "paid", "follow-up"]);
const GC_NOT_YOURS = "A General contractor moves a job between Materials and Closeout; the lead is not his to change.";
export const SALES_NOT_PAST_AGREEMENT = "Sales move a job up to Agreement. Past Agreement is the Owner's or the Project manager's.";

export function assertStageWrite(actor: Actor, stageKey: string): void {
  if (actor.role === "general_contractor" && !GC_STAGES.has(stageKey)) throw new HttpError(403, "forbidden", GC_NOT_YOURS);
  if (actor.role === "estimator" && SALES_PAST_AGREEMENT_STAGES.has(stageKey)) throw new HttpError(403, "forbidden", SALES_NOT_PAST_AGREEMENT);
}

/** The General contractor moves only a job already at Materials, Install or Closeout (the step it is at now). */
export function assertMoveFrom(actor: Actor, currentStep: string): void {
  if (actor.role === "general_contractor" && !GC_STAGES.has(currentStep)) throw new HttpError(403, "forbidden", GC_NOT_YOURS);
}

/** The step a Pipeline move asks for, before any write is worked out. */
export function assertMoveTarget(actor: Actor, step: string): void {
  if (actor.role === "general_contractor" && !GC_STAGES.has(step)) throw new HttpError(403, "forbidden", GC_NOT_YOURS);
  if (actor.role === "estimator" && SALES_PAST_AGREEMENT_STEPS.has(step)) throw new HttpError(403, "forbidden", SALES_NOT_PAST_AGREEMENT);
}

export interface JobFacts {
  projectId: string;
  soldBy: string | null;
  accountableUserId: string | null;
  /** Own job for this actor (Sales: sold or accountable; the Owner, an Admin and the Project manager: every job). */
  own: boolean;
  /** The company's General contractors now (removed members are not counted). */
  generalContractors: number;
  /** A General contractor's open assignment on this job is the actor's own. */
  assignedToActor: boolean;
  /** The job's assigned General contractor, if any. */
  assignedMembershipId: string | null;
}

export async function jobFacts(c: pg.PoolClient, actor: Actor, projectId: string): Promise<JobFacts> {
  const { rows } = await c.query<{ sold_by: string | null; accountable_user_id: string | null; deleted: boolean; gcs: string; assigned: string | null }>(
    `select p.sold_by, p.accountable_user_id, p.deleted_at is not null as deleted,
            (select count(*) from membership g where g.role = 'general_contractor' and g.revoked_at is null) as gcs,
            (select a.membership_id::text from project_gc_assignment a where a.project_id = p.id and a.ended_at is null) as assigned
       from project p where p.id = $1`,
    [projectId],
  );
  const p = rows[0];
  // A47: a deleted job is out of reach of everyone but the Owner or an Admin: Sales and the Project manager lose their access to it.
  if (!p || (p.deleted && actor.role !== "owner_admin")) throw new HttpError(404, "not_found", "Not found.");
  return {
    projectId,
    soldBy: p.sold_by,
    accountableUserId: p.accountable_user_id,
    own: isOwnJob(actor.role, actor.userId, { soldBy: p.sold_by, accountableUserId: p.accountable_user_id }),
    generalContractors: Number(p.gcs),
    assignedToActor: p.assigned !== null && p.assigned === actor.membershipId,
    assignedMembershipId: p.assigned,
  };
}

/** The General contractor's write on a job: the count rule (Materials, Production, Closeout) or the assignment rule (photos, readiness). */
export async function assertGcScope(c: pg.PoolClient, actor: Actor, projectId: string, rule: "count" | "assigned" = "count"): Promise<void> {
  if (actor.role !== "general_contractor") return;
  const f = await jobFacts(c, actor, projectId);
  const ok = rule === "count" ? gcMayWriteJob(f) : gcMayWriteAssigned(f);
  if (!ok) throw new HttpError(403, "not_assigned", JOB_NOT_ASSIGNED);
}

/** The job a request path names: /projects/:id, or through a quote version, an agreement, a material order or a line. */
async function projectOfPath(c: pg.PoolClient, path: string): Promise<string | null> {
  const m = /^\/(projects|quote-versions|agreements|material-orders|material-order-lines)\/([0-9a-f-]{36})(?:\/|$)/i.exec(path);
  if (!m || !isUuid(m[2])) return null;
  const id = m[2]!.toLowerCase();
  const sql: Record<string, string> = {
    projects: "select id as project_id from project where id = $1",
    "quote-versions": "select project_id from estimate_version where id = $1",
    agreements: "select project_id from agreement where id = $1",
    "material-orders": "select project_id from material_order where id = $1",
    "material-order-lines": "select o.project_id from material_order_line l join material_order o on o.id = l.order_id where l.id = $1",
  };
  const { rows } = await c.query<{ project_id: string }>(sql[m[1]!.toLowerCase()]!, [id]);
  return rows[0]?.project_id ?? null;
}

/**
 * A47: a deleted job's records answer 404 for everyone but the Owner or an Admin. The routes that read a file by its own id (a photo, a job
 * document, a payment document's PDF) call this with the record's project; jobScopeFor does the same for the JSON routes by path.
 */
export async function assertJobVisible(c: pg.PoolClient, actor: Actor, projectId: string | null | undefined): Promise<void> {
  if (!projectId || actor.role === "owner_admin") return;
  if ((await c.query("select 1 from project where id = $1 and deleted_at is not null", [projectId])).rowCount) throw new HttpError(404, "not_found", "Not found.");
}

/** The job of a record named by its own id (A47's by-id 404 for a deleted job). Paths for a photo, a job document or a payment document. */
async function projectOfRecordPath(c: pg.PoolClient, path: string): Promise<string | null> {
  const m = /^\/(photos|job-documents|payment-documents)\/([0-9a-f-]{36})(?:\/|$)/i.exec(path);
  if (!m || !isUuid(m[2])) return null;
  const table = { photos: "photo", "job-documents": "job_document", "payment-documents": "payment_document" }[m[1]!.toLowerCase() as "photos" | "job-documents" | "payment-documents"];
  const { rows } = await c.query<{ project_id: string | null }>(`select project_id from ${table} where id = $1`, [m[2]!.toLowerCase()]);
  return rows[0]?.project_id ?? null;
}

/**
 * Run for every authorized request, inside the tenant transaction, before the handler. A General contractor's change on a job that is not
 * his is refused; Sales' read of an amount-bearing answer on a job that is not theirs is refused. A path that names no job passes on:
 * the database's guards (042) are the second layer for every write.
 */
export async function jobScopeFor(c: pg.PoolClient, actor: Actor, action: Action, req: Request, how: "refuse" | "strip" = "refuse"): Promise<{ strip: boolean }> {
  const out = { strip: false };
  const write = req.method !== "GET" && req.method !== "HEAD";
  // A47: a read by id of a deleted job (or of its quote, agreement or order) answers 404 for everyone but the Owner or an Admin.
  if (!write && actor.role !== "owner_admin") {
    await assertJobVisible(c, actor, (await projectOfPath(c, req.path)) ?? (await projectOfRecordPath(c, req.path)));
  }
  // Sales act on their own jobs only (plan 1.4b): preparing a quote or option, handing one over, any agreement step. The job comes from the
  // path, or from the version or agreement a hand-over names in its body.
  if (actor.role === "estimator" && write && SALES_JOB_ACTIONS.has(action)) {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const projectId =
      (await projectOfPath(c, req.path)) ??
      (typeof b.versionId === "string" && isUuid(b.versionId) ? (await c.query<{ project_id: string }>("select project_id from estimate_version where id = $1", [b.versionId.toLowerCase()])).rows[0]?.project_id : undefined) ??
      (typeof b.agreementId === "string" && isUuid(b.agreementId) ? (await c.query<{ project_id: string }>("select project_id from agreement where id = $1", [b.agreementId.toLowerCase()])).rows[0]?.project_id : undefined);
    if (projectId && !(await jobFacts(c, actor, projectId)).own) throw new HttpError(403, "not_your_job", SALES_NOT_YOURS);
    return out;
  }
  const gcWrite = actor.role === "general_contractor" && write;
  // The General contractor's Pipeline: he moves a job between Materials and Closeout, and edits no lead, call, appointment or retirement.
  // The role gate on a stage (assertStageWrite) is not asked here by path: a path regex misses what Express still routes (a trailing slash, an
  // encoded letter, another letter case). The stage route and a Pipeline move ask it on the decoded key and the planned writes, in the handler.
  // This path test only lets the two exact paths through for the General contractor; any other form of them is refused (it fails closed).
  const stageRoute = write && action === "project.manage" ? /^\/projects\/[^/]+\/stages\/[^/]+$/.test(req.path) : false;
  if (gcWrite && action === "project.manage" && !stageRoute && !/^\/pipeline\/[^/]+\/move$/.test(req.path)) {
    throw new HttpError(403, "forbidden", GC_NOT_YOURS);
  }
  const amountRead = actor.role !== "owner_admin" && !write && AMOUNT_BEARING.has(action);
  if (!gcWrite && !amountRead) return out;
  const projectId = await projectOfPath(c, req.path);
  if (!projectId) return out;
  if (gcWrite) {
    await assertGcScope(c, actor, projectId, /^\/projects\/[^/]+\/readiness-signoffs$/.test(req.path) ? "assigned" : "count");
    return out;
  }
  const f = await jobFacts(c, actor, projectId);
  const removed = actor.stored?.roleChanges?.amounts === "none";
  if (!mayReadJobAmounts(actor.role, f.own, can(actor, "amounts.read"), removed)) {
    if (how === "refuse") throw new HttpError(403, "not_your_job", actor.role === "estimator" && !removed ? "Amounts show only on a job you sold." : "Customer amounts need the Owner's permission.");
    out.strip = true;
  }
  return out;
}

/** Keys that carry a customer amount, or the pricing that makes one. A quote or agreement answer for a role that may not read amounts loses every one of them. */
const AMOUNT_KEY = /^(contract\w*|total\w*|subtotal\w*|grand\w*|selling\w*|customer(Price|Rate|Amount|Total)\w*|final(Price|Total)\w*|deposit\w*|installment\w*|schedule(Total|Amount)\w*|payment(Amount|Total)\w*|paid\w*|isPaid|collected\w*|received\w*|outstanding\w*|receivable\w*|invoice(d|Amount|Total)\w*|receipt\w*|credit\w*|refund\w*|margin\w*|overhead\w*|revenue\w*|profit\w*|discount\w*|tax\w*|rate\w*|amount\w*|price\w*|cents\w*|\w*Cents|\w*Price|\w*Total|change|customerPreview|customerView|directRate|costDerived|floor|baseCashPerSquare|pitchAddOnPerSquare|perSquare|base|changeCents|oldTotal|newTotal|delta\w*)$/i;
export function stripAmounts(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripAmounts);
  if (value && typeof value === "object") {
    // The changed-price list (A31a) keeps its lines, who and when, and loses each line's default, value and reason. A version comparison (A31b)
    // keeps its rows and their changed marks and loses every amount.
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => !AMOUNT_KEY.test(k))
        .map(([k, v]) => [
          k,
          k === "changedPrices" && Array.isArray(v) ? withoutAmounts(v as ChangedPrice[]) : k === "compare" && v && typeof v === "object" ? withoutCompareAmounts(v as VersionComparison) : stripAmounts(v),
        ]),
    );
  }
  return value;
}

/** A job's money as one word: Paid when every installment is, Outstanding when one is not, Unknown when there is no agreement or schedule yet. */
async function balanceState(c: pg.PoolClient, projectId: string): Promise<{ state: BalanceState; agreement: { id: string; version_id: string } | null }> {
  const { rows } = await c.query<{ id: string; version_id: string }>(
    `select a.id, a.version_id from agreement a where a.project_id = $1 and a.state = 'executed' order by a.executed_at desc nulls last, a.created_at desc limit 1`,
    [projectId],
  );
  const a = rows[0];
  if (!a) return { state: "unknown", agreement: null };
  const facts = await loadLedgerIfKnown(c, a);
  if (!facts || !facts.schedule) return { state: "unknown", agreement: a };
  const paid = INSTALLMENT_KINDS.map((k) => facts.summary.perInstallment[k].isPaid);
  if (paid.some((p) => p.known && !p.value)) return { state: "outstanding", agreement: a };
  if (paid.every((p) => p.known && p.value)) return { state: "paid", agreement: a };
  return { state: "unknown", agreement: a };
}

export function registerJobScopeRoutes(api: express.Router, route: Route): void {
  // The job's assigned General contractor, and who assigned each earlier one (a name only, no money).
  // `generalContractors` is the company's count now: the one fact the page needs to ask gcMayWriteJob (one General contractor covers every job).
  api.get("/projects/:id/gc-assignment", route("project.read", async (req, actor, c) => {
    const projectId = idParam(req);
    await getProjectRef(c, projectId);
    const { generalContractors } = await jobFacts(c, actor, projectId);
    const { rows } = await c.query<{ id: string; membership_id: string; user_id: string; assigned_by: string; assigned_at: Date; ended_at: Date | null; ended_by: string | null }>(
      `select a.id, a.membership_id, m.user_id, a.assigned_by, a.assigned_at, a.ended_at, a.ended_by
         from project_gc_assignment a join membership m on m.id = a.membership_id and m.company_id = a.company_id
        where a.project_id = $1 order by a.assigned_at desc, a.id`,
      [projectId],
    );
    const names = await memberNames(c, rows.flatMap((r) => [r.user_id, r.assigned_by, r.ended_by]));
    const view = (r: (typeof rows)[number]) => ({
      id: r.id,
      membershipId: r.membership_id,
      generalContractor: { userId: r.user_id, name: names.get(r.user_id) ?? null },
      assignedBy: { userId: r.assigned_by, name: names.get(r.assigned_by) ?? null },
      assignedAt: r.assigned_at.toISOString(),
      endedAt: r.ended_at ? r.ended_at.toISOString() : null,
      endedBy: r.ended_by ? { userId: r.ended_by, name: names.get(r.ended_by) ?? null } : null,
    });
    return { body: { current: rows.filter((r) => r.ended_at === null).map(view)[0] ?? null, history: rows.map(view), generalContractors } };
  }));

  // Assign (membershipId) or end the assignment (membershipId null). The Owner, an Admin or a Project manager only (a fixed lock).
  api.post("/projects/:id/gc-assignment", route("job.assign", async (req, actor, c) => {
    const projectId = idParam(req);
    await getProjectRef(c, projectId);
    const raw = (req.body as Record<string, unknown> | undefined)?.membershipId;
    if (raw !== null && !(typeof raw === "string" && isUuid(raw))) throw new HttpError(400, "invalid", "membershipId is a General contractor's membership id, or null to end the assignment.");
    const { rows: open } = await c.query<{ id: string; membership_id: string }>("select id, membership_id from project_gc_assignment where project_id = $1 and ended_at is null", [projectId]);
    if (raw !== null && open[0]?.membership_id === raw.toLowerCase()) return { body: { assigned: true, changed: false } };
    if (raw !== null) {
      const { rows } = await c.query("select 1 from membership where id = $1 and role = 'general_contractor' and revoked_at is null", [raw]);
      if (!rows[0]) throw new HttpError(400, "invalid", "A job is assigned to an active General contractor of this company.");
    }
    if (open[0]) await c.query("update project_gc_assignment set ended_at = now(), ended_by = $2 where id = $1", [open[0].id, actor.userId]);
    if (raw === null) return { body: { assigned: false, changed: open.length > 0 } };
    await c.query("insert into project_gc_assignment (company_id, project_id, membership_id, assigned_by) values (app_company_id(), $1, $2, $3)", [projectId, raw, actor.userId]);
    return { status: 201, body: { assigned: true, changed: true } };
  }));

  // Who sold the job: the Owner or an Admin names the seller (Sales who enter a lead are its seller from the start). Null clears it.
  api.post("/projects/:id/sold-by", route("member.manage", async (req, _actor, c) => {
    const projectId = idParam(req);
    const raw = (req.body as Record<string, unknown> | undefined)?.userId;
    if (raw !== null && typeof raw !== "string") throw new HttpError(400, "invalid", "userId is the seller's user id, or null.");
    if (raw !== null) {
      const { rows } = await c.query("select 1 from membership where user_id = $1 and revoked_at is null and role in ('estimator', 'owner_admin')", [raw]);
      if (!rows[0]) throw new HttpError(400, "invalid", "A job is sold by a Sales member, the Owner or an Admin; a Project manager, General contractor or Crew member cannot be named.");
    }
    const { rowCount } = await c.query("update project set sold_by = $2 where id = $1", [projectId, raw]);
    if (!rowCount) throw new HttpError(404, "not_found", "Not found.");
    return { body: { soldBy: raw } };
  }));

  // The money a job shows to a role that is not the Owner's office: one balance word, and the schedule's amounts where the role may read them
  // (Sales on their own jobs, the Project manager on every job; the General contractor never). No ledger, received amount, receipt, invoice
  // or outstanding amount: those stay with the Owner and an Admin (/projects/:id/payments).
  api.get("/projects/:id/balance", route("job.balance", async (req, actor, c) => {
    const projectId = idParam(req);
    const f = await jobFacts(c, actor, projectId);
    const { state, agreement } = await balanceState(c, projectId);
    const body: Record<string, unknown> = { balance: { word: balanceWord(actor.role, state) } };
    if (agreement && mayReadScheduleAmounts(actor.role, f.own, can(actor, "schedule.read"))) {
      const facts = await loadLedgerIfKnown(c, agreement);
      body.schedule = facts?.schedule
        ? { known: true, installments: INSTALLMENT_KINDS.map((k) => ({ kind: k, amount: formatDollars(facts.schedule!.installments[k].amountCents), dueUpon: facts.schedule!.installments[k].dueUpon, dueOn: facts.schedule!.installments[k].dueOn })) }
        : { known: false };
    }
    return { body };
  }));
}
