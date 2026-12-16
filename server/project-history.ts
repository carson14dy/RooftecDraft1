import type express from "express";
import type pg from "pg";

import { type Action, type Actor, HttpError } from "./authorize";
import { type Handler, idParam } from "./http";
import { jobFacts } from "./job-scope";

/**
 * A job's history (A28): the audit rows of the job, newest first, as when / who / record word / action / kind. Read only.
 *
 *   * No stored value is ever returned: the before and after of a row stay in the database, so no amount reaches any role.
 *   * Scope. The Owner or an Admin: every row, system rows (no actor) included. The General contractor: his own actions only.
 *     The Project manager and Sales: their own actions, plus "the customer's" (the tables that record what the customer did,
 *     CUSTOMER_ACTED) whoever recorded them (Sales on a job they sold only). Crew: 403.
 *   * Money-kind rows (the ledger, the schedule, costs, commission) are the Owner's or an Admin's only.
 *   * A job is reached by the job rules (jobFacts: 404 for another company's job or a deleted one that the role may not open).
 *
 * Which rows belong to the job: the project row; every row whose before or after carries this project_id; and the rows of
 * grandchild tables (no project_id of their own) reached through GRANDCHILDREN below.
 *
 * Dated reading, 2026-12-10 (no spec line names these): tables left out of the history because they are not the job's record:
 * tool_note, tool_task and tool_list (a member's private notes and tasks), notification, property-level tables (structure,
 * roof_section, roof_history_*; they belong to the property, which many jobs share), crew_member, supplier, contact (shared people),
 * and project_step_entered (a derived log of the step). A table not in WORDS that carries this project_id shows as "Record" to the
 * Owner or an Admin and to nobody else, so a new money table cannot reach a lower role by being forgotten here.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;
type Kind = "Customer" | "Paperwork" | "Money" | "Field";

/** A fixed table to (plain word, kind) map. */
const WORDS: Record<string, readonly [string, Kind]> = {
  project: ["Job", "Paperwork"],
  project_contact: ["Customer contact", "Customer"],
  call_activity: ["Call", "Customer"],
  appointment: ["Appointment", "Customer"],
  encounter_outcome: ["Visit outcome", "Customer"],
  signed_link: ["Customer link", "Customer"],
  delivery: ["Document sent", "Customer"],
  evidence: ["Acceptance evidence", "Customer"],
  agreement_signature: ["Customer signature", "Customer"],
  agreement_signer: ["Signer", "Customer"],
  review_request: ["Review request", "Customer"],
  agreement_return_file: ["Signed file returned", "Customer"],
  change_order_return_file: ["Signed change order returned", "Customer"],
  estimate_option: ["Quote option", "Paperwork"],
  estimate_version: ["Quote version", "Paperwork"],
  estimate_document: ["Quote document", "Paperwork"],
  estimate_version_measurement: ["Quote measurement", "Paperwork"],
  estimate_version_price_event: ["Quote price record", "Paperwork"],
  agreement: ["Agreement", "Paperwork"],
  agreement_document: ["Agreement document", "Paperwork"],
  deadline_clock: ["Clock", "Paperwork"],
  warning_ack: ["Warning acknowledged", "Paperwork"],
  cancellation_request: ["Late cancellation request", "Paperwork"],
  // The Owner's decision may carry the documented costs he keeps: a money row.
  cancellation_decision: ["Late cancellation decision", "Money"],
  change_order: ["Change order", "Paperwork"],
  permit: ["Permit", "Paperwork"],
  closeout_document: ["Closeout document", "Paperwork"],
  completion_record: ["Completion record", "Paperwork"],
  closeout_check: ["Closeout check", "Paperwork"],
  warranty_record: ["Warranty record", "Paperwork"],
  work_order_version: ["Work order", "Paperwork"],
  work_order_acceptance: ["Work order answer", "Paperwork"],
  readiness_signoff: ["Readiness sign-off", "Paperwork"],
  job_document: ["File", "Paperwork"],
  job_model_file: ["Model file", "Paperwork"],
  project_stage_status: ["Stage", "Paperwork"],
  measurement: ["Measurement", "Paperwork"],
  project_lead_type: ["Lead type", "Paperwork"],
  project_gc_assignment: ["General contractor assignment", "Paperwork"],
  export: ["Export", "Paperwork"],
  paperwork_fix: ["Paperwork fix", "Paperwork"],
  photo: ["Photo", "Field"],
  site_review: ["Site review", "Field"],
  punch_item: ["Punch item", "Field"],
  crew_assignment: ["Crew assignment", "Field"],
  schedule_entry: ["Schedule entry", "Field"],
  material_order: ["Material order", "Field"],
  material_order_line: ["Material order line", "Field"],
  material_event: ["Material delivery", "Field"],
  work_day: ["Work day", "Field"],
  work_day_proposal: ["Work day proposal", "Field"],
  change_request: ["Change request", "Field"],
  change_request_event: ["Change request event", "Field"],
  material_day: ["Material day", "Field"],
  payment_schedule: ["Payment schedule", "Money"],
  installment: ["Installment", "Money"],
  payment_event: ["Payment", "Money"],
  payment_document: ["Payment document", "Money"],
  inbound_event: ["Payment notice", "Money"],
  cost_entry: ["Cost", "Money"],
  supplier_cost_event: ["Supplier cost", "Money"],
  commission_line: ["Commission", "Money"],
};

