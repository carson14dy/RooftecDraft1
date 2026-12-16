import { type ContactChannel, formatJobNumber, type SuppressionSignals, suppressionReason } from "@rooftec/domain";
import type express from "express";
import type pg from "pg";

import { type Action, type Actor, can, HttpError } from "./authorize";
import { type Handler, idParam, revision, staleOrMissing } from "./http";
import { isUuid } from "./db";
import { idempotency } from "./quotes";
import { requireAcknowledged, type Warning } from "./warnings";

// A45 (plan 4.1): customers and the customer panel. A customer is a contact (migration 072: contact.id is the identity; no customer number
// is defined anywhere). What a member sees is limited by role, by the server:
//   * the Owner or an Admin and the Project manager see every customer; the General contractor too, read only, and with no delivery,
//     no sent document and no amount in the panel (question 34: no thread and no sent document unless the Owner or an Admin adds it);
//   * Sales see a customer only through a job they sold or are accountable for (isOwnJob, packages/domain/src/access.ts, the same rule
//     as job-scope.ts), and only those jobs and their deliveries in the panel;
//   * Crew has no customers action.
// Do-not-contact is CG5 over three signals, decided by isSuppressed in packages/domain: the customer's stop (migration 072: contact.stop_*_at,
// one per channel, its own record), the per-channel consent on the contact points, and the opt_out encounter outcome. A stop NEVER changes
// consent: consent stays exactly as recorded, so clearing a stop cannot fabricate consent, and a stop survives a point being added or edited.
// The panel returns per channel `consented` (what the customer gave; null when nothing is recorded) apart from `stopped` (when and who), so a
// screen can tell "stopped" from "never asked".
// Merge (T2): a contact B is merged into a survivor A by a pointer (contact.merged_into); no row moves, so B's contact points, jobs and
// deliveries keep pointing at B (raw source IDs, data-model.md:92). Reads resolve to the survivor and fold the group (A and every contact merged
// into A) into one customer. Do-not-contact across a merge: the merged customer is suppressed for a channel when ANY member is (a recorded
// opt-out on any member's jobs; a stop on any member; consent false on any member's points for the channel). Unknown consent on one
// member does not lift or impose anything, and one member's yes never overrides another's no. Recording or clearing a stop acts on every member.
// What Sales see of a merge: only the members that are on a job of their own (the points, the jobs, the deliveries, the name and the id of the
// first such member); the survivor's data and the other members stay out of their answer. The suppression flags still cover the whole group, as
// they are a safety flag and not data.
// No chains: a contact that has contacts merged into it cannot be merged, and nothing is merged into a merged contact, so an undo is always safe.
// Who may do what: a stop only restricts contact, so anyone who may read the customer except the General contractor and Crew records one
// (customer.stop: Owner/Admin, the Project manager, Sales on their own-job customers); clearing a stop, merge and undo are Owner/Admin
// (customer.manage). Nothing here edits consent, so the database's contact_point_consent_guard (013) is not in the way.

type Route = (action: Action, handler: Handler) => express.RequestHandler;

const CHANNELS = ["call", "text", "email"] as const;
type DncChannel = (typeof CHANNELS)[number];


/** Jobs in scope, never a deleted one (A47; the opt-out read in stateOf is not scoped and still counts a deleted job). Sales: jobs they sold or are accountable for ($1 is their user id); everyone else with the action: every job ($1 null). */
export const JOB_SCOPE = "(p.deleted_at is null and ($1::text is null or p.sold_by = $1 or p.accountable_user_id = $1))";
export const scopeParam = (actor: Actor): string | null => (actor.role === "estimator" ? actor.userId : null);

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

