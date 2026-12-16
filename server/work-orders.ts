import {
  canonicalJson,
  decodeWorkOrder,
  encodeWorkOrder,
  formatJobNumber,
  formatSquares,
  quoteFromSnapshot,
  snapshotFromCanonical,
  workOrderContent,
  WORK_ORDER_WORDS,
  WorkOrderMoneyError,
  workOrderFixedLines,
  workOrderStatus,
  type WorkOrderContent,
  type WorkOrderStatus,
} from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import type { Auth } from "./auth";
import { memberNames } from "./agreements";
import { type Action, can, HttpError } from "./authorize";
import type { BlobStore } from "./blob";
import { isUuid } from "./db";
import { type Handler, idParam, oneOf } from "./http";
import { keyReused } from "./job-documents";
import { assertGcScope, jobFacts } from "./job-scope";
import { notify, recipientsOf } from "./notifications";
import { customerContext, idempotency, printable } from "./quotes";
import { sha256Hex } from "./quote-pdf";
import { requireAcknowledged } from "./warnings";

/**
 * Work orders (T15, migration 029): the crew's money-free job sheet, one append-only version at a time, bound to the
 * contract version it was made from. Crew decide online only on the latest version; nothing is queued offline, because
 * a decision made against a version that has since moved would be a decision on the wrong paper. Crew see quantities,
 * never money and never contact data.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

interface VersionRow {
  id: string;
  number: number;
  content_json: string;
  request_sha256: string;
  created_at: Date;
}

/** The version as the crew and the office read it: the content as stored, and its fixed lines with their word keys (A39a translates by key; typed text is never one). */
const versionView = (r: VersionRow) => {
  const content = decodeWorkOrder(r.content_json);
  return { id: r.id, number: r.number, content, fixedLines: workOrderFixedLines(content), createdAt: r.created_at.toISOString() };
};

interface AcceptanceRow {
  id: string;
  work_order_version_id: string;
  crew_member_id: string;
  decision: "accepted" | "rejected";
  typed_name: string;
  reason: string | null;
  on_behalf: boolean;
  request_sha256: string;
  created_at: Date;
}
const ACCEPTANCE_COLS = "id, work_order_version_id, crew_member_id, decision, typed_name, reason, on_behalf, request_sha256, created_at";
/**
 * `crewText` false (the office list read, for a person without crew.rate) leaves out the two crew-typed texts, a decline's reason and the typed name:
 * free text that can name a crew rate, which Sales and the Project manager must not see. It says so with reasonHidden. The default is today's view.
 */
const decisionView = (a: AcceptanceRow, crewText?: boolean) => ({
  id: a.id,
  workOrderVersionId: a.work_order_version_id,
  crewMemberId: a.crew_member_id,
  decision: a.decision,
  typedName: crewText === false ? null : a.typed_name,
  reason: crewText === false ? null : a.reason,
  ...(crewText === undefined ? {} : { reasonHidden: !crewText }),
  onBehalf: a.on_behalf,
  createdAt: a.created_at.toISOString(),
});

/** The work order status of each project for one crew member (null where there is no such member). Quantities and words only. */
export async function workOrderStatuses(
  c: pg.PoolClient,
  projectIds: readonly string[],
  crewMemberId: string,
): Promise<Map<string, { status: WorkOrderStatus; number: number | null }>> {
  const { rows: versions } = await c.query<{ id: string; project_id: string; number: number }>(
    "select id, project_id, number from work_order_version where project_id = any($1)",
    [projectIds],
  );
  const { rows: acceptances } = await c.query<{ work_order_version_id: string; crew_member_id: string; decision: "accepted" | "rejected" }>(
    "select work_order_version_id, crew_member_id, decision from work_order_acceptance where crew_member_id = $1 and work_order_version_id = any($2)",
    [crewMemberId, versions.map((v) => v.id)],
  );
  const out = new Map<string, { status: WorkOrderStatus; number: number | null }>();
  for (const projectId of projectIds) {
    const s = workOrderStatus({
      versions: versions.filter((v) => v.project_id === projectId).map((v) => ({ id: v.id, number: v.number })),
      acceptances: acceptances.map((a) => ({ versionId: a.work_order_version_id, crewMemberId: a.crew_member_id, decision: a.decision })),
      crewMemberId,
    });
    out.set(projectId, { status: s.status, number: s.number });
  }
  return out;
}

