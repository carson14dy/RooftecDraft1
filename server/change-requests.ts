import { canonicalJson, formatJobNumber } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { memberNames, obj, uuidField } from "./agreements";
import { type Action, type Actor, can, HttpError } from "./authorize";
import { changeContract } from "./change-orders";
import { type Handler, idParam } from "./http";
import { notify, recipientsOf } from "./notifications";
import { assertGcScope, jobFacts } from "./job-scope";
import { keyReused } from "./job-documents";
import { keyLock } from "./production";
import { idempotency, printable } from "./quotes";
import { sha256Hex } from "./quote-pdf";

/**
 * The change request (A36b PR 1, migration 107; brief docs/briefs/a36b-change-orders.md). The General contractor, or the Owner or an Admin, prepares a
 * change's scope, quantities and costs on a job whose agreement is executed and submits it. A request holds no customer price and no total: its
 * answer says price "unknown" until the Owner or an Admin prices it into a change-order version (PR 2), then names that version and its state only.
 * A line's cost is the company's own: it goes to a reader with cost.read or purchase.read and is withheld (not zero) for any other. A quantity or a cost
 * not entered is null, never 0. Each end of a request (returned, withdrawn, priced) is one more event; the database guard (107) is the backstop.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const KINDS = ["scope", "hidden_condition", "credit"] as const;
type Kind = (typeof KINDS)[number];
const SUBMIT_FIELDS = new Set(["idempotencyKey", "kind", "reason", "midInstall", "hiddenConditionId", "lines"]);
const LINE_FIELDS = new Set(["text", "quantity", "unit", "costCents"]);
const DECISION_FIELDS = new Set(["idempotencyKey", "reason"]);

interface StoredLine {
  text: string;
  quantity: number | null;
  unit: string | null;
  costCents: string | null;
}
interface RequestRow {
  id: string;
  project_id: string;
  root_version_id: string;
  kind: Kind;
  reason: string;
  mid_install: boolean;
  hidden_condition_id: string | null;
  lines: StoredLine[];
  created_by: string;
  created_at: Date;
  request_sha256: string;
}
interface EventRow {
  change_request_id: string;
  kind: "submitted" | "returned" | "withdrawn" | "priced";
  reason: string | null;
  version_id: string | null;
  version_state: string | null;
  actor: string;
  created_at: Date;
}
const COLS = "r.id, r.project_id, r.root_version_id, r.kind, r.reason, r.mid_install, r.hidden_condition_id, r.lines, r.created_by, r.created_at, r.request_sha256";

const forbidden = () => new HttpError(403, "forbidden", "Your role does not allow this.");
const notFound = () => new HttpError(404, "not_found", "Not found.");
const invalid = (message: string, field?: string) => new HttpError(400, "invalid", message, field ? { field } : {});
const only = (b: Record<string, unknown>, allowed: Set<string>, where = "") => {
  for (const k of Object.keys(b)) if (!allowed.has(k)) throw invalid(`Unexpected field${where}: ${k}. A change request holds scope, quantities and costs, never a price.`);
};

/** One typed line. A quantity or a cost left out or null is unknown; it is never filled with 0. */
function lineOf(raw: unknown, n: number): StoredLine {
  const e = obj(raw);
  only(e, LINE_FIELDS, ` in lines[${n}]`);
  if (typeof e.text !== "string" || e.text.trim().length < 1 || e.text.trim().length > 500) throw invalid(`lines[${n}].text is 1 to 500 characters.`, "lines");
  const text = printable(e.text.trim(), `lines[${n}].text`);
  let quantity: number | null = null;
  let unit: string | null = null;
  if (e.quantity !== undefined && e.quantity !== null) {
    if (typeof e.quantity !== "number" || !Number.isFinite(e.quantity) || e.quantity <= 0 || e.quantity > 1_000_000) {
      throw invalid(`lines[${n}].quantity is a number above 0, or absent when not known.`, "lines");
    }
    quantity = e.quantity;
    if (typeof e.unit !== "string" || e.unit.trim().length < 1 || e.unit.trim().length > 20) throw invalid(`lines[${n}].unit (1 to 20 characters) goes with a quantity.`, "lines");
    unit = printable(e.unit.trim(), `lines[${n}].unit`);
  } else if (e.unit !== undefined && e.unit !== null) {
    throw invalid(`lines[${n}].unit goes with a quantity.`, "lines");
  }
  let costCents: string | null = null;
  if (e.costCents !== undefined && e.costCents !== null) {
    const v = e.costCents;
    const ok = typeof v === "number" ? Number.isSafeInteger(v) && v >= 0 && v < 1e15 : typeof v === "string" && /^(0|[1-9][0-9]{0,14})$/.test(v);
    if (!ok) throw invalid(`lines[${n}].costCents is whole cents of 0 or more, or absent when not known.`, "lines");
    costCents = String(v);
  }
  return { text, quantity, unit, costCents };
}

