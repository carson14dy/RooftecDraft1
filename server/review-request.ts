import { suppressionReason } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { memberNames, obj, uuidField } from "./agreements";
import { type Action, HttpError } from "./authorize";
import { followUpPerson } from "./closeout";
import { mergedStops } from "./deliveries";
import { type Handler, idParam, oneOf, optionalText, text } from "./http";
import { jobFacts, SALES_NOT_YOURS } from "./job-scope";
import { getProjectRef } from "./measurements";

/**
 * The review request (A37 engine, migration 103). The app drafts; a person sends it from their own phone, and the app sends nothing. The
 * hand-over records the draft, who it went to and who handed it; the result is added once. Both routes are the hand-over's roles
 * (delivery.handover: Owner/Admin, Project manager, Sales on a job they sold); the General contractor and Crew are refused by the same table.
 * The customer's stops are asked by the one check the hand-over path uses (mergedStops, A45).
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const RESULTS = ["left_a_review", "said_not_now", "no_answer", "other"] as const;
const COLS = `r.id, r.project_id, r.contact_point_id, r.body, r.handed_to_membership_id, r.handed_by_membership_id, r.handed_at, r.result, r.result_other, r.result_by_membership_id, r.result_at, r.revision,
  (select m.user_id from membership m where m.company_id = r.company_id and m.id = r.handed_to_membership_id) as handed_to_user,
  (select m.user_id from membership m where m.company_id = r.company_id and m.id = r.handed_by_membership_id) as handed_by_user`;

interface Row {
  id: string; project_id: string; contact_point_id: string; body: string; handed_to_membership_id: string; handed_by_membership_id: string; handed_at: Date;
  result: string | null; result_other: string | null; result_by_membership_id: string | null; result_at: Date | null; revision: number;
  handed_to_user: string; handed_by_user: string;
}
async function view(c: pg.PoolClient, r: Row) {
  const names = await memberNames(c, [r.handed_to_user, r.handed_by_user]);
  return {
    id: r.id, projectId: r.project_id, contactPointId: r.contact_point_id, body: r.body,
    handedTo: r.handed_to_membership_id, handedToName: names.get(r.handed_to_user) ?? null,
    handedBy: r.handed_by_membership_id, handedByName: names.get(r.handed_by_user) ?? null, handedAt: r.handed_at.toISOString(),
    result: r.result === null ? null : { kind: r.result, other: r.result_other, by: r.result_by_membership_id, at: r.result_at!.toISOString() },
    revision: r.revision,
  };
}

export function registerReviewRequestRoutes(api: express.Router, route: Route): void {
  // The job's review request as the POSTs return it, or null. The same gate and project scoping as the POSTs: jobScopeFor refuses Sales on another seller's job
  // for writes only, so the read asks the same question (jobFacts own) and answers the same 403 not_your_job.
  api.get("/projects/:id/review-request", route("delivery.handover", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    if (!(await jobFacts(c, actor, project.id)).own) throw new HttpError(403, "not_your_job", SALES_NOT_YOURS);
    const row = (await c.query<Row>(`select ${COLS} from review_request r where r.project_id = $1`, [project.id])).rows[0];
    return { body: { request: row ? await view(c, row) : null } };
  }));

  api.post("/projects/:id/review-request", route("delivery.handover", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const b = obj(req.body);
    for (const k of Object.keys(b)) if (k !== "body" && k !== "contactPointId") throw new HttpError(400, "invalid", `Unexpected field: ${k}.`);
    const body = text(b, "body", 2000);
    const contactPointId = uuidField(b, "contactPointId");
    const select = `select ${COLS} from review_request r where r.project_id = $1`;
    const existing = (await c.query<Row>(select, [project.id])).rows[0];
    if (existing) {
      // The job's one request is the key: a repeat with another body or number is a different request, not the old row.
      if (existing.body !== body || existing.contact_point_id !== contactPointId) throw new HttpError(409, "key_reused", "A review request was already handed over for this job with a different body or phone number.");
      return { status: 200, body: { reviewRequest: await view(c, existing), replayed: true } };
    }
    // The customer: the job's first contact. The one phone number chosen is the one checked, as the hand-over path checks the number it is given.
    const pc = (await c.query<{ id: string; contact_id: string }>(
      "select id, contact_id from project_contact where project_id = $1 order by is_primary desc, created_at, id limit 1", [project.id])).rows[0];
    if (!pc) throw new HttpError(409, "no_customer", "The job has no customer to ask.");
    const point = (await c.query<{ consent_text: boolean | null }>(
      "select consent_text from contact_point where id = $1 and contact_id = $2 and kind = 'phone' and normalized <> ''", [contactPointId, pc.contact_id])).rows[0];
    if (!point) throw new HttpError(400, "invalid", "contactPointId is not a phone number of the job's customer.", { field: "contactPointId" });
    const merged = await mergedStops(c, pc.id);
    // The hand-over path's own opt-out check (recheckFacts): this job's opt-out, or one on any job under this number or this customer's merge group.
    const opted = (await c.query<{ opted_out: boolean }>(
      "select (exists (select 1 from encounter_outcome e where e.project_id = $1 and e.kind = 'opt_out') or contact_point_opted_out($2)) as opted_out", [project.id, contactPointId])).rows[0]!.opted_out;
    // Text consent is the hand-over's rule (suppressionReason): exactly true on this number is consent; false or unknown is refused. Another number's yes never counts.
    const reason = suppressionReason({
      optedOut: merged.optedOut || opted,
      consent: { call: null, text: merged.consentFalseText ? false : point.consent_text, email: null },
      stopped: { call: false, text: merged.stoppedText, email: false },
    }, "text");
    if (reason === "opted_out") throw new HttpError(409, "opted_out", "The customer opted out. Do not ask for a review.");
    if (reason === "stopped") throw new HttpError(409, "stopped", "The customer asked for no more texts. Do not send this by text.");
    if (reason === "no_channel_consent") throw new HttpError(409, "no_consent", "This phone number has no consent to text. Do not send this by text.");
    // The draft goes to the follow-up person (the close task's chain), who sends it from their own phone.
    const person = await followUpPerson(c, project.id);
    const handedTo = person?.membershipId ?? actor.membershipId;
    const { rows } = await c.query<{ id: string }>(
      `insert into review_request (company_id, project_id, contact_point_id, body, handed_to_membership_id, handed_by_membership_id)
       values (app_company_id(), $1, $2, $3, $4, $5) on conflict (company_id, project_id) do nothing returning id`,
      [project.id, contactPointId, body, handedTo, actor.membershipId],
    );
    const row = (await c.query<Row>(select, [project.id])).rows[0]!;
    if (!rows[0] && (row.body !== body || row.contact_point_id !== contactPointId)) throw new HttpError(409, "key_reused", "A review request was already handed over for this job with a different body or phone number.");
    return { status: rows[0] ? 201 : 200, body: { reviewRequest: await view(c, row), ...(rows[0] ? {} : { replayed: true }) } };
  }));

  api.post("/projects/:id/review-request/result", route("delivery.handover", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const b = obj(req.body);
    for (const k of Object.keys(b)) if (k !== "result" && k !== "other") throw new HttpError(400, "invalid", `Unexpected field: ${k}.`);
    const result = oneOf(b, "result", RESULTS);
    const other = result === "other" ? text(b, "other", 200) : (optionalText(b, "other", 200) ?? null);
    if (result !== "other" && other !== null) throw new HttpError(400, "invalid", "other is only for the result other.", { field: "other" });
    const select = `select ${COLS} from review_request r where r.project_id = $1`;
    // Locked, so two first results queue: the second reads the first and answers its replay or 409 result_set.
    const row = (await c.query<Row>(`${select} for update of r`, [project.id])).rows[0];
    if (!row) throw new HttpError(409, "no_review_request", "No review request was handed over for this job.");
    if (row.result !== null) {
      if (row.result === result && (row.result_other ?? null) === other) return { status: 200, body: { reviewRequest: await view(c, row), replayed: true } };
      throw new HttpError(409, "result_set", "The result of this review request is already recorded.");
    }
    await c.query("update review_request set result = $2, result_other = $3, result_by_membership_id = $4, result_at = now() where id = $1", [row.id, result, other, actor.membershipId]);
    return { body: { reviewRequest: await view(c, (await c.query<Row>(select, [project.id])).rows[0]!) } };
  }));
}