/** The constant ID a quantity's unknown reason names ("... (MAT-4)"), or the plain fact. */
const unknownOf = (reason: string): string => {
  const id = /\b[A-Z]{3}-\d{1,3}\b/.exec(reason);
  return `${WORK_ORDER_WORDS["workorder.unknown"]} (${id ? id[0] : "not measured"})`;
};

function obj(body: unknown): Record<string, unknown> {
  if (body === null || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "invalid", "Send a JSON object.");
  return body as Record<string, unknown>;
}

export function registerWorkOrderRoutes(api: express.Router, route: Route, _deps: { db: pg.Pool; auth: Auth; blobs: BlobStore }): void {
  async function isAssigned(c: pg.PoolClient, projectId: string, userId: string): Promise<boolean> {
    const { rows } = await c.query("select 1 from crew_assignment where project_id = $1 and user_id = $2 and ended_at is null", [projectId, userId]);
    return rows.length > 0;
  }

  async function headOf(c: pg.PoolClient, projectId: string): Promise<{ id: string; number: number } | null> {
    const { rows } = await c.query<{ id: string; number: number }>(
      `select id, number from work_order_version v
        where project_id = $1 and not exists (select 1 from work_order_version n where n.company_id = v.company_id and n.supersedes_id = v.id)`,
      [projectId],
    );
    return rows[0] ?? null;
  }

  // ---------- every version of the job with its decisions, newest first (permit.read, the Production area's read) ----------
  // Read as the readiness read is: the General contractor's count rule binds writes only. jobFacts answers 404 for another company's job and for a
  // deleted job to everyone but the Owner or an Admin. The content holds no money (WorkOrderMoneyError) and no contact; the body adds no amount.
  api.get("/projects/:id/work-orders", route("permit.read", async (req, actor, c) => {
    const projectId = idParam(req);
    await jobFacts(c, actor, projectId);
    // The list adds who wrote each version, the contract version it was made from (a head made from an older contract counts as no work order, readiness),
    // and each decision's crew member name and recorder, joined here so the screen needs no second read. A crew member's display name is not a rate.
    const { rows: versions } = await c.query<VersionRow & { created_by: string; contract_version_id: string }>(
      "select id, number, content_json, request_sha256, created_at, created_by, contract_version_id from work_order_version where project_id = $1 order by number desc, id desc",
      [projectId],
    );
    const { rows: decisions } = await c.query<AcceptanceRow & { created_by: string; crew_member_name: string | null }>(
      `select ${ACCEPTANCE_COLS.split(", ").map((k) => `a.${k}`).join(", ")}, a.created_by, m.display_name as crew_member_name
         from work_order_acceptance a left join crew_member m on m.company_id = a.company_id and m.id = a.crew_member_id
        where a.work_order_version_id = any($1) order by a.created_at, a.id`,
      [versions.map((v) => v.id)],
    );
    const names = await memberNames(c, [...versions.map((v) => v.created_by), ...decisions.map((d) => d.created_by)]);
    const head = await headOf(c, projectId);
    // A decline's reason and the typed name are crew-typed text with no money scan: only those who read a crew rate (Owner/Admin, the General contractor) see them.
    const crewText = can(actor, "crew.rate");
    return {
      body: {
        headId: head?.id ?? null,
        workOrders: versions.map((v) => ({
          ...versionView(v),
          createdBy: v.created_by,
          createdByName: names.get(v.created_by) ?? null,
          contractVersionId: v.contract_version_id,
          isHead: v.id === head?.id,
          decisions: decisions
            .filter((d) => d.work_order_version_id === v.id)
            .map((d) => ({ ...decisionView(d, crewText), crewMemberName: d.crew_member_name, createdBy: d.created_by, createdByName: names.get(d.created_by) ?? null })),
        })),
      },
    };
  }));

  // ---------- a new version (Owner/Admin) ----------
  api.post("/projects/:id/work-orders", route("schedule.manage", async (req, actor, c) => {
    const projectId = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const expected = b.expectedHeadWorkOrderId;
    if (expected !== null && !isUuid(expected)) throw new HttpError(400, "invalid", "expectedHeadWorkOrderId is the latest work order's id, or null for the first.");
    const expectedHead = expected === null ? null : (expected as string).toLowerCase();
    const notes = b.notes === undefined ? [] : b.notes;
    if (!Array.isArray(notes) || notes.length > 20) throw new HttpError(400, "invalid", "notes is a list of at most 20 notes.");
    const noteText = notes.map((n) => {
      if (typeof n !== "string" || !n.trim() || n.trim().length > 500) throw new HttpError(400, "invalid", "each note is text of 1 to 500 characters.");
      return printable(n.trim(), "notes");
    });
    const requestSha256 = sha256Hex(canonicalJson({ projectId, expectedHeadWorkOrderId: expectedHead, notes: noteText }));

    const { rows: project } = await c.query("select 1 from project where id = $1", [projectId]);
    if (!project[0]) throw new HttpError(404, "not_found", "Not found.");
    // Concurrent requests with one idempotency key run one after the other, so the later ones find the first's row and replay it.
    await c.query("select pg_advisory_xact_lock(hashtextextended('record:' || $1::text, 0))", [key]);
    const { rows: replay } = await c.query<VersionRow>("select id, number, content_json, request_sha256, created_at from work_order_version where idempotency_key = $1", [key]);
    if (replay[0]) {
      if (replay[0].request_sha256 !== requestSha256) throw keyReused();
      return { body: { workOrder: versionView(replay[0]) } };
    }

    const { rows: agreement } = await c.query<{ id: string }>("select id from agreement where project_id = $1 and state = 'executed' order by executed_at limit 1", [projectId]);
    // Gates 3: before execution there is no accepted contract version to write the work order from (acceptance happens at execution), so this stays
    // an impossible action: the answer says what to add. The database guard's not_executed rule is converted too (migration 368), for any caller that has a version.
    if (!agreement[0]) throw new HttpError(409, "not_executed", "A work order is written on an executed agreement.");
    await c.query("select pg_advisory_xact_lock(hashtextextended('work_order:' || $1::text, 0))", [projectId]);
    const head = await headOf(c, projectId);
    if ((head?.id ?? null) !== expectedHead) {
      throw new HttpError(409, "work_order_moved", "A newer work order version exists; reload and try again.", { headWorkOrderId: head?.id ?? null });
    }
    const { rows: contract } = await c.query<{ id: string | null; number: number | null; snapshot_json: string | null }>(
      `select v.id, v.number, v.snapshot_json from (select agreement_contract_version(app_company_id(), $1) as id) x
         left join estimate_version v on v.id = x.id`,
      [agreement[0].id],
    );
    if (!contract[0]?.id || contract[0].snapshot_json === null) throw new HttpError(409, "not_executed", "The agreement has no accepted contract version.");

    const result = quoteFromSnapshot(snapshotFromCanonical(contract[0].snapshot_json));
    const context = await customerContext(c, { id: contract[0].id, number: contract[0].number!, project_id: projectId }, null, null);
    const { rows: install } = await c.query<{ starts_on: string; ends_on: string; status: string }>(
      `select to_char(starts_on, 'YYYY-MM-DD') as starts_on, to_char(ends_on, 'YYYY-MM-DD') as ends_on, status from schedule_entry s
        where project_id = $1 and kind = 'install'
          and not exists (select 1 from schedule_entry n where n.company_id = s.company_id and n.supersedes_id = s.id)`,
      [projectId],
    );
    const dated = install[0] && install[0].status !== "cancelled" ? install[0] : null;

    let encoded: string;
    let content: WorkOrderContent;
    try {
      content = workOrderContent({
        number: (head?.number ?? 0) + 1,
        contractVersionNumber: contract[0].number!,
        property: context.propertyText?.value ?? WORK_ORDER_WORDS["workorder.address_not_recorded"],
        sections: result.draft.sections
          .filter((s) => s.scope.kind !== "excluded")
          .map((s) => ({ name: s.name, system: s.system, squares: s.area.squares.known ? formatSquares(s.area.squares.value) : unknownOf(s.area.squares.reason) })),
        materials: result.draft.takeoff.lines.map((l) => ({
          line: l.label,
          sku: l.product?.sku ?? null,
          unit: l.product?.packageUnit ?? WORK_ORDER_WORDS["workorder.unit_not_set"],
          quantity: l.quantity.known ? l.quantity.value.units.toString() : unknownOf(l.quantity.reason),
        })),
        dates: { startsOn: (dated?.starts_on ?? null) as WorkOrderContent["dates"]["startsOn"], endsOn: (dated?.ends_on ?? null) as WorkOrderContent["dates"]["endsOn"] },
        notes: noteText,
      });
      encoded = encodeWorkOrder(content);
    } catch (error) {
      if (error instanceof WorkOrderMoneyError) throw new HttpError(400, "invalid", `A work order holds no money: ${error.path}.`);
      if (error instanceof RangeError || error instanceof TypeError) throw new HttpError(400, "invalid", error.message);
      throw error;
    }
    const { rows } = await c.query<VersionRow>(
      `insert into work_order_version (company_id, project_id, agreement_id, number, supersedes_id, contract_version_id, schema, content_json, content_sha256,
                                       idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, 'rooftec.work-order/1', $6, $7, $8, $9)
       returning id, number, content_json, request_sha256, created_at`,
      [projectId, agreement[0].id, content.number, head?.id ?? null, contract[0].id, encoded, sha256Hex(encoded), key, requestSha256],
    );
    // A36a E2: the General contractor assigned to the job is told, in this transaction. No amount, no work order content in the notice.
    const { rows: gc } = await c.query<{ user_id: string; job_number: number }>(
      `select m.user_id, p.job_number from project p
         join project_gc_assignment a on a.project_id = p.id and a.ended_at is null
         join membership m on m.id = a.membership_id and m.revoked_at is null and m.role = 'general_contractor'
        where p.id = $1`,
      [projectId],
    );
    if (gc[0]) {
      const recipients = await recipientsOf(c, actor.companyId, "work_order_published", { only: gc[0].user_id, except: actor.userId });
      await notify(c, {
        companyId: actor.companyId,
        kind: "work_order_published",
        recipients,
        subject: { table: "work_order_version", id: rows[0]!.id },
        payload: { projectId, jobNumber: formatJobNumber(gc[0].job_number), versionNumber: rows[0]!.number },
      });
    }
    return { status: 201, body: { workOrder: versionView(rows[0]!) } };
  }));

  // ---------- the crew's view: quantities only ----------
  // A32: Crew (job.read) and the General contractor on a job assigned to him read it; the work order holds no customer amount.
  api.get("/crew/jobs/:id/work-order", route("company.read", async (req, actor, c) => {
    const projectId = idParam(req);
    if (!can(actor, "job.read") && actor.role !== "general_contractor") throw new HttpError(403, "forbidden", "Your role does not allow this.");
    if (actor.role === "general_contractor") await assertGcScope(c, actor, projectId, "assigned");
    if (actor.role === "crew" && !(await isAssigned(c, projectId, actor.userId))) throw new HttpError(404, "not_found", "Not found.");
    const { rows: project } = await c.query("select 1 from project where id = $1", [projectId]);
    if (!project[0]) throw new HttpError(404, "not_found", "Not found.");
    const { rows } = await c.query<VersionRow>(
      "select id, number, content_json, request_sha256, created_at from work_order_version where project_id = $1 order by number desc limit 1",
      [projectId],
    );
    const { rows: me } = await c.query<{ id: string }>("select id from crew_member where user_id = $1", [actor.userId]);
    let decision: AcceptanceRow | null = null;
    let status: { status: WorkOrderStatus; number: number | null } | null = null;
    if (me[0]) {
      status = (await workOrderStatuses(c, [projectId], me[0].id)).get(projectId) ?? null;
      if (rows[0]) {
        const { rows: d } = await c.query<AcceptanceRow>(`select ${ACCEPTANCE_COLS} from work_order_acceptance where work_order_version_id = $1 and crew_member_id = $2`, [rows[0].id, me[0].id]);
        decision = d[0] ?? null;
      }
    }
    return { body: { workOrder: rows[0] ? versionView(rows[0]) : null, decision: decision ? decisionView(decision) : null, status } };
  }));

  // ---------- the decision (online only) ----------
  api.post("/work-orders/:id/decisions", route("workorder.decide", async (req, actor, c) => {
    const id = idParam(req);
    const b = obj(req.body);
    const key = idempotency(b);
    const decision = oneOf(b, "decision", ["accepted", "rejected"] as const);
    const typedName = typeof b.typedName === "string" && b.typedName.trim() && b.typedName.trim().length <= 120 ? printable(b.typedName.trim(), "typedName") : null;
    if (typedName === null) throw new HttpError(400, "invalid", "typedName is the decider's name, 1 to 120 characters.");
    let reason: string | null = null;
    if (decision === "rejected") {
      if (typeof b.reason !== "string" || !b.reason.trim() || b.reason.trim().length > 500) throw new HttpError(400, "invalid", "A declined work order needs a reason of 1 to 500 characters.");
      reason = printable(b.reason.trim(), "reason");
    } else if (b.reason !== undefined && b.reason !== null) {
      throw new HttpError(400, "invalid", "An accepted work order has no reason.");
    }
    const { rows: wo } = await c.query<{ id: string; project_id: string }>("select id, project_id from work_order_version where id = $1", [id]);
    if (!wo[0]) throw new HttpError(404, "not_found", "Not found.");

    const onBehalf = actor.role === "owner_admin";
    let crewMemberId: string;
    if (onBehalf) {
      if (typeof b.crewMemberId !== "string" || !isUuid(b.crewMemberId)) throw new HttpError(400, "invalid", "crewMemberId is required when the Owner decides on a crew member's behalf.");
      crewMemberId = b.crewMemberId.toLowerCase();
      const { rows } = await c.query("select 1 from crew_member where id = $1", [crewMemberId]);
      if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    } else {
      if (b.crewMemberId !== undefined) throw new HttpError(400, "invalid", "crewMemberId is for the Owner deciding on a crew member's behalf.");
      const { rows } = await c.query<{ id: string }>("select id from crew_member where user_id = $1", [actor.userId]);
      if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
      crewMemberId = rows[0].id;
      // The General contractor decides his own work order on a job the count rule lets him write (A36a E2); Crew on a job assigned to them.
      if (actor.role === "general_contractor") await assertGcScope(c, actor, wo[0].project_id);
      else if (!(await isAssigned(c, wo[0].project_id, actor.userId))) throw new HttpError(403, "not_assigned", "This job is no longer assigned to you.");
    }

    const requestSha256 = sha256Hex(canonicalJson({ workOrderVersionId: id, crewMemberId, decision, typedName, reason, onBehalf }));
    // Concurrent requests with one idempotency key run one after the other, so the second finds the first's row and replays it.
    await c.query("select pg_advisory_xact_lock(hashtextextended('record:' || $1::text, 0))", [key]);
    const { rows: replay } = await c.query<AcceptanceRow>(`select ${ACCEPTANCE_COLS} from work_order_acceptance where idempotency_key = $1`, [key]);
    if (replay[0]) {
      if (replay[0].request_sha256 !== requestSha256) throw keyReused();
      return { body: { decision: decisionView(replay[0]) } };
    }
    await c.query("select pg_advisory_xact_lock(hashtextextended('work_order:' || $1::text, 0))", [wo[0].project_id]);
    const head = await headOf(c, wo[0].project_id);
    if (head?.id !== id) throw new HttpError(409, "work_order_superseded", "A newer work order version exists; decide on that one.", { headWorkOrderId: head?.id ?? null });
    const { rows: had } = await c.query("select 1 from work_order_acceptance where work_order_version_id = $1 and crew_member_id = $2", [id, crewMemberId]);
    if (had[0]) throw new HttpError(409, "already_decided", "This crew member already decided on this version.");
    // The Owner may record a decision for a crew member who is no longer active, once acknowledged (the database repeats the rule, migration 368).
    if (onBehalf) {
      const { rows: cm } = await c.query<{ display_name: string; active: boolean }>("select display_name, active from crew_member where id = $1", [crewMemberId]);
      if (cm[0] && !cm[0].active) {
        await requireAcknowledged(c, { table: "project", id: wo[0].project_id, projectId: wo[0].project_id }, [
          { key: "workorder.crew_inactive", text: `${cm[0].display_name} is inactive.`, values: { crewMemberId } },
        ], b);
      }
    }
    const { rows } = await c.query<AcceptanceRow>(
      `insert into work_order_acceptance (company_id, work_order_version_id, crew_member_id, decision, typed_name, reason, on_behalf, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, $4, $5, $6, $7, $8) returning ${ACCEPTANCE_COLS}`,
      [id, crewMemberId, decision, typedName, reason, onBehalf, key, requestSha256],
    );
    return { status: 201, body: { decision: decisionView(rows[0]!) } };
  }));
}