/** The tables a person's own acts never are: the customer's. What the customer did, shown to the Project manager and Sales whoever recorded it. */
const CUSTOMER_ACTED = ["evidence", "agreement_signature", "agreement_signer", "agreement_return_file", "change_order_return_file"];
const LEFT_OUT = ["tool_note", "tool_task", "tool_list", "notification", "project_step_entered"];

/** Rows of tables with no project_id of their own, found through the job's rows. $1 is the project id. */
export const GRANDCHILDREN = `
  select 'estimate_document' as t, d.id::text as id from estimate_document d join estimate_version v on v.id = d.version_id where v.project_id::text = $1::text
  union all select 'estimate_version_measurement', d.id::text from estimate_version_measurement d join estimate_version v on v.id = d.version_id where v.project_id::text = $1::text
  union all select 'estimate_version_price_event', d.id::text from estimate_version_price_event d join estimate_version v on v.id = d.version_id where v.project_id::text = $1::text
  union all select 'change_order_return_file', d.id::text from change_order_return_file d join estimate_version v on v.id = d.version_id where v.project_id::text = $1::text
  union all select 'agreement_signer', d.id::text from agreement_signer d join agreement a on a.id = d.agreement_id where a.project_id::text = $1::text
  union all select 'agreement_document', d.id::text from agreement_document d join agreement a on a.id = d.agreement_id where a.project_id::text = $1::text
  union all select 'agreement_return_file', d.id::text from agreement_return_file d join agreement a on a.id = d.agreement_id where a.project_id::text = $1::text
  union all select 'agreement_signature', d.id::text from agreement_signature d join agreement a on a.id = d.agreement_id where a.project_id::text = $1::text
  union all select 'deadline_clock', d.id::text from deadline_clock d join agreement a on a.id = d.agreement_id where a.project_id::text = $1::text
  union all select 'cancellation_request', d.id::text from cancellation_request d join agreement a on a.id = d.agreement_id where a.project_id::text = $1::text
  union all select 'cancellation_decision', d.id::text from cancellation_decision d join cancellation_request r on r.id = d.request_id join agreement a on a.id = r.agreement_id where a.project_id::text = $1::text
  union all select 'work_day', d.id::text from work_day d join agreement a on a.id = d.agreement_id where a.project_id::text = $1::text
  union all select 'material_day', d.id::text from material_day d join agreement a on a.id = d.agreement_id where a.project_id::text = $1::text
  union all select 'installment', d.id::text from installment d join payment_schedule s on s.id = d.schedule_id where s.project_id::text = $1::text
  union all select 'material_order_line', d.id::text from material_order_line d join material_order o on o.id = d.order_id where o.project_id::text = $1::text
  union all select 'material_event', d.id::text from material_event d join material_order_line l on l.id = d.line_id join material_order o on o.id = l.order_id where o.project_id::text = $1::text
  union all select 'supplier_cost_event', d.id::text from supplier_cost_event d join material_order o on o.id = d.order_id where o.project_id::text = $1::text
  union all select 'work_order_acceptance', d.id::text from work_order_acceptance d join work_order_version w on w.id = d.work_order_version_id where w.project_id::text = $1::text
  union all select 'evidence', e.id::text from evidence e where e.subject_id in (
    select id::text from estimate_version where project_id::text = $1::text union select id::text from agreement where project_id::text = $1::text)`;

