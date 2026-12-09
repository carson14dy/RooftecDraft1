import { SETTINGS_LIST } from "@rooftec/domain/server";
import { formatJobNumber } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { ISO_US } from "./clocks";
import { HttpError } from "./authorize";
import { idParam } from "./http";
import { body, hashOf, keyOf, plain, type Route } from "./tools/common";

/**
 * The Index's soft delete (A47, T1). A retired job can be deleted, with an optional note; a deleted job can be restored to the Archive
 * (it stays retired), inside the restore window or after it. The window is the setting IDX-1 (constants.md, Carson 2026-11-17: 90 days).
 * It only decides which list shows a deleted job; nothing here or anywhere runs on a timer, and no job is erased (T3 is the guarded
 * permanent delete). Owner/Admin only (index.manage). A repeat press with the same idempotency key replays.
 */

/** The restore window in whole days (IDX-1). */
export const RESTORE_WINDOW_DAYS = ((): number => {
  const days = /^(\d+) days/.exec(SETTINGS_LIST.find((e) => e.id === "IDX-1")?.value ?? "")?.[1];
  if (!days) throw new Error("constants.md IDX-1 (the restore window) must read \"<n> days\"");
  return Number(days);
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
  api.post("/index/jobs/:id/delete", route("index.manage", async (req, a, c) => {
    const id = idParam(req);
    const b = body(req);
    const key = keyOf(b);
    const note = plain(b, "note", 1000) || null;
    const sha = hashOf({ action: "delete", id, note });
    const prior = await replayOf(c, key, sha);
    if (prior) return { body: { replayed: true, job: view((await read(c, prior))!) } };
    const p = await read(c, id, true);
    if (!p) throw new HttpError(404, "not_found", "Not found.");
    if (p.deleted_at) throw new HttpError(409, "already_deleted", "This job is already deleted.");
    if (p.status !== "retired") throw new HttpError(409, "not_retired", "Only a retired job can be deleted. Retire it first.");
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
    if (prior) return { body: { replayed: true, job: view((await read(c, prior))!) } };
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