/** The same jobs, only those with an active assignment (ended_at is null) for membership $3: what the General contractor's panel lists (D112.2; index-lists.ts ASSIGNED). */
const ASSIGNED_JOBS_SQL = `select p.id as project_id, p.job_number, p.status, p.work_type, pc.role, pr.address_line, pr.unit, pr.city
    from project_contact pc join project p on p.id = pc.project_id join property pr on pr.id = p.property_id
   where pc.contact_id = any($2::uuid[]) and ${JOB_SCOPE}
     and exists (select 1 from project_gc_assignment a where a.project_id = p.id and a.ended_at is null and a.membership_id = $3::uuid)
   order by p.job_number, pc.role`;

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

interface Stop {
  at: string;
  by: string;
}
type Stops = Record<DncChannel, Stop | null>;

/** A customer as the actor sees it: `members` are the contacts they may see (every member, except for Sales: those on a job of their own); `all` is the whole group. */
interface Customer {
  id: string;
  name: string;
  revision: number;
  members: string[];
  all: string[];
}

/**
 * The signals CG5 reads for a whole customer (every member, whoever may see it): any opt_out on any job of any member, the stops, and the
 * consent on the members' contact points. Per member, a channel's consent is true when some point consents, false when points are recorded and
 * none does, null when none is recorded. Across members: false when any member's is false (a no is honoured), else true when any is true, else
 * null. A stop on a channel of any member stops it; the earliest is the one shown.
 */
async function stateOf(c: pg.PoolClient, contactIds: string[]): Promise<{ signals: SuppressionSignals; stops: Stops }> {
  const { rows } = await c.query<{ opted_out: boolean; call: boolean | null; text: boolean | null; email: boolean | null }>(
    `select exists (select 1 from encounter_outcome e join project_contact pc on pc.project_id = e.project_id
                     where pc.contact_id = any($1::uuid[]) and e.kind = 'opt_out') as opted_out,
            case when bool_or(m.call is false) then false when bool_or(m.call) then true end as call,
            case when bool_or(m.text is false) then false when bool_or(m.text) then true end as text,
            case when bool_or(m.email is false) then false when bool_or(m.email) then true end as email
       from (select contact_id, bool_or(consent_call) filter (where kind = 'phone') as call, bool_or(consent_text) filter (where kind = 'phone') as text,
                    bool_or(consent_email) filter (where kind = 'email') as email
               from contact_point where contact_id = any($1::uuid[]) and normalized <> '' group by contact_id) m`,
    [contactIds],
  );
  const r = rows[0]!;
  const own = (
    await c.query<{ stop_call_at: Date | null; stop_call_by: string | null; stop_text_at: Date | null; stop_text_by: string | null; stop_email_at: Date | null; stop_email_by: string | null }>(
      "select stop_call_at, stop_call_by, stop_text_at, stop_text_by, stop_email_at, stop_email_by from contact where id = any($1::uuid[])",
      [contactIds],
    )
  ).rows;
  const stops: Stops = { call: null, text: null, email: null };
  for (const ch of CHANNELS) {
    for (const o of own) {
      const at = o[`stop_${ch}_at`];
      const by = o[`stop_${ch}_by`];
      if (at && by && (!stops[ch] || at.toISOString() < stops[ch]!.at)) stops[ch] = { at: at.toISOString(), by };
    }
  }
  return {
    signals: { optedOut: r.opted_out, consent: { call: r.call, text: r.text, email: r.email }, stopped: { call: stops.call !== null, text: stops.text !== null, email: stops.email !== null } },
    stops,
  };
}

type State = { signals: SuppressionSignals; stops: Stops };

/** suppressed and reason come from the whole group; consented and stopped (when and who) from `detail`, the members the actor may see. */
const suppressionView = ({ signals: s }: State, detail: State) => {
  const one = (ch: ContactChannel) => {
    const reason = suppressionReason(s, ch);
    return { suppressed: reason !== null, reason };
  };
  // consented is what the customer gave (null: nothing recorded); stopped is what they withdrew, with when and who. Separate facts.
  const per = (ch: DncChannel) => ({ ...one(ch), consented: detail.signals.consent[ch], stopped: detail.stops[ch] });
  return { optedOut: s.optedOut, call: per("call"), text: per("text"), email: per("email"), inPerson: one("in_person") };
};

