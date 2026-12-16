import { CONSTANTS } from "@rooftec/domain/server";
import { formatJobNumber, RETIREMENT_REASONS } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { ISO_US } from "./clocks";
import { HttpError } from "./authorize";
import { idParam } from "./http";
import { recordStep } from "./steps";
import { body, hashOf, keyOf, plain, type Route } from "./tools/common";
import { requireAcknowledged, type Warning } from "./warnings";

/**
 * The Index's soft delete (A47, T1). A retired job can be deleted, with an optional note; a deleted job can be restored to the Archive
 * (it stays retired), inside the restore window or after it. The window is the setting IDX-1 (constants.md, Carson 2026-11-17: 90 days).
 * It only decides which list shows a deleted job; nothing here or anywhere runs on a timer, and no job is erased by
 * delete or restore. Owner/Admin only (index.manage). A repeat press with the same idempotency key replays.
 *
 * Delete for good (T3) is guarded by default-deny. The foreign keys onto project are read from pg_constraint at run time; a job with a row
 * in any table that is not in PURGE_EMPTIED is refused, with the reason in words from PURGE_REASONS. A table in neither map is "other
 * records" (and the integration test fails on it, so a table another lane adds is classified on purpose). The database holds the same
 * line: index_purge_project() (migration 074) deletes only the emptied tables and the project, and every other key refuses with 23503.
 */

/**
 * Tables the purge empties first: draft or log rows that hold no approved, used or append-only business data of their own. A22 (migration 090):
 * a job's calendar events are deleted with it, and a booking request that matched it keeps its row and loses the match (index_purge_project).
 */
export const PURGE_EMPTIED = ["project_stage_status", "project_step_entered", "project_lead_type", "project_contact", "calendar_event", "booking_request", "project_lead_source"] as const;

/** Every other table with a key onto project (or onto project_contact, see PURGE_CONTACT_REFS), and what its rows are called when they refuse. */
export const PURGE_REASONS: Record<string, string> = {
  estimate_version: "a quote",
  estimate_option: "a quote",
  agreement: "an agreement",
  payment_event: "a payment",
  payment_document: "a payment",
  payment_schedule: "a payment",
  photo: "a photo",
  job_model_file: "a model file", // A28: an attached model file is kept, never deleted, so it refuses like a photo
  delivery: "a delivery",
  encounter_outcome: "a recorded outcome",
  change_order: "a change order or work order",
  work_order_version: "a change order or work order",
  material_order: "a material order",
  project_gc_assignment: "a General contractor assignment",
  project: "a repeat or callback job",
  ...Object.fromEntries(
    [
      "appointment", "call_activity", "warning_ack", "closeout_check", "closeout_document", "commission_line", "completion_record", "cost_entry", "crew_assignment",
      "hidden_condition", "inbound_event", "inquiry", "inspection_answer", "inspection_finding", "inspection_photo", "job_document", "measurement", "paperwork_fix", "permit", "project_sales_language_change", "project_waste", "punch_item", "studio_import", "readiness_signoff", "schedule_entry", "signed_link",
      "change_request", "change_request_event", "review_request", "site_review", "tool_note", "tool_task", "warranty_record", "work_day_proposal",
    ].map((t) => [t, "other records"]),
  ),
};

/** A contact's own rows block its removal: the tables with a key onto project_contact, and what they are called. */
export const PURGE_CONTACT_REFS: Record<string, string> = {
  agreement_signer: "an agreement",
  agreement_signature: "an agreement",
  signed_link: "other records",
  delivery: "a delivery",
  payment_event: "a payment",
};

const OTHER = "other records";

/** The retire route's stored words for a retirement with no reason (server/projects.ts, server/pipeline.ts). */
const NO_REASON = "No reason given (warning acknowledged).";

/** The refusal of a delete for good, in words that say what to do (the screen shows it as it is). */
const stays = (reasons: readonly string[]) => `This job stays on file because it has ${reasons.join(", ")}. It stays deleted and out of every list, and can still be restored.`;

/** Every (table, column) with a foreign key onto the given table's id, single or composite, as the catalog says now. */
export async function referencingKeys(c: pg.PoolClient, table: string): Promise<Array<{ table: string; column: string }>> {
  const { rows } = await c.query<{ tbl: string; col: string }>(
    `select c.conrelid::regclass::text as tbl, quote_ident(a.attname) as col
       from pg_constraint c
       cross join lateral unnest(c.confkey, c.conkey) as k(fk, ck)
       join pg_attribute pa on pa.attrelid = c.confrelid and pa.attnum = k.fk and pa.attname = 'id'
       join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.ck
      where c.contype = 'f' and c.confrelid = $1::regclass
      order by 1, 2`,
    [table],
  );
  return rows.map((r) => ({ table: r.tbl.replace(/^public\./, ""), column: r.col }));
}

