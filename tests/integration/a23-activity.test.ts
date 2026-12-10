import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";

// A23 engine, ticket 2: the Activity feed and the needs-attention queue. Every value is synthetic.

const AMOUNT = 7_654_321; // an amount no other text in an answer can hold by accident
const AMOUNT_TEXTS = ["7654321", "76543.21", "76,543.21"];

describe.skipIf(!hasDatabase)("A23: the Activity feed", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let own: string; // a job Sales sold
  let theirs: string; // a job another seller sold
  let ownNo: string;
  let theirsNo: string;
  const activity = (m: Member | null, query = "") => w.request(m, "GET", `/api/tools/activity${query}`);
  const event = async (table: string, action: "insert" | "update", before: object | null, after: object, actor: string | null = null): Promise<string> =>
    String((await w.pool.query(
      "insert into audit_event (company_id, actor_user_id, action, table_name, record_id, before, after) values ($1, $2, $3, $4, $5, $6, $7) returning id",
      [w.companyA, actor, action, table, randomUUID(), before, after],
    )).rows[0].id);
  const payment = (projectId: string, kind = "settled") => event("payment_event", "insert", null, { project_id: projectId, kind, amount_cents: AMOUNT });
  const rowsOf = (r: { body: any }) => (r.body.rows as Array<Record<string, any>>);
  const num = async (id: string) => `P-${(await w.pool.query("select job_number from project where id = $1", [id])).rows[0].job_number}`;
  const setPipeline = (level: string) => w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "pipeline", level });

  beforeAll(async () => {
    w = await createWorld();
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    own = (await newProject(w, w.ownerA, "1 Activity Test Ln")).projectId; // newProject: sold by the world's Sales member
    theirs = (await newProject(w, w.ownerA, "2 Activity Test Ln")).projectId;
    await w.pool.query("update project set sold_by = $2, accountable_user_id = $2 where id = $1", [theirs, w.ownerA.userId]);
    ownNo = await num(own);
    theirsNo = await num(theirs);
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  it("Sales see a payment row without any amount on their own job, and none on another seller's job; the Owner sees amountCents", async () => {
    await payment(own);
    await payment(theirs);
    const s = await activity(w.estimatorA, "?filter=all");
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    const money = rowsOf(s).filter((r) => r.kind === "money");
    expect(money.map((r) => r.jobNumber)).toEqual([ownNo]);
    expect(money[0]).toMatchObject({ code: "app.activity-payment-settled", params: { job: ownNo }, projectId: own });
    expect(money[0]).not.toHaveProperty("amountCents");
    const text = JSON.stringify(s.body);
    for (const t of AMOUNT_TEXTS) expect(text).not.toContain(t);
    expect(text).not.toMatch(/amount/i);

    const o = rowsOf(await activity(w.ownerA, "?filter=money"));
    expect(o.map((r) => r.jobNumber).sort()).toEqual([ownNo, theirsNo].sort());
    for (const r of o) expect(r.amountCents).toBe(AMOUNT);
    expect(JSON.stringify(o.map((r) => r.params))).not.toMatch(/7654321|amount/i);
  });

  it("the Project manager sees money rows without an amount, on every job", async () => {
    const r = await activity(pm, "?filter=all");
    expect(r.status).toBe(200);
    expect(rowsOf(r).filter((x) => x.kind === "money")).toHaveLength(2);
    for (const t of AMOUNT_TEXTS) expect(JSON.stringify(r.body)).not.toContain(t);
    expect(JSON.stringify(r.body)).not.toMatch(/amount/i);
  });

  it("the General contractor sees money, team and customer rows, never approval or paperwork rows, and is refused the Money and Audit filters; Crew is refused", async () => {
    await event("estimate_version", "update", { project_id: own, state: "draft" }, { project_id: own, state: "approved", number: 2 });
    await event("agreement", "update", { project_id: own, state: "approved" }, { project_id: own, state: "executed" });
    await event("delivery", "update", { project_id: own, status: "queued" }, { project_id: own, status: "sent" });
    await event("project_step_entered", "insert", null, { project_id: theirs, step: "quote" });
    const r = await activity(gc, "?filter=all");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const kinds = new Set(rowsOf(r).map((x) => x.kind));
    expect([...kinds].sort()).toEqual(["cust", "money", "team"]);
    for (const t of AMOUNT_TEXTS) expect(JSON.stringify(r.body)).not.toContain(t);
    expect((await activity(gc, "?filter=approvals")).body.rows).toEqual([]);
    expect((await activity(gc, "?filter=paperwork")).body.rows).toEqual([]);
    expect((await activity(gc, "?filter=money")).status).toBe(403);
    expect((await activity(gc, "?filter=audit")).status).toBe(403);
    expect((await activity(w.crewA)).status).toBe(403);
    expect((await activity(w.crewA, "?filter=needs")).status).toBe(403);
    expect((await activity(null)).status).toBe(401);
    // The Owner sees every kind; the Project manager and Sales see approvals and paperwork on jobs in scope.
    const owner = rowsOf(await activity(w.ownerA));
    expect(new Set(owner.map((x) => x.kind))).toEqual(new Set(["cust", "money", "team", "appr", "paper"]));
    expect(owner.find((x) => x.kind === "appr")).toMatchObject({ code: "app.activity-version-approved", params: { job: ownNo, version: "2" } });
    expect(owner.find((x) => x.kind === "paper")).toMatchObject({ code: "app.activity-agreement-executed" });
    expect(owner.find((x) => x.kind === "cust")).toMatchObject({ code: "app.activity-delivery-sent" });
    expect(owner.find((x) => x.kind === "team")).toMatchObject({ code: "app.activity-step-entered", params: { job: theirsNo, step: "quote" } });
    expect(new Set(rowsOf(await activity(pm)).map((x) => x.kind))).toEqual(new Set(["cust", "money", "team", "appr", "paper"]));
    const sales = rowsOf(await activity(w.estimatorA));
    expect(sales.filter((x) => x.kind !== "team").every((x) => x.jobNumber === ownNo)).toBe(true);
    expect(sales.some((x) => x.kind === "appr")).toBe(true);
  });

  it("each filter gives its own kind; a bad filter, limit or cursor is 400", async () => {
    for (const [f, k] of [["customers", "cust"], ["team", "team"], ["approvals", "appr"], ["paperwork", "paper"], ["money", "money"]] as const) {
      const rows = rowsOf(await activity(w.ownerA, `?filter=${f}`));
      expect(rows.length, f).toBeGreaterThan(0);
      expect(new Set(rows.map((x) => x.kind)), f).toEqual(new Set([k]));
    }
    for (const q of ["?filter=nope", "?limit=0", "?limit=101", "?limit=x", "?before=abc"]) expect((await activity(w.ownerA, q)).status, q).toBe(400);
  });

  it("an unmapped event, and a mapped one whose job cannot be resolved, appear only under Audit, without before or after", async () => {
    const odd = await event("tool_note", "insert", null, { text: "synthetic" });
    const orphan = await event("delivery", "update", { status: "queued" }, { status: "sent" });
    for (const m of [w.ownerA, pm, w.estimatorA, gc]) {
      const ids = rowsOf(await activity(m, "?filter=all")).map((x) => x.id);
      expect(ids, m.email).not.toContain(odd);
      expect(ids, m.email).not.toContain(orphan);
    }
    const a = await activity(w.ownerA, "?filter=audit");
    expect(a.status).toBe(200);
    expect(rowsOf(a).map((x) => x.id)).toEqual(expect.arrayContaining([odd, orphan]));
    for (const x of rowsOf(a)) {
      expect(Object.keys(x).sort()).toEqual(["action", "actor_link_id", "actor_user_id", "at", "id", "record_id", "table_name"]);
    }
    expect(JSON.stringify(a.body)).not.toContain("synthetic");
    expect((await w.request(w.ownerA, "GET", "/api/audit")).status).toBe(200);
  });

  it("150 unmapped events ahead of one mapped event do not hide it from page 1; the cursor pages the audit", async () => {
    const mapped = await event("project_step_entered", "insert", null, { project_id: own, step: "agreement" });
    await w.pool.query(
      "insert into audit_event (company_id, action, table_name, record_id, after) select $1, 'insert', 'tool_note', gen_random_uuid()::text, '{}'::jsonb from generate_series(1, 150)",
      [w.companyA],
    );
    const r = await activity(w.ownerA, "?filter=team&limit=2");
    expect(r.status).toBe(200);
    expect(rowsOf(r)[0]!.id).toBe(mapped);
    expect(rowsOf(r)).toHaveLength(2);
    expect(r.body.nextBefore).toEqual(expect.any(String));
    const page2 = await activity(w.ownerA, `?filter=team&limit=2&before=${r.body.nextBefore}`);
    expect(page2.status).toBe(200);
    expect(rowsOf(page2).every((x) => BigInt(x.id) < BigInt(r.body.nextBefore))).toBe(true);
    const audit1 = await activity(w.ownerA, "?filter=audit&limit=100");
    expect(rowsOf(audit1)).toHaveLength(100);
    const audit2 = await activity(w.ownerA, `?filter=audit&limit=100&before=${audit1.body.nextBefore}`);
    expect(rowsOf(audit2).length).toBeGreaterThan(0);
    expect(BigInt(rowsOf(audit2)[0]!.id)).toBeLessThan(BigInt(audit1.body.nextBefore));
  });

  it("a soft-deleted job's rows are left out, for the Owner too", async () => {
    const gone = (await newProject(w, w.ownerA, "3 Activity Test Ln")).projectId;
    const goneNo = await num(gone);
    await payment(gone);
    await event("project_step_entered", "insert", null, { project_id: gone, step: "quote" });
    const jobsOf = async (m: Member) => rowsOf(await activity(m, "?filter=all&limit=100")).map((x) => x.jobNumber);
    expect(await jobsOf(w.ownerA)).toContain(goneNo);
    await w.pool.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [gone, w.ownerA.userId]);
    for (const m of [w.ownerA, pm, w.estimatorA, gc]) expect(await jobsOf(m), m.email).not.toContain(goneNo);
  });

  it("Sales with a stored Pipeline of None get no job rows", async () => {
    expect(rowsOf(await activity(w.estimatorA)).length).toBeGreaterThan(0);
    expect((await setPipeline("none")).status).toBe(201);
    try {
      const r = await activity(w.estimatorA, "?filter=all");
      expect(r.status).toBe(200);
      expect(r.body.rows).toEqual([]);
    } finally {
      expect((await setPipeline("full")).status).toBe(201);
    }
  });

  describe("needs attention", () => {
    const photo = async (projectId: string, by: string) =>
      (await w.pool.query(
        `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256)
         values (gen_random_uuid(), $1, $2, 'before_work', $3, now(), 'image/jpeg', 100, repeat('a', 64)) returning id`,
        [w.companyA, projectId, by],
      )).rows[0].id as string;
    const needs = (m: Member) => activity(m, "?filter=needs");

    it("a pending photo is listed for its member and the Owner, and not for another member", async () => {
      const mine = await photo(own, pm.userId);
      const sales = await needs(w.estimatorA);
      expect(sales.status, JSON.stringify(sales.body)).toBe(200);
      expect(rowsOf(sales).map((x) => x.id)).not.toContain(mine);
      const p = rowsOf(await needs(pm)).find((x) => x.id === mine)!;
      expect(p).toMatchObject({ kind: "needs", code: "app.needs-photo-pending", jobNumber: ownNo, projectId: own });
      expect(p.params.since).toBe(p.at);
      expect(rowsOf(await needs(w.ownerA)).map((x) => x.id)).toContain(mine);
      expect(rowsOf(await needs(gc)).map((x) => x.id)).not.toContain(mine);
      await w.pool.query("update photo set state = 'synced', synced_at = now(), bytes_received = size_bytes, blob_key = 'k' where id = $1", [mine]).catch(() => undefined);
    });

    it("a failed backup run is listed for the Owner only", async () => {
      await w.pool.query("insert into backup_run (status, finished_at, reason) values ('failed', now(), 'the disk was full')");
      expect(rowsOf(await needs(w.ownerA)).find((x) => x.code === "app.needs-backup-failed")).toMatchObject({ kind: "needs", params: { reason: "the disk was full" }, jobNumber: null });
      for (const m of [pm, w.estimatorA, gc]) expect(rowsOf(await needs(m)).some((x) => x.code === "app.needs-backup-failed"), m.email).toBe(false);
    });
  });
});
