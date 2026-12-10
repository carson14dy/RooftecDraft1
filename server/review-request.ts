import { suppressionReason } from "@rooftec/domain";
import type express from "express";

import { obj } from "./agreements";
import { type Action, HttpError } from "./authorize";
import { mergedStops } from "./deliveries";
import { type Handler, idParam, oneOf, optionalText, text } from "./http";
import { getProjectRef } from "./measurements";

/**
 * The review request (A37 engine, migration 103). The app drafts; a person sends it from their own phone, and the app sends nothing. The
 * hand-over records the draft, who it went to and who handed it; the result is added once. Both routes are the hand-over's roles
 * (delivery.handover: Owner/Admin, Project manager, Sales on a job they sold); the General contractor and Crew are refused by the same table.
 * The customer's stops are asked by the one check the hand-over path uses (mergedStops, A45).
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const RESULTS = ["left_a_review", "said_not_now", "no_answer", "other"] as const;
const COLS = `r.id, r.project_id, r.body, r.handed_to_membership_id, r.handed_by_membership_id, r.handed_at, r.result, r.result_other, r.result_by_membership_id, r.result_at, r.revision`;

interface Row {
  id: string; project_id: string; body: string; handed_to_membership_id: string; handed_by_membership_id: string; handed_at: Date;
  result: string | null; result_other: string | null; result_by_membership_id: string | null; result_at: Date | null; revision: number;
}
const view = (r: Row) => ({
  id: r.id, projectId: r.project_id, body: r.body, handedTo: r.handed_to_membership_id, handedBy: r.handed_by_membership_id, handedAt: r.handed_at.toISOString(),
  result: r.result === null ? null : { kind: r.result, other: r.result_other, by: r.result_by_membership_id, at: r.result_at!.toISOString() },
  revision: r.revision,
});

export function registerReviewRequestRoutes(api: express.Router, route: Route): void {
  api.post("/projects/:id/review-request", route("delivery.handover", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const b = obj(req.body);
    for (const k of Object.keys(b)) if (k !== "body") throw new HttpError(400, "invalid", `Unexpected field: ${k}.`);
    const body = text(b, "body", 2000);
    const select = `select ${COLS} from review_request r where r.project_id = $1`;
    const existing = (await c.query<Row>(select, [project.id])).rows[0];
    if (existing) return { status: 200, body: { reviewRequest: view(existing), replayed: true } };
    // The customer's stops: the job's first contact, asked as the hand-over path asks (opt-out, the customer's stopped text, consent false).
    const pc = (await c.query<{ id: string; contact_id: string }>(
      "select id, contact_id from project_contact where project_id = $1 order by is_primary desc, created_at, id limit 1", [project.id])).rows[0];
    if (!pc) throw new HttpError(409, "no_customer", "The job has no customer to ask.");
    const merged = await mergedStops(c, pc.id);
    // Text consent is the hand-over's rule (suppressionReason): exactly true is consent. null (no phone number, or none with an answer) is refused.
    const own = (await c.query<{ opted_out: boolean; consent_text: boolean | null }>(
      `select exists (select 1 from encounter_outcome e where e.project_id = $1 and e.kind = 'opt_out') as opted_out,
              (select bool_or(cp.consent_text) from contact_point cp where cp.contact_id = $2 and cp.kind = 'phone') as consent_text`, [project.id, pc.contact_id])).rows[0]!;
    const reason = suppressionReason({
      optedOut: merged.optedOut || own.opted_out,
      consent: { call: null, text: merged.consentFalseText ? false : own.consent_text, email: null },
      stopped: { call: false, text: merged.stoppedText, email: false },
    }, "text");
    if (reason === "opted_out") throw new HttpError(409, "opted_out", "The customer opted out. Do not ask for a review.");
    if (reason === "stopped") throw new HttpError(409, "stopped", "The customer asked for no more texts. Do not send this by text.");
    if (reason === "no_channel_consent") throw new HttpError(409, "no_consent", "The customer has no phone number with consent to text. Do not send this by text.");
    const { rows } = await c.query<{ id: string }>(
      `insert into review_request (company_id, project_id, body, handed_to_membership_id, handed_by_membership_id)
       values (app_company_id(), $1, $2, $3, $3) on conflict (company_id, project_id) do nothing returning id`,
      [project.id, body, actor.membershipId],
    );
    const row = (await c.query<Row>(select, [project.id])).rows[0]!;
    return { status: rows[0] ? 201 : 200, body: { reviewRequest: view(row), ...(rows[0] ? {} : { replayed: true }) } };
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
      if (row.result === result && (row.result_other ?? null) === other) return { status: 200, body: { reviewRequest: view(row), replayed: true } };
      throw new HttpError(409, "result_set", "The result of this review request is already recorded.");
    }
    await c.query("update review_request set result = $2, result_other = $3, result_by_membership_id = $4, result_at = now() where id = $1", [row.id, result, other, actor.membershipId]);
    return { body: { reviewRequest: view((await c.query<Row>(select, [project.id])).rows[0]!) } };
  }));
}
