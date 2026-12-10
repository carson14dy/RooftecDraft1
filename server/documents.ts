import { formatJobNumber } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";
import type { Request } from "express";

import { type Action, type Actor, can, HttpError, refusesCustomerPaper } from "./authorize";
import type { BinaryHandler } from "./buildings/routes";
import { type Handler, idParam } from "./http";
import { documentTitle, heldBack, kindsMatching, type ListedKind, shortFingerprint } from "./document-rows";
import { jobFacts, jobScopeFor } from "./job-scope";
import { renderInspectionReportPdf } from "./inspection-report";
import { headPermit } from "./production";
import { sha256Hex } from "./quote-pdf";

/**
 * The customer document engine's list (A32): one job's stored documents, each row shown only to a role that passes the check that row's own
 * route applies. No second role table: the quote, agreement and change-order rows ask jobScopeFor and can() as their routes do, the others ask
 * can() with the route's action. A row carries a kind, a title, a time, a short fingerprint (null for the General contractor and for a paper
 * printed on request), an id and the href of its download route. No amount, owner name, mailing address or contractor name is in any row.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;
type BinaryRoute = (action: Action, handler: BinaryHandler) => express.RequestHandler;

export interface DocumentRow {
  id: string;
  kind: ListedKind;
  title: string;
  createdAt: string;
  fingerprint: string | null;
  href: string;
}

interface StoredRow {
  kind: ListedKind;
  id: string;
  project_id: string;
  job_number: number;
  created_at: Date;
  sha: string | null;
  href: string;
  detail: string | null;
}

/**
 * Every stored or printable document of the company's live jobs: one job ($1), or one job number ($2), or all, newest first.
 * The search's title match ($4 kinds, $5 text for a job file's title) is applied before the limit ($3), so the cap counts matches only.
 */
const ROWS_SQL = `
  select * from (
    select case when v.amends_id is null then 'quote' else 'change_order' end as kind, d.id, v.project_id, p.job_number, d.created_at, d.sha256 as sha,
           '/api/quote-versions/' || v.id || '/document.pdf' as href, null::text as detail
      from estimate_document d join estimate_version v on v.id = d.version_id join project p on p.id = v.project_id
     where v.state in ('approved', 'issued', 'accepted')
    union all
    select case d.kind when 'contract' then 'agreement' when 'notice' then 'cancellation_notice' else 'execution_record' end, d.id, a.project_id, p.job_number, d.created_at, d.sha256,
           '/api/agreements/' || a.id || '/documents/' || case d.kind when 'contract' then 'contract.pdf' when 'notice' then 'notice.pdf' else 'execution_record.pdf' end, null
      from agreement_document d join agreement a on a.id = d.agreement_id join project p on p.id = a.project_id
    union all
    select d.kind::text, d.id, d.project_id, p.job_number, d.created_at, d.sha256, '/api/payment-documents/' || d.id || '/pdf', null
      from payment_document d join project p on p.id = d.project_id
    union all
    select case d.kind when 'completion_certificate' then 'certificate' else 'warranty' end, d.id, d.project_id, p.job_number, d.created_at, d.sha256,
           '/api/closeout-documents/' || d.id || '/document.pdf', null
      from closeout_document d join project p on p.id = d.project_id
     where not exists (select 1 from closeout_document n where n.company_id = d.company_id and n.supersedes_id = d.id)
    union all
    select 'job_file', d.id, d.project_id, p.job_number, d.created_at, d.sha256, '/api/job-documents/' || d.id, d.kind
      from job_document d join project p on p.id = d.project_id
     where d.crew_member_id is null
    union all
    select 'work_order', v.id, v.project_id, p.job_number, v.created_at, v.content_sha256, '/api/crew/jobs/' || v.project_id || '/work-order', null
      from work_order_version v join project p on p.id = v.project_id
     where not exists (select 1 from work_order_version n where n.company_id = v.company_id and n.supersedes_id = v.id)
    union all
    select 'pick_list', o.id, o.project_id, p.job_number, o.created_at, null, '/api/material-orders/' || o.id || '/pick-list.pdf', null
      from material_order o join project p on p.id = o.project_id
    union all
    select 'inspection_report', x.id, x.project_id, p.job_number, x.created_at, null, '/api/projects/' || x.project_id || '/inspection-report.pdf', null
      from permit x join project p on p.id = x.project_id
     where not exists (select 1 from permit n where n.company_id = x.company_id and n.supersedes_id = x.id)
  ) r
  where ($1::uuid is null or r.project_id = $1) and ($2::int is null or r.job_number = $2)
    and ($4::text[] is null or r.kind = any($4::text[])
         or (r.kind = 'job_file' and position($5::text in lower('File: ' || replace(coalesce(r.detail, 'other'), '_', ' '))) > 0))
    and exists (select 1 from project p where p.id = r.project_id and p.deleted_at is null)
  order by r.created_at desc, r.id
  limit $3`;