/** Whether the person sees the company's own costs: cost.read, or purchase.read (the General contractor holds it through the Cost area). */
const seesCosts = (actor: Actor): boolean => can(actor, "cost.read") || can(actor, "purchase.read");

function view(r: RequestRow, events: readonly EventRow[], names: ReadonlyMap<string, string>, costs: boolean) {
  const mine = events.filter((e) => e.change_request_id === r.id);
  const end = mine.find((e) => e.kind !== "submitted") ?? null;
  const status = end ? (end.kind === "priced" ? "priced" : end.kind) : "open";
  return {
    id: r.id,
    projectId: r.project_id,
    rootVersionId: r.root_version_id,
    kind: r.kind,
    reason: r.reason,
    midInstall: r.mid_install,
    hiddenConditionId: r.hidden_condition_id,
    status,
    // No customer price and no total, ever, here. "unknown" until the Owner or an Admin prices it; then the version and its state, never an amount.
    price: end?.kind === "priced" ? { versionId: end.version_id, state: end.version_state } : ("unknown" as const),
    costsWithheld: !costs,
    lines: r.lines.map((l) => ({
      text: l.text,
      quantity: l.quantity,
      unit: l.unit,
      ...(costs ? { costCents: l.costCents } : {}),
    })),
    returnReason: end?.kind === "returned" ? end.reason : null,
    createdBy: r.created_by,
    createdByName: names.get(r.created_by) ?? null,
    createdAt: r.created_at.toISOString(),
    events: mine.map((e) => ({ kind: e.kind, reason: e.reason, versionId: e.version_id, actor: e.actor, at: e.created_at.toISOString() })),
  };
}

async function load(c: pg.PoolClient, where: string, params: unknown[]) {
  const { rows } = await c.query<RequestRow>(`select ${COLS} from change_request r where ${where} order by r.created_at desc, r.id desc`, params);
  const { rows: events } = rows.length
    ? await c.query<EventRow>(
        `select e.change_request_id, e.kind, e.reason, e.version_id, v.state as version_state, e.actor, e.created_at
           from change_request_event e left join estimate_version v on v.company_id = e.company_id and v.id = e.version_id
          where e.change_request_id = any($1::uuid[]) order by e.created_at, e.id`,
        [rows.map((r) => r.id)],
      )
    : { rows: [] as EventRow[] };
  return { rows, events };
}

/**
 * Pricing (PR 2): the request a change-order version would price must be of this job, still open (its only event is "submitted"), of the same kind as
 * the change, and of the contract's root. Locked as the events are, so two prices of one request are told apart by the lock. 404 for a request of
 * another job or company; 409 for the rest.
 */
export async function assertPriceable(c: pg.PoolClient, requestId: string, want: { projectId: string; kind: string; rootId: string }): Promise<void> {
  await c.query("select pg_advisory_xact_lock(hashtextextended('change_request:' || $1::text, 0))", [requestId]);
  const r = (await c.query<RequestRow>(`select ${COLS} from change_request r where r.id = $1 and r.project_id = $2`, [requestId, want.projectId])).rows[0];
  if (!r) throw notFound();
  const { rows } = await c.query<{ kind: string }>("select kind from change_request_event where change_request_id = $1 and kind <> 'submitted' limit 1", [requestId]);
  if (rows[0]) throw new HttpError(409, "change_request_closed", `This request is ${rows[0].kind === "priced" ? "priced" : rows[0].kind}.`);
  if (want.kind === "price") throw new HttpError(409, "change_request_kind", "A price change cannot carry a change request; a request is a scope, hidden condition or credit change.");
  if (r.kind !== want.kind) throw new HttpError(409, "change_request_kind", `This request is a ${r.kind.replace("_", " ")} change; prepare it with that kind.`);
  if (r.root_version_id !== want.rootId) throw new HttpError(409, "change_needs_accepted_root", "This request names another agreement than the one in force.");
}

/** The priced event, naming the change-order version just written (the database checks the version, its job and its root), and the notice to the author. */
export async function recordPriced(c: pg.PoolClient, actor: Actor, requestId: string, versionId: string): Promise<void> {
  const r = (await c.query<{ project_id: string; created_by: string }>("select project_id, created_by from change_request where id = $1", [requestId])).rows[0]!;
  await c.query("insert into change_request_event (company_id, project_id, change_request_id, kind, version_id) values (app_company_id(), $1, $2, 'priced', $3)", [r.project_id, requestId, versionId]);
  await noticeAuthor(c, actor, "change_request_priced", requestId, r);
}

