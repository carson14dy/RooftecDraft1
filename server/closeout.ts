import {
  canonicalJson,
  closeoutCommissionBasis,
  completionAllowed,
  completionFlags,
  type CompletionKind,
  type CompletionMark,
  formatDollars,
  stagesPresent,
  type ClosePermit,
  type PhotoStage,
  LABOR_WARRANTY_NOT_SET,
  PERMIT_FINAL_NOT_PASSED,
  WARRANTY_YEARS_NOT_SET,
  laborYearsSet,
} from "@rooftec/domain";
import { recordStep } from "./steps";
import type express from "express";
import type pg from "pg";

import { AGREEMENT_SELECT, type AgreementRow, memberNames, obj } from "./agreements";
import { type Action, can, canSeeCommission, HttpError } from "./authorize";
import { isUuid } from "./db";
import { type Handler, idParam, oneOf, optionalText, text } from "./http";
import { getProjectRef, maybeView } from "./measurements";
import { closeoutCommissionSafely } from "./commission";
import { loadJobProfit } from "./materials";
import { loadLedgerIfKnown } from "./payment-ledger";
import { headPermit } from "./production";
import { idempotency } from "./quotes";
import { sha256Hex } from "./quote-pdf";
import { companyToday } from "./tools/common";
import { requireAcknowledged, type Warning } from "./warnings";

/**
 * Closeout (T15, migration 032; C.5, C.6). Physical completion, paperwork completion and closing are three independent,
 * append-only records, each naming who and when. Paid is never stored: it is read from the ledger (Maybe: unknown when
 * there is no executed agreement), so a job can be complete and unpaid. Owner/Admin only (closeout.read, closeout.manage).
 * The database guards are the backstop; each route checks first with the domain rule and answers the same codes.
 * A callback is a Project on the same property that does work on the original contract: it has no quote and its cost
 * posts to the original job.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const KEY_REUSED = "That idempotency key was already used for a different request.";
const COMPLETION_KINDS = ["physical", "paperwork", "closed"] as const;
const CHECK_LINES = ["stage_photos", "punch_list", "cleanup", "inspection_documents", "warranty_packet", "customer_walkthrough"] as const;
const PUNCH_STATUSES = ["open", "done"] as const;
const FIELDS = {
  punch: new Set(["idempotencyKey", "text", "status", "photoId", "supersedesId"]),
  check: new Set(["idempotencyKey", "lineKey", "done", "evidenceTable", "evidenceId", "note"]),
  completion: new Set(["idempotencyKey", "kind", "completedOn", "supersedesId", "acknowledge"]),
  callback: new Set(["idempotencyKey", "nextAction", "nextActionDue", "acknowledge"]),
};

function onlyFields(b: Record<string, unknown>, allowed: Set<string>): void {
  for (const k of Object.keys(b)) if (!allowed.has(k)) throw new HttpError(400, "invalid", `Unexpected field: ${k}.`);
}

function optionalUuid(b: Record<string, unknown>, key: string): string | null {
  const v = b[key];
  if (v === undefined || v === null) return null;
  if (!isUuid(v)) throw new HttpError(400, "invalid", `${key} must be an id.`, { field: key });
  return v.toLowerCase();
}

/** A stored row for this key: its id when the request is the same, key_reused when the key carries another request. */
async function replayOf(c: pg.PoolClient, table: "punch_item" | "closeout_check" | "completion_record", key: string, sha: string): Promise<string | null> {
  const { rows } = await c.query<{ id: string; request_sha256: string }>(`select id, request_sha256 from ${table} where idempotency_key = $1`, [key]);
  if (!rows[0]) return null;
  if (rows[0].request_sha256 !== sha) throw new HttpError(409, "key_reused", KEY_REUSED);
  return rows[0].id;
}

/**
 * A37 (D46): closing writes one follow-up task. 30 is the design's own number (Project-Closeout.logic.ts, pgCloseSave); no constants.md line
 * names it (dated reading 2026-12-10, for Carson). The title is built from it.
 */
export const CLOSEOUT_FOLLOW_UP_DAYS = 30;

const followUpKey = (projectId: string) => `closeout-follow-up:${projectId}`;

/**
 * The follow-up's person: the seller while active, else the accountable person while active, else the company's Owner, else any active Owner/Admin (D46's hand-over step is left out: no stored hand-over until A46). The review request's "handed to" is the same person.
 * A General contractor or Crew member is passed over: the task title holds the customer's name, which those roles may not see.
 */
