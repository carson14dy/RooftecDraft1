import { decodeWorkOrder, formatJobNumber } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";
import type { NextFunction, Request, Response } from "express";

import { type Auth, resolveActor } from "./auth";
import { type Action, type Actor, authorize, can, HttpError, refusesCustomerPaper } from "./authorize";
import type { BlobStore } from "./blob";
import type { BinaryHandler } from "./buildings/routes";
import { isUuid, withTenant } from "./db";
import { type Handler, headersOf, idParam } from "./http";
import { documentTitle, heldBack, kindsMatching, type ListedKind, shortFingerprint } from "./document-rows";
import { jobFacts, jobScopeFor } from "./job-scope";
import { renderInspectionReportPdf } from "./inspection-report";
import { fileExtensionOf, isW34Kind, mayOpenProjectFile } from "./job-documents";
import { headPermit } from "./production";
import { pickListOfOrder } from "./materials";
import { pdfLines, textPdf } from "./pdf";
import { renderPickListPdf } from "./pick-list";
import { SAMPLE_PRICES_NOTE, projectIsSample } from "./sample-prices";
import { sha256Hex } from "./quote-pdf";
import { workOrderLines } from "./work-order-lines";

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
  created_by: string | null;
}

/**
 * Every stored or printable document of the company's live jobs: one job ($1), or one job number ($2), or all, newest first.
 * The search's title match ($4 kinds, $5 text for a job file's title) is applied before the limit ($3), so the cap counts matches only.
 */
const ROWS_SQL = `
  select * from (
    select case when v.amends_id is null then 'quote' else 'change_order' end as kind, d.id, v.project_id, p.job_number, d.created_at, d.sha256 as sha,
           '/api/quote-versions/' || v.id || '/document.pdf' as href, null::text as detail, null::text as created_by
      from estimate_document d join estimate_version v on v.id = d.version_id join project p on p.id = v.project_id
     where v.state in ('approved', 'issued', 'accepted')
    union all
    select case d.kind when 'contract' then 'agreement' when 'notice' then 'cancellation_notice' else 'execution_record' end, d.id, a.project_id, p.job_number, d.created_at, d.sha256,
           '/api/agreements/' || a.id || '/documents/' || case d.kind when 'contract' then 'contract.pdf' when 'notice' then 'notice.pdf' else 'execution_record.pdf' end, null, null
      from agreement_document d join agreement a on a.id = d.agreement_id join project p on p.id = a.project_id
    union all
    select d.kind::text, d.id, d.project_id, p.job_number, d.created_at, d.sha256, '/api/payment-documents/' || d.id || '/pdf', null, null
      from payment_document d join project p on p.id = d.project_id
    union all
    select case d.kind when 'completion_certificate' then 'certificate' else 'warranty' end, d.id, d.project_id, p.job_number, d.created_at, d.sha256,
           '/api/closeout-documents/' || d.id || '/document.pdf', null, null
      from closeout_document d join project p on p.id = d.project_id
     where not exists (select 1 from closeout_document n where n.company_id = d.company_id and n.supersedes_id = d.id)
    union all
    select 'job_file', d.id, d.project_id, p.job_number, d.created_at, d.sha256, '/api/job-documents/' || d.id, d.kind, d.created_by
      from job_document d join project p on p.id = d.project_id
     where d.crew_member_id is null
    union all
    select 'work_order', v.id, v.project_id, p.job_number, v.created_at, v.content_sha256, '/api/crew/jobs/' || v.project_id || '/work-order', null, null
      from work_order_version v join project p on p.id = v.project_id
     where not exists (select 1 from work_order_version n where n.company_id = v.company_id and n.supersedes_id = v.id)
    union all
    select 'pick_list', o.id, o.project_id, p.job_number, o.created_at, null, '/api/material-orders/' || o.id || '/pick-list.pdf', null, null
      from material_order o join project p on p.id = o.project_id
    union all
    select 'inspection_report', x.id, x.project_id, p.job_number, x.created_at, null, '/api/projects/' || x.project_id || '/inspection-report.pdf', null, null
      from permit x join project p on p.id = x.project_id
     where not exists (select 1 from permit n where n.company_id = x.company_id and n.supersedes_id = x.id)
  ) r
  where ($1::uuid is null or r.project_id = $1) and ($2::int is null or r.job_number = $2)
    and ($4::text[] is null or r.kind = any($4::text[])
         or (r.kind = 'job_file' and position($5::text in lower('File: ' || replace(coalesce(r.detail, 'other'), '_', ' '))) > 0))
    and ($6::uuid is null or r.id = $6)
    and exists (select 1 from project p where p.id = r.project_id and p.deleted_at is null)
  order by r.created_at desc, r.id
  limit $3`;

