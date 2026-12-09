import { type ContactChannel, formatJobNumber, type SuppressionSignals, suppressionReason } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type Action, type Actor, HttpError } from "./authorize";
import { type Handler, idParam, revision, staleOrMissing } from "./http";

// A45 (plan 4.1): customers and the customer panel. A customer is a contact (migration 072: contact.id is the identity; no customer number
// is defined anywhere). What a member sees is limited by role, by the server:
//   * the Owner or an Admin and the Project manager see every customer; the General contractor too, read only, and with no delivery,
//     no sent document and no amount in the panel (question 34: no thread and no sent document unless the Owner or an Admin adds it);
//   * Sales see a customer only through a job they sold or are accountable for (isOwnJob, packages/domain/src/access.ts, the same rule
//     as job-scope.ts), and only those jobs and their deliveries in the panel;
//   * Crew has no customers action.
// Do-not-contact is not a store of its own (CG5): it is the per-channel consent on the customer's contact points and the opt_out
// encounter outcome, decided by isSuppressed in packages/domain. Setting it clears consent at once; clearing it records consent again.
// Only the Owner or an Admin changes consent (the database's contact_point_consent_guard, 013), so only they have customer.manage.

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const CHANNELS = ["call", "text", "email"] as const;
type DncChannel = (typeof CHANNELS)[number];

const COLUMN: Record<DncChannel, string> = { call: "consent_call", text: "consent_text", email: "consent_email" };
/** A call or text consent lives on a phone number, an email consent on an email address. */
const KIND: Record<DncChannel, "phone" | "email"> = { call: "phone", text: "phone", email: "email" };

/** Sales: jobs they sold or are accountable for ($1 is their user id); everyone else with the action: every job ($1 null). */
const JOB_SCOPE = "($1::text is null or p.sold_by = $1 or p.accountable_user_id = $1)";
const scopeParam = (actor: Actor): string | null => (actor.role === "estimator" ? actor.userId : null);

interface JobRow {
  project_id: string;
  job_number: number;
  status: string;
  work_type: string;
  role: string;
  address_line: string | null;
  unit: string | null;
  city: string | null;
}

const jobView = (r: JobRow) => ({
  projectId: r.project_id,
  jobNumber: formatJobNumber(r.job_number),
  status: r.status,
  workType: r.work_type,
  role: r.role,
  address: r.address_line,
  unit: r.unit,
  city: r.city,
});

const JOBS_SQL = `select p.id as project_id, p.job_number, p.status, p.work_type, pc.role, pr.address_line, pr.unit, pr.city
    from project_contact pc join project p on p.id = pc.project_id join property pr on pr.id = p.property_id
   where pc.contact_id = $2 and ${JOB_SCOPE} order by p.job_number`;

/** The two signals CG5 reads for a whole customer: any opt_out on any of their jobs, and the consent on their contact points (null: none recorded). */
async function signalsOf(c: pg.PoolClient, contactId: string): Promise<SuppressionSignals> {
  const { rows } = await c.query<{ opted_out: boolean; call: boolean | null; text: boolean | null; email: boolean | null }>(
    `select exists (select 1 from encounter_outcome e join project_contact pc on pc.project_id = e.project_id
                     where pc.contact_id = $1 and e.kind = 'opt_out') as opted_out,
            (select bool_or(consent_call) from contact_point where contact_id = $1 and kind = 'phone') as call,
            (select bool_or(consent_text) from contact_point where contact_id = $1 and kind = 'phone') as text,
            (select bool_or(consent_email) from contact_point where contact_id = $1 and kind = 'email') as email`,
    [contactId],
  );
  const r = rows[0]!;
  return { optedOut: r.opted_out, consent: { call: r.call, text: r.text, email: r.email } };
}

const suppressionView = (s: SuppressionSignals) => {
  const one = (ch: ContactChannel) => {
    const reason = suppressionReason(s, ch);
    return { suppressed: reason !== null, reason };
  };
  return { optedOut: s.optedOut, call: one("call"), text: one("text"), email: one("email"), inPerson: one("in_person") };
};

/** The customer's row when the actor may read it (a contact on a job in their scope), else 404: the same answer for a missing one. */
async function readable(c: pg.PoolClient, actor: Actor, id: string): Promise<{ id: string; name: string; revision: number; created_at: Date }> {
  const { rows } = await c.query<{ id: string; name: string; revision: number; created_at: Date }>(
    `select ct.id, ct.name, ct.revision, ct.created_at from contact ct
      where ct.id = $2 and exists (select 1 from project_contact pc join project p on p.id = pc.project_id where pc.contact_id = ct.id and ${JOB_SCOPE})`,
    [scopeParam(actor), id],
  );
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  return rows[0];
}

/** The channels a do-not-contact request names: a non-empty list of call, text, email. Checked before anything is read or written. */
function channelsOf(body: unknown): DncChannel[] {
  const v = (body as Record<string, unknown> | undefined)?.channels;
  if (!Array.isArray(v) || v.length < 1 || v.length > CHANNELS.length || !v.every((x) => typeof x === "string" && (CHANNELS as readonly string[]).includes(x))) {
    throw new HttpError(400, "invalid", `channels is a list of ${CHANNELS.join(", ")}: the channels to stop, or to record consent for again.`);
  }
  return [...new Set(v as DncChannel[])];
}