export async function followUpPerson(c: pg.PoolClient, projectId: string): Promise<{ membershipId: string; userId: string } | null> {
  const { rows } = await c.query<{ membership_id: string; user_id: string }>(
    `with p as (select sold_by, accountable_user_id from project where id = $1),
          cands as (
            select 1 as rank, m.id, m.user_id from membership m, p where m.user_id = p.sold_by and m.revoked_at is null and m.role not in ('general_contractor', 'crew')
            union all select 2, m.id, m.user_id from membership m, p where m.user_id = p.accountable_user_id and m.revoked_at is null and m.role not in ('general_contractor', 'crew')
            union all select 3, m.id, m.user_id from membership m where m.is_owner and m.revoked_at is null and m.role not in ('general_contractor', 'crew')
            union all select 4, m.id, m.user_id from membership m where m.role = 'owner_admin' and m.revoked_at is null)
     select id as membership_id, user_id from cands order by rank, id limit 1`, [projectId]);
  return rows[0] ? { membershipId: rows[0].membership_id, userId: rows[0].user_id } : null;
}

/** The follow-up as stored for a closed job: the person's name and the due day, or null when none could be written. */
async function followUpView(c: pg.PoolClient, projectId: string) {
  const { rows } = await c.query<{ id: string; title: string; due: string; user_id: string }>(
    `select t.id, t.title, to_char(t.due, 'YYYY-MM-DD') as due, m.user_id from tool_task t join membership m on m.company_id = t.company_id and m.id = t.membership_id
      where t.idempotency_key = $1`, [followUpKey(projectId)]);
  const t = rows[0];
  if (!t) return null;
  return { taskId: t.id, title: t.title, due: t.due, assignee: { userId: t.user_id, name: (await memberNames(c, [t.user_id])).get(t.user_id) ?? null } };
}

const NO_PERSON = "No active Owner, Admin, Project manager or Sales member could take the follow-up task.";
const NOT_WRITTEN = "The follow-up task could not be written; the close stands. Add it by hand.";

/** The follow-up answer: the task, or null with a plain reason. */
type FollowUpOut = { followUp: Awaited<ReturnType<typeof followUpView>>; followUpReason?: string };
const withReason = (followUp: FollowUpOut["followUp"], reason: string): FollowUpOut => (followUp ? { followUp } : { followUp, followUpReason: reason });

/** The follow-up behind a savepoint, like the commission line: a failure never blocks the close; the answer says so (null, with its reason). */
async function writeFollowUpSafely(c: pg.PoolClient, projectId: string): Promise<FollowUpOut> {
  await c.query("savepoint follow_up");
  try {
    const out = await writeFollowUp(c, projectId);
    await c.query("release savepoint follow_up");
    return withReason(out, NO_PERSON);
  } catch (error) {
    await c.query("rollback to savepoint follow_up");
    console.error(`follow-up task failed for project ${projectId}; the close stands: ${(error as Error).message}`);
    return withReason(null, NOT_WRITTEN);
  }
}

/** Writes the follow-up in the close's transaction: no person means no task, and the answer says so (null). */
async function writeFollowUp(c: pg.PoolClient, projectId: string) {
  const person = await followUpPerson(c, projectId);
  if (!person) return null;
  const customer = (await c.query<{ name: string }>(
    `select ct.name from project_contact pc join contact ct on ct.company_id = pc.company_id and ct.id = pc.contact_id
      where pc.project_id = $1 order by pc.is_primary desc, pc.created_at, pc.id limit 1`, [projectId])).rows[0]?.name ?? "the customer";
  const title = `Follow Up: check in with ${customer}, ${CLOSEOUT_FOLLOW_UP_DAYS} days after closing`.slice(0, 300);
  const day = new Date(`${await companyToday(c)}T00:00:00Z`);
  day.setUTCDate(day.getUTCDate() + CLOSEOUT_FOLLOW_UP_DAYS);
  const due = day.toISOString().slice(0, 10);
  // The person's own default list when they have one (A21 makes it on a first task); else make it. A list already named "Tasks" that is not the
  // default holds the task rather than clashing on the name (a silent null before).
  const mine = (sql: string) => c.query<{ id: string }>(sql, [person.membershipId]);
  let list = (await mine("select id from tool_list where membership_id = $1 and is_default")).rows[0]?.id;
  if (!list) {
    await c.query(
      `insert into tool_list (company_id, membership_id, name, is_default) values (app_company_id(), $1, 'Tasks', true)
       on conflict do nothing`, [person.membershipId]);
    list = (await mine("select id from tool_list where membership_id = $1 order by is_default desc, (lower(name) = 'tasks') desc, created_at, id limit 1")).rows[0]!.id;
  }
  await c.query(
    `insert into tool_task (company_id, membership_id, list_id, project_id, title, due, idempotency_key, request_sha256)
     values (app_company_id(), $1, $2, $3, $4, $5::date, $6, $7) on conflict (company_id, membership_id, idempotency_key) do nothing`,
    [person.membershipId, list, projectId, title, due, followUpKey(projectId), sha256Hex(canonicalJson({ projectId, title, due }))]);
  return followUpView(c, projectId);
}

