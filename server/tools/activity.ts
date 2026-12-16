import { formatJobNumber } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { memberNames } from "../agreements";
import { type Actor, can, HttpError } from "../authorize";
import { ISO_US } from "../clocks";
import { companyToday, type Route } from "./common";

/**
 * The Activity tab and its needs-attention queue (A23 engine).
 *
 *   GET /api/tools/activity?filter=all|customers|team|approvals|paperwork|money|needs|audit&before=<audit id>&limit=<1..100>&includeSample=1     activity.read
 *
 * Every answer also holds `today`, `timeZone` and `can: { money, audit, filters }` (the filters this viewer may use; audit is not listed).
 * The feed is shaped from the audit trail through the registry below: each entry names a table, an action and (where needed) a state change.
 * The registry is applied in SQL, and pages are taken by an audit-id cursor, so events the registry does not map never hide a mapped one. An
 * event the registry does not map, or whose job cannot be resolved, appears only under the Audit filter (audit.read).
 * A row carries `{ code, params }`, a word key and its values in the order of the word's markers, never English text. No raw before or after leaves
 * the server. The amount is the separate `amountCents` field, present only for payment.read holders and never inside `params`.
 * Who sees which row (plan 1.4a): every row tied to a job needs project.read and a job that is not deleted; team rows are every reader's;
 * customer, approval, paperwork and money rows are the Owner's and an Admin's on every job and the Project manager's, and on a job in scope for
 * Sales (their own); the General contractor reads every job (only his writes are limited to assigned jobs) and gets no approval or paperwork row.
 */

type Kind = "cust" | "team" | "appr" | "paper" | "money";

interface Entry {
  kind: Kind;
  table: string;
  action: "insert" | "update";
  /** SQL over the audit row `a`: whether this event is the one the entry maps. */
  when: string;
  /** SQL text: the word key. */
  code: string;
  /** SQL jsonb: the values after the job, in the order of the word's markers. */
  params: string;
}

// Each entry's table, columns and states are from the migrations named beside it.
const REGISTRY: readonly Entry[] = [
  // 017_payment_ledger: payment_event (kind settled, failed, reversal); the amount is read separately.
  { kind: "money", table: "payment_event", action: "insert", when: "a.after ->> 'kind' in ('settled', 'failed', 'reversal')", code: "'app.activity-payment-' || (a.after ->> 'kind')", params: "'{}'::jsonb" },
  // 009_quote_versions: estimate_version.state into approved (a change-order version is the same table).
  { kind: "appr", table: "estimate_version", action: "update", when: "a.after ->> 'state' = 'approved' and a.before ->> 'state' is distinct from 'approved'", code: "'app.activity-version-approved'", params: "jsonb_build_object('version', a.after ->> 'number')" },
  // 013_agreements: agreement.state into executed, voided or cancelled.
  { kind: "paper", table: "agreement", action: "update", when: "a.after ->> 'state' in ('executed', 'voided', 'cancelled') and a.before ->> 'state' is distinct from a.after ->> 'state'", code: "'app.activity-agreement-' || (a.after ->> 'state')", params: "'{}'::jsonb" },
  // 014_deliveries_links_quote_guard: delivery.status into sent or handed.
  { kind: "cust", table: "delivery", action: "update", when: "a.after ->> 'status' in ('sent', 'handed') and a.before ->> 'status' is distinct from a.after ->> 'status'", code: "'app.activity-delivery-' || (a.after ->> 'status')", params: "'{}'::jsonb" },
  // 040_job_numbers_steps: project_step_entered; 029_production: schedule_entry.
  { kind: "team", table: "project_step_entered", action: "insert", when: "true", code: "'app.activity-step-entered'", params: "jsonb_build_object('step', a.after ->> 'step')" },
  { kind: "team", table: "schedule_entry", action: "insert", when: "true", code: "'app.activity-schedule-added'", params: "jsonb_build_object('kind', a.after ->> 'kind')" },
];

