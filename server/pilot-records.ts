import { canonicalJson, checkBaseline, checkFixText, checkReview, checkWithdrawalReason, REVIEW_FIGURE_LABELS, REVIEW_FIGURES, SIGNED_DOCUMENT_KINDS } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type Action, type Actor, canSeeCommission, HttpError } from "./authorize";
import { isUuid } from "./db";
import { documentOfJob } from "./documents";
import { type Handler } from "./http";
import { hoursOf } from "./inquiries";
import { sha256Hex } from "./quote-pdf";
import { idempotency } from "./quotes";

/**
 * A48a part 2: the pilot records (migration 170), the three small append-only tables the Reports board draws. All are Owner/Admin only:
 * project.read, then the commission role lock (canSeeCommission), before the body is read or anything is queried, so a stored Reports Read
 * opens none of them and a View-as preview (read only) writes nothing. No money in any answer.
 *
 *   GET  /api/pilot/fixes                  the paperwork fix log: count, minutes, the lines not withdrawn, and the whole history
 *   POST /api/pilot/fixes                  { idempotencyKey, projectId, documentId, what, minutes }
 *   POST /api/pilot/fixes/withdraw         { idempotencyKey, fixId, reason }: no path parameter, so the route sweeps need no seed row; a withdrawal is a new row naming the line (the line leaves the count)
 *   GET/POST /api/pilot/baseline           the latest row is current; every row is history
 *   GET/POST /api/pilot/reviews            the latest row per figure is current; every row is history
 *
 * Readings (engine lane, 2026-12-12, for Carson to overrule):
 *   - The fix's document is found by the server in the job's document list (documentsOfJob, the A32 list): only a signed kind is accepted (SIGNED_DOCUMENT_KINDS), and its
 *     kind, id and label (the list's title) are stored, so the line reads the same after the document changes. An id that is not in that
 *     job's list is 400 invalid, field documentId.
 *   - A deleted job's lines and withdrawals are left out of the read (A47); the rows stay in the table. A withdrawal of a line on a deleted job is refused (the job is gone).
 *   - "Latest" is the insertion order (seq), not a time, so two rows written in one second still have an order.
 *   - A replay of a stored key with the same body answers 200 with the stored row and replayed: true; the same key with a different body is 409 key_reused.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const KEY_REUSED = "This key was already used for a different request.";
const sha = (value: unknown) => sha256Hex(canonicalJson(value));
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const lock = (actor: Actor): void => {
  if (!canSeeCommission(actor)) throw new HttpError(403, "forbidden", "Your role does not allow this.");
};

/** A refusal from the typed values (domain checks) as the route's 400. */
function checked<T>(r: { ok: true; value: T } | { ok: false; field: string; message: string }): T {
  if (!r.ok) throw new HttpError(400, "invalid", r.message, { field: r.field });
  return r.value;
}

const iso = (d: Date): string => d.toISOString();
const dayOf = (d: string | Date): string => (typeof d === "string" ? d : d.toISOString().slice(0, 10));

const WHO = `left join company_member_names() n on n.user_id = r.created_by`;

interface FixRow {
  id: string; seq: string; project_id: string; job_number: number; withdraws_id: string | null; document_kind: string | null; document_id: string | null;
  document_label: string | null; what: string | null; minutes: number | null; reason: string | null; by_name: string | null; created_at: Date; replayed_hash?: string;
}
const FIX_SELECT = `select r.id, r.seq::text as seq, r.project_id, p.job_number, r.withdraws_id, r.document_kind, r.document_id, r.document_label, r.what, r.minutes, r.reason,
                           n.name as by_name, r.created_at
                      from paperwork_fix r join project p on p.company_id = r.company_id and p.id = r.project_id ${WHO}`;

const fixView = (r: FixRow) => ({
  id: r.id,
  kind: r.withdraws_id === null ? "line" : "withdrawal",
  jobId: r.project_id,
  jobNumber: r.job_number,
  withdrawsId: r.withdraws_id,
  document: r.document_id === null ? null : { kind: r.document_kind, id: r.document_id, label: r.document_label },
  what: r.what,
  minutes: r.minutes,
  reason: r.reason,
  loggedBy: r.by_name ?? "Unnamed member",
  loggedAt: iso(r.created_at),
});

/** Today's day in the company's zone. */
async function todayOf(c: pg.PoolClient): Promise<string> {
  const { timeZone } = await hoursOf(c);
  return (await c.query<{ d: string }>("select to_char((now() at time zone $1)::date, 'YYYY-MM-DD') as d", [timeZone])).rows[0]!.d;
}

/** The stored row of a key: its id and request hash, or null. */
async function priorOf(c: pg.PoolClient, table: "paperwork_fix" | "pilot_baseline" | "pilot_review_result", key: string): Promise<{ id: string; request_sha256: string } | null> {
  return (await c.query<{ id: string; request_sha256: string }>(`select id, request_sha256 from ${table} where idempotency_key = $1`, [key])).rows[0] ?? null;
}