const lockCloseout = (c: pg.PoolClient, projectId: string) => c.query("select pg_advisory_xact_lock(hashtextextended('closeout:' || $1::text, 0))", [projectId]);

interface PunchRow { id: string; text: string; status: "open" | "done"; photo_id: string | null; supersedes_id: string | null }
const punchView = (p: PunchRow) => ({ id: p.id, text: p.text, status: p.status, photoId: p.photo_id });
const PUNCH_HEAD = "not exists (select 1 from punch_item n where n.company_id = p.company_id and n.supersedes_id = p.id)";

interface CheckRow { id: string; line_key: string; done: boolean; evidence_table: string | null; evidence_id: string | null; note: string | null; created_by: string; created_at: Date }
const checkView = (r: CheckRow) => ({
  id: r.id, lineKey: r.line_key, done: r.done, evidenceTable: r.evidence_table, evidenceId: r.evidence_id, note: r.note, by: r.created_by, at: r.created_at.toISOString(),
});

interface RecordRow { id: string; kind: CompletionKind; created_by: string; created_at: Date; completed_on: string | null; supersedes_id: string | null }
const RECORD_COLS = "id, kind, created_by, created_at, to_char(completed_on, 'YYYY-MM-DD') as completed_on, supersedes_id";
// The current record of a kind: the physical record may be corrected, and only its head counts.
const RECORD_HEAD = "not exists (select 1 from completion_record n where n.company_id = completion_record.company_id and n.supersedes_id = completion_record.id)";
const recordView = (r: RecordRow, names: ReadonlyMap<string, string>) => ({
  id: r.id, kind: r.kind, at: r.created_at.toISOString(), by: r.created_by, name: names.get(r.created_by) ?? null, completedOn: r.completed_on, supersedesId: r.supersedes_id,
});

async function executedAgreement(c: pg.PoolClient, projectId: string): Promise<AgreementRow | null> {
  const { rows } = await c.query<AgreementRow>(`${AGREEMENT_SELECT} where a.project_id = $1 and a.state = 'executed' order by a.executed_at desc limit 1`, [projectId]);
  return rows[0] ?? null;
}

/** The domain's input for one project, read in the caller's transaction. */
async function closeoutFacts(c: pg.PoolClient, projectId: string) {
  const records = (await c.query<RecordRow>(`select ${RECORD_COLS} from completion_record where project_id = $1 and ${RECORD_HEAD}`, [projectId])).rows;
  const callback = (await c.query("select 1 from project where id = $1 and callback_of_project_id is not null", [projectId])).rowCount! > 0;
  const names = await memberNames(c, records.map((r) => r.created_by));
  const mark = (kind: CompletionKind): CompletionMark | null => {
    const r = records.find((x) => x.kind === kind);
    return r ? { at: r.created_at.toISOString(), by: r.created_by } : null;
  };
  const agreement = await executedAgreement(c, projectId);
  // An executed agreement whose contract total is unknown has no ledger summary: Paid reads unknown, never 0 or paid.
  const facts = agreement ? await loadLedgerIfKnown(c, agreement) : null;
  const flags = completionFlags({ physical: mark("physical"), paperwork: mark("paperwork"), ledger: facts?.summary ?? null });
  const photos = (await c.query<{ stage: PhotoStage; synced: boolean }>("select stage, state = 'synced' as synced from photo where project_id = $1", [projectId])).rows;
  const open = Number((await c.query<{ n: string }>(
    `select count(*) as n from punch_item p where p.project_id = $1 and p.status = 'open' and ${PUNCH_HEAD}`, [projectId])).rows[0]!.n);
  const version = agreement
    ? (await c.query<{ v: string | null }>("select agreement_contract_version(app_company_id(), $1) as v", [agreement.id])).rows[0]!.v
    : null;
  const docs = (await c.query<{ id: string; kind: string; contract_version_id: string; sha256: string; created_at: Date }>(
    `select d.id, d.kind, d.contract_version_id, d.sha256, d.created_at from closeout_document d
      where d.project_id = $1 and not exists (select 1 from closeout_document n where n.company_id = d.company_id and n.supersedes_id = d.id) order by d.kind`, [projectId])).rows;
  const permitRow = await headPermit(c, projectId);
  const permit: ClosePermit | null = permitRow ? { required: permitRow.permit_required, status: permitRow.status as ClosePermit["status"] } : null;
  const laborYears = (await c.query<{ y: number | null }>("select labor_warranty_years as y from company where id = app_company_id()")).rows[0]!.y;
  // A certificate counts only while it prints the completion day as it stands (a correction makes it stale: render it again).
  const rendered = async (kind: string) =>
    version !== null && (await c.query(
      "select 1 from closeout_document d where d.project_id = $1 and d.kind = $2 and d.contract_version_id = $3 and ($2 <> 'completion_certificate' or certificate_current(d.company_id, d.project_id, d.canonical_json))",
      [projectId, kind, version])).rowCount! > 0;
  return {
    records, callback, names, flags, photos, open, facts, agreement, docs, permit, laborYears,
    documents: { certificate: await rendered("completion_certificate"), warranty: await rendered("warranty") },
  };
}

