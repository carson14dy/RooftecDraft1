import { canonicalJson, formatJobNumber, type IsoDay } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { dayField, obj } from "./agreements";
import { type Action, type Actor, HttpError } from "./authorize";
import { type Handler, idParam } from "./http";
import { assertGcScope } from "./job-scope";
import { assertWorkDayInWindow, recordWorkDay } from "./lien";
import { notify, recipientsOf } from "./notifications";
import { idempotency, printable } from "./quotes";
import { sha256Hex } from "./quote-pdf";
import { requireAcknowledged, type Warning } from "./warnings";

/**
 * The General contractor's work-day proposal (A36a engine E3; the plan's "ask to move", dated reading 2026-12-12; migration 105).
 * He proposes one work day and a note on a job the count rule lets him write; it counts for nothing until the Owner or an Admin accepts it,
 * and accepting it records the work day through recordWorkDay, the code the work-day route runs (C11), so its rules are written once.
 * A second open proposal for a job warns, and is written once acknowledged (Gates 3). A proposal holds a day and a note: no amount, and no notice or answer carries one.
 */

type LienInput = Parameters<typeof recordWorkDay>[3];
type Route = (action: Action, handler: Handler) => express.RequestHandler;

interface Row {
  id: string;
  project_id: string;
  day: string;
  note: string | null;
  status: "open" | "accepted" | "returned" | "withdrawn";
  proposed_by: string;
  created_at: Date;
  decided_by: string | null;
  decided_at: Date | null;
  decision_reason: string | null;
  decision_key: string | null;
  work_day_id: string | null;
  revision: number;
}
const COLS = `id, project_id, to_char(proposed_day, 'YYYY-MM-DD') as day, note, status, proposed_by, created_at, decided_by, decided_at, decision_reason, decision_key, work_day_id, revision`;

const view = (r: Row) => ({
  id: r.id,
  projectId: r.project_id,
  day: r.day,
  note: r.note,
  status: r.status,
  proposedBy: r.proposed_by,
  proposedAt: r.created_at.toISOString(),
  decidedBy: r.decided_by,
  decidedAt: r.decided_at?.toISOString() ?? null,
  reason: r.decision_reason,
  workDayId: r.work_day_id,
  revision: r.revision,
});

const PROPOSE_FIELDS = new Set(["idempotencyKey", "day", "note", "acknowledge"]);
const WITHDRAW_FIELDS = new Set(["idempotencyKey"]);
const DECISION_FIELDS = new Set(["idempotencyKey", "decision", "reason", "acknowledge"]);

// Gates 3 (Carson, 2026-12-16: "Nothing for the owner should be blocked"): a work day before the agreement is executed warns and goes through.
const beforeExecution = (): Warning => ({
  key: "workday.before_execution",
  text: "Work days are logged on an executed agreement, and this job's agreement is not executed yet.",
  values: {},
});
const only = (b: Record<string, unknown>, allowed: Set<string>) => {
  for (const k of Object.keys(b)) if (!allowed.has(k)) throw new HttpError(400, "invalid", `Unexpected field: ${k}.`);
};
const notFound = () => new HttpError(404, "not_found", "Not found.");
const forbidden = () => new HttpError(403, "forbidden", "Your role does not allow this.");

const READ_ROLES: ReadonlySet<string> = new Set(["owner_admin", "project_manager", "estimator", "general_contractor"]);