export function registerCustomerRoutes(api: express.Router, route: Route): void {
  // The company's customers the actor may read, each with the jobs they are on (names and job numbers: no amount) and whether they may be reached.
  api.get("/customers", route("customer.read", async (_req, actor, c) => {
    const { rows } = await c.query<{ id: string; name: string; revision: number }>(
      `select ct.id, ct.name, ct.revision from contact ct
        where ct.merged_into is null
          and exists (select 1 from project_contact pc join project p on p.id = pc.project_id where pc.contact_id = ct.id and ${JOB_SCOPE})
        order by lower(ct.name), ct.id`,
      [scopeParam(actor)],
    );
    const customers = [];
    for (const r of rows) {
      const jobs = (await c.query<JobRow>(JOBS_SQL, [scopeParam(actor), r.id])).rows;
      const s = suppressionView(await signalsOf(c, r.id));
      customers.push({ id: r.id, name: r.name, revision: r.revision, jobs: jobs.map(jobView), doNotContact: { call: s.call.suppressed, text: s.text.suppressed, email: s.email.suppressed, optedOut: s.optedOut } });
    }
    return { body: { customers } };
  }));

  // One customer's panel. The General contractor's has neither deliveries nor documents (the keys are absent, not empty).
  api.get("/customers/:id", route("customer.read", async (req, actor, c) => {
    const ct = await readable(c, actor, idParam(req));
    const points = (
      await c.query<{ id: string; kind: string; value: string; consent_call: boolean; consent_text: boolean; consent_email: boolean }>(
        "select id, kind, value, consent_call, consent_text, consent_email from contact_point where contact_id = $1 order by created_at, id",
        [ct.id],
      )
    ).rows;
    const jobs = (await c.query<JobRow>(JOBS_SQL, [scopeParam(actor), ct.id])).rows;
    const body: Record<string, unknown> = {
      id: ct.id,
      name: ct.name,
      revision: ct.revision,
      contactPoints: points.map((p) => ({ id: p.id, kind: p.kind, contact: p.value, consent: { call: p.consent_call, text: p.consent_text, email: p.consent_email } })),
      doNotContact: suppressionView(await signalsOf(c, ct.id)),
      jobs: jobs.map(jobView),
    };
    if (actor.role !== "general_contractor") {
      const { rows } = await c.query<{ id: string; project_id: string; purpose: string; channel: string; status: string; suppressed_reason: string | null; created_at: Date; sent_at: Date | null }>(
        `select d.id, d.project_id, d.purpose, d.channel, d.status, d.suppressed_reason, d.created_at, d.sent_at
           from delivery d join project_contact pc on pc.id = d.project_contact_id join project p on p.id = d.project_id
          where pc.contact_id = $2 and ${JOB_SCOPE} order by d.created_at desc, d.id`,
        [scopeParam(actor), ct.id],
      );
      body.deliveries = rows.map((d) => ({
        id: d.id, projectId: d.project_id, purpose: d.purpose, channel: d.channel, status: d.status, suppressedReason: d.suppressed_reason,
        createdAt: d.created_at.toISOString(), sentAt: d.sent_at ? d.sent_at.toISOString() : null,
      }));
    }
    return { body };
  }));

  // Stop: clear the consent on every contact point for the named channels, at once. The one revision guards the customer.
  api.post("/customers/:id/do-not-contact", route("customer.manage", async (req, _actor, c) => {
    const channels = channelsOf(req.body);
    const rev = revision(req.body);
    const id = idParam(req);
    const exists = await c.query("select 1 from contact where id = $1", [id]);
    if (!exists.rows[0]) throw new HttpError(404, "not_found", "Not found.");
    const bumped = await c.query<{ revision: number }>("update contact set name = name where id = $1 and revision = $2 returning revision", [id, rev]);
    if (!bumped.rows[0]) return staleOrMissing(c, "contact", id);
    const set = channels.map((ch) => `${COLUMN[ch]} = false`).join(", ");
    await c.query(`update contact_point set ${set} where contact_id = $1`, [id]);
    return { body: { id, revision: bumped.rows[0].revision, doNotContact: suppressionView(await signalsOf(c, id)) } };
  }));

  // Clear: record consent again for the named channels, on the phone numbers (call, text) or email addresses (email). A recorded opt-out is
  // append-only and is not cleared here (409): the Owner decides what a recorded opt-out means.
  api.delete("/customers/:id/do-not-contact", route("customer.manage", async (req, _actor, c) => {
    const channels = channelsOf(req.body);
    const rev = revision(req.body);
    const id = idParam(req);
    const exists = await c.query("select 1 from contact where id = $1", [id]);
    if (!exists.rows[0]) throw new HttpError(404, "not_found", "Not found.");
    if ((await signalsOf(c, id)).optedOut) {
      throw new HttpError(409, "opt_out_recorded", "This customer has a recorded opt-out on a job. It is a record and is not cleared here.");
    }
    const bumped = await c.query<{ revision: number }>("update contact set name = name where id = $1 and revision = $2 returning revision", [id, rev]);
    if (!bumped.rows[0]) return staleOrMissing(c, "contact", id);
    for (const ch of channels) await c.query(`update contact_point set ${COLUMN[ch]} = true where contact_id = $1 and kind = $2`, [id, KIND[ch]]);
    return { body: { id, revision: bumped.rows[0].revision, doNotContact: suppressionView(await signalsOf(c, id)) } };
  }));
}