type Facts = Awaited<ReturnType<typeof closeoutFacts>>;
const domainInput = (f: Facts) => ({ photos: f.photos, openPunchItems: f.open, documents: f.documents, flags: f.flags, permit: f.permit, laborYears: f.laborYears, callback: f.callback });

/** One refusal, in the guard's codes and words (the guards in migration 032 are the backstop). */
function refusal(code: string): HttpError {
  if (code.startsWith("missing_stage_photo:")) {
    const stage = code.slice("missing_stage_photo:".length);
    return new HttpError(409, "missing_stage_photo", `A synced photo of the ${stage} stage is needed.`, { stage });
  }
  const words: Record<string, string> = {
    punch_open: "An open punch item remains.",
    certificate_missing: "The completion certificate for the contract version is not rendered, or was rendered before the completion day was corrected.",
    warranty_missing: "The warranty for the contract version is not rendered.",
    physical_missing: "Physical completion is not recorded.",
    paperwork_missing: "Paperwork completion is not recorded.",
    paid_unknown: "Paid status is unknown: there is no executed agreement.",
    not_paid: "A balance, a pending payment or a held payment remains.",
    labor_years_not_set: WARRANTY_YEARS_NOT_SET,
    permit_final_not_passed: PERMIT_FINAL_NOT_PASSED,
  };
  return new HttpError(409, code, words[code] ?? "That is not allowed yet.");
}
/**
 * The closeout rules that warn instead of refuse (Carson, 2026-12-16: "Nothing for the owner should be blocked"). Physical completion: a stage
 * with no synced photo, an open punch item, a completion day in the future, before the first work day or before the job began. Closing: no
 * physical completion. Every other code (paperwork, certificate, warranty, paid, labor years, permit final) still refuses, as before.
 */
const WARNS = new Set(["punch_open", "physical_missing"]);
const isWarned = (code: string) => WARNS.has(code) || code.startsWith("missing_stage_photo:");

function codeWarnings(codes: readonly string[]): Warning[] {
  const out: Warning[] = [];
  const stages = codes.filter((c) => c.startsWith("missing_stage_photo:")).map((c) => c.slice("missing_stage_photo:".length));
  if (stages.length) out.push({ key: "closeout.missing_stage_photo", text: `Closeout needs a synced photo of every stage, and these stages have none: ${stages.join(", ")}.`, values: { stages } });
  if (codes.includes("punch_open")) out.push({ key: "closeout.punch_open", text: "Closeout needs the punch list finished, and an open punch item remains.", values: {} });
  if (codes.includes("physical_missing")) out.push({ key: "closeout.physical_missing", text: "Closing a job needs physical completion recorded, and it is not recorded.", values: {} });
  return out;
}

/** The completion day against the three rules migration 032 keeps (company time): not in the future, not before the first work day, not before the job began. */
async function dayWarnings(c: pg.PoolClient, projectId: string, completedOn: string, callback: boolean, hasAgreement: boolean): Promise<Warning[]> {
  const out: Warning[] = [];
  const today = await companyToday(c);
  if (completedOn > today) out.push({ key: "closeout.completed_on_future", text: `The completion day ${completedOn} is in the future; the rule is that it is today or earlier.`, values: { completedOn, today } });
  const first = (await c.query<{ d: string | null }>(
    `select to_char(min(w.work_day), 'YYYY-MM-DD') as d from work_day w join agreement x on x.company_id = w.company_id and x.id = w.agreement_id
      where x.project_id = $1 and w.kind = 'work' and w.party = 'contractor' and not exists (select 1 from work_day n where n.company_id = w.company_id and n.corrects_id = w.id)`, [projectId])).rows[0]!.d;
  if (first !== null && completedOn < first) out.push({ key: "closeout.completed_on_before_work", text: `The completion day ${completedOn} is before the first work day, ${first}; the rule is that it is not.`, values: { completedOn, firstWorkDay: first } });
  const floor = callback
    ? (await c.query<{ d: string }>("select to_char((p.created_at at time zone c.time_zone)::date, 'YYYY-MM-DD') as d from project p, company c where p.id = $1 and c.id = p.company_id", [projectId])).rows[0]?.d ?? null
    : hasAgreement
      ? (await c.query<{ d: string }>(
          `select to_char((a.executed_at at time zone c.time_zone)::date, 'YYYY-MM-DD') as d from agreement a, company c
            where a.project_id = $1 and a.state = 'executed' and c.id = a.company_id order by a.executed_at desc limit 1`, [projectId])).rows[0]?.d ?? null
      : null;
  if (floor !== null && completedOn < floor) out.push({ key: "closeout.completed_on_before_start", text: `The completion day ${completedOn} is before the job began, ${floor}; the rule is that it is not.`, values: { completedOn, jobBegan: floor } });
  return out;
}
const reasons = (codes: readonly string[]) => codes.map((code) => { const e = refusal(code); return { code: e.code, message: e.message, ...e.extra }; });

