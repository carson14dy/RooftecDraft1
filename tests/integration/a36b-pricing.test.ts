import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { HttpError } from "../../server/authorize";
import { assertPriceable } from "../../server/change-requests";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, paymentApiWorld, type ExecutedAt } from "./payment-api-helpers";
import { CASH, key, prepare, type Pricing } from "./quote-helpers";
import { acceptChangeApi, approveChange, uploadedChangeReturn } from "./t15-api-helpers";

// A36b PR 2, "pricing and the Approve sheet list" (brief docs/briefs/a36b-change-orders.md; plan row A36b; P-84). The Owner or an Admin prices a change
// request through the T15 prepare route with changeOrder.changeRequestId: one change-order version, its change_order row, and the priced event naming it.
// Every value is synthetic.

const LINE = { text: "Replace two sheets of soft decking", quantity: 2, unit: "sheets", costCents: 8400 };
const TYPED: Pricing = { mode: "final-entered", total: "11200.00" };

describe.skipIf(!hasDatabase)("A36b PR 2: pricing a change request", () => {
  let w: World;
  let gc: Member;
  let admin: Member;
  const url = (pid: string) => `/api/projects/${pid}/change-requests`;
  const count = async (sql: string, p: unknown[] = []) => Number((await w.pool.query<{ n: string }>(sql, p)).rows[0]!.n);
  const keysOf = (value: unknown, out: string[] = []): string[] => {
    if (Array.isArray(value)) value.forEach((v) => keysOf(v, out));
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) { out.push(k); keysOf(v, out); }
    return out;
  };
  const submit = async (job: ExecutedAt, m: Member = gc, over: Record<string, unknown> = {}) => {
    const r = await w.request(m, "POST", url(job.projectId), { idempotencyKey: key("cr"), kind: "scope", reason: "Synthetic: the customer wants a skylight flashed.", lines: [LINE], ...over });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.changeRequest as { id: string };
  };
  /** The T15 prepare route with a changeOrder block that names a request. */
  const price = (m: Member, job: ExecutedAt, requestId: string | undefined, over: Record<string, unknown> = {}, kind = "scope", pricing: Pricing = TYPED) =>
    prepare(w, m, job.projectId, {
      pricing,
      expectedHeadVersionId: job.versionId,
      changeOrder: { kind, reason: "Synthetic: priced from the request.", midInstall: false, ...(requestId === undefined ? {} : { changeRequestId: requestId }) },
      ...over,
    });
  const priced = async (job: ExecutedAt, requestId: string, over: Record<string, unknown> = {}) => {
    const r = await price(w.ownerA, job, requestId, over);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.version.id as string;
  };
  const events = async (requestId: string) =>
    (await w.pool.query<{ kind: string; version_id: string | null }>("select kind, version_id from change_request_event where change_request_id = $1 order by created_at, id", [requestId])).rows;
  const notices = async (kind: string, subjectId: string) =>
    (await w.pool.query<{ membership_id: string; payload: Record<string, unknown> }>("select membership_id, payload from notification where kind = $1 and subject_id = $2", [kind, subjectId])).rows;

  beforeAll(async () => {
    w = await paymentApiWorld("a36bprice");
    admin = await w.addMember(w.companyA, "owner_admin", "admin@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
  }, 300_000);
  afterAll(async () => w?.close());

  it("pricing writes exactly one change-order version with its change_order row, and the priced event names it; a retry replays and writes no second event", async () => {
    const job = await executedAt(w, "10000.00");
    const cr = await submit(job);
    const k = key("price");
    const first = await price(w.ownerA, job, cr.id, { idempotencyKey: k });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const versionId = first.body.version.id as string;
    expect(await count("select count(*) as n from estimate_version where project_id = $1 and amends_id is not null", [job.projectId])).toBe(1);
    expect(await count("select count(*) as n from change_order where project_id = $1 and version_id = $2", [job.projectId, versionId])).toBe(1);
    expect(await events(cr.id)).toEqual([{ kind: "submitted", version_id: null }, { kind: "priced", version_id: versionId }]);
    const replay = await price(w.ownerA, job, cr.id, { idempotencyKey: k });
    expect([replay.status, replay.body.version.id]).toEqual([200, versionId]);
    expect(await events(cr.id)).toHaveLength(2);
    expect(await count("select count(*) as n from estimate_version where project_id = $1 and amends_id is not null", [job.projectId])).toBe(1);
  });

  it("an Admin prices as the Owner does; the Estimator, who may prepare a plain change order, is refused with a changeRequestId", async () => {
    const job = await executedAt(w, "10000.00");
    const cr = await submit(job);
    const refused = await price(w.estimatorA, job, cr.id, {}, "scope", CASH);
    expect([refused.status, refused.body.error]).toEqual([403, "forbidden"]);
    expect(await events(cr.id)).toHaveLength(1);
    expect(await count("select count(*) as n from estimate_version where project_id = $1 and amends_id is not null", [job.projectId])).toBe(0);
    const plain = await price(w.estimatorA, job, undefined, {}, "scope", CASH); // the plain T15 path stays open to the Estimator
    expect(plain.status, JSON.stringify(plain.body)).toBe(201);
    const job2 = await executedAt(w, "10000.00");
    const cr2 = await submit(job2, admin);
    const ok = await price(admin, job2, cr2.id);
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect((await events(cr2.id))[1]).toEqual({ kind: "priced", version_id: ok.body.version.id });
  });

  it("refuses a request of another kind, a closed one, one priced already, another job's, and a price change; nothing is written", async () => {
    const job = await executedAt(w, "10000.00");
    const other = await executedAt(w, "10000.00");
    const cr = await submit(job);
    const versions = () => count("select count(*) as n from estimate_version where project_id = $1 and amends_id is not null", [job.projectId]);
    for (const kind of ["credit", "price"]) {
      const r = await price(w.ownerA, job, cr.id, {}, kind);
      expect([r.status, r.body.error], kind).toEqual([409, "change_request_kind"]);
    }
    const foreign = await price(w.ownerA, other, cr.id);
    expect(foreign.status).toBe(404);
    expect((await price(w.ownerA, job, "00000000-0000-4000-8000-000000000000")).status).toBe(404);
    expect((await price(w.ownerA, job, "not-an-id")).status).toBe(400);
    expect(await versions()).toBe(0);

    const returned = await submit(job);
    expect((await w.request(w.ownerA, "POST", `/api/change-requests/${returned.id}/return`, { reason: "Price it later." })).status).toBe(200);
    const closed = await price(w.ownerA, job, returned.id);
    expect([closed.status, closed.body.error]).toEqual([409, "change_request_closed"]);
    expect(await versions()).toBe(0);

    await priced(job, cr.id);
    const twice = await price(w.ownerA, job, cr.id, { expectedHeadVersionId: (await w.pool.query("select id from estimate_version where project_id = $1 order by created_at desc limit 1", [job.projectId])).rows[0].id });
    expect([twice.status, twice.body.error]).toEqual([409, "change_request_closed"]);
    expect(await versions()).toBe(1);
    expect(await events(cr.id)).toHaveLength(2);
  });

  it("a price change that names a request is told it cannot carry one, not to prepare it with that kind", async () => {
    const job = await executedAt(w, "10000.00");
    const cr = await submit(job);
    const r = await price(w.ownerA, job, cr.id, {}, "price");
    expect([r.status, r.body.error]).toEqual([409, "change_request_kind"]);
    expect(r.body.message ?? r.body.detail ?? JSON.stringify(r.body)).toMatch(/price change cannot carry a change request/i);
    expect(JSON.stringify(r.body)).not.toMatch(/prepare it with that kind/);
  });

  it("the root guard: a request naming another agreement than the one in force is 409 change_needs_accepted_root, and writes nothing", async () => {
    // Through the routes this cannot happen: a request is stored with the contract's root (the database guard 107 requires an accepted, executed root) and a
    // job's contract is that same executed agreement, so the two always agree. The narrowest honest proof is the guard itself, asked for another root.
    const job = await executedAt(w, "10000.00");
    const cr = await submit(job);
    const asked = async (rootId: string) => {
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        try {
          await assertPriceable(c, cr.id, { projectId: job.projectId, kind: "scope", rootId });
          return null;
        } catch (e) {
          return e as HttpError;
        } finally {
          await c.query("rollback");
        }
      } finally {
        c.release();
      }
    };
    const other = await asked("00000000-0000-4000-8000-000000000000");
    expect(other).toBeInstanceOf(HttpError);
    expect([other!.status, other!.code]).toEqual([409, "change_needs_accepted_root"]);
    const root = (await w.pool.query<{ root_version_id: string }>("select root_version_id from change_request where id = $1", [cr.id])).rows[0]!.root_version_id;
    expect(root).toBe(job.versionId);
    expect(await asked(root)).toBeNull(); // the request's own root passes the same guard
    expect(await events(cr.id)).toHaveLength(1);
  });

  it("two Owner pricing requests on one change request with different keys, fired together: one version, one priced event, the other 409 change_request_closed", async () => {
    const job = await executedAt(w, "10000.00");
    const cr = await submit(job);
    const versions = () => count("select count(*) as n from estimate_version where project_id = $1 and amends_id is not null", [job.projectId]);
    const [a, b] = await Promise.all([
      price(w.ownerA, job, cr.id, { idempotencyKey: key("race-a") }),
      price(w.ownerA, job, cr.id, { idempotencyKey: key("race-b") }),
    ]);
    const statuses = [a.status, b.status].sort();
    expect(statuses, JSON.stringify([a.body, b.body])).toEqual([201, 409]);
    const won = a.status === 201 ? a : b;
    const lost = a.status === 201 ? b : a;
    expect(lost.body.error).toBe("change_request_closed");
    expect(await versions()).toBe(1);
    expect(await count("select count(*) as n from change_order where project_id = $1", [job.projectId])).toBe(1);
    expect(await count("select count(*) as n from change_request_event where change_request_id = $1 and kind = 'priced'", [cr.id])).toBe(1);
    expect(await events(cr.id)).toEqual([{ kind: "submitted", version_id: null }, { kind: "priced", version_id: won.body.version.id }]);
  });

  it("the General contractor reads {versionId, state} and no amount after pricing, and is refused on pricing, approve, accept, deliveries and the changed-price list", async () => {
    const job = await executedAt(w, "10000.00");
    const cr = await submit(job);
    expect((await w.request(gc, "GET", url(job.projectId))).body.changeRequests[0].price).toBe("unknown");
    const versionId = await priced(job, cr.id);
    const read = await w.request(gc, "GET", url(job.projectId));
    expect(read.status).toBe(200);
    const mine = read.body.changeRequests.find((x: { id: string }) => x.id === cr.id);
    expect(mine.price).toEqual({ versionId, state: "draft" });
    expect(keysOf(read.body).filter((k) => /total|amount|cents$|contract|customer|margin|overhead/i.test(k.replace("costCents", "")))).toEqual([]);
    expect(JSON.stringify(read.body)).not.toMatch(/11200|1120000|1200\.00/);

    const priceTry = await price(gc, job, cr.id);
    expect(priceTry.status).toBe(403);
    const gcApprove = await w.request(gc, "POST", `/api/quote-versions/${versionId}/approve`, { revision: 1, snapshotSha256: "0".repeat(64), idempotencyKey: key("gc") });
    expect(gcApprove.status).toBe(403);
    expect((await acceptChangeApi(w, versionId, null, {}, gc)).status).toBe(403);
    const delivery = await w.request(gc, "POST", "/api/deliveries", {
      idempotencyKey: key("gcdel").padEnd(12, "x"), mode: "manual", purpose: "quote", versionId, recipients: [{ projectContactId: job.owner.projectContactId, channel: "in_person" }],
    });
    expect(delivery.status).toBe(403);
    expect((await w.request(gc, "GET", `/api/quote-versions/${versionId}/changed-prices`)).status).toBe(403);
  });

  it("a change order's life end to end: the General contractor submits, the Owner prices, approves, and it is accepted on a returned signed file", async () => {
    const job = await executedAt(w, "10000.00");
    const cr = await submit(job);
    // Unpriced: no version, price reads unknown, nothing to approve.
    expect(await count("select count(*) as n from change_order where project_id = $1", [job.projectId])).toBe(0);
    expect((await w.request(w.ownerA, "GET", url(job.projectId))).body.changeRequests[0].price).toBe("unknown");
    expect((await w.request(w.ownerA, "POST", `/api/quote-versions/${cr.id}/approve`, { revision: 1, snapshotSha256: "0".repeat(64), idempotencyKey: key("none") })).status).toBe(404);
    const versionId = await priced(job, cr.id);
    const approved = await approveChange(w, versionId);
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    const fileId = await uploadedChangeReturn(w, versionId);
    const accepted = await acceptChangeApi(w, versionId, fileId);
    expect(accepted.status, JSON.stringify(accepted.body)).toBe(200);
    const after = await w.request(gc, "GET", url(job.projectId));
    expect(after.body.changeRequests.find((x: { id: string }) => x.id === cr.id).price).toEqual({ versionId, state: "accepted" });
    expect(await count("select count(*) as n from change_order where project_id = $1", [job.projectId])).toBe(1);
  });

  it("P-84: the changed-price list names a typed price with its id, who and when, and reads the default sentence when every price is a default", async () => {
    const job = await executedAt(w, "10000.00");
    const typed = await priced(job, (await submit(job)).id);
    const list = await w.request(w.ownerA, "GET", `/api/quote-versions/${typed}/changed-prices`);
    expect(list.status, JSON.stringify(list.body)).toBe(200);
    expect(list.body.everyPriceIsADefault).toBe(false);
    expect(list.body.sentence).toBeNull();
    expect(list.body.changedPrices).toEqual([expect.objectContaining({ id: "PRC-11", value: "$11200.00", isCost: false, amountHidden: false })]);
    expect(list.body.changedPrices[0].at).toEqual(expect.any(String));

    const job2 = await executedAt(w, "10000.00");
    const cr2 = await submit(job2);
    const direct = await price(w.ownerA, job2, cr2.id, {}, "scope", CASH);
    expect(direct.status, JSON.stringify(direct.body)).toBe(201);
    const none = await w.request(w.ownerA, "GET", `/api/quote-versions/${direct.body.version.id}/changed-prices`);
    expect(none.status).toBe(200);
    expect(none.body).toMatchObject({ changedPrices: [], everyPriceIsADefault: true, sentence: "Every price on this version is a default." });
    expect((await w.request(w.ownerA, "GET", "/api/quote-versions/00000000-0000-4000-8000-000000000000/changed-prices")).status).toBe(404);
  });

  it("notices: a submitted request tells the Owner and Admins, never the submitter; returned and priced tell the author; none holds an amount", async () => {
    const job = await executedAt(w, "10000.00");
    const cr = await submit(job);
    const told = (await notices("change_request_submitted", cr.id)).map((n) => n.membership_id).sort();
    expect(told).toEqual([w.ownerA.membershipId, admin.membershipId].sort());
    // An Admin who submits is not told of it; the Owner is.
    const own = await submit(job, admin);
    expect((await notices("change_request_submitted", own.id)).map((n) => n.membership_id)).toEqual([w.ownerA.membershipId]);

    expect((await w.request(w.ownerA, "POST", `/api/change-requests/${cr.id}/return`, { reason: "Add the photo first." })).status).toBe(200);
    expect((await notices("change_request_returned", cr.id)).map((n) => n.membership_id)).toEqual([gc.membershipId]);

    const cr2 = await submit(job);
    await priced(job, cr2.id);
    const pricedNotices = await notices("change_request_priced", cr2.id);
    expect(pricedNotices.map((n) => n.membership_id)).toEqual([gc.membershipId]);
    // An Owner's own request priced by the Owner tells no one.
    const mineToo = await submit(job, w.ownerA);
    const head = (await w.pool.query("select id from estimate_version where project_id = $1 order by created_at desc limit 1", [job.projectId])).rows[0].id;
    const p = await price(w.ownerA, job, mineToo.id, { expectedHeadVersionId: head });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    expect(await notices("change_request_priced", mineToo.id)).toEqual([]);

    const all = (await w.pool.query<{ payload: unknown }>("select payload from notification where kind like 'change_request_%'")).rows;
    expect(all.length).toBeGreaterThan(0);
    for (const n of all) {
      expect(Object.keys(n.payload as object).sort()).toEqual(["jobNumber", "projectId"]);
      expect(JSON.stringify(n.payload)).not.toMatch(/\d{4,}\.\d\d|amount|cents|total/i);
    }
  });

  it("a request fingerprint without a changeRequestId is the one it always had: the same plain request replays under its own key", async () => {
    const job = await executedAt(w, "10000.00");
    const body = { idempotencyKey: key("plain"), pricing: TYPED, expectedHeadVersionId: job.versionId, changeOrder: { kind: "scope", reason: "Synthetic.", midInstall: false } };
    const a = await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/quote-versions`, body);
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    const b = await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/quote-versions`, body);
    expect([b.status, b.body.version.id]).toEqual([200, a.body.version.id]);
    // The same key with a request that now names a change request is a different request.
    const cr = await submit(job);
    const c = await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/quote-versions`, { ...body, changeOrder: { ...body.changeOrder, changeRequestId: cr.id } });
    expect([c.status, c.body.error]).toEqual([409, "key_reused"]);
  });
});