async function storedRows(
  c: pg.PoolClient,
  projectId: string | null,
  jobNumber: number | null,
  limit: number,
  title: { kinds: ListedKind[]; text: string } | null = null,
  id: string | null = null,
): Promise<StoredRow[]> {
  return (await c.query<StoredRow>(ROWS_SQL, [projectId, jobNumber, limit, title ? title.kinds : null, title ? title.text : null, id])).rows;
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
async function mayOpenRow(c: pg.PoolClient, actor: Actor, caps: Caps, r: StoredRow): Promise<boolean> {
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
      if (!caps.files || (actor.role === "general_contractor" && r.detail === "receipt")) return false;
      // The per-kind route's own rule (job-documents.ts): a W34 kind (permit, insurance paper, other, supplier file) opens by who filed it and who owns the job.
      return !isW34Kind(r.detail ?? "") || (await mayOpenProjectFile(c, actor, r.project_id, r.detail ?? "", r.created_by ?? ""));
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
  const out: DocumentRow[] = [];
  for (const r of await storedRows(c, projectId, null, 500)) if (await mayOpenRow(c, actor, caps, r)) out.push(view(actor, r));
  return out;
}

/** One document of a job by its id, if the actor may open it (the same checks as documentsOfJob, looked up by id, so no list cap applies). */
export async function documentOfJob(c: pg.PoolClient, actor: Actor, projectId: string, id: string): Promise<DocumentRow | null> {
  const caps = await capsOf(c, actor, projectId);
  if (!caps) return null;
  const r = (await storedRows(c, projectId, null, 1, null, id))[0];
  return r && (await mayOpenRow(c, actor, caps, r)) ? view(actor, r) : null;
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
    if (!k || !(await mayOpenRow(c, actor, k, r))) continue;
    out.push({ id: r.id, title: rowTitle, subtitle: formatJobNumber(r.job_number), href: `/projects/${r.project_id}/documents` });
    if (out.length >= cap) break;
  }
  return out;
}

