import { formatJobNumber } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type Action, type Actor, can } from "./authorize";
import { type Handler } from "./http";

/**
 * The Dashboard's Approvals card (A26): GET /api/home/approvals. Groups for the person looking; a group is present only when the person holds the
 * permission of the route that acts on it, and absent (not empty) otherwise:
 *
 *   approvals     quote versions waiting for approval       estimate.approve    (POST /quote-versions/:id/approve and /return: Owner, Admin, Project manager)
 *   changeOrders  change-order versions waiting             changeorder.approve (Owner and Admin only)
 *   drafts        the person's own versions to work on      estimate.prepare    (their drafts waiting, and the ones returned to them)
 *
 * No stored grant reaches these three actions: estimate.approve and changeorder.approve are fixed locks (access.ts FIXED_LOCKS), and the quote area, which
 * holds estimate.prepare, is a fixed cell for each role (a stored row on it is refused on write and ignored by can()). So the groups below are the role's
 * defaults, and a grant cannot add or remove one (tests/unit/approvals-groups.test.ts, tests/integration/a26-dashboard.test.ts).
 *
 * Readings (2026-12-10):
 *   - "Waiting" is A27a's: an estimate_version in the draft state on an open job that is not deleted (server/pipeline.ts, the wait chip). The chip counts
 *     jobs and takes any draft, so a job's drafts here are split by kind (a first quote is an approval, a version with amends_id a change order) and the
 *     jobs behind approvals and changeOrders together are the chip's count. Nothing is filtered the chip does not filter.
 *   - Work orders wait on Crew (workorder.decide) and readiness sign-offs on the authorized Project manager, so neither is a group here. Rate changes
 *     and reply drafts have no data yet (open items).
 *   - drafts holds the person's own versions (prepared_by) that are drafts or were returned to them (a withdrawal included, flagged), unless a newer
 *     version already replaced them.
 *   - No amount, total or sum leaves this route: a row names the job, the version, who prepared it and when.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

export interface ApprovalRow {
  id: string;
  jobId: string;
  jobNumber: string;
  versionNumber: number;
  isChangeOrder: boolean;
  preparedBy: { userId: string; name: string | null };
  preparedAt: string;
  href: string;
}
export interface DraftRow extends ApprovalRow {
  /** "draft": still waiting for approval; "returned": sent back to the preparer (withdrawn: the preparer took it back). */
  status: "draft" | "returned";
  withdrawn: boolean;
  returnNote: string | null;
}
export interface ApprovalsBody { approvals?: ApprovalRow[]; changeOrders?: ApprovalRow[]; drafts?: DraftRow[] }

type VersionRow = {
  id: string; project_id: string; job_number: number; number: number; amends_id: string | null; prepared_by: string; prepared_name: string | null;
  created_at: Date; state: "draft" | "returned"; withdrawn: boolean; state_reason: string | null;
};

const SELECT = `select v.id, v.project_id, p.job_number, v.number, v.amends_id, v.prepared_by, v.created_at, v.state::text as state, v.withdrawn, v.state_reason,
                       (select n.name from company_member_names() n where n.user_id = v.prepared_by) as prepared_name
                  from estimate_version v join project p on p.company_id = v.company_id and p.id = v.project_id`;
const OPEN = "p.deleted_at is null and p.status = 'open'";

const rowOf = (r: VersionRow): ApprovalRow => ({
  id: r.id,
  jobId: r.project_id,
  jobNumber: formatJobNumber(r.job_number),
  versionNumber: r.number,
  isChangeOrder: r.amends_id !== null,
  preparedBy: { userId: r.prepared_by, name: r.prepared_name },
  preparedAt: new Date(r.created_at).toISOString(),
  href: `/projects/${r.project_id}/quote`,
});

async function waiting(c: pg.PoolClient, changeOrders: boolean): Promise<ApprovalRow[]> {
  const { rows } = await c.query<VersionRow>(
    `${SELECT} where v.state = 'draft' and v.amends_id is ${changeOrders ? "not null" : "null"} and ${OPEN} order by v.created_at, v.id`,
  );
  return rows.map(rowOf);
}

export function registerApprovalRoutes(api: express.Router, route: Route): void {
  api.get("/home/approvals", route("project.read", async (_req, actor: Actor, c) => {
    const body: ApprovalsBody = {};
    if (can(actor, "estimate.approve")) body.approvals = await waiting(c, false);
    if (can(actor, "changeorder.approve")) body.changeOrders = await waiting(c, true);
    if (can(actor, "estimate.prepare")) {
      const { rows } = await c.query<VersionRow>(
        `${SELECT} where v.prepared_by = $1 and v.state in ('draft', 'returned') and ${OPEN} and not version_is_superseded(v.company_id, v.id) order by v.created_at, v.id`,
        [actor.userId],
      );
      body.drafts = rows.map((r) => ({ ...rowOf(r), status: r.state, withdrawn: r.withdrawn, returnNote: r.state === "returned" ? r.state_reason : null }));
    }
    return { body };
  }));
}