const FILTERS = { all: null, customers: "cust", team: "team", approvals: "appr", paperwork: "paper", money: "money" } as const;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const NEEDS_LIMIT = 200;

const sqlOf = (e: Entry, f: (e: Entry) => string): string => `when a.table_name = '${e.table}' and a.action = '${e.action}' and (${e.when}) then ${f(e)}`;
const KIND_CASE = `case ${REGISTRY.map((e) => sqlOf(e, (x) => `'${x.kind}'`)).join(" ")} end`;
const CODE_CASE = `case ${REGISTRY.map((e) => sqlOf(e, (x) => x.code)).join(" ")} end`;
const PARAMS_CASE = `case ${REGISTRY.map((e) => sqlOf(e, (x) => x.params)).join(" ")} end`;
const MAPPED = REGISTRY.map((e) => `(a.table_name = '${e.table}' and a.action = '${e.action}' and (${e.when}))`).join(" or ");

const refuse = (message: string): never => {
  throw new HttpError(403, "forbidden", message);
};

interface FeedRow {
  id: string;
  kind: string;
  code: string;
  params: Record<string, unknown>;
  jobNumber: string | null;
  projectId: string | null;
  at: string;
  actorName: string | null;
  amountCents?: number;
}

const cursorOf = (raw: unknown): string | null => {
  if (raw === undefined) return null;
  if (typeof raw !== "string" || !/^\d{1,18}$/.test(raw)) throw new HttpError(400, "invalid", "before is the id of the last row you read.");
  return raw;
};

const limitOf = (raw: unknown): number => {
  if (raw === undefined) return DEFAULT_LIMIT;
  const n = typeof raw === "string" && /^\d{1,4}$/.test(raw) ? Number(raw) : 0;
  if (n < 1 || n > MAX_LIMIT) throw new HttpError(400, "invalid", `limit is a whole number from 1 to ${MAX_LIMIT}.`);
  return n;
};

/** The SQL a role's rows must satisfy, over the registry row `r` and its job `p`; `$3` is the user id. */
function visibility(a: Actor): string {
  const scope =
    a.role === "estimator"
      ? "(p.sold_by = $3 or p.accountable_user_id = $3)"
      : "true"; // the General contractor reads every job (plan 1.4a); only his writes are limited to assigned jobs
  const kinds = a.role === "general_contractor" ? "('cust', 'money')" : "('cust', 'appr', 'paper', 'money')";
  return `(r.kind = 'team' or (r.kind in ${kinds} and ${scope}))`;
}

/** A sample job (migration 310; a practice signature, 313) stays out of the feed and the needs list unless the request asks (includeSample=1). A literal: no query's parameter list changes. */
const noSample = (req: express.Request): string => (req.query.includeSample === "1" ? "" : " and not p.sample");