/** The tables GRANDCHILDREN reaches (the job's export reads each one's rows by the same ids). */
export const GRANDCHILD_TABLES = [...new Set([...GRANDCHILDREN.matchAll(/select '(\w+)'/g)].map((m) => m[1]!))];
/** Tables a job's record never holds (see the reading above). */
export const PRIVATE_TABLES = LEFT_OUT;

export const HISTORY_MAX_ROWS = 1000;

export interface HistoryRow {
  at: string;
  who: string;
  whoId: string | null;
  record: string;
  action: "added" | "changed" | "removed";
  kind: Kind;
}

const ACTION: Record<string, HistoryRow["action"]> = { insert: "added", update: "changed", delete: "removed", role_change: "changed" };

export async function historyOf(c: pg.PoolClient, actor: Actor, projectId: string): Promise<{ history: HistoryRow[]; truncated: boolean }> {
  if (actor.role === "crew") throw new HttpError(403, "forbidden", "Your role does not allow this.");
  const f = await jobFacts(c, actor, projectId); // 404 for another company's job (row-level security) or one the role may not open
  const owner = actor.role === "owner_admin";
  const known = Object.keys(WORDS).filter((t) => owner || WORDS[t]![1] !== "Money");
  // The customer's own acts: the Project manager always, Sales on a job they sold.
  const customer = !owner && actor.role !== "general_contractor" && f.own ? CUSTOMER_ACTED : [];
  const { rows } = await c.query<{ at: Date; actor_user_id: string | null; actor_link_id: string | null; action: string; table_name: string; record_id: string }>(
    `with kin(t, id) as (${GRANDCHILDREN})
     select a.at, a.actor_user_id, a.actor_link_id, a.action, a.table_name, a.record_id
       from audit_event a
      where (
              (a.table_name = 'project' and a.record_id = $1::text)
           or coalesce(a.after, a.before) ->> 'project_id' = $1::text
           or exists (select 1 from kin where kin.t = a.table_name and kin.id = a.record_id)
            )
        and a.table_name <> all($3::text[])
        and (case when $2::boolean then true else a.table_name = any($4::text[]) end)
        and ($2::boolean or a.actor_user_id = $5 or a.table_name = any($6::text[]))
      order by a.id desc
      limit ${HISTORY_MAX_ROWS + 1}`,
    [projectId, owner, LEFT_OUT, known, actor.userId, customer],
  );
  const truncated = rows.length > HISTORY_MAX_ROWS;
  const shown = rows.slice(0, HISTORY_MAX_ROWS);
  const ids = [...new Set(shown.map((r) => r.actor_user_id).filter((x): x is string => x !== null))];
  const names = new Map<string, string>();
  if (ids.length) {
    const { rows: n } = await c.query<{ user_id: string; name: string }>("select user_id, name from company_member_names() where user_id = any($1)", [ids]);
    for (const r of n) names.set(r.user_id, r.name);
  }
  // A press of Acknowledge shows the sentence that was acknowledged (acknowledge.md). The sentence may name an amount, so only the Owner or an Admin reads it here.
  const said = new Map<string, string>();
  const ackIds = shown.filter((r) => r.table_name === "warning_ack").map((r) => r.record_id);
  if (owner && ackIds.length) {
    const { rows: t } = await c.query<{ id: string; warning_text: string }>("select id::text as id, warning_text from warning_ack where id::text = any($1)", [ackIds]);
    for (const r of t) said.set(r.id, r.warning_text);
  }
  return {
    truncated,
    history: shown.map((r) => {
      const word = WORDS[r.table_name];
      const text = r.table_name === "warning_ack" ? said.get(r.record_id) : undefined;
      return {
        at: r.at.toISOString(),
        who: r.actor_user_id ? (names.get(r.actor_user_id) ?? "not recorded") : r.actor_link_id ? "The customer" : "not recorded",
        whoId: r.actor_user_id,
        record: word ? (text ? `${word[0]}: ${text}` : word[0]) : "Record",
        action: ACTION[r.action] ?? "changed",
        kind: word ? word[1] : "Paperwork",
      };
    }),
  };
}

export function registerProjectHistoryRoutes(api: express.Router, route: Route): void {
  api.get("/projects/:id/history", route("company.read", async (req, actor, c) => ({ body: await historyOf(c, actor, idParam(req)) })));
}