/**
 * The do-not-contact view of a customer. Every member's signals decide whether a channel is suppressed (a safety flag reaches Sales too), but
 * Sales see the consent and the stop's when and who only of the members on their own jobs.
 */
async function dncView(c: pg.PoolClient, actor: Actor, members: string[], all: string[]) {
  const whole = await stateOf(c, all);
  return suppressionView(whole, scopeParam(actor) === null || members.length === all.length ? whole : await stateOf(c, members));
}

/** The customer whose survivor is this id, as the actor sees it, or null when no member is on a job in their scope. */
async function customerOf(c: pg.PoolClient, actor: Actor, survivor: string): Promise<Customer | null> {
  const all = await groupOf(c, survivor);
  const { rows } = await c.query<{ id: string; name: string; revision: number }>(
    `select ct.id, ct.name, ct.revision from contact ct
      where ct.id = any($2::uuid[]) and exists (select 1 from project_contact pc join project p on p.id = pc.project_id where pc.contact_id = ct.id and ${JOB_SCOPE})
      order by array_position($2::uuid[], ct.id)`,
    [scopeParam(actor), all],
  );
  if (!rows[0]) return null;
  if (scopeParam(actor) === null) {
    const head = (await c.query<{ id: string; name: string; revision: number }>("select id, name, revision from contact where id = $1", [survivor])).rows[0]!;
    return { ...head, members: all, all };
  }
  // Sales: the first member on a job of theirs stands for the customer, and only the members on their jobs are shown.
  return { ...rows[0], members: rows.map((r) => r.id), all };
}

/**
 * The customer when the actor may read it (a member is a contact on a job in their scope), else 404: the same answer for a missing one.
 * A merged contact's id resolves to its survivor.
 */
async function readable(c: pg.PoolClient, actor: Actor, id: string): Promise<Customer> {
  const customer = await customerOf(c, actor, await survivorOf(c, id));
  if (!customer) throw new HttpError(404, "not_found", "Not found.");
  return customer;
}

/** The customer a write acts on: the head the revision guards, and the whole group it reaches. Sales reach only a customer they may read. */
async function writable(c: pg.PoolClient, actor: Actor, id: string): Promise<{ id: string; members: string[]; all: string[] }> {
  if (scopeParam(actor) !== null) {
    const r = await readable(c, actor, id);
    return { id: r.id, members: r.members, all: r.all };
  }
  const survivor = await survivorOf(c, id);
  const all = await groupOf(c, survivor);
  return { id: survivor, members: all, all };
}

/** The channels a do-not-contact request names: a non-empty list of call, text, email. Checked before anything is read or written. */
function channelsOf(body: unknown): DncChannel[] {
  const v = (body as Record<string, unknown> | undefined)?.channels;
  if (!Array.isArray(v) || v.length < 1 || v.length > CHANNELS.length || !v.every((x) => typeof x === "string" && (CHANNELS as readonly string[]).includes(x))) {
    throw new HttpError(400, "invalid", `channels is a list of ${CHANNELS.join(", ")}: the channels to stop, or to clear the stop on.`);
  }
  return [...new Set(v as DncChannel[])];
}

/**
 * The customers the actor may read (A45's own scope), merged-away contacts folded into the survivor, sorted by name. The Index's Customers tab (A47)
 * reads this same list. Sales: only customers on their own jobs. No amount is in a row.
 */