async function feed(c: pg.PoolClient, a: Actor, kind: Kind | null, before: string | null, limit: number, ex: string) {
  if (!can(a, "project.read")) return { filter: kind, rows: [] as FeedRow[], nextBefore: null };
  const withAmount = can(a, "payment.read");
  // One more row than the page holds says whether a next page exists.
  const { rows } = await c.query<{ id: string; kind: Kind; code: string; params: Record<string, unknown>; at: string; actor_user_id: string | null; project_id: string; job_number: number; amount: string | null }>(
    `select r.id, r.kind, r.code, r.params, ${ISO_US("r.at")} as at, r.actor_user_id, p.id as project_id, p.job_number,
            ${withAmount ? "r.amount" : "null::text"} as amount
       from (select a.id, a.at, a.actor_user_id, ${KIND_CASE} as kind, ${CODE_CASE} as code, ${PARAMS_CASE} as params,
                    coalesce(a.after, a.before) ->> 'project_id' as project_id,
                    ${withAmount ? "case when a.table_name = 'payment_event' then a.after ->> 'amount_cents' end" : "null::text"} as amount
               from audit_event a
              where (${MAPPED}) and ($1::bigint is null or a.id < $1::bigint)) r
       join project p on p.id = r.project_id::uuid
      where p.deleted_at is null${ex} and $3::text is not null and ($4::text is null or r.kind = $4) and ${visibility(a)}
      order by r.id desc limit $2::int`,
    [before, limit + 1, a.userId, kind],
  );
  const page = rows.slice(0, limit);
  const names = await memberNames(c, page.map((r) => r.actor_user_id));
  const out: FeedRow[] = page.map((r) => {
    const row: FeedRow = {
      id: String(r.id), kind: r.kind, code: r.code, params: { job: formatJobNumber(r.job_number), ...r.params }, jobNumber: formatJobNumber(r.job_number),
      projectId: r.project_id, at: r.at, actorName: r.actor_user_id ? (names.get(r.actor_user_id) ?? null) : null,
    };
    if (withAmount && r.kind === "money" && r.amount !== null) row.amountCents = Number(r.amount);
    return row;
  });
  return { filter: kind, rows: out, nextBefore: rows.length > limit ? String(page[page.length - 1]!.id) : null };
}

/** The audit trail as GET /audit shows it (no before or after), paged by the same cursor. */
async function audit(c: pg.PoolClient, before: string | null, limit: number) {
  const { rows } = await c.query<{ id: string }>(
    `select id, at, actor_user_id, actor_link_id, action, table_name, record_id from audit_event
      where $1::bigint is null or id < $1::bigint order by id desc limit $2::int`,
    [before, limit + 1],
  );
  const page = rows.slice(0, limit);
  return { filter: "audit", rows: page, nextBefore: rows.length > limit ? String(page[page.length - 1]!.id) : null };
}

/**
 * What needs a person: photos still pending (the member's own; the Owner or an Admin sees all), hand-overs that failed (the member who made them;
 * the Owner or an Admin all) and the newest failed backup run (the Owner or an Admin only; a failed copy outside AWS counts). Each list stops at 200 and `truncated` says so. No threshold is invented: a pending photo is listed from
 * the moment it is pending, with the time it began waiting. A row on a deleted job is left out, and a member without project.read gets no job.
 */