export function registerWorkDayProposalRoutes(api: express.Router, route: Route, deps: { lienInput: LienInput }): void {
  /** The job's latest agreement of any state: the one a work day acknowledged before execution is written on. */
  const latestAgreement = async (c: pg.PoolClient, projectId: string): Promise<string | null> =>
    (await c.query<{ id: string }>("select id from agreement where project_id = $1 order by created_at desc limit 1", [projectId])).rows[0]?.id ?? null;
  const executedAgreement = async (c: pg.PoolClient, projectId: string): Promise<string | null> =>
    (await c.query<{ id: string }>("select id from agreement where project_id = $1 and state = 'executed' order by executed_at desc nulls last, created_at desc limit 1", [projectId])).rows[0]?.id ?? null;

  // The General contractor proposes one work day. The count rule is asked by jobScopeFor (a write by path) and again by the database (042).
  api.post("/projects/:id/work-day-proposals", route("workorder.decide", async (req, actor, c) => {
    if (actor.role !== "general_contractor") throw forbidden();
    const projectId = idParam(req);
    const b = obj(req.body);
    only(b, PROPOSE_FIELDS);
    const key = idempotency(b);
    const day = dayField(b, "day")!;
    if (b.note !== undefined && b.note !== null && typeof b.note !== "string") throw new HttpError(400, "invalid", "note is 1 to 500 characters.");
    let note: string | null = null;
    if (typeof b.note === "string") {
      note = b.note.trim();
      if (note.length < 1 || note.length > 500) throw new HttpError(400, "invalid", "note is 1 to 500 characters.");
      note = printable(note, "note");
    }
    const requestSha256 = sha256Hex(canonicalJson({ projectId, day, note }));
    if (!(await c.query("select 1 from project where id = $1", [projectId])).rows[0]) throw notFound();
    await assertGcScope(c, actor, projectId);
    await c.query("select pg_advisory_xact_lock(hashtextextended('wdp:' || $1::text, 0))", [projectId]);
    const prior = (await c.query<Row & { request_sha256: string }>(`select ${COLS}, request_sha256 from work_day_proposal where idempotency_key = $1`, [key])).rows[0];
    if (prior) {
      // A key is its proposer's own: another General contractor reusing it is refused, and is never handed the first one's proposal.
      if (prior.request_sha256 !== requestSha256 || prior.project_id !== projectId || prior.proposed_by !== actor.userId) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
      return { status: 200, body: { proposal: view(prior) } };
    }
    const agreementId = await executedAgreement(c, projectId);
    const warnings: Warning[] = [];
    if (!agreementId) warnings.push(beforeExecution());
    // The day the work-day route would refuse at accept time is refused now, by the same function (the window from execution to today).
    else await assertWorkDayInWindow(c, agreementId, day as IsoDay);
    const open = (await c.query<{ id: string }>("select id from work_day_proposal where project_id = $1 and status = 'open'", [projectId])).rows[0];
    if (open) {
      warnings.push({ key: "workday.second_open_proposal", text: "A work day is already proposed for this job and has no answer yet.", values: { openProposalId: open.id } });
    }
    await requireAcknowledged(c, { table: "project", id: projectId, projectId }, warnings, req.body);
    let ins;
    try {
      ins = await c.query<{ id: string }>(
        `insert into work_day_proposal (company_id, project_id, proposed_day, note, idempotency_key, request_sha256, proposed_by)
         values (app_company_id(), $1, $2, $3, $4, $5, app_user_id()) returning id`,
        [projectId, day, note, key, requestSha256],
      );
    } catch (error) {
      // The job's lock does not hold another job's request with the same key: the company's key index answers instead, and it is the same refusal as above.
      const e = error as { code?: string; constraint?: string };
      if (e.code === "23505" && e.constraint === "work_day_proposal_company_id_idempotency_key_key") throw new HttpError(409, "key_reused", "This key was already used for a different request.");
      throw error;
    }
    const stored = (await c.query<Row>(`select ${COLS} from work_day_proposal where id = $1`, [ins.rows[0]!.id])).rows[0]!;
    // The Owner and Admins are told, never the proposer; the notice holds the job number and the day, never an amount.
    const recipients = await recipientsOf(c, actor.companyId, "workday_proposed", { except: actor.userId });
    if (recipients.length > 0) {
      const { rows: pj } = await c.query<{ job_number: number }>("select job_number from project where id = $1", [projectId]);
      await notify(c, {
        companyId: actor.companyId,
        kind: "workday_proposed",
        recipients,
        subject: { table: "work_day_proposal", id: stored.id },
        payload: { projectId, jobNumber: pj[0] ? formatJobNumber(pj[0].job_number) : undefined, day },
      });
    }
    return { status: 201, body: { proposal: view(stored) } };
  }));

  // The proposals of a job, newest first. The count-rule General contractor, the Owner or an Admin, the Project manager and Sales read; Crew do not.
  // The route asks project.read (the Pipeline area), so a stored Pipeline "none" closes it as it closes the job; the role list stays beside it.
  api.get("/projects/:id/work-day-proposals", route("project.read", async (req, actor, c) => {
    if (!READ_ROLES.has(actor.role)) throw forbidden();
    const projectId = idParam(req);
    if (!(await c.query("select 1 from project where id = $1", [projectId])).rows[0]) throw notFound();
    await assertGcScope(c, actor, projectId);
    const { rows } = await c.query<Row>(`select ${COLS} from work_day_proposal where project_id = $1 order by created_at desc, id desc`, [projectId]);
    return { body: { proposals: rows.map(view) } };
  }));

  const lockedProposal = async (c: pg.PoolClient, id: string): Promise<Row> => {
    const row = (await c.query<Row>(`select ${COLS} from work_day_proposal where id = $1 for update`, [id])).rows[0];
    if (!row) throw notFound();
    return row;
  };

  // A decision key (an answer's or a withdrawal's) ends one proposal of the company, as a propose key starts one: used on another proposal it is key_reused.
  const keyUsedElsewhere = async (c: pg.PoolClient, id: string, key: string): Promise<Row["status"] | null> =>
    (await c.query<{ status: Row["status"] }>("select status from work_day_proposal where decision_key = $1 and id <> $2", [key, id])).rows[0]?.status ?? null;
  const keyReused = (message = "This key was already used for a different request.") => new HttpError(409, "key_reused", message);
  // The company's decision-key index answers a race the lookup above cannot see (two proposals ended at once with one key).
  const onKeyIndex = (error: unknown): never => {
    const e = error as { code?: string; constraint?: string };
    if (e.code === "23505" && e.constraint === "work_day_proposal_decision_key") throw keyReused();
    throw error;
  };

  // The proposer takes it back while it is open. The key makes a retry safe: the same key replays the withdrawal, another key on an ended proposal is refused.
  api.post("/work-day-proposals/:id/withdraw", route("workorder.decide", async (req, actor, c) => {
    if (actor.role !== "general_contractor") throw forbidden();
    const b = obj(req.body ?? {});
    only(b, WITHDRAW_FIELDS);
    const key = idempotency(b);
    const p = await lockedProposal(c, idParam(req));
    if (p.proposed_by !== actor.userId) throw forbidden();
    if (await keyUsedElsewhere(c, p.id, key)) throw keyReused();
    if (p.status !== "open") {
      if (p.status === "withdrawn" && p.decision_key === key) return { status: 200, body: { proposal: view(p) } };
      throw new HttpError(409, "already_decided", `This proposal is ${p.status}.`);
    }
    await assertGcScope(c, actor, p.project_id);
    try {
      await c.query("update work_day_proposal set status = 'withdrawn', decision_key = $2 where id = $1", [p.id, key]);
    } catch (error) {
      onKeyIndex(error);
    }
    return { body: { proposal: view((await c.query<Row>(`select ${COLS} from work_day_proposal where id = $1`, [p.id])).rows[0]!) } };
  }));

  // The Owner or an Admin accepts (the work day is recorded by the work-day route's own function) or returns it with a reason.
  api.post("/work-day-proposals/:id/decision", route("agreement.manage", async (req, actor: Actor, c) => {
    if (actor.role !== "owner_admin") throw forbidden();
    const b = obj(req.body);
    only(b, DECISION_FIELDS);
    const key = idempotency(b);
    const decision = b.decision;
    if (decision !== "accepted" && decision !== "returned") throw new HttpError(400, "invalid", "decision is accepted or returned.", { field: "decision" });
    let reason: string | null = null;
    if (decision === "returned") {
      if (typeof b.reason !== "string" || b.reason.trim().length < 1 || b.reason.trim().length > 500) throw new HttpError(400, "invalid", "reason is 1 to 500 characters.", { field: "reason" });
      reason = printable(b.reason.trim(), "reason");
    } else if (b.reason !== undefined && b.reason !== null) {
      throw new HttpError(400, "invalid", "An accepted proposal takes no reason.", { field: "reason" });
    }
    const p = await lockedProposal(c, idParam(req));
    const usedBy = await keyUsedElsewhere(c, p.id, key);
    if (usedBy) throw keyReused(usedBy === "accepted" && decision === "accepted" ? "This key was already used for another work day." : undefined);
    if (p.status !== "open") {
      // The same decision with the same key is a replay; any other attempt on a decided or withdrawn proposal is refused.
      if (p.status === decision && p.decision_key === key) {
        if (decision === "returned" && p.decision_reason !== reason) throw keyReused();
        return { status: 200, body: { proposal: view(p), replayed: true } };
      }
      throw new HttpError(409, "already_decided", `This proposal is ${p.status}.`);
    }
    let workDayId: string | null = null;
    if (decision === "accepted") {
      const executed = await executedAgreement(c, p.project_id);
      // Before execution there is no executed agreement to count on: with the person's Acknowledge the day is written on the job's latest agreement.
      const agreementId = executed ?? (await latestAgreement(c, p.project_id));
      if (!agreementId) throw new HttpError(409, "not_executed", "This job has no agreement yet; add one before a work day is logged.");
      if (!executed) await requireAcknowledged(c, { table: "project", id: p.project_id, projectId: p.project_id }, [beforeExecution()], req.body);
      const requestSha256 = sha256Hex(canonicalJson({ agreementId, day: p.day, correctsId: null, note: p.note }));
      if (executed) {
        const out = await recordWorkDay(c, agreementId, { day: p.day as IsoDay, kind: "work", correctsId: null, note: p.note, key, requestSha256 }, deps.lienInput);
        // The key already wrote a work day (an earlier proposal's, or the work-day route's): this proposal must not point at it.
        if (out.replayed) throw new HttpError(409, "key_reused", "This key was already used for another work day.");
        workDayId = out.workDay.id;
      } else {
        const prior = await c.query("select 1 from work_day where idempotency_key = $1", [key]);
        if (prior.rows[0]) throw new HttpError(409, "key_reused", "This key was already used for another work day.");
        const ins = await c.query<{ id: string }>(
          `insert into work_day (company_id, agreement_id, party, work_day, kind, corrects_id, note, idempotency_key, request_sha256, entered_by, entered_xact)
           values (app_company_id(), $1, 'contractor', $2, 'work', null, $3, $4, $5, app_user_id(), 0) returning id`,
          [agreementId, p.day, p.note, key, requestSha256],
        );
        workDayId = ins.rows[0]!.id;
      }
    }
    try {
      await c.query("update work_day_proposal set status = $2, decision_reason = $3, decision_key = $4, work_day_id = $5 where id = $1", [p.id, decision, reason, key, workDayId]);
    } catch (error) {
      onKeyIndex(error);
    }
    return { body: { proposal: view((await c.query<Row>(`select ${COLS} from work_day_proposal where id = $1`, [p.id])).rows[0]!), replayed: false } };
  }));
}