async function storedRows(
  c: pg.PoolClient,
  projectId: string | null,
  jobNumber: number | null,
  limit: number,
  title: { kinds: ListedKind[]; text: string } | null = null,
): Promise<StoredRow[]> {
  return (await c.query<StoredRow>(ROWS_SQL, [projectId, jobNumber, limit, title ? title.kinds : null, title ? title.text : null])).rows;
}

/** What one actor may open on one job, asked of the same checks the routes apply. null: the job is not theirs to see at all. */
interface Caps {
  amounts: boolean;
  payment: boolean;
  closeout: boolean;
  files: boolean;
  workOrder: boolean;
  pick: boolean;
  inspection: boolean;
}

async function capsOf(c: pg.PoolClient, actor: Actor, projectId: string): Promise<Caps | null> {
  // The quote and agreement routes: the amounts rule of the job (job-scope.ts), applied as "strip" so a refusal reads as no row.
  let strip = false;
  try {
    const req = { method: "GET", path: `/projects/${projectId}`, body: {} } as unknown as Request;
    strip = (await jobScopeFor(c, actor, "estimate.read", req, "strip")).strip;
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return null;
    throw error;
  }
  let workOrder = false;
  if (actor.role === "general_contractor") workOrder = (await jobFacts(c, actor, projectId)).assignedToActor;
  else if (can(actor, "job.read")) {
    workOrder =
      actor.role !== "crew" ||
      (await c.query("select 1 from crew_assignment where project_id = $1 and user_id = $2 and ended_at is null", [projectId, actor.userId])).rows.length > 0;
  }
  return {
    amounts: !refusesCustomerPaper(actor, "amounts") && !strip,
    payment: !refusesCustomerPaper(actor, "payment") && can(actor, "payment.read"),
    closeout: can(actor, "closeout.read"),
    files: can(actor, "company.read") && can(actor, "photo.read"),
    workOrder,
    pick: can(actor, "material.read"),
    inspection: can(actor, "permit.read"),
  };
}

/** The per-row check, the same the row's route applies. */
function mayOpenRow(actor: Actor, caps: Caps, r: StoredRow): boolean {
  if (heldBack(actor.role, r.kind)) return false;
  switch (r.kind) {
    case "quote":
    case "change_order":
      return can(actor, "estimate.read") && caps.amounts;
    case "agreement":
    case "cancellation_notice":
    case "execution_record":
      return can(actor, "agreement.read") && caps.amounts;
    case "invoice":
    case "receipt":
    case "credit_memo":
      return caps.payment;
    case "certificate":
    case "warranty":
      return caps.closeout;
    case "job_file":
      // A supplier receipt carries an amount: the General contractor is not shown it (the Index does the same).
      return caps.files && !(actor.role === "general_contractor" && r.detail === "receipt");
    case "work_order":
      return caps.workOrder;
    case "pick_list":
      return caps.pick;
    case "inspection_report":
      return caps.inspection;
  }
}