async function needs(c: pg.PoolClient, a: Actor, ex: string) {
  const all = a.role === "owner_admin";
  const jobs = can(a, "project.read");
  const photos = await c.query<{ id: string; project_id: string; job_number: number; user_id: string; at: string }>(
    `select ph.id, ph.project_id, p.job_number, ph.captured_by as user_id, ${ISO_US("ph.created_at")} as at
       from photo ph join project p on p.company_id = ph.company_id and p.id = ph.project_id
      where ph.state = 'pending' and p.deleted_at is null${ex} and ($1::boolean or ph.captured_by = $2) order by ph.created_at, ph.id limit ${NEEDS_LIMIT + 1}`,
    [all, a.userId],
  );
  const failed = await c.query<{ id: string; project_id: string; job_number: number; user_id: string; reason: string | null; at: string }>(
    `select d.id, d.project_id, p.job_number, d.created_by as user_id, d.failed_reason as reason, ${ISO_US("coalesce(d.outcome_at, d.created_at)")} as at
       from delivery d join project p on p.company_id = d.company_id and p.id = d.project_id
      where d.status = 'failed' and p.deleted_at is null${ex} and ($1::boolean or d.created_by = $2) order by coalesce(d.outcome_at, d.created_at), d.id limit ${NEEDS_LIMIT + 1}`,
    [all, a.userId],
  );
  // Only the newest run counts: an older failure that a later run has passed is not listed. A failed copy outside AWS fails the run itself (034), so status alone tells it; the app role never reads second_copy.
  const backup = !all ? { rows: [] as Array<{ id: string; reason: string | null; at: string }> } : await c.query<{ id: string; reason: string | null; at: string }>(
    `select id, reason, at from (
       select id, reason, status, ${ISO_US("coalesce(finished_at, started_at)")} as at from backup_run order by started_at desc limit 1) newest
      where status = 'failed'`,
  );
  const truncated = photos.rows.length > NEEDS_LIMIT || failed.rows.length > NEEDS_LIMIT;
  photos.rows.length = Math.min(photos.rows.length, NEEDS_LIMIT);
  failed.rows.length = Math.min(failed.rows.length, NEEDS_LIMIT);
  const names = await memberNames(c, [...photos.rows.map((r) => r.user_id), ...failed.rows.map((r) => r.user_id)]);
  const job = (r: { project_id: string; job_number: number }) => ({ jobNumber: jobs ? formatJobNumber(r.job_number) : null, projectId: jobs ? r.project_id : null });
  const rows: FeedRow[] = [
    ...photos.rows.map((r) => ({ id: r.id, kind: "needs", code: "app.needs-photo-pending", params: { job: jobs ? formatJobNumber(r.job_number) : null, since: r.at }, ...job(r), at: r.at, actorName: names.get(r.user_id) ?? null })),
    ...failed.rows.map((r) => ({ id: r.id, kind: "needs", code: "app.needs-delivery-failed", params: { job: jobs ? formatJobNumber(r.job_number) : null, reason: r.reason }, ...job(r), at: r.at, actorName: names.get(r.user_id) ?? null })),
    ...backup.rows.map((r) => ({ id: r.id, kind: "needs", code: "app.needs-backup-failed", params: { reason: r.reason }, jobNumber: null, projectId: null, at: r.at, actorName: null })),
  ];
  rows.sort((x, y) => x.at.localeCompare(y.at) || x.id.localeCompare(y.id));
  return { filter: "needs", rows, nextBefore: null, truncated };
}

/** The filters this viewer may use (audit is left off: the screen does not offer it, though the route stays). Follows the visibility above and the money refusal below. */
function filtersOf(a: Actor): string[] {
  const jobs = can(a, "project.read");
  const out = ["all"];
  if (jobs) out.push("customers");
  out.push("team");
  if (jobs && a.role !== "general_contractor") out.push("approvals", "paperwork");
  if (jobs && can(a, "payment.read")) out.push("money");
  out.push("needs");
  return out;
}

/** What the screen needs beside the rows: the company's day and zone, and what this viewer may use. */
async function frame(c: pg.PoolClient, a: Actor) {
  const { rows } = await c.query<{ time_zone: string }>("select time_zone from company where id = app_company_id()");
  return { today: await companyToday(c), timeZone: rows[0]!.time_zone, can: { money: can(a, "payment.read"), audit: can(a, "audit.read"), filters: filtersOf(a) } };
}

export function registerActivityRoutes(api: express.Router, route: Route): void {
  api.get("/tools/activity", route("activity.read", async (req, a, c) => {
    const q = req.query as Record<string, unknown>;
    const filter = q.filter === undefined ? "all" : q.filter;
    const before = cursorOf(q.before);
    const limit = limitOf(q.limit);
    if (filter === "needs") return { body: { ...(await needs(c, a, noSample(req))), ...(await frame(c, a)) } };
    if (filter === "audit") {
      if (!can(a, "audit.read")) refuse("The audit trail is for the Owner or an Admin.");
      return { body: { ...(await audit(c, before, limit)), ...(await frame(c, a)) } };
    }
    if (typeof filter !== "string" || !Object.prototype.hasOwnProperty.call(FILTERS, filter)) throw new HttpError(400, "invalid", "filter is all, customers, team, approvals, paperwork, money, needs or audit.");
    if (filter === "money" && !can(a, "payment.read")) refuse("Payment rows are for the Owner or an Admin.");
    return { body: { ...(await feed(c, a, FILTERS[filter as keyof typeof FILTERS], before, limit, noSample(req))), ...(await frame(c, a)) } };
  }));
}