export async function customerList(c: pg.PoolClient, actor: Actor) {
  const { rows } = await c.query<{ survivor: string }>(
    `select distinct coalesce(ct.merged_into, ct.id) as survivor from contact ct
      where exists (select 1 from project_contact pc join project p on p.id = pc.project_id where pc.contact_id = ct.id and ${JOB_SCOPE})`,
    [scopeParam(actor)],
  );
  const customers = [];
  for (const { survivor } of rows) {
    const ct = await customerOf(c, actor, survivor);
    if (!ct) continue;
    const jobs = (await c.query<JobRow>(JOBS_SQL, [scopeParam(actor), ct.members])).rows;
    const s = await dncView(c, actor, ct.members, ct.all);
    customers.push({ id: ct.id, name: ct.name, revision: ct.revision, jobs: jobs.map(jobView), doNotContact: { call: s.call.suppressed, text: s.text.suppressed, email: s.email.suppressed, optedOut: s.optedOut } });
  }
  customers.sort((x, y) => {
    const a = x.name.toLowerCase();
    const b = y.name.toLowerCase();
    return a < b ? -1 : a > b ? 1 : x.id < y.id ? -1 : x.id > y.id ? 1 : 0;
  });
  return customers;
}

export function registerCustomerRoutes(api: express.Router, route: Route): void {
  // The company's customers the actor may read, each with the jobs they are on (names and job numbers: no amount) and whether they may be reached.
  api.get("/customers", route("customer.read", async (_req, actor, c) => ({ body: { customers: await customerList(c, actor) } })));

  // One customer's panel. The General contractor's has neither deliveries nor documents (the keys are absent, not empty).
  api.get("/customers/:id", route("customer.read", async (req, actor, c) => {
    const ct = await readable(c, actor, idParam(req));
    const points = (
      await c.query<{ id: string; contact_id: string; kind: string; value: string; consent_call: boolean; consent_text: boolean; consent_email: boolean }>(
        "select id, contact_id, kind, value, consent_call, consent_text, consent_email from contact_point where contact_id = any($1::uuid[]) and normalized <> '' order by created_at, id",
        [ct.members],
      )
    ).rows;
    // D112.2: the General contractor's panel lists only the jobs assigned to him, as his Index row does; A45's list of names is unchanged.
    const jobs =
      actor.role === "general_contractor"
        ? (await c.query<JobRow>(ASSIGNED_JOBS_SQL, [scopeParam(actor), ct.members, actor.membershipId ?? null])).rows
        : (await c.query<JobRow>(JOBS_SQL, [scopeParam(actor), ct.members])).rows;
    const body: Record<string, unknown> = {
      id: ct.id,
      name: ct.name,
      revision: ct.revision,
      contactPoints: points.map((p) => ({ id: p.id, contactId: p.contact_id, kind: p.kind, contact: p.value, consent: { call: p.consent_call, text: p.consent_text, email: p.consent_email } })),
      mergedContactIds: ct.members.filter((m) => m !== ct.id),
      doNotContact: await dncView(c, actor, ct.members, ct.all),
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

  // Stop: record the customer's stop on the named channels, on every member of a merge, at once. Consent is not touched. Anyone who may read the
  // customer except the General contractor and Crew may record one (it only restricts contact); the first stop's time and person are kept. The
  // one revision guards the customer; an id of a merged contact acts on its survivor.
  api.post("/customers/:id/do-not-contact", route("customer.stop", async (req, actor, c) => {
    if (!can(actor, "customer.read")) throw new HttpError(403, "forbidden", "Your role does not allow this.");
    const channels = channelsOf(req.body);
    const rev = revision(req.body);
    const t = await writable(c, actor, idParam(req));
    const set = channels.map((ch) => `stop_${ch}_at = coalesce(stop_${ch}_at, now()), stop_${ch}_by = coalesce(stop_${ch}_by, $3)`).join(", ");
    const head = await c.query<{ revision: number }>(`update contact set ${set} where id = $1 and revision = $2 returning revision`, [t.id, rev, actor.userId]);
    if (!head.rows[0]) return staleOrMissing(c, "contact", t.id);
    await c.query(`update contact set ${set} where id = any($1::uuid[]) and id <> $2`, [t.all, t.id, actor.userId]);
    return { body: { id: t.id, revision: head.rows[0].revision, doNotContact: await dncView(c, actor, t.members, t.all) } };
  }));

  // Clear: remove the stop on the named channels from every member. Consent is not touched: a point that never consented still has not
  // consented. A recorded opt-out is append-only and is not cleared here (409): the Owner decides what a recorded opt-out means.
  api.delete("/customers/:id/do-not-contact", route("customer.manage", async (req, actor, c) => {
    const channels = channelsOf(req.body);
    const rev = revision(req.body);
    const t = await writable(c, actor, idParam(req));
    if ((await stateOf(c, t.all)).signals.optedOut) {
      throw new HttpError(409, "opt_out_recorded", "This customer has a recorded opt-out on a job. It is a record and is not cleared here.");
    }
    const set = channels.map((ch) => `stop_${ch}_at = null, stop_${ch}_by = null`).join(", ");
    const head = await c.query<{ revision: number }>(`update contact set ${set} where id = $1 and revision = $2 returning revision`, [t.id, rev]);
    if (!head.rows[0]) return staleOrMissing(c, "contact", t.id);
    await c.query(`update contact set ${set} where id = any($1::uuid[]) and id <> $2`, [t.all, t.id]);
    return { body: { id: t.id, revision: head.rows[0].revision, doNotContact: await dncView(c, actor, t.members, t.all) } };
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
    // Lock every row this merge reads or moves, in one statement in id order (so two merges cannot wait on each other): B, A, A's root (the survivor
    // the pointer is written to) and the customers merged into B (they are re-pointed). Then read: a second statement sees what a merge that held
    // these locks before us committed, so a chain cannot form. The set is read before it is locked; if it changed in between, lock the larger set.
    const lockSet = async (): Promise<string[]> => {
      const r = await c.query<{ id: string; merged_into: string | null }>("select id, merged_into from contact where id = any($1::uuid[]) or merged_into = $2", [[bId, aId], bId]);
      return [...new Set(r.rows.flatMap((x) => [x.id, ...(x.id === aId && x.merged_into ? [x.merged_into] : [])]))];
    };
    let locked = new Set<string>();
    for (let tries = 0; ; tries += 1) {
      const ids = [...new Set([...locked, ...(await lockSet()), bId, aId])].sort();
      await c.query("select 1 from contact where id = any($1::uuid[]) order by id for update", [ids]);
      locked = new Set(ids);
      if ((await lockSet()).every((x) => locked.has(x))) break;
      if (tries >= 4) throw new HttpError(409, "busy", "Another change to these customers is in progress. Try again.");
    }
    const { rows } = await c.query<{ id: string; merged_into: string | null; revision: number; has_merged: boolean }>(
      `select id, merged_into, revision, exists (select 1 from contact k where k.merged_into = contact.id) as has_merged
         from contact where id = any($1::uuid[])`,
      [[bId, aId]],
    );
    const B = rows.find((r) => r.id === bId);
    const A = rows.find((r) => r.id === aId);
    if (!B || !A) throw new HttpError(404, "not_found", "Not found.");
    // A merge is never a chain: the survivor is the root of the target's own merge (a merged target stands for the customer it is merged into).
    const target = A.merged_into ?? aId;
    // A repeat is recognised by the state it made: B already points at the target it asked for, or at that target's root.
    if (B.merged_into === aId || B.merged_into === target) return { body: { id: bId, mergedInto: B.merged_into, revision: B.revision, replayed: true } };
    if (target === bId) throw new HttpError(409, "merge_self", "That customer is already merged into this one; a customer is not merged into itself.");
    // Rules that used to refuse are warnings now (legal1): each is computed only when the rule is broken, and an Acknowledge lets the merge go on.
    const subject = { table: "contact", id: bId, projectId: null };
    const nameOf = async (ids: readonly string[]): Promise<string[]> => {
      if (!ids.length) return [];
      const r = await c.query<{ name: string }>("select name from contact where id = any($1::uuid[]) order by name, id", [ids]);
      return r.rows.map((x) => x.name);
    };
    const warnings: Warning[] = [];
    if (B.merged_into !== null) {
      const [mine] = await nameOf([bId]);
      const [was] = await nameOf([B.merged_into]);
      const [to] = await nameOf([target]);
      warnings.push({
        key: "customer.already_merged",
        text: `${mine} is already merged into ${was}. A merge is never a chain, so merging it again moves it from ${was} to ${to}.`,
        values: { customer: bId, mergedInto: B.merged_into, target },
      });
    }
    if (A.merged_into !== null) {
      const [picked] = await nameOf([aId]);
      const [root] = await nameOf([A.merged_into]);
      warnings.push({
        key: "customer.target_merged",
        text: `${picked} is itself merged into ${root}. A merge is never a chain, so this customer is merged into ${root}, the root of that merge.`,
        values: { target: aId, root: A.merged_into },
      });
    }
    let held: string[] = [];
    if (B.has_merged) {
      held = (await c.query<{ id: string }>("select id from contact where merged_into = $1 order by id", [bId])).rows.map((x) => x.id);
      const [mine] = await nameOf([bId]);
      const names = await nameOf(held);
      warnings.push({
        key: "customer.has_merged",
        text: `${names.join(", ")} ${names.length === 1 ? "is" : "are"} merged into ${mine}. A merge is never a chain, so ${names.length === 1 ? "it moves" : "they move"} to the customer ${mine} is merged into.`,
        values: { customer: bId, merged: held, target },
      });
    }
    // W5: the merged customer would have two open jobs of one kind (work type, as DUP-1 reads it) on one property. Deleted jobs are retired, so never open.
    const clash = await c.query<{ address_line: string | null; work_type: string; a_number: number | null; b_number: number | null; a_id: string; b_id: string }>(
      `select pr.address_line, p1.work_type::text, p1.job_number as a_number, p2.job_number as b_number, p1.id as a_id, p2.id as b_id
         from project p1 join project p2 on p2.property_id = p1.property_id and p2.work_type = p1.work_type and p2.id <> p1.id
         join property pr on pr.id = p1.property_id
        where p1.status = 'open' and p2.status = 'open'
          and exists (select 1 from project_contact x where x.project_id = p1.id and x.contact_id in (select id from contact where id = $1 or merged_into = $1))
          and exists (select 1 from project_contact y where y.project_id = p2.id and y.contact_id in (select id from contact where id = $2 or merged_into = $2))
          and not exists (select 1 from project_contact z where z.project_id = p1.id and z.contact_id in (select id from contact where id = $2 or merged_into = $2))
        order by p1.id, p2.id limit 1`,
      [bId, target],
    );
    if (clash.rows[0]) {
      const k = clash.rows[0];
      const where = k.address_line ?? "one property";
      const num = (n: number | null) => (n === null ? "a job with no number yet" : formatJobNumber(n));
      warnings.push({
        key: "customer.open_job_conflict",
        text: `These two customers each have an open ${k.work_type.replace("_", " ")} job at ${where} (${num(k.a_number)} and ${num(k.b_number)}). Merging them leaves two open jobs of one kind on that property; both stay open.`,
        values: { jobs: [k.a_id, k.b_id], workType: k.work_type },
      });
    }
    if (warnings.length) await requireAcknowledged(c, subject, warnings, b);
    const done = await c.query<{ revision: number; merged_at: Date }>(
      "update contact set merged_into = $2, merged_by = $3, merged_at = now() where id = $1 and revision = $4 returning revision, merged_at",
      [bId, target, actor.userId, rev],
    );
    if (!done.rows[0]) return staleOrMissing(c, "contact", bId);
    // The customers merged into B move to the survivor in the same step, so no chain forms.
    if (held.length) await c.query("update contact set merged_into = $2 where id = any($1::uuid[])", [held, target]);
    return { body: { id: bId, mergedInto: target, revision: done.rows[0].revision, mergedAt: done.rows[0].merged_at.toISOString() } };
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