/** A notice to the person who submitted a request, never to the actor; the payload holds the job number, never an amount. */
async function noticeAuthor(c: pg.PoolClient, actor: Actor, kind: string, requestId: string, r: { project_id: string; created_by: string }): Promise<void> {
  const recipients = await recipientsOf(c, actor.companyId, kind, { only: r.created_by, except: actor.userId });
  if (recipients.length === 0) return;
  await notify(c, { companyId: actor.companyId, kind, recipients, subject: { table: "change_request", id: requestId }, payload: await jobPayload(c, r.project_id) });
}

async function jobPayload(c: pg.PoolClient, projectId: string) {
  const { rows } = await c.query<{ job_number: number }>("select job_number from project where id = $1", [projectId]);
  return { projectId, jobNumber: rows[0] ? formatJobNumber(rows[0].job_number) : undefined };
}

export function registerChangeRequestRoutes(api: express.Router, route: Route): void {
  const answer = async (c: pg.PoolClient, actor: Actor, id: string) => {
    const { rows, events } = await load(c, "r.id = $1", [id]);
    const names = await memberNames(c, rows.map((r) => r.created_by));
    return view(rows[0]!, events, names, seesCosts(actor));
  };

  // ---------- submit: the Owner, an Admin or the General contractor (the count rule) ----------
  api.post("/projects/:id/change-requests", route("change.request", async (req, actor, c) => {
    const projectId = idParam(req);
    const b = obj(req.body);
    only(b, SUBMIT_FIELDS);
    const key = idempotency(b);
    if (typeof b.kind !== "string" || !(KINDS as readonly string[]).includes(b.kind)) throw invalid(`kind must be one of ${KINDS.join(", ")}.`, "kind");
    const kind = b.kind as Kind;
    if (typeof b.reason !== "string" || b.reason.trim().length < 1 || b.reason.trim().length > 1000) throw invalid("reason is 1 to 1000 characters.", "reason");
    const reason = printable(b.reason.trim(), "reason");
    if (b.midInstall !== undefined && typeof b.midInstall !== "boolean") throw invalid("midInstall is true or false.", "midInstall");
    const midInstall = b.midInstall === true;
    if (!Array.isArray(b.lines) || b.lines.length < 1 || b.lines.length > 50) throw invalid("lines is 1 to 50 lines.", "lines");
    const lines = b.lines.map((l: unknown, n: number) => lineOf(l, n));
    let hiddenId: string | null = null;
    if (kind === "hidden_condition") {
      hiddenId = uuidField(b, "hiddenConditionId");
    } else if (b.hiddenConditionId !== undefined && b.hiddenConditionId !== null) {
      throw invalid("hiddenConditionId goes only with the hidden_condition kind.", "hiddenConditionId");
    }
    const requestSha256 = sha256Hex(canonicalJson({ projectId, kind, reason, midInstall, hiddenConditionId: hiddenId, lines }));

    await jobFacts(c, actor, projectId); // 404 for another company's job and for a deleted job
    await assertGcScope(c, actor, projectId); // the count rule, as A36a (the database asks it again: 042)
    await keyLock(c, key);
    const prior = (await c.query<RequestRow>(`select ${COLS} from change_request r where r.idempotency_key = $1`, [key])).rows[0];
    if (prior) {
      // A key is its author's own: another person reusing it is refused, and is never handed the first request.
      if (prior.request_sha256 !== requestSha256 || prior.project_id !== projectId || prior.created_by !== actor.userId) throw keyReused();
      return { status: 200, body: { changeRequest: await answer(c, actor, prior.id) } };
    }
    const contract = await changeContract(c, projectId); // 409 change_needs_executed_agreement
    if (hiddenId !== null && !(await c.query("select 1 from hidden_condition where id = $1 and project_id = $2", [hiddenId, projectId])).rows[0]) {
      throw new HttpError(404, "not_found", "That hidden condition is not on this job.");
    }
    const ins = await c.query<{ id: string }>(
      `insert into change_request (company_id, project_id, root_version_id, kind, reason, mid_install, hidden_condition_id, lines, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9) returning id`,
      [projectId, contract.rootId, kind, reason, midInstall, hiddenId, JSON.stringify(lines), key, requestSha256],
    );
    const id = ins.rows[0]!.id;
    await c.query("insert into change_request_event (company_id, project_id, change_request_id, kind) values (app_company_id(), $1, $2, 'submitted')", [projectId, id]);
    // The Owner and Admins are told, never the submitter; the notice holds the job number, never an amount.
    const told = await recipientsOf(c, actor.companyId, "change_request_submitted", { except: actor.userId });
    if (told.length > 0) {
      await notify(c, { companyId: actor.companyId, kind: "change_request_submitted", recipients: told, subject: { table: "change_request", id }, payload: await jobPayload(c, projectId) });
    }
    return { status: 201, body: { changeRequest: await answer(c, actor, id) } };
  }));

  // ---------- read: the Owner, Admins, the General contractor, and the roles that read Production (permit.read) ----------
  // A General contractor reads the jobs the count rule lets him write: he sees line costs, so he reads no other job's. Another company's job is a 404.
  api.get("/projects/:id/change-requests", route("permit.read", async (req, actor, c) => {
    const projectId = idParam(req);
    await jobFacts(c, actor, projectId);
    await assertGcScope(c, actor, projectId);
    const { rows, events } = await load(c, "r.project_id = $1", [projectId]);
    const names = await memberNames(c, rows.map((r) => r.created_by));
    const costs = seesCosts(actor);
    return { body: { changeRequests: rows.map((r) => view(r, events, names, costs)) } };
  }));

  const locked = async (c: pg.PoolClient, id: string): Promise<RequestRow> => {
    await c.query("select pg_advisory_xact_lock(hashtextextended('change_request:' || $1::text, 0))", [id]);
    const row = (await c.query<RequestRow>(`select ${COLS} from change_request r where r.id = $1`, [id])).rows[0];
    if (!row) throw notFound(); // another company's request is invisible here (row-level security)
    return row;
  };
  const endOf = async (c: pg.PoolClient, id: string) =>
    (await c.query<{ kind: EventRow["kind"]; reason: string | null; actor: string }>(
      "select kind, reason, actor from change_request_event where change_request_id = $1 and kind <> 'submitted' order by created_at, id limit 1", [id])).rows[0] ?? null;

  // ---------- return: the Owner or an Admin gives it back with a reason; the request ends ----------
  api.post("/change-requests/:id/return", route("change.request", async (req, actor, c) => {
    if (actor.role !== "owner_admin") throw forbidden();
    const b = obj(req.body);
    only(b, DECISION_FIELDS);
    // The page's shared save sends a key; it is checked for shape only. A replay is decided by the end itself
    // (the same end, reason and person replays; any other end is 409), so no key is stored for an end.
    if (b.idempotencyKey !== undefined) idempotency(b);
    if (typeof b.reason !== "string" || b.reason.trim().length < 1 || b.reason.trim().length > 1000) throw invalid("reason is 1 to 1000 characters.", "reason");
    const reason = printable(b.reason.trim(), "reason");
    const r = await locked(c, idParam(req));
    const end = await endOf(c, r.id);
    if (end) {
      // The same answer by the same person is a replay; any other end is refused.
      if (end.kind === "returned" && end.reason === reason && end.actor === actor.userId) return { status: 200, body: { changeRequest: await answer(c, actor, r.id) } };
      throw new HttpError(409, "change_request_closed", `This request is ${end.kind === "priced" ? "priced" : end.kind}.`);
    }
    await c.query("insert into change_request_event (company_id, project_id, change_request_id, kind, reason) values (app_company_id(), $1, $2, 'returned', $3)", [r.project_id, r.id, reason]);
    await noticeAuthor(c, actor, "change_request_returned", r.id, { project_id: r.project_id, created_by: r.created_by });
    return { body: { changeRequest: await answer(c, actor, r.id) } };
  }));

  // ---------- withdraw: the person who submitted it, or the Owner or an Admin ----------
  api.post("/change-requests/:id/withdraw", route("change.request", async (req, actor, c) => {
    const b = obj(req.body ?? {});
    only(b, new Set(["idempotencyKey"]));
    if (b.idempotencyKey !== undefined) idempotency(b);
    const r = await locked(c, idParam(req));
    if (actor.role !== "owner_admin" && r.created_by !== actor.userId) throw forbidden();
    const end = await endOf(c, r.id);
    if (end) {
      if (end.kind === "withdrawn" && end.actor === actor.userId) return { status: 200, body: { changeRequest: await answer(c, actor, r.id) } };
      throw new HttpError(409, "change_request_closed", `This request is ${end.kind === "priced" ? "priced" : end.kind}.`);
    }
    await assertGcScope(c, actor, r.project_id);
    await c.query("insert into change_request_event (company_id, project_id, change_request_id, kind) values (app_company_id(), $1, $2, 'withdrawn')", [r.project_id, r.id]);
    return { body: { changeRequest: await answer(c, actor, r.id) } };
  }));
}