/** Why this job cannot be deleted for good, in words: empty when it can. */
async function purgeRefusals(c: pg.PoolClient, id: string): Promise<string[]> {
  const reasons = new Set<string>();
  const emptied = new Set<string>(PURGE_EMPTIED);
  for (const { table, column } of await referencingKeys(c, "project")) {
    if (emptied.has(table)) continue;
    // A table name from the catalog, never from a request; quote_ident'ed column. Another project's key to this one: its own row does not count.
    const self = table === "project" ? " and id <> $1" : "";
    const { rows } = await c.query<{ n: boolean }>(`select exists (select 1 from ${table} where ${column} = $1${self}) as n`, [id]);
    if (rows[0]!.n) reasons.add(PURGE_REASONS[table] ?? OTHER);
  }
  for (const { table, column } of await referencingKeys(c, "project_contact")) {
    if (table === "project_contact") continue;
    const { rows } = await c.query<{ n: boolean }>(
      `select exists (select 1 from ${table} t where t.${column} in (select id from project_contact where project_id = $1)) as n`,
      [id],
    );
    if (rows[0]!.n) reasons.add(PURGE_CONTACT_REFS[table] ?? OTHER);
  }
  return [...reasons].sort();
}


/** The restore window in whole days (IDX-1, the machine-readable block of constants.md). */
export const RESTORE_WINDOW_DAYS = ((): number => {
  const days = Number(CONSTANTS["IDX-1"].restoreWindowDays);
  if (!Number.isInteger(days) || days < 0) throw new Error("constants.md IDX-1 restoreWindowDays must be a whole number of days");
  return days;
})();

interface Row {
  id: string;
  job_number: number;
  status: string;
  deleted_at: string | null;
  deleted_by: string | null;
  delete_note: string | null;
  restorable_until: string | null;
  restorable_now: boolean | null;
}

const view = (r: Row) => ({
  id: r.id,
  jobNumber: formatJobNumber(r.job_number),
  status: r.status,
  deleted: r.deleted_at !== null,
  deletedAt: r.deleted_at,
  deletedBy: r.deleted_by,
  deleteNote: r.delete_note,
  // The window's end, worked out from the setting. After it the job leaves the Deleted tab's default list and stays restorable.
  restorableUntil: r.restorable_until,
  insideWindow: r.restorable_now,
});

async function read(c: pg.PoolClient, id: string, lock = false): Promise<Row | undefined> {
  const { rows } = await c.query<Row>(
    `select id, job_number, status::text as status, ${ISO_US("deleted_at")} as deleted_at, deleted_by, delete_note,
            ${ISO_US(`deleted_at + make_interval(days => $2::int)`)} as restorable_until,
            deleted_at + make_interval(days => $2::int) > now() as restorable_now
       from project where id = $1 ${lock ? "for update" : ""}`,
    [id, RESTORE_WINDOW_DAYS],
  );
  return rows[0];
}

/** The earlier answer to this key: a replay when it was the same request, 409 when the key was used for another. */
async function replayOf(c: pg.PoolClient, key: string, sha: string): Promise<string | null> {
  const { rows } = await c.query<{ project_id: string; request_sha256: string }>("select project_id, request_sha256 from index_action where idempotency_key = $1", [key]);
  if (!rows[0]) return null;
  if (rows[0].request_sha256 !== sha) throw new HttpError(409, "key_reused", "This key was already used for a different request.");
  return rows[0].project_id;
}