/**
 * W52: what closing hands to the commission record: the job's profit on its actual costs through A11's function (unknown stays
 * unknown). The adjustment line itself is made by closeoutCommission (server/commission.ts, A15b); `line` is kept as the reading's name.
 */
async function commissionBasis(c: pg.PoolClient, projectId: string) {
  const { costs, contract } = await loadJobProfit(c, projectId);
  const b = closeoutCommissionBasis({ contract, direct: costs.direct });
  return { basis: b.source, profit: maybeView(b.profit, (v) => v.toString()), line: b.line };
}

async function jobHasSeller(c: pg.PoolClient, projectId: string): Promise<boolean> {
  return (await c.query("select 1 from project where id = $1 and sold_by is not null", [projectId])).rowCount === 1;
}

export function registerCloseoutRoutes(api: express.Router, route: Route, _deps?: unknown): void {
  api.get("/projects/:id/closeout", route("closeout.read", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const f = await closeoutFacts(c, project.id);
    const record = (kind: CompletionKind) => {
      const r = f.records.find((x) => x.kind === kind);
      return r ? recordView(r, f.names) : null;
    };
    const present = stagesPresent(f.photos);
    const punch = (await c.query<PunchRow>(
      `select p.id, p.text, p.status, p.photo_id, p.supersedes_id from punch_item p where p.project_id = $1 and ${PUNCH_HEAD} order by p.created_at, p.id`, [project.id])).rows;
    const checks = (await c.query<CheckRow>(
      `select distinct on (line_key) id, line_key, done, evidence_table, evidence_id, note, created_by, created_at
         from closeout_check where project_id = $1 order by line_key, created_at desc, id desc`, [project.id])).rows;
    const warranty = (await c.query(
      `select w.id, w.labor_years, w.manufacturer_registration_number, w.product, w.color, to_char(w.starts_on, 'YYYY-MM-DD') as starts_on,
              w.shift_code_document_id, w.receipt_document_id, w.registration_document_id, w.created_by, w.created_at
         from warranty_record w where w.project_id = $1 and not exists (select 1 from warranty_record n where n.company_id = w.company_id and n.supersedes_id = w.id)`,
      [project.id])).rows[0];
    const callbacks = (await c.query<{ id: string; status: string; next_action: string; created_at: Date }>(
      "select id, status, next_action, created_at from project where callback_of_project_id = $1 and deleted_at is null order by created_at, id", [project.id])).rows;
    // Each current document's earlier versions: the supersedes chain walked back from the head, newest first.
    const olderRows = (await c.query<{ head: string; id: string; sha256: string; created_at: Date }>(
      `with recursive chain as (
         select d.id as head, d.supersedes_id as prev, 1 as depth from closeout_document d where d.id = any($1::uuid[])
         union all
         select ch.head, o.supersedes_id, ch.depth + 1 from chain ch join closeout_document o on o.id = ch.prev where ch.prev is not null)
       select ch.head, o.id, o.sha256, o.created_at from chain ch join closeout_document o on o.id = ch.prev order by ch.head, ch.depth`,
      [f.docs.map((d) => d.id)])).rows;
    const olderVersions = new Map<string, { id: string; sha256: string; createdAt: string }[]>();
    for (const o of olderRows) olderVersions.set(o.head, [...(olderVersions.get(o.head) ?? []), { id: o.id, sha256: o.sha256, createdAt: o.created_at.toISOString() }]);
    const close = completionAllowed("closed", domainInput(f));
    const s = f.facts?.summary ?? null;
    return {
      body: {
        flags: { physical: f.flags.physical, paperwork: f.flags.paperwork, paid: f.flags.paid.known ? { known: true, value: f.flags.paid.value } : { known: false, reason: f.flags.paid.reason } },
        callback: f.callback,
        records: { physical: record("physical"), paperwork: record("paperwork"), closed: record("closed") },
        stages: present,
        punch: punch.map(punchView),
        checks: checks.map(checkView),
        documents: f.docs.map((d) => ({ id: d.id, kind: d.kind, contractVersionId: d.contract_version_id, sha256: d.sha256, createdAt: d.created_at.toISOString(), old: (olderVersions.get(d.id) ?? []) })),
        // The company's labor warranty years: "Not set" until typed (question 58); a warranty record below keeps the years it was written with.
        laborWarranty: { years: f.laborYears, display: laborYearsSet(f.laborYears) ? `${f.laborYears} ${f.laborYears === 1 ? "year" : "years"}` : LABOR_WARRANTY_NOT_SET },
        permit: f.permit,
        warranty: warranty
          ? {
              id: warranty.id, laborYears: warranty.labor_years, laborYearsDisplay: warranty.labor_years === null ? LABOR_WARRANTY_NOT_SET : `${warranty.labor_years} ${warranty.labor_years === 1 ? "year" : "years"}`, registrationNumber: warranty.manufacturer_registration_number, product: warranty.product, color: warranty.color,
              startsOn: warranty.starts_on, shiftCodeDocumentId: warranty.shift_code_document_id, receiptDocumentId: warranty.receipt_document_id,
              registrationDocumentId: warranty.registration_document_id, by: warranty.created_by, at: warranty.created_at.toISOString(),
            }
          : null,
        callbacks: callbacks.map((k) => ({ id: k.id, status: k.status, nextAction: k.next_action, createdAt: k.created_at.toISOString() })),
        closeAllowed: close.ok ? { ok: true } : { ok: false, reasons: reasons(close.codes) },
        // W52: Owner/Admin only. Whether the job has a seller, so the page can say closing trues up his commission. No name, no amount.
        commission: canSeeCommission(actor) ? { ...(await commissionBasis(c, project.id)), hasSeller: await jobHasSeller(c, project.id) } : null,
        money: s === null || !can(actor, "payment.read") ? null : { contract: formatDollars(s.contract), collected: formatDollars(s.collected), outstanding: formatDollars(s.outstanding) },
        // Sample 5: the review request sheet names who takes the hand-over (followUpPerson), as the design does, instead of "the follow-up person" (which
        // also opened a sentence in lower case). Named only to that person themselves: the follow-up person is the seller first, and this read never
        // names the seller (W52, tests/integration/a37-closeout-proof.test.ts). In the owner-only app that person is the Owner. null for anyone else.
        followUpName: await (async () => {
          const who = await followUpPerson(c, project.id);
          return who && who.userId === actor.userId ? ((await memberNames(c, [who.userId])).get(who.userId) ?? null) : null;
        })(),
        note: "Paid status is tracked separately.",
      },
    };
  }));

  // A punch item: a new item, or a later row that changes the head of a chain.
  api.post("/projects/:id/punch-items", route("closeout.manage", async (req, _actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const b = obj(req.body);
    onlyFields(b, FIELDS.punch);
    const key = idempotency(b);
    const body = text(b, "text", 500);
    const status = oneOf(b, "status", PUNCH_STATUSES);
    const photoId = optionalUuid(b, "photoId");
    const supersedesId = optionalUuid(b, "supersedesId");
    const sha = sha256Hex(canonicalJson({ projectId: project.id, text: body, status, photoId, supersedesId }));
    const select = "select id, text, status, photo_id, supersedes_id from punch_item where id = $1";
    const prior = await replayOf(c, "punch_item", key, sha);
    if (prior) return { status: 200, body: { item: punchView((await c.query<PunchRow>(select, [prior])).rows[0]!), replayed: true } };
    const { rows } = await c.query<{ id: string }>(
      `insert into punch_item (company_id, project_id, text, status, photo_id, supersedes_id, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7) returning id`,
      [project.id, body, status, photoId, supersedesId, key, sha],
    );
    return { status: 201, body: { item: punchView((await c.query<PunchRow>(select, [rows[0]!.id])).rows[0]!) } };
  }));

  // A closeout checklist line: the latest row per line is current.
  api.post("/projects/:id/closeout-checks", route("closeout.manage", async (req, _actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const b = obj(req.body);
    onlyFields(b, FIELDS.check);
    const key = idempotency(b);
    const lineKey = oneOf(b, "lineKey", CHECK_LINES);
    if (typeof b.done !== "boolean") throw new HttpError(400, "invalid", "done is true or false.", { field: "done" });
    const evidenceTable = b.evidenceTable === undefined || b.evidenceTable === null ? null : text(b, "evidenceTable", 60);
    const evidenceId = b.evidenceId === undefined || b.evidenceId === null ? null : text(b, "evidenceId", 100);
    if ((evidenceTable === null) !== (evidenceId === null)) throw new HttpError(400, "invalid", "Evidence needs both evidenceTable and evidenceId, or neither.");
    const note = optionalText(b, "note", 500) ?? null;
    const sha = sha256Hex(canonicalJson({ projectId: project.id, lineKey, done: b.done, evidenceTable, evidenceId, note }));
    const select = "select id, line_key, done, evidence_table, evidence_id, note, created_by, created_at from closeout_check where id = $1";
    const prior = await replayOf(c, "closeout_check", key, sha);
    if (prior) return { status: 200, body: { check: checkView((await c.query<CheckRow>(select, [prior])).rows[0]!), replayed: true } };
    const { rows } = await c.query<{ id: string }>(
      `insert into closeout_check (company_id, project_id, line_key, done, evidence_table, evidence_id, note, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [project.id, lineKey, b.done, evidenceTable, evidenceId, note, key, sha],
    );
    return { status: 201, body: { check: checkView((await c.query<CheckRow>(select, [rows[0]!.id])).rows[0]!) } };
  }));

  // A completion record: physical, paperwork or closed.
  api.post("/projects/:id/completion", route("closeout.manage", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const b = obj(req.body);
    onlyFields(b, FIELDS.completion);
    const key = idempotency(b);
    const kind = oneOf(b, "kind", COMPLETION_KINDS);
    // The General contractor records physical completion; paperwork completion is the Owner's or an Admin's, and so is closing the job.
    if (kind === "paperwork" && !can(actor, "closeout.paperwork")) throw new HttpError(403, "forbidden", "Only the Owner or an Admin records paperwork completion.");
    if (kind === "closed" && !can(actor, "job.close")) throw new HttpError(403, "forbidden", "Only the Owner or an Admin closes a job.");
    // Physical completion carries the day the work was finished, entered (not the day it is recorded): not in the future, not before the
    // first work day (the database checks both). A correction names the head and only moves the day earlier.
    const supersedesId = optionalUuid(b, "supersedesId");
    let completedOn: string | null = null;
    if (kind === "physical") {
      const v = b.completedOn;
      if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v) || Number.isNaN(Date.parse(`${v}T00:00:00Z`)) || new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) !== v) {
        throw new HttpError(400, "invalid", "completedOn is the day the work was finished, YYYY-MM-DD.", { field: "completedOn" });
      }
      completedOn = v;
    } else if (b.completedOn !== undefined || supersedesId !== null) {
      throw new HttpError(400, "invalid", "Only physical completion carries completedOn and supersedesId.");
    }
    const sha = sha256Hex(canonicalJson({ projectId: project.id, kind, completedOn, supersedesId }));
    const select = `select ${RECORD_COLS} from completion_record where id = $1`;
    const view = async (id: string) => {
      const row = (await c.query<RecordRow>(select, [id])).rows[0]!;
      return recordView(row, await memberNames(c, [row.created_by]));
    };
    await lockCloseout(c, project.id);
    const prior = await replayOf(c, "completion_record", key, sha);
    if (prior) return { status: 200, body: { record: await view(prior), replayed: true, ...(kind === "closed" ? withReason(await followUpView(c, project.id), NOT_WRITTEN) : {}) } };
    const head = (await c.query<{ id: string; completed_on: string }>(
      `select id, to_char(completed_on, 'YYYY-MM-DD') as completed_on from completion_record where project_id = $1 and kind = $2 and ${RECORD_HEAD}`, [project.id, kind])).rows[0];
    if (head && supersedesId === null) throw new HttpError(409, "already_recorded", kind === "physical" ? "Physical completion is already recorded; a correction names it as supersedesId." : "This completion is already recorded.");
    if (supersedesId !== null) {
      if (!head || head.id !== supersedesId) throw new HttpError(409, "completion_moved", "The physical completion changed since it was read; read it again.");
      if (completedOn! >= head.completed_on) throw new HttpError(409, "completed_on_not_earlier", "A correction only moves the completion day earlier.");
    }
    // What still refuses comes first, exactly as before; the rest warn, and the person's Acknowledge lets the record through.
    const warnings: Warning[] = [];
    if (supersedesId === null) {
      const facts = await closeoutFacts(c, project.id);
      const verdict = completionAllowed(kind, domainInput(facts));
      if (!verdict.ok) {
        const hard = verdict.codes.filter((x) => !isWarned(x));
        if (hard.length > 0) throw refusal(hard[0]!);
        warnings.push(...codeWarnings(verdict.codes));
      }
    }
    if (kind === "physical") {
      const hasAgreement = (await c.query("select 1 from agreement where project_id = $1 and state = 'executed'", [project.id])).rowCount! > 0;
      const callback = (await c.query("select 1 from project where id = $1 and callback_of_project_id is not null", [project.id])).rowCount! > 0;
      warnings.push(...(await dayWarnings(c, project.id, completedOn!, callback, hasAgreement)));
    }
    await requireAcknowledged(c, { table: "project", id: project.id, projectId: project.id }, warnings, req.body);
    try {
      const { rows } = await c.query<{ id: string }>(
        `insert into completion_record (company_id, project_id, kind, completed_on, supersedes_id, idempotency_key, request_sha256)
         values (app_company_id(), $1, $2, $3::date, $4, $5, $6) returning id`,
        [project.id, kind, completedOn, supersedesId, key, sha],
      );
      await recordStep(c, project.id);
      const record = await view(rows[0]!.id);
      // W52: closing is where the commission adjustment line is made, from the actual costs.
      if (kind !== "closed") return { status: 201, body: { record } };
      // The adjustment line is made here, from the actual costs (A15b). It waits, with its reason, while the costs are not complete.
      const adjusted = await closeoutCommissionSafely(c, project.id);
      return {
        status: 201,
        body: { record, ...(await writeFollowUpSafely(c, project.id)), commission: canSeeCommission(actor) ? { ...(await commissionBasis(c, project.id)), adjustmentLineId: adjusted.made, held: adjusted.held } : null },
      };
    } catch (error) {
      if ((error as { code?: string }).code === "23505") throw new HttpError(409, "already_recorded", "This completion is already recorded.");
      throw error;
    }
  }));

  // A callback: a Project on the same property, on the original's contract version; it has no quote and no charge.
  api.post("/projects/:id/callbacks", route("closeout.manage", async (req, actor, c) => {
    const original = await getProjectRef(c, idParam(req));
    const b = obj(req.body);
    onlyFields(b, FIELDS.callback);
    const key = idempotency(b);
    const nextAction = text(b, "nextAction", 500);
    const due = b.nextActionDue === undefined || b.nextActionDue === null ? null : b.nextActionDue;
    if (due !== null && (typeof due !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(due) || Number.isNaN(Date.parse(due)))) {
      throw new HttpError(400, "invalid", "nextActionDue is a day such as 2026-12-01.", { field: "nextActionDue" });
    }
    const sameRequest = async () => {
      const { rows } = await c.query<{ id: string; callback_of_project_id: string | null; next_action: string; due: string | null }>(
        "select id, callback_of_project_id, next_action, to_char(next_action_due, 'YYYY-MM-DD') as due from project where idempotency_key = $1", [key]);
      const p = rows[0];
      if (!p) return null;
      if (p.callback_of_project_id !== original.id || p.next_action !== nextAction || (due !== null && p.due !== due)) throw new HttpError(409, "key_reused", KEY_REUSED);
      return p.id;
    };
    const view = (id: string) => ({ id, callbackOfProjectId: original.id });
    const again = await sameRequest();
    if (again) return { status: 200, body: { callback: view(again), replayed: true } };
    await lockCloseout(c, original.id);
    const done = await c.query("select 1 from completion_record where project_id = $1 and kind = 'physical'", [original.id]);
    const agreement = await executedAgreement(c, original.id);
    if (!agreement) throw new HttpError(409, "not_executed", "The original job has no executed agreement.");
    // A callback before the original is physically complete warns (Carson, 2026-12-16); the agreement it works on is still needed.
    await requireAcknowledged(c, { table: "project", id: original.id, projectId: original.id }, done.rowCount ? [] : [{
      key: "closeout.callback_before_completion", text: "A callback is opened on a job that is physically complete, and the original job is not recorded as physically complete.", values: {} }], req.body);
    const version = (await c.query<{ v: string }>("select agreement_contract_version(app_company_id(), $1) as v", [agreement.id])).rows[0]!.v;
    const { rows } = await c.query<{ id: string }>(
      `insert into project (company_id, property_id, work_type, idempotency_key, lead_source, lead_source_other, accountable_user_id, next_action, next_action_due,
                            callback_of_project_id, callback_of_version_id)
       values (app_company_id(), $1, $2, $3, 'other', 'callback', $4, $5, coalesce($6::date, (now() at time zone $7)::date), $8, $9) returning id`,
      [original.property_id, original.work_type, key, actor.userId, nextAction, due, agreement.time_zone, original.id, version],
    );
    const id = rows[0]!.id;
    await c.query(
      `insert into project_stage_status (company_id, project_id, stage_key, state)
       select app_company_id(), $1, key, case when position = 1 then 'in_progress'::stage_state else 'not_started'::stage_state end from stage_definition`,
      [id],
    );
    await recordStep(c, id);
    return { status: 201, body: { callback: view(id) } };
  }));
}
