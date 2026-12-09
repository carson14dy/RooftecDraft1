import { type ContactChannel, formatJobNumber, type SuppressionSignals, suppressionReason } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type Action, type Actor, HttpError } from "./authorize";
import { type Handler, idParam, revision, staleOrMissing } from "./http";
import { isUuid } from "./db";
import { idempotency } from "./quotes";

// A45 (plan 4.1): customers and the customer panel. A customer is a contact (migration 072: contact.id is the identity; no customer number
// is defined anywhere). What a member sees is limited by role, by the server:
//   * the Owner or an Admin and the Project manager see every customer; the General contractor too, read only, and with no delivery,
//     no sent document and no amount in the panel (question 34: no thread and no sent document unless the Owner or an Admin adds it);
//   * Sales see a customer only through a job they sold or are accountable for (isOwnJob, packages/domain/src/access.ts, the same rule
//     as job-scope.ts), and only those jobs and their deliveries in the panel;
//   * Crew has no customers action.
// Do-not-contact is not a store of its own (CG5): it is the per-channel consent on the customer's contact points and the opt_out
// encounter outcome, decided by isSuppressed in packages/domain. Setting it clears consent at once; clearing it records consent again.
// Merge (T2): a contact B is merged into a survivor A by a pointer (contact.merged_into); no row moves, so B's contact points, jobs and
// deliveries keep pointing at B (raw source IDs, data-model.md:92). Reads resolve to the survivor and fold the group (A and every contact merged
// into A) into one customer. Do-not-contact across a merge: the merged customer is suppressed for a channel when ANY member is (a recorded
// opt-out on any member's jobs; consent false on any member's points for the channel). A "stop" from either is honoured; unknown consent on one
// member does not lift or impose anything, and one member's yes never overrides another's no. Setting or clearing it acts on every member.
// No chains: a contact that has contacts merged into it cannot be merged, and nothing is merged into a merged contact, so an undo is always safe.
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
   where pc.contact_id = any($2::uuid[]) and ${JOB_SCOPE} order by p.job_number, pc.role`;

/** The customer's members: the survivor and every contact merged into it. A contact that is not merged is a group of one. */
async function groupOf(c: pg.PoolClient, survivorId: string): Promise<string[]> {
  const { rows } = await c.query<{ id: string }>("select id from contact where id = $1 or merged_into = $1 order by (id = $1) desc, created_at, id", [survivorId]);
  return rows.map((r) => r.id);
}

/** The survivor a contact id resolves to (itself when not merged); 404 when there is no such contact. */
async function survivorOf(c: pg.PoolClient, id: string): Promise<string> {
  const { rows } = await c.query<{ survivor: string }>("select coalesce(merged_into, id) as survivor from contact where id = $1", [id]);
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  return rows[0].survivor;
}

/**
 * The two signals CG5 reads for a whole customer: any opt_out on any job of any member, and the consent on the members' contact points.
 * Per member, a channel's consent is true when some point consents, false when points are recorded and none does, null when none is recorded.
 * Across members: false when any member's is false (a stop is honoured), else true when any is true, else null.
 */
async function signalsOf(c: pg.PoolClient, contactIds: string[]): Promise<SuppressionSignals> {
  const { rows } = await c.query<{ opted_out: boolean; call: boolean | null; text: boolean | null; email: boolean | null }>(
    `select exists (select 1 from encounter_outcome e join project_contact pc on pc.project_id = e.project_id
                     where pc.contact_id = any($1::uuid[]) and e.kind = 'opt_out') as opted_out,
            case when bool_or(m.call is false) then false when bool_or(m.call) then true end as call,
            case when bool_or(m.text is false) then false when bool_or(m.text) then true end as text,
            case when bool_or(m.email is false) then false when bool_or(m.email) then true end as email
       from (select contact_id, bool_or(consent_call) filter (where kind = 'phone') as call, bool_or(consent_text) filter (where kind = 'phone') as text,
                    bool_or(consent_email) filter (where kind = 'email') as email
               from contact_point where contact_id = any($1::uuid[]) group by contact_id) m`,
    [contactIds],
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

/**
 * The survivor's row and its members when the actor may read the customer (a member is a contact on a job in their scope), else 404: the same
 * answer for a missing one. A merged contact's id resolves to its survivor; requestedId is the id asked for.
 */
async function readable(c: pg.PoolClient, actor: Actor, id: string): Promise<{ id: string; name: string; revision: number; members: string[] }> {
  const survivor = await survivorOf(c, id);
  const members = await groupOf(c, survivor);
  const { rows } = await c.query<{ id: string; name: string; revision: number }>(
    `select ct.id, ct.name, ct.revision from contact ct
      where ct.id = $2 and exists (select 1 from project_contact pc join project p on p.id = pc.project_id where pc.contact_id = any($3::uuid[]) and ${JOB_SCOPE})`,
    [scopeParam(actor), survivor, members],
  );
  if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
  return { ...rows[0], members };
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
          and exists (select 1 from project_contact pc join project p on p.id = pc.project_id
                       where pc.contact_id in (select g.id from contact g where g.id = ct.id or g.merged_into = ct.id) and ${JOB_SCOPE})
        order by lower(ct.name), ct.id`,
      [scopeParam(actor)],
    );
    const customers = [];
    for (const r of rows) {
      const members = await groupOf(c, r.id);
      const jobs = (await c.query<JobRow>(JOBS_SQL, [scopeParam(actor), members])).rows;
      const s = suppressionView(await signalsOf(c, members));
      customers.push({ id: r.id, name: r.name, revision: r.revision, jobs: jobs.map(jobView), doNotContact: { call: s.call.suppressed, text: s.text.suppressed, email: s.email.suppressed, optedOut: s.optedOut } });
    }
    return { body: { customers } };
  }));

  // One customer's panel. The General contractor's has neither deliveries nor documents (the keys are absent, not empty).
  api.get("/customers/:id", route("customer.read", async (req, actor, c) => {
    const ct = await readable(c, actor, idParam(req));
    const points = (
      await c.query<{ id: string; contact_id: string; kind: string; value: string; consent_call: boolean; consent_text: boolean; consent_email: boolean }>(
        "select id, contact_id, kind, value, consent_call, consent_text, consent_email from contact_point where contact_id = any($1::uuid[]) order by created_at, id",
        [ct.members],
      )
    ).rows;
    const jobs = (await c.query<JobRow>(JOBS_SQL, [scopeParam(actor), ct.members])).rows;
    const body: Record<string, unknown> = {
      id: ct.id,
      name: ct.name,
      revision: ct.revision,
      contactPoints: points.map((p) => ({ id: p.id, contactId: p.contact_id, kind: p.kind, contact: p.value, consent: { call: p.consent_call, text: p.consent_text, email: p.consent_email } })),
      mergedContactIds: ct.members.slice(1),
      doNotContact: suppressionView(await signalsOf(c, ct.members)),
      jobs: jobs.map(jobView),
    };
    if (actor.role !== "general_contractor") {
      const { rows } = await c.query<{ id: string; project_id: string; purpose: string; channel: string; status: string; suppressed_reason: string | null; created_at: Date; sent_at: Date | null }>(
        `select d.id, d.project_id, d.purpose, d.channel, d.status, d.suppressed_reason, d.created_at, d.sent_at
           from delivery d join project_contact pc on pc.id = d.project_contact_id join project p on p.id = d.project_id
          where pc.contact_id = any($2::uuid[]) and ${JOB_SCOPE} order by d.created_at desc, d.id`,
        [scopeParam(actor), ct.members],
      );
      body.deliveries = rows.map((d) => ({
        id: d.id, projectId: d.project_id, purpose: d.purpose, channel: d.channel, status: d.status, suppressedReason: d.suppressed_reason,
        createdAt: d.created_at.toISOString(), sentAt: d.sent_at ? d.sent_at.toISOString() : null,
      }));
    }
    return { body };
  }));

  // Stop: clear the consent on every contact point of the customer (every member of a merge) for the named channels, at once. The one
  // revision guards the customer; an id of a merged contact acts on its survivor.
  api.post("/customers/:id/do-not-contact", route("customer.manage", async (req, _actor, c) => {
    const channels = channelsOf(req.body);
    const rev = revision(req.body);
    const id = await survivorOf(c, idParam(req));
    const members = await groupOf(c, id);
    const bumped = await c.query<{ revision: number }>("update contact set name = name where id = $1 and revision = $2 returning revision", [id, rev]);
    if (!bumped.rows[0]) return staleOrMissing(c, "contact", id);
    const set = channels.map((ch) => `${COLUMN[ch]} = false`).join(", ");
    await c.query(`update contact_point set ${set} where contact_id = any($1::uuid[])`, [members]);
    return { body: { id, revision: bumped.rows[0].revision, doNotContact: suppressionView(await signalsOf(c, members)) } };
  }));

  // Clear: record consent again for the named channels, on the phone numbers (call, text) or email addresses (email) of every member. A
  // recorded opt-out is append-only and is not cleared here (409): the Owner decides what a recorded opt-out means.
  api.delete("/customers/:id/do-not-contact", route("customer.manage", async (req, _actor, c) => {
    const channels = channelsOf(req.body);
    const rev = revision(req.body);
    const id = await survivorOf(c, idParam(req));
    const members = await groupOf(c, id);
    if ((await signalsOf(c, members)).optedOut) {
      throw new HttpError(409, "opt_out_recorded", "This customer has a recorded opt-out on a job. It is a record and is not cleared here.");
    }
    const bumped = await c.query<{ revision: number }>("update contact set name = name where id = $1 and revision = $2 returning revision", [id, rev]);
    if (!bumped.rows[0]) return staleOrMissing(c, "contact", id);
    for (const ch of channels) await c.query(`update contact_point set ${COLUMN[ch]} = true where contact_id = any($1::uuid[]) and kind = $2`, [members, KIND[ch]]);
    return { body: { id, revision: bumped.rows[0].revision, doNotContact: suppressionView(await signalsOf(c, members)) } };
  }));

  // Merge: contact :id (B) into the survivor `into` (A), by pointer; nothing moves. Owner/Admin only, as do-not-contact. The key is the house
  // idempotency key; a repeat is recognised by the state it made (B already points at A) and answered with no second write, before the
  // revision is read, so a repeat press carrying the old revision is not a stale refusal.
  api.post("/customers/:id/merge", route("customer.manage", async (req, actor, c) => {
    const b = (req.body ?? {}) as Record<string, unknown>;
    idempotency(b);
    const rev = revision(b);
    const bId = idParam(req);
    if (typeof b.into !== "string" || !isUuid(b.into)) throw new HttpError(400, "invalid", "into is the id of the customer to merge into.");
    const aId = b.into.toLowerCase();
    if (aId === bId) throw new HttpError(409, "merge_self", "A customer is not merged into itself.");
    const { rows } = await c.query<{ id: string; merged_into: string | null; revision: number; has_merged: boolean }>(
      `select id, merged_into, revision, exists (select 1 from contact k where k.merged_into = contact.id) as has_merged
         from contact where id = any($1::uuid[]) order by id for update`,
      [[bId, aId]],
    );
    const B = rows.find((r) => r.id === bId);
    const A = rows.find((r) => r.id === aId);
    if (!B || !A) throw new HttpError(404, "not_found", "Not found.");
    if (B.merged_into === aId) return { body: { id: bId, mergedInto: aId, revision: B.revision, replayed: true } };
    if (B.merged_into !== null) throw new HttpError(409, "already_merged", "This customer is already merged into another; undo that first.");
    if (A.merged_into !== null) throw new HttpError(409, "target_merged", "The customer to merge into is itself merged into another; merge into that one.");
    if (B.has_merged) throw new HttpError(409, "has_merged", "Other customers are merged into this one; undo those first. A merge is never a chain.");
    const done = await c.query<{ revision: number; merged_at: Date }>(
      "update contact set merged_into = $2, merged_by = $3, merged_at = now() where id = $1 and revision = $4 returning revision, merged_at",
      [bId, aId, actor.userId, rev],
    );
    if (!done.rows[0]) return staleOrMissing(c, "contact", bId);
    return { body: { id: bId, mergedInto: aId, revision: done.rows[0].revision, mergedAt: done.rows[0].merged_at.toISOString() } };
  }));

  // Undo: clear B's pointer, so B is its own customer again. Only B's one merge exists to undo (no chains), so it is always safe.
  api.post("/customers/:id/merge/undo", route("customer.manage", async (req, _actor, c) => {
    const rev = revision(req.body);
    const bId = idParam(req);
    const { rows } = await c.query<{ merged_into: string | null }>("select merged_into from contact where id = $1 for update", [bId]);
    if (!rows[0]) throw new HttpError(404, "not_found", "Not found.");
    if (rows[0].merged_into === null) throw new HttpError(409, "not_merged", "This customer is not merged into another.");
    const done = await c.query<{ revision: number }>(
      "update contact set merged_into = null, merged_by = null, merged_at = null where id = $1 and revision = $2 returning revision",
      [bId, rev],
    );
    if (!done.rows[0]) return staleOrMissing(c, "contact", bId);
    return { body: { id: bId, mergedInto: null, revision: done.rows[0].revision } };
  }));
}