export function registerIndexDeleteRoutes(api: express.Router, route: Route): void {
  api.post("/index/jobs/:id/purge", route("index.manage", async (req, a, c) => {
    const id = idParam(req);
    const b = body(req);
    const key = keyOf(b);
    const typed = plain(b, "jobNumber", 40, { required: true })!.toUpperCase();
    const note = plain(b, "note", 1000) || null;
    const sha = hashOf({ action: "purge", id, jobNumber: typed, note });
    // The job is gone after a purge, so a replay answers from the key alone.
    if (await replayOf(c, key, sha)) return { body: { replayed: true, purged: true, jobNumber: typed } };
    const p = await read(c, id, true);
    if (!p) throw new HttpError(404, "not_found", "Not found.");
    if (!p.deleted_at) throw new HttpError(409, "not_deleted", "Only a deleted job can be deleted for good.");
    if (typed !== formatJobNumber(p.job_number)) throw new HttpError(409, "job_number_mismatch", "The job number typed does not match this job.");
    const reasons = await purgeRefusals(c, id);
    if (reasons.length) throw new HttpError(409, "purge_refused", stays(reasons), { reasons });
    try {
      await c.query("select index_purge_project($1, $2)", [id, note]);
    } catch (e) {
      // A key the guard above did not know of (default deny, in the database): the same refusal, in the one word we have.
      if ((e as { code?: string }).code === "23503") throw new HttpError(409, "purge_refused", stays([OTHER]), { reasons: [OTHER] });
      throw e;
    }
    await c.query(
      "insert into index_action (company_id, idempotency_key, request_sha256, action, project_id, by_user_id) values (app_company_id(), $1, $2, 'purge', $3, $4)",
      [key, sha, id, a.userId],
    );
    return { status: 201, body: { replayed: false, purged: true, jobNumber: formatJobNumber(p.job_number) } };
  }));

  api.post("/index/jobs/:id/delete", route("index.manage", async (req, a, c) => {
    const id = idParam(req);
    const b = body(req);
    const key = keyOf(b);
    const note = plain(b, "note", 1000) || null;
    const named = b.reason;
    if (named !== undefined && named !== null && !(typeof named === "string" && Object.hasOwn(RETIREMENT_REASONS, named))) {
      throw new HttpError(400, "invalid", "reason is not one of the retirement reasons.", { field: "reason" });
    }
    const reasonKey = typeof named === "string" ? named : null;
    const sha = hashOf({ action: "delete", id, note, ...(reasonKey ? { reason: reasonKey } : {}) });
    const prior = await replayOf(c, key, sha);
    if (prior) {
      // The job may have been deleted for good since: the earlier answer stands, with no job to show.
      const was = await read(c, prior);
      return { body: { replayed: true, job: was ? view(was) : null } };
    }
    const p = await read(c, id, true);
    if (!p) throw new HttpError(404, "not_found", "Not found.");
    if (p.deleted_at) throw new HttpError(409, "already_deleted", "This job is already deleted.");
    if (p.status !== "retired") {
      // Carson, 2026-12-16: an open job is not refused. Deleting it retires it first (the retire route's writes), then deletes it; it can be restored.
      // The retire route's own refusal, an executed agreement, is a legal rule and is answered first, before any warning.
      if ((await c.query("select 1 from agreement where project_id = $1 and state = 'executed'", [id])).rowCount) {
        throw new HttpError(409, "agreement_executed", "This job has an executed agreement, so it cannot be retired. Cancel the agreement first.");
      }
      const warnings: Warning[] = [{
        key: "index.delete_not_retired",
        text: "This job is still open. Deleting it retires it first, then deletes it; it can be restored.",
        values: { jobNumber: formatJobNumber(p.job_number), status: p.status },
      }];
      await requireAcknowledged(c, { table: "project", id, projectId: id }, warnings, req.body);
      await c.query(
        "update project set status = 'retired', retirement_reason = $1, retired_at = now(), lead_class_reason = coalesce($2, lead_class_reason) where id = $3 and status = 'open'",
        [reasonKey ?? "other", reasonKey === null ? NO_REASON : null, id],
      );
      await recordStep(c, id);
    }
    await c.query("update project set deleted_at = now(), deleted_by = $2, delete_note = $3 where id = $1", [id, a.userId, note]);
    await c.query(
      "insert into index_action (company_id, idempotency_key, request_sha256, action, project_id, by_user_id) values (app_company_id(), $1, $2, 'delete', $3, $4)",
      [key, sha, id, a.userId],
    );
    return { status: 201, body: { replayed: false, job: view((await read(c, id))!) } };
  }));

  api.post("/index/jobs/:id/restore", route("index.manage", async (req, a, c) => {
    const id = idParam(req);
    const key = keyOf(body(req));
    const sha = hashOf({ action: "restore", id });
    const prior = await replayOf(c, key, sha);
    if (prior) {
      // The job may have been deleted for good since: the earlier answer stands, with no job to show.
      const was = await read(c, prior);
      return { body: { replayed: true, job: was ? view(was) : null } };
    }
    const p = await read(c, id, true);
    if (!p) throw new HttpError(404, "not_found", "Not found.");
    if (!p.deleted_at) throw new HttpError(409, "not_deleted", "This job is not deleted.");
    // Inside the window or after it: the Owner or an Admin can still restore (W12, W26). The job returns to the Archive, still retired.
    await c.query("update project set deleted_at = null, deleted_by = null, delete_note = null where id = $1", [id]);
    await c.query(
      "insert into index_action (company_id, idempotency_key, request_sha256, action, project_id, by_user_id) values (app_company_id(), $1, $2, 'restore', $3, $4)",
      [key, sha, id, a.userId],
    );
    return { status: 201, body: { replayed: false, job: view((await read(c, id))!) } };
  }));
}
