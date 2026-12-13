import { strFromU8, unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { attemptWithMessage, approvedProject } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, paymentApiWorld, type ExecutedAt } from "./payment-api-helpers";
import { key } from "./quote-helpers";
import { preparedChange } from "./t15-api-helpers";

// A36b PR 1, "the record" (brief docs/briefs/a36b-change-orders.md; migration 107): the change request holds scope, quantities and costs and no price.
// Every value is synthetic. Rows of the brief's acceptance table that belong to this PR: no price or total in a read; refused without the executed
// agreement (route and database); append-only with its event order; Sales, the Project manager and Crew refused (route and database); the General
// contractor submits under the count rule; costs withheld without cost visibility; another company 404; idempotent; both tables in the export.

const LINE = { text: "Replace two sheets of soft decking", quantity: 2, unit: "sheets", costCents: 8400 };
const UNKNOWN_LINE = { text: "Extra layer found under the field", quantity: null, unit: null, costCents: null };

describe.skipIf(!hasDatabase)("A36b PR 1: the change request", () => {
  let w: World;
  let gc: Member;
  let gcB: Member;
  let pm: Member;
  let sales: Member;
  let salesGrant: Member;
  let admin: Member;
  let jobA: ExecutedAt;
  let jobB: ExecutedAt;
  let unexecuted: { projectId: string; versionId: string };

  const url = (pid: string, tail = "change-requests") => `/api/projects/${pid}/${tail}`;
  const body = (over: Record<string, unknown> = {}) => ({ idempotencyKey: key("cr"), kind: "scope", reason: "Synthetic: the customer wants a skylight flashed.", lines: [LINE], ...over });
  const submit = (m: Member, pid: string, over: Record<string, unknown> = {}) => w.request(m, "POST", url(pid), body(over));
  const as = <T>(m: Member, fn: (c: import("pg").PoolClient) => Promise<T>) => withTenant(w.requests, { companyId: w.companyA, userId: m.userId }, fn);
  const count = async (sql: string, p: unknown[] = []) => Number((await w.pool.query<{ n: string }>(sql, p)).rows[0]!.n);
  const insertRequest = (c: import("pg").PoolClient, pid: string, rootId: string, over: { kind?: string; hidden?: string | null; lines?: unknown } = {}) =>
    c.query<{ id: string }>(
      `insert into change_request (company_id, project_id, root_version_id, kind, reason, mid_install, hidden_condition_id, lines, idempotency_key, request_sha256)
       values (app_company_id(), $1, $2, $3, 'Synthetic', false, $4, $5::jsonb, $6, $7) returning id`,
      [pid, rootId, over.kind ?? "scope", over.hidden ?? null, JSON.stringify(over.lines ?? [UNKNOWN_LINE]), key("sql"), "a".repeat(64)],
    );
  const insertEvent = (c: import("pg").PoolClient, pid: string, requestId: string, kind: string, extra: { reason?: string; versionId?: string } = {}) =>
    c.query("insert into change_request_event (company_id, project_id, change_request_id, kind, reason, version_id) values (app_company_id(), $1, $2, $3, $4, $5)", [pid, requestId, kind, extra.reason ?? null, extra.versionId ?? null]);
  const keysOf = (value: unknown, out: string[] = []): string[] => {
    if (Array.isArray(value)) value.forEach((v) => keysOf(v, out));
    else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) { out.push(k); keysOf(v, out); }
    return out;
  };
  const made = async (pid: string, m: Member = w.ownerA, over: Record<string, unknown> = {}) => {
    const r = await submit(m, pid, over);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    return r.body.changeRequest as { id: string; lines: Array<Record<string, unknown>>; status: string; price: unknown };
  };

  beforeAll(async () => {
    w = await paymentApiWorld("a36b");
    admin = await w.addMember(w.companyA, "owner_admin", "admin@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    sales = await w.addMember(w.companyA, "estimator", "sales@company-a.test");
    salesGrant = await w.addMember(w.companyA, "estimator", "sales-grant@company-a.test");
    await w.pool.query("update membership set internal_cost_grant = true where id = $1", [salesGrant.membershipId]);
    jobA = await executedAt(w, "10000.00");
    jobB = await executedAt(w, "12000.00");
    const u = await approvedProject(w, false);
    unexecuted = { projectId: u.projectId, versionId: u.versionId };
  }, 300_000);
  afterAll(async () => w?.close());

  it("a read carries no price and no total: price reads unknown, an unknown quantity or cost stays null and never 0", async () => {
    const cr = await made(jobA.projectId, w.ownerA, { lines: [LINE, UNKNOWN_LINE] });
    expect(cr.status).toBe("open");
    expect(cr.price).toBe("unknown");
    expect(cr.lines[1]).toEqual({ text: UNKNOWN_LINE.text, quantity: null, unit: null, costCents: null });
    for (const m of [w.ownerA, gc, pm, sales]) {
      const r = await w.request(m, "GET", url(jobA.projectId));
      expect(r.status, `${m.email}: ${JSON.stringify(r.body)}`).toBe(200);
      const found = r.body.changeRequests.find((x: { id: string }) => x.id === cr.id);
      expect(found.price).toBe("unknown");
      expect(keysOf(r.body).filter((k) => /total|amount|contract|customer|margin|overhead|deposit/i.test(k)), m.email).toEqual([]);
      expect(JSON.stringify(r.body)).not.toMatch(/\$\s?\d/);
    }
    // The submit takes no price field: it is refused, not ignored.
    for (const field of ["price", "total", "totalCents", "amount"]) {
      const r = await submit(w.ownerA, jobA.projectId, { [field]: "100.00" });
      expect([r.status, r.body.error], field).toEqual([400, "invalid"]);
    }
    const bad = await submit(w.ownerA, jobA.projectId, { lines: [{ text: "x", quantity: 0, unit: "sheets" }] });
    expect(bad.status).toBe(400);
    const priceLine = await submit(w.ownerA, jobA.projectId, { lines: [{ text: "x", price: 5 }] });
    expect(priceLine.status).toBe(400);
  });

  it("is refused without the executed agreement of its root: the route answers 409, and so does the database", async () => {
    const r = await submit(w.ownerA, unexecuted.projectId);
    expect([r.status, r.body.error]).toEqual([409, "change_needs_executed_agreement"]);
    expect(await count("select count(*) as n from change_request where project_id = $1", [unexecuted.projectId])).toBe(0);
    const sql = await as(admin, (c) => attemptWithMessage(c, () => insertRequest(c, unexecuted.projectId, unexecuted.versionId)));
    expect(sql).toMatch(/^RT409: change_needs_executed_agreement/);
    // a root of another job is refused whatever the agreement
    const other = await as(admin, (c) => attemptWithMessage(c, () => insertRequest(c, jobB.projectId, jobA.versionId)));
    expect(other).toMatch(/^23503: a change request names a quote version of its own job/);
  });

  it("is never changed or deleted, only followed by an event; the event order is kept by the database", async () => {
    const cr = await made(jobA.projectId);
    for (const sql of [
      "update change_request set reason = 'edited' where id = $1",
      "delete from change_request where id = $1",
      "update change_request_event set reason = 'edited' where change_request_id = $1",
      "delete from change_request_event where change_request_id = $1",
    ]) await expect(w.pool.query(sql, [cr.id]), sql).rejects.toThrow(/append-only/);
    await expect(w.pool.query("truncate change_request, change_request_event")).rejects.toThrow(/append-only/);
    await expect(w.pool.query("truncate change_request_event")).rejects.toThrow(/append-only/);
    expect(await count("select count(*) as n from change_request_event where change_request_id = $1", [cr.id])).toBe(1);

    await as(w.ownerA, async (c) => {
      // a second submitted event, and an event before any submitted one
      expect(await attemptWithMessage(c, () => insertEvent(c, jobA.projectId, cr.id, "submitted"))).toMatch(/^42501: a request is submitted in its own transaction/);
      expect(await attemptWithMessage(c, async () => {
        const made2 = await insertRequest(c, jobA.projectId, jobA.versionId);
        await insertEvent(c, jobA.projectId, made2.rows[0]!.id, "returned", { reason: "Synthetic" });
      })).toMatch(/^RT409: change_request_order: the first event of a request is submitted/);
      // returned needs its reason, and only a priced event names a version
      expect(await attemptWithMessage(c, () => insertEvent(c, jobA.projectId, cr.id, "returned"))).toMatch(/change_request_event_reason/);
      expect(await attemptWithMessage(c, () => insertEvent(c, jobA.projectId, cr.id, "priced"))).toMatch(/^23503: a priced event names a change-order version/);
      expect(await attemptWithMessage(c, () => insertEvent(c, jobA.projectId, cr.id, "withdrawn", { versionId: jobA.versionId }))).toMatch(/change_request_event_version/);
      // a priced event names a change-order version: not the contract's own version, not a change of another job
      expect(await attemptWithMessage(c, () => insertEvent(c, jobA.projectId, cr.id, "priced", { versionId: jobA.versionId }))).toMatch(/^23503: a priced event names a change-order version/);
    });
    // a request commits only with its submitted event
    await expect(as(admin, (c) => insertRequest(c, jobA.projectId, jobA.versionId))).rejects.toThrow(/change_request_unsubmitted/);

    // nothing follows returned or withdrawn
    const returned = await made(jobA.projectId);
    const ret = await w.request(w.ownerA, "POST", `/api/change-requests/${returned.id}/return`, { reason: "Synthetic: needs measurements first." });
    expect([ret.status, ret.body.changeRequest.status]).toEqual([200, "returned"]);
    await as(admin, async (c) => {
      expect(await attemptWithMessage(c, () => insertEvent(c, jobA.projectId, returned.id, "withdrawn"))).toMatch(/^RT409: change_request_closed/);
    });
    // priced: one change-order version, once, of the same job and root; then nothing follows
    const priceable = await made(jobA.projectId);
    const change = await preparedChange(w, w.ownerA, jobA.projectId);
    const otherJob = await preparedChange(w, w.ownerA, jobB.projectId);
    await as(admin, async (c) => {
      expect(await attemptWithMessage(c, () => insertEvent(c, jobA.projectId, priceable.id, "priced", { versionId: otherJob.version.id }))).toMatch(/^23514: a priced event names a change of its request's job and root/);
    });
    await as(admin, (c) => insertEvent(c, jobA.projectId, priceable.id, "priced", { versionId: change.version.id }));
    await as(admin, async (c) => {
      expect(await attemptWithMessage(c, () => insertEvent(c, jobA.projectId, priceable.id, "priced", { versionId: change.version.id }))).toMatch(/^RT409: change_request_closed/);
      expect(await attemptWithMessage(c, () => insertEvent(c, jobA.projectId, priceable.id, "withdrawn"))).toMatch(/^RT409: change_request_closed/);
    });
    const read = await w.request(w.ownerA, "GET", url(jobA.projectId));
    const priced = read.body.changeRequests.find((x: { id: string }) => x.id === priceable.id);
    expect(priced.status).toBe("priced");
    expect(priced.price).toEqual({ versionId: change.version.id, state: "draft" });
    const again = await w.request(w.ownerA, "POST", `/api/change-requests/${priceable.id}/withdraw`, {});
    expect([again.status, again.body.error]).toEqual([409, "change_request_closed"]);
  });

  it("Sales, a Project manager and Crew cannot write one: 403 on every route, and the database refuses them", async () => {
    const cr = await made(jobA.projectId);
    for (const m of [sales, salesGrant, pm, w.crewA]) {
      expect((await submit(m, jobA.projectId)).status, m.email).toBe(403);
      expect((await w.request(m, "POST", `/api/change-requests/${cr.id}/return`, { reason: "No" })).status, m.email).toBe(403);
      expect((await w.request(m, "POST", `/api/change-requests/${cr.id}/withdraw`, {})).status, m.email).toBe(403);
      const sql = await as(m, (c) => attemptWithMessage(c, () => insertRequest(c, jobA.projectId, jobA.versionId)));
      expect(sql, m.email).toMatch(/^42501: only an active Owner\/Admin or General contractor submits a change request/);
    }
    expect((await w.request(w.crewA, "GET", url(jobA.projectId))).status).toBe(403);
    // a General contractor may not return a request; the Owner may
    expect((await w.request(gc, "POST", `/api/change-requests/${cr.id}/return`, { reason: "No" })).status).toBe(403);
    expect(await as(gc, (c) => attemptWithMessage(c, () => insertEvent(c, jobA.projectId, cr.id, "returned", { reason: "No" })))).toMatch(/^42501: only an active Owner\/Admin returns or prices/);
    expect(await count("select count(*) as n from change_request_event where change_request_id = $1 and kind <> 'submitted'", [cr.id])).toBe(0);
  });

  it("the General contractor submits scope, quantities and costs on his job and withdraws his own", async () => {
    const cr = await made(jobA.projectId, gc, { kind: "scope" });
    expect(cr.lines[0]).toMatchObject({ quantity: 2, unit: "sheets", costCents: "8400" });
    const stored = (await w.pool.query("select created_by from change_request where id = $1", [cr.id])).rows[0];
    expect(stored.created_by).toBe(gc.userId);
    const ownersOther = await made(jobA.projectId, w.ownerA);
    expect((await w.request(gc, "POST", `/api/change-requests/${ownersOther.id}/withdraw`, {})).status).toBe(403);
    const mine = await w.request(gc, "POST", `/api/change-requests/${cr.id}/withdraw`, {});
    expect([mine.status, mine.body.changeRequest.status]).toEqual([200, "withdrawn"]);
    // an exact retry of the withdrawal answers the same; nothing else follows
    expect((await w.request(gc, "POST", `/api/change-requests/${cr.id}/withdraw`, {})).status).toBe(200);
    expect(await count("select count(*) as n from change_request_event where change_request_id = $1 and kind = 'withdrawn'", [cr.id])).toBe(1);
    expect((await w.request(w.ownerA, "POST", `/api/change-requests/${cr.id}/return`, { reason: "Too late" })).status).toBe(409);
  });

  it("costs are the company's own: shown to the Owner, the General contractor and a reader with Sees internal costs, withheld (not zero) for the rest", async () => {
    const cr = await made(jobA.projectId, w.ownerA, { lines: [LINE, UNKNOWN_LINE] });
    const lineOf = async (m: Member) => {
      const r = await w.request(m, "GET", url(jobA.projectId));
      expect(r.status, m.email).toBe(200);
      return r.body.changeRequests.find((x: { id: string }) => x.id === cr.id) as { costsWithheld: boolean; lines: Array<Record<string, unknown>> };
    };
    for (const m of [w.ownerA, gc, salesGrant]) {
      const x = await lineOf(m);
      expect([x.costsWithheld, x.lines[0]!.costCents, x.lines[1]!.costCents], m.email).toEqual([false, "8400", null]);
    }
    for (const m of [pm, sales]) {
      const x = await lineOf(m);
      expect(x.costsWithheld, m.email).toBe(true);
      expect(x.lines.map((l) => Object.keys(l).sort()), m.email).toEqual([["quantity", "text", "unit"], ["quantity", "text", "unit"]]);
      expect(x.lines[0]).toMatchObject({ text: LINE.text, quantity: 2, unit: "sheets" });
    }
  });

  it("a hidden-condition request names a hidden condition of the same job", async () => {
    const hidden = async (pid: string) => {
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        await c.query("set local session_replication_role = replica"); // test-only: the report's photo is not the subject here
        const r = await c.query<{ id: string }>("insert into hidden_condition (company_id, project_id, what, sheets, created_by) values ($1, $2, 'soft_decking', 4, $3) returning id", [w.companyA, pid, w.ownerA.userId]);
        await c.query("commit");
        return r.rows[0]!.id;
      } catch (error) {
        await c.query("rollback").catch(() => undefined);
        throw error;
      } finally {
        c.release();
      }
    };
    const onA = await hidden(jobA.projectId);
    const onB = await hidden(jobB.projectId);
    expect((await submit(w.ownerA, jobA.projectId, { kind: "hidden_condition" })).status).toBe(400);
    expect((await submit(w.ownerA, jobA.projectId, { kind: "scope", hiddenConditionId: onA })).status).toBe(400);
    expect((await submit(w.ownerA, jobA.projectId, { kind: "hidden_condition", hiddenConditionId: onB })).status).toBe(404);
    const ok = await submit(w.ownerA, jobA.projectId, { kind: "hidden_condition", hiddenConditionId: onA, lines: [UNKNOWN_LINE] });
    expect([ok.status, ok.body.changeRequest.hiddenConditionId]).toEqual([201, onA]);
    expect(await as(admin, (c) => attemptWithMessage(c, () => insertRequest(c, jobA.projectId, jobA.versionId, { kind: "hidden_condition", hidden: onB })))).toMatch(/^23514: a change request names a hidden condition of its own job/);
  });

  it("another company's requests answer 404; the same key is idempotent for one request and refused for another", async () => {
    const cr = await made(jobA.projectId);
    expect((await w.request(w.ownerB, "GET", url(jobA.projectId))).status).toBe(404);
    expect((await w.request(w.ownerB, "POST", url(jobA.projectId), body())).status).toBe(404);
    expect((await w.request(w.ownerB, "POST", `/api/change-requests/${cr.id}/return`, { reason: "Not yours" })).status).toBe(404);
    expect((await w.request(w.ownerB, "POST", `/api/change-requests/${cr.id}/withdraw`, {})).status).toBe(404);
    expect(await count("select count(*) as n from change_request_event where change_request_id = $1", [cr.id])).toBe(1);

    const payload = body({ lines: [UNKNOWN_LINE] });
    const first = await w.request(w.ownerA, "POST", url(jobA.projectId), payload);
    const retry = await w.request(w.ownerA, "POST", url(jobA.projectId), payload);
    expect([first.status, retry.status]).toEqual([201, 200]);
    expect(retry.body.changeRequest.id).toBe(first.body.changeRequest.id);
    expect(await count("select count(*) as n from change_request where idempotency_key = $1", [payload.idempotencyKey])).toBe(1);
    expect(await count("select count(*) as n from change_request_event where change_request_id = $1", [first.body.changeRequest.id])).toBe(1);
    const changed = await w.request(w.ownerA, "POST", url(jobA.projectId), { ...payload, reason: "A different ask." });
    expect([changed.status, changed.body.error]).toEqual([409, "key_reused"]);
    const elsewhere = await w.request(w.ownerA, "POST", url(jobB.projectId), payload);
    expect([elsewhere.status, elsewhere.body.error]).toEqual([409, "key_reused"]);
    const stolen = await w.request(gc, "POST", url(jobA.projectId), payload);
    expect([stolen.status, stolen.body.error]).toEqual([409, "key_reused"]);
  });

  it("the company's export carries both tables, every column", async () => {
    const res = await fetch(`${w.baseURL}/api/exports`, { method: "POST", headers: { cookie: w.ownerA.cookie, origin: w.baseURL } });
    expect(res.status).toBe(200);
    const files = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const manifest = JSON.parse(strFromU8(files["manifest.json"]!));
    for (const [table, header, rows] of [
      ["change_request", ["id", "company_id", "project_id", "root_version_id", "kind", "reason", "mid_install", "hidden_condition_id", "lines", "idempotency_key", "request_sha256", "created_by", "created_at", "created_xact"], await count("select count(*) as n from change_request where company_id = $1", [w.companyA])],
      ["change_request_event", ["id", "company_id", "project_id", "change_request_id", "kind", "reason", "version_id", "actor", "created_at"], await count("select count(*) as n from change_request_event where company_id = $1", [w.companyA])],
    ] as const) {
      const csv = strFromU8(files[`csv/${table}.csv`]!);
      expect(csv.split("\r\n")[0]!.split(","), table).toEqual(header);
      expect(csv.split("\r\n").filter(Boolean).length - 1, table).toBe(rows);
      expect(manifest.files.some((f: { table?: string }) => f.table === table), table).toBe(true);
    }
  });

  it("the count rule: with two General contractors, a job not assigned to him is refused (403 not_assigned), on the route and in the database", async () => {
    gcB = await w.addMember(w.companyA, "general_contractor", "gc-b@company-a.test");
    for (const m of [gc, gcB]) {
      const r = await submit(m, jobB.projectId);
      expect([r.status, r.body.error], m.email).toEqual([403, "not_assigned"]);
      expect((await w.request(m, "GET", url(jobB.projectId))).status, m.email).toBe(403);
      expect(await as(m, (c) => attemptWithMessage(c, () => insertRequest(c, jobB.projectId, jobB.versionId))), m.email).toMatch(/^42501: not_assigned/);
    }
    expect((await w.request(w.ownerA, "POST", `/api/projects/${jobB.projectId}/gc-assignment`, { membershipId: gc.membershipId })).status).toBe(201);
    expect((await submit(gc, jobB.projectId)).status).toBe(201);
    const other = await submit(gcB, jobB.projectId);
    expect([other.status, other.body.error]).toEqual([403, "not_assigned"]);
    // his withdrawal of his own request on a job he no longer holds is refused as well
    const mine = await made(jobB.projectId, gc);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${jobB.projectId}/gc-assignment`, { membershipId: gcB.membershipId })).status).toBeLessThan(300);
    const lost = await w.request(gc, "POST", `/api/change-requests/${mine.id}/withdraw`, {});
    expect([lost.status, lost.body.error]).toEqual([403, "not_assigned"]);
    expect((await w.request(w.ownerA, "POST", `/api/change-requests/${mine.id}/withdraw`, {})).status).toBe(200);
  });
});