export function registerPilotRecords(api: express.Router, route: Route): void {
  // ---------- the paperwork fix log ----------
  const fixRows = async (c: pg.PoolClient): Promise<FixRow[]> =>
    (await c.query<FixRow>(`${FIX_SELECT} where p.deleted_at is null order by r.seq`)).rows;
  const oneFix = async (c: pg.PoolClient, id: string) => fixView((await c.query<FixRow>(`${FIX_SELECT} where r.id = $1`, [id])).rows[0]!);

  api.get("/pilot/fixes", route("project.read", async (_req, actor, c) => {
    lock(actor);
    const rows = await fixRows(c);
    const withdrawn = new Set(rows.flatMap((r) => (r.withdraws_id === null ? [] : [r.withdraws_id])));
    const lines = rows.filter((r) => r.withdraws_id === null && !withdrawn.has(r.id)).map(fixView);
    return {
      body: {
        count: lines.length,
        minutes: lines.reduce((sum, l) => sum + (l.minutes ?? 0), 0),
        lines: [...lines].reverse(),
        history: rows.map(fixView).reverse(),
      },
    };
  }));

  api.post("/pilot/fixes", route("project.read", async (req, actor, c) => {
    lock(actor);
    const b = obj(req.body);
    const key = idempotency(b);
    if (!isUuid(b.projectId)) throw new HttpError(400, "invalid", "projectId must be an id.", { field: "projectId" });
    if (!isUuid(b.documentId)) throw new HttpError(400, "invalid", "documentId must be an id.", { field: "documentId" });
    const projectId = b.projectId.toLowerCase();
    const documentId = b.documentId.toLowerCase();
    const { what, minutes } = checked(checkFixText(b));
    const requestSha256 = sha({ kind: "paperwork_fix", projectId, documentId, what, minutes });
    const prior = await priorOf(c, "paperwork_fix", key);
    if (prior) {
      if (prior.request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", KEY_REUSED);
      return { status: 200, body: { fix: await oneFix(c, prior.id), replayed: true } };
    }
    const job = await c.query("select 1 from project where id = $1 and deleted_at is null", [projectId]);
    if (job.rowCount === 0) throw new HttpError(404, "not_found", "Not found.");
    const doc = await documentOfJob(c, actor, projectId, documentId); // by id, so a job with a long list still finds an old signed paper (review round 3)
    if (!doc) throw new HttpError(400, "invalid", "documentId is not one of this job's documents.", { field: "documentId" });
    if (!SIGNED_DOCUMENT_KINDS.includes(doc.kind)) {
      throw new HttpError(400, "invalid", "A fix line names a signed paper: the job's quote, agreement, change order, cancellation notice, execution record, completion certificate or warranty.", { field: "documentId" });
    }
    const { rows } = await c.query<{ id: string }>(
      `insert into paperwork_fix (company_id, project_id, document_kind, document_id, document_label, what, minutes, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [projectId, doc.kind, doc.id, doc.title.slice(0, 300), what, minutes, key, requestSha256],
    );
    return { status: 201, body: { fix: await oneFix(c, rows[0]!.id) } };
  }));

  api.post("/pilot/fixes/withdraw", route("project.read", async (req, actor, c) => {
    lock(actor);
    const b = obj(req.body);
    const key = idempotency(b);
    if (!isUuid(b.fixId)) throw new HttpError(400, "invalid", "fixId must be an id.", { field: "fixId" });
    const lineId = b.fixId.toLowerCase();
    const reason = checked(checkWithdrawalReason(b));
    const requestSha256 = sha({ kind: "paperwork_fix_withdrawal", lineId, reason });
    const prior = await priorOf(c, "paperwork_fix", key);
    if (prior) {
      if (prior.request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", KEY_REUSED);
      return { status: 200, body: { fix: await oneFix(c, prior.id), replayed: true } };
    }
    await c.query("select pg_advisory_xact_lock(hashtextextended('pilot_fix:' || $1::text, 0))", [lineId]);
    const line = (await c.query<{ project_id: string; withdraws_id: string | null; deleted: boolean }>(
      "select f.project_id, f.withdraws_id, p.deleted_at is not null as deleted from paperwork_fix f join project p on p.company_id = f.company_id and p.id = f.project_id where f.id = $1",
      [lineId],
    )).rows[0];
    if (!line || line.deleted) throw new HttpError(404, "not_found", "Not found.");
    if (line.withdraws_id !== null) throw new HttpError(409, "not_a_line", "A withdrawal cannot be withdrawn.");
    if ((await c.query("select 1 from paperwork_fix where withdraws_id = $1", [lineId])).rowCount) throw new HttpError(409, "already_withdrawn", "This line is already withdrawn.");
    const { rows } = await c.query<{ id: string }>(
      `insert into paperwork_fix (company_id, project_id, withdraws_id, reason, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5) returning id`,
      [line.project_id, lineId, reason, key, requestSha256],
    );
    return { status: 201, body: { fix: await oneFix(c, rows[0]!.id) } };
  }));

  // ---------- the baseline ----------
  interface BaselineRow { id: string; fixes: number; arrive_minutes: number; roof_minutes: number; office_minutes: number; photos_documents: number; by_name: string | null; created_at: Date }
  const BASELINE_SELECT = `select r.id, r.fixes, r.arrive_minutes, r.roof_minutes, r.office_minutes, r.photos_documents, n.name as by_name, r.created_at from pilot_baseline r ${WHO}`;
  const baselineView = (r: BaselineRow) => ({
    id: r.id, fixes: r.fixes, arriveMinutes: r.arrive_minutes, roofMinutes: r.roof_minutes, officeMinutes: r.office_minutes, photosDocuments: r.photos_documents,
    recordedBy: r.by_name ?? "Unnamed member", recordedAt: iso(r.created_at),
  });

  api.get("/pilot/baseline", route("project.read", async (_req, actor, c) => {
    lock(actor);
    const history = (await c.query<BaselineRow>(`${BASELINE_SELECT} order by r.seq desc`)).rows.map(baselineView);
    return { body: { current: history[0] ?? null, history } };
  }));

  api.post("/pilot/baseline", route("project.read", async (req, actor, c) => {
    lock(actor);
    const b = obj(req.body);
    const key = idempotency(b);
    const v = checked(checkBaseline(b));
    const requestSha256 = sha({ kind: "pilot_baseline", ...v });
    const prior = await priorOf(c, "pilot_baseline", key);
    const view = async (id: string) => baselineView((await c.query<BaselineRow>(`${BASELINE_SELECT} where r.id = $1`, [id])).rows[0]!);
    if (prior) {
      if (prior.request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", KEY_REUSED);
      return { status: 200, body: { baseline: await view(prior.id), replayed: true } };
    }
    const { rows } = await c.query<{ id: string }>(
      `insert into pilot_baseline (company_id, fixes, arrive_minutes, roof_minutes, office_minutes, photos_documents, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7) returning id`,
      [v.fixes, v.arriveMinutes, v.roofMinutes, v.officeMinutes, v.photosDocuments, key, requestSha256],
    );
    return { status: 201, body: { baseline: await view(rows[0]!.id) } };
  }));

  // ---------- the review results ----------
  interface ReviewRow { id: string; figure: string; result: string; checked_on: string | Date; checked_by_name: string; note: string | null; by_name: string | null; created_at: Date }
  const REVIEW_SELECT = `select r.id, r.figure, r.result, to_char(r.checked_on, 'YYYY-MM-DD') as checked_on, r.checked_by_name, r.note, n.name as by_name, r.created_at from pilot_review_result r ${WHO}`;
  const reviewView = (r: ReviewRow) => ({
    id: r.id, figure: r.figure, result: r.result, checkedOn: dayOf(r.checked_on), checkedBy: r.checked_by_name, note: r.note,
    recordedBy: r.by_name ?? "Unnamed member", recordedAt: iso(r.created_at),
  });

  api.get("/pilot/reviews", route("project.read", async (_req, actor, c) => {
    lock(actor);
    const history = (await c.query<ReviewRow>(`${REVIEW_SELECT} order by r.seq desc`)).rows.map(reviewView);
    return {
      body: {
        figures: REVIEW_FIGURES.map((figure) => ({ figure, label: REVIEW_FIGURE_LABELS[figure], current: history.find((h) => h.figure === figure) ?? null })),
        history,
      },
    };
  }));

  api.post("/pilot/reviews", route("project.read", async (req, actor, c) => {
    lock(actor);
    const b = obj(req.body);
    const key = idempotency(b);
    const v = checked(checkReview(b, await todayOf(c)));
    const requestSha256 = sha({ kind: "pilot_review", ...v });
    const prior = await priorOf(c, "pilot_review_result", key);
    const view = async (id: string) => reviewView((await c.query<ReviewRow>(`${REVIEW_SELECT} where r.id = $1`, [id])).rows[0]!);
    if (prior) {
      if (prior.request_sha256 !== requestSha256) throw new HttpError(409, "key_reused", KEY_REUSED);
      return { status: 200, body: { review: await view(prior.id), replayed: true } };
    }
    const { rows } = await c.query<{ id: string }>(
      `insert into pilot_review_result (company_id, figure, result, checked_on, checked_by_name, note, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3::date, $4, $5, $6, $7) returning id`,
      [v.figure, v.result, v.checkedOn, v.checkedBy, v.note, key, requestSha256],
    );
    return { status: 201, body: { review: await view(rows[0]!.id) } };
  }));
}