/** The inspection report's bytes for a job's current permit record, printed on request (never stored). */
async function inspectionReportBytes(c: pg.PoolClient, projectId: string): Promise<Buffer> {
  const { rows } = await c.query<{ job_number: number }>("select job_number from project where id = $1", [projectId]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  const permit = await headPermit(c, projectId);
  if (!permit) throw new HttpError(404, "not_found", "No permit record on this job.");
  const sampleNote = (await projectIsSample(c, projectId)) ? SAMPLE_PRICES_NOTE : undefined;
  return Buffer.from(renderInspectionReportPdf({ jobNumber: formatJobNumber(rows[0].job_number), permitNumber: permit.permit_number, authority: permit.authority, inspections: permit.inspections }, sampleNote));
}

// ---------- the one-document viewer (A32 Document screen) ----------
// The viewer and its file route find the row through the list's own code (storedRows, capsOf, mayOpenRow), so the list, the viewer and the
// file cannot disagree. The per-kind routes are unchanged.

export type RefusalReason = "gc" | "owner" | "own";
const AMOUNT_KINDS: ReadonlySet<ListedKind> = new Set<ListedKind>(["quote", "change_order", "agreement", "cancellation_notice", "execution_record"]);

const PAYMENT_KINDS: ReadonlySet<ListedKind> = new Set<ListedKind>(["invoice", "receipt", "credit_memo"]);

/**
 * Why a role is refused a row the list does not show it, or null when the answer is "not found" (the same as the list hiding it): a kind the list
 * holds back, and every row hidden for a reason other than money. The three money reasons name the panel: the General contractor and Crew on an
 * amounts or payment kind ("gc"), Sales or the Project manager on a payment kind ("owner"), Sales on an amounts kind on a job not theirs ("own").
 */
function refusalReason(actor: Actor, r: StoredRow): RefusalReason | null {
  if (heldBack(actor.role, r.kind)) return null;
  const amounts = AMOUNT_KINDS.has(r.kind);
  if (!amounts && !PAYMENT_KINDS.has(r.kind)) return null;
  if (actor.role === "general_contractor" || actor.role === "crew") return "gc";
  if (amounts && actor.role === "estimator") return "own";
  return "owner";
}

/** What the file route serves for a row. `ownText`: the app's own text PDF (inline, and its lines are read back); anything else is an attachment. */
export type FileOut =
  | { how: "bytes"; bytes: Buffer; ownText: boolean; name: string; type: string; sha256: string; stored: boolean }
  | { how: "blob"; blobKey: string; byteSize: number; type: string; name: string; sha256: string };

const TEXT_RENDERER = "rooftec-textpdf/1";
/** table, and the column that says which renderer made the bytes (the closeout papers are rendered by the app's text PDF only, closeout-pdf.ts). */
const STORED_PDF: Partial<Record<ListedKind, { table: string; renderer: string }>> = {
  quote: { table: "estimate_document", renderer: "renderer" },
  change_order: { table: "estimate_document", renderer: "renderer" },
  agreement: { table: "agreement_document", renderer: "renderer" },
  cancellation_notice: { table: "agreement_document", renderer: "renderer" },
  execution_record: { table: "agreement_document", renderer: "renderer" },
  invoice: { table: "payment_document", renderer: "renderer" },
  receipt: { table: "payment_document", renderer: "renderer" },
  credit_memo: { table: "payment_document", renderer: "renderer" },
  certificate: { table: "closeout_document", renderer: `'${TEXT_RENDERER}'` },
  warranty: { table: "closeout_document", renderer: `'${TEXT_RENDERER}'` },
};

async function fileOf(c: pg.PoolClient, r: StoredRow): Promise<FileOut> {
  const name = `${r.kind.replace(/_/g, "-")}-${r.id.slice(0, 8)}.pdf`;
  const pdf = (bytes: Buffer, stored: boolean, sha256 = sha256Hex(bytes)): FileOut => ({ how: "bytes", bytes, ownText: true, name, type: "application/pdf", sha256, stored });
  const stored = STORED_PDF[r.kind];
  if (stored) {
    const { rows } = await c.query<{ pdf: Buffer; sha256: string; media_type: string; renderer: string }>(
      `select pdf, sha256, media_type, ${stored.renderer} as renderer from ${stored.table} where id = $1`,
      [r.id],
    );
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    const own = rows[0].renderer === TEXT_RENDERER && rows[0].media_type === "application/pdf";
    return { how: "bytes", bytes: rows[0].pdf, ownText: own, name, type: own ? "application/pdf" : rows[0].media_type, sha256: rows[0].sha256, stored: true };
  }
  switch (r.kind) {
    case "job_file": {
      const { rows } = await c.query<{ blob_key: string; byte_size: string | number; media_type: string; sha256: string }>("select blob_key, byte_size, media_type, sha256 from job_document where id = $1", [r.id]);
      if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
      return { how: "blob", blobKey: rows[0].blob_key, byteSize: Number(rows[0].byte_size), type: rows[0].media_type, name: `${r.id}.${fileExtensionOf(rows[0].media_type)}`, sha256: rows[0].sha256 };
    }
    case "work_order": {
      const { rows } = await c.query<{ content_json: string }>("select content_json from work_order_version where id = $1", [r.id]);
      if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
      return pdf(Buffer.from(textPdf("Work Order", workOrderLines(decodeWorkOrder(rows[0].content_json)), (await projectIsSample(c, r.project_id)) ? { sampleNote: SAMPLE_PRICES_NOTE } : {})), false);
    }
    case "pick_list":
      return pdf(Buffer.from(renderPickListPdf(await pickListOfOrder(c, r.id), (await projectIsSample(c, r.project_id)) ? SAMPLE_PRICES_NOTE : undefined)), false);
    case "inspection_report":
      return pdf(await inspectionReportBytes(c, r.project_id), false);
    default:
      throw new HttpError(404, "not_found", "Not found.");
  }
}

/** A stored text PDF's lines, page by page, read back with pdfLines from the bytes the file route serves. */
function pagesOf(bytes: Buffer): string[][] {
  const raw = bytes.toString("latin1");
  return [...raw.matchAll(/stream\n[\s\S]*?\nendstream/g)].map((m) => pdfLines(Buffer.from(m[0], "latin1")).map((l) => l.text));
}

export type Opened = { refused: RefusalReason } | { notFound: true } | { row: StoredRow; file: FileOut };

export async function openDocument(c: pg.PoolClient, actor: Actor, id: string): Promise<Opened> {
  if (!isUuid(id)) return { notFound: true };
  const row = (await storedRows(c, null, null, 1, null, id))[0];
  if (!row) return { notFound: true };
  // A job outside the actor's scope is not there: Crew on an assigned job, the General contractor on his own.
  try {
    if (actor.role === "crew" || actor.role === "general_contractor") {
      const assigned = actor.role === "crew"
        ? (await c.query("select 1 from crew_assignment where project_id = $1 and user_id = $2 and ended_at is null", [row.project_id, actor.userId])).rows.length > 0
        : (await jobFacts(c, actor, row.project_id)).assignedToActor;
      if (!assigned) return { notFound: true };
    }
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return { notFound: true };
    throw error;
  }
  const caps = await capsOf(c, actor, row.project_id);
  if (!caps) return { notFound: true };
  if (!(await mayOpenRow(c, actor, caps, row))) {
    const refused = refusalReason(actor, row);
    return refused ? { refused } : { notFound: true };
  }
  return { row, file: await fileOf(c, row) };
}

export function registerDocumentRoutes(api: express.Router, route: Route, binaryRoute: BinaryRoute, deps: { db: pg.Pool; auth: Auth; blobs: BlobStore }): void {
  const { db, auth, blobs } = deps;
  // The two viewer routes answer their own refusals ({error, reason} and nothing else) and so are not wrapped by route().
  const viewer =
    (answer: (res: Response, o: { row: StoredRow; file: FileOut }, actor: Actor) => Promise<void> | void) =>
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        const actor = authorize(await resolveActor(auth, db, headersOf(req)), "company.read");
        const id = String(req.params.id);
        const out = await withTenant(db, { companyId: actor.companyId, userId: actor.userId }, (c) => openDocument(c, actor, id));
        res.setHeader("cache-control", "private, no-store");
        if ("notFound" in out) {
          res.status(404).json({ error: "not_found" });
          return;
        }
        if ("refused" in out) {
          res.status(403).json({ error: "refused", reason: out.refused });
          return;
        }
        await answer(res, out, actor);
      } catch (error) {
        next(error);
      }
    };

  // One document: the list's row, its fingerprint and, for the app's own text PDF, the lines read back from the bytes the file route serves.
  api.get("/documents/:id", viewer((res, { row, file }, actor) => {
    const ownText = file.how === "bytes" && file.ownText;
    const sha = row.sha;
    res.status(200).json({
      document: {
        id: row.id,
        kind: row.kind,
        title: documentTitle(row.kind, row.detail),
        jobNumber: formatJobNumber(row.job_number),
        projectId: row.project_id,
        createdAt: row.created_at.toISOString(),
        stored: sha !== null,
        fingerprint: actor.role === "general_contractor" || sha === null ? null : { short: shortFingerprint(sha), full: sha },
        file: `/api/documents/${row.id}/file`,
        downloadOnly: !ownText,
        pages: file.how === "bytes" && ownText ? pagesOf(file.bytes) : null,
        may: { send: false },
      },
    });
  }));

  // The same document's bytes: inline for the app's own text PDF, an attachment for anything else.
  api.get("/documents/:id/file", viewer((res, { row, file }, actor) => {
    res.status(200);
    res.setHeader("content-type", file.type);
    res.setHeader("x-content-type-options", "nosniff");
    // The fingerprint is shown only to a role the screen shows it to, and only for a stored paper (an on-request one has none): not the General contractor.
    // The work order's bytes are rendered on request from its stored content, so their hash is not the content fingerprint the screen shows: no header.
    const fingerprint = actor.role !== "general_contractor" && row.sha !== null && (file.how === "blob" || file.stored);
    if (fingerprint) res.setHeader("x-rooftec-document-sha256", file.sha256);
    if (file.how === "blob") {
      return new Promise<void>((resolve, reject) => {
        void (async () => {
          try {
            if ((await blobs.size(file.blobKey)) !== file.byteSize) throw new HttpError(410, "original_missing", "The file is not on the server. A backup holds it.");
            res.setHeader("content-length", String(file.byteSize));
            res.setHeader("content-disposition", `attachment; filename="${file.name}"`);
            res.setHeader("content-security-policy", "sandbox; default-src 'none'; frame-ancestors 'none'");
            if (fingerprint) res.setHeader("etag", `"${file.sha256}"`);
            const stream = blobs.read(file.blobKey);
            stream.on("error", reject);
            stream.on("end", resolve);
            stream.pipe(res);
          } catch (error) {
            reject(error);
          }
        })();
      });
    }
    res.setHeader("content-length", String(file.bytes.length));
    res.setHeader("content-disposition", `${file.ownText ? "inline" : "attachment"}; filename="${file.name}"`);
    if (file.stored && fingerprint) res.setHeader("etag", `"${file.sha256}"`);
    res.end(file.bytes);
  }));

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
    const bytes = await inspectionReportBytes(c, idParam(req));
    return {
      body: bytes,
      contentType: "application/pdf",
      cacheControl: "private, no-store",
      headers: { "content-disposition": 'inline; filename="inspection-report.pdf"', "x-content-type-options": "nosniff", "x-rooftec-document-sha256": sha256Hex(bytes) },
    };
  }));
}