const view = (actor: Actor, r: StoredRow): DocumentRow => ({
  id: r.id,
  kind: r.kind,
  title: documentTitle(r.kind, r.detail),
  createdAt: r.created_at.toISOString(),
  fingerprint: actor.role === "general_contractor" ? null : shortFingerprint(r.sha),
  href: r.href,
});

/** A job's documents the actor may open. */
export async function documentsOfJob(c: pg.PoolClient, actor: Actor, projectId: string): Promise<DocumentRow[]> {
  const caps = await capsOf(c, actor, projectId);
  if (!caps) return [];
  return (await storedRows(c, projectId, null, 500)).filter((r) => mayOpenRow(actor, caps, r)).map((r) => view(actor, r));
}

/** The search group (A32): documents of the company whose kind title or job number matches, each passing the list's checks. At most `cap` rows. */
export async function searchDocuments(
  c: pg.PoolClient,
  actor: Actor,
  q: { text: string; jobNumber: number | null },
  cap: number,
): Promise<Array<{ id: string; title: string; subtitle: string; href: string }>> {
  const needle = q.text.toLowerCase();
  // A job number searches by number alone; otherwise the title match is made in the query, before its cap.
  const title = q.jobNumber === null ? { kinds: kindsMatching(needle), text: needle } : null;
  const caps = new Map<string, Caps | null>();
  const out: Array<{ id: string; title: string; subtitle: string; href: string }> = [];
  for (const r of await storedRows(c, null, q.jobNumber, 500, title)) {
    const rowTitle = documentTitle(r.kind, r.detail);
    if (!caps.has(r.project_id)) caps.set(r.project_id, await capsOf(c, actor, r.project_id));
    const k = caps.get(r.project_id);
    if (!k || !mayOpenRow(actor, k, r)) continue;
    out.push({ id: r.id, title: rowTitle, subtitle: formatJobNumber(r.job_number), href: `/projects/${r.project_id}/documents` });
    if (out.length >= cap) break;
  }
  return out;
}

export function registerDocumentRoutes(api: express.Router, route: Route, binaryRoute: BinaryRoute): void {
  // A job's documents. Open to every signed-in member; each row is filtered by its own route's check, so a role with none sees an empty list.
  api.get("/projects/:id/documents", route("company.read", async (req, actor, c) => {
    const projectId = idParam(req);
    const { rows } = await c.query("select 1 from project where id = $1", [projectId]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    if (actor.role === "crew") {
      const a = await c.query("select 1 from crew_assignment where project_id = $1 and user_id = $2 and ended_at is null", [projectId, actor.userId]);
      if (!a.rows[0]) throw new HttpError(404, "not_found", "Not found.");
    }
    return { body: { documents: await documentsOfJob(c, actor, projectId) } };
  }));

  // The inspection report: the permit's inspection entries as entered, under fixed labels. Gated as the permit is read (permit.read).
  api.get("/projects/:id/inspection-report.pdf", binaryRoute("permit.read", async (req, _actor, c) => {
    const projectId = idParam(req);
    const { rows } = await c.query<{ job_number: number }>("select job_number from project where id = $1", [projectId]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    const permit = await headPermit(c, projectId);
    if (!permit) throw new HttpError(404, "not_found", "No permit record on this job.");
    const bytes = Buffer.from(renderInspectionReportPdf({ jobNumber: formatJobNumber(rows[0].job_number), permitNumber: permit.permit_number, authority: permit.authority, inspections: permit.inspections }));
    return {
      body: bytes,
      contentType: "application/pdf",
      cacheControl: "private, no-store",
      headers: { "content-disposition": 'inline; filename="inspection-report.pdf"', "x-content-type-options": "nosniff", "x-rooftec-document-sha256": sha256Hex(bytes) },
    };
  }));
}
