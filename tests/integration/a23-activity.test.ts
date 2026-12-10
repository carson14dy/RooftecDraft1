import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";
import { executedAt, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";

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

  it("a repeat update into a state (before and after both hold it) gives no second row; the change into it gives exactly one", async () => {
    const ids = async () => rowsOf(await activity(w.ownerA, "?filter=all&limit=100")).map((x) => x.id);
    const cases: Array<[string, string, string, string]> = [
      ["estimate_version", "state", "approved", "draft"],
      ["agreement", "state", "executed", "approved"],
      ["agreement", "state", "voided", "executed"],
      ["agreement", "state", "cancelled", "approved"],
      ["delivery", "status", "sent", "queued"],
      ["delivery", "status", "handed", "queued"],
    ];
    for (const [table, col, into, from] of cases) {
      const changed = await event(table, "update", { project_id: own, [col]: from, number: 3 }, { project_id: own, [col]: into, number: 3 });
      const repeat = await event(table, "update", { project_id: own, [col]: into, number: 3, hold: false }, { project_id: own, [col]: into, number: 3, hold: true });
      const seen = await ids();
      expect(seen, `${table} into ${into}`).toContain(changed);
      expect(seen, `${table} repeat ${into}`).not.toContain(repeat);
    }
  });

  it("with two General contractors, each still reads customer, team and money rows on a job not assigned to him (reads are not writes; no amount)", async () => {
    await w.addMember(w.companyA, "general_contractor", "gc2@company-a.test");
    expect((await w.pool.query("select count(*)::int n from project_gc_assignment where ended_at is null")).rows[0].n).toBe(0);
    const r = await activity(gc, "?filter=all");
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const jobs = (kind: string) => rowsOf(r).filter((x) => x.kind === kind).map((x) => x.jobNumber);
    expect(jobs("money")).toEqual(expect.arrayContaining([ownNo, theirsNo]));
    expect(jobs("cust")).toContain(ownNo);
    expect(jobs("team")).toContain(theirsNo);
    expect(rowsOf(r).some((x) => x.kind === "appr" || x.kind === "paper")).toBe(false);
    expect(JSON.stringify(r.body)).not.toMatch(/amount/i);
    for (const t of AMOUNT_TEXTS) expect(JSON.stringify(r.body)).not.toContain(t);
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

    // A delivery in the failed state, seeded as the table's owner with the triggers off (the real path needs a whole quote, link and hand-over).
    const failedDelivery = async (projectId: string, by: string, reason = "the mail bounced"): Promise<string> => {
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        await c.query("set local session_replication_role = replica");
        const id = (await c.query(
          `insert into delivery (company_id, project_id, version_id, purpose, channel, capability_mode, project_contact_id, recipient_snapshot, files, message_text, message_sha256,
             link_id, status, failed_reason, idempotency_key, request_sha256, created_by, created_xact, approved_by, approved_at, handed_by, handed_at, outcome_by, outcome_at)
           values ($1, $2, gen_random_uuid(), 'quote', 'in_person', 'manual', gen_random_uuid(), '-', '[{}]', 'x', encode(sha256(convert_to('x', 'UTF8')), 'hex'),
             gen_random_uuid(), 'failed', $4, 'a23-' || gen_random_uuid()::text, repeat('0', 64), $3, 0, $3, now(), $3, now(), $3, now()) returning id`,
          [w.companyA, projectId, by, reason],
        )).rows[0].id as string;
        await c.query("commit");
        return id;
      } catch (error) {
        await c.query("rollback");
        throw error;
      } finally {
        c.release();
      }
    };

    it("a failed hand-over is listed for its creator and the Owner, and not for another member", async () => {
      const id = await failedDelivery(own, pm.userId);
      const mineRow = rowsOf(await needs(pm)).find((x) => x.id === id)!;
      expect(mineRow).toMatchObject({ kind: "needs", code: "app.needs-delivery-failed", jobNumber: ownNo, projectId: own, params: { job: ownNo, reason: "the mail bounced" } });
      expect(rowsOf(await needs(w.ownerA)).map((x) => x.id)).toContain(id);
      for (const m of [w.estimatorA, gc]) expect(rowsOf(await needs(m)).map((x) => x.id), m.email).not.toContain(id);
    });

    it("a member without project.read gets no job on a needs item", async () => {
      const mine = await photo(own, w.estimatorA.userId);
      expect((await setPipeline("none")).status).toBe(201);
      try {
        const row = rowsOf(await needs(w.estimatorA)).find((x) => x.id === mine);
        expect(row, "the member's own pending photo is still listed").toBeDefined();
        expect(row).toMatchObject({ code: "app.needs-photo-pending", jobNumber: null, projectId: null });
        expect(row!.params.job).toBeNull();
        expect(JSON.stringify(row)).not.toContain(ownNo);
      } finally {
        expect((await setPipeline("full")).status).toBe(201);
      }
    });

    it("a pending photo and a failed hand-over on a soft-deleted job are not listed", async () => {
      const gone = (await newProject(w, w.ownerA, "4 Activity Test Ln")).projectId;
      const p = await photo(gone, pm.userId);
      const d = await failedDelivery(gone, pm.userId);
      const ids = async () => rowsOf(await needs(w.ownerA)).map((x) => x.id);
      expect(await ids()).toEqual(expect.arrayContaining([p, d]));
      await w.pool.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [gone, w.ownerA.userId]);
      expect(rowsOf(await needs(pm)).map((x) => x.id)).not.toContain(p);
      expect(await ids()).not.toContain(p);
      expect(await ids()).not.toContain(d);
    });

    it("needs lists say when they stop at 200", async () => {
      expect((await needs(w.ownerA)).body.truncated).toBe(false);
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        await c.query("set local session_replication_role = replica");
        await c.query(
          `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256)
           select gen_random_uuid(), $1, $2, 'before_work', $3, now(), 'image/jpeg', 100, repeat('b', 64) from generate_series(1, 205)`,
          [w.companyA, own, pm.userId],
        );
        await c.query("commit");
      } catch (error) {
        await c.query("rollback");
        throw error;
      } finally {
        c.release();
      }
      try {
        const r = await needs(w.ownerA);
        expect(r.body.truncated).toBe(true);
        expect(rowsOf(r).filter((x) => x.code === "app.needs-photo-pending")).toHaveLength(200);
      } finally {
        const c = await w.pool.connect(); // photo is append-only: the seeded rows go with the triggers off
        try {
          await c.query("begin");
          await c.query("set local session_replication_role = replica");
          await c.query("delete from photo where sha256 = repeat('b', 64)");
          await c.query("commit");
        } finally {
          c.release();
        }
      }
    });

    const backupRun = (status: string, minutesAgo: number, secondCopy: string | null = null, reason: string | null = null) =>
      w.pool.query(
        "insert into backup_run (started_at, finished_at, status, second_copy, reason) values (now() - make_interval(mins => $1::int), now() - make_interval(mins => $1::int - 1), $2, $3, $4)",
        [minutesAgo, status, secondCopy, reason],
      );
    const backupRows = async (m: Member) => rowsOf(await needs(m)).filter((x) => x.code === "app.needs-backup-failed");

    it("a failed backup run is listed for the Owner only", async () => {
      await w.pool.query("delete from backup_run");
      await backupRun("failed", 0, null, "the disk was full");
      expect((await backupRows(w.ownerA))[0]).toMatchObject({ kind: "needs", params: { reason: "the disk was full" }, jobNumber: null });
      for (const m of [pm, w.estimatorA, gc]) expect(await backupRows(m), m.email).toEqual([]);
    });

    it("an older failed backup run that a newer run passed is not listed", async () => {
      await w.pool.query("delete from backup_run");
      await backupRun("failed", 120, null, "the disk was full");
      await backupRun("ok", 60, "ok");
      expect(await backupRows(w.ownerA)).toEqual([]);
    });

    it("the newest run whose second copy failed (which fails the run, 034) is listed for the Owner only", async () => {
      await w.pool.query("delete from backup_run");
      await backupRun("ok", 120, "ok");
      await backupRun("failed", 60, "failed", "the second copy failed its check");
      const rows = await backupRows(w.ownerA);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ kind: "needs", jobNumber: null, projectId: null });
      for (const m of [pm, w.estimatorA, gc]) expect(await backupRows(m), m.email).toEqual([]);
      await w.pool.query("delete from backup_run");
    });
  });
  it("every answer holds today, the zone and what the viewer may use; the filters follow the role and a stored Tools level", async () => {
    const setTools = (level: string) => w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "tools", level });
    const frame = async (m: Member, query = "") => (await activity(m, query)).body;
    const o = await frame(w.ownerA);
    expect(o.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(o.timeZone).toEqual(expect.stringMatching(/\S\/\S/));
    expect(o.can).toEqual({ money: true, audit: true, filters: ["all", "customers", "team", "approvals", "paperwork", "money", "needs"] });
    expect((await frame(w.ownerA, "?filter=needs")).can).toEqual(o.can); // needs and audit answers hold the frame too
    expect((await frame(w.ownerA, "?filter=audit")).timeZone).toBe(o.timeZone);
    expect((await frame(pm)).can).toMatchObject({ money: false, audit: false }); // the Project manager holds no payment.read
    expect((await frame(pm)).can.filters).toEqual(["all", "customers", "team", "approvals", "paperwork", "needs"]);
    const s = await frame(w.estimatorA);
    expect(s.can).toEqual({ money: false, audit: false, filters: ["all", "customers", "team", "approvals", "paperwork", "needs"] });
    const g = await frame(gc);
    expect(g.can.audit).toBe(false);
    expect(g.can.filters).not.toContain("approvals");
    expect(g.can.filters).not.toContain("paperwork");
    expect(g.can.filters).toEqual(expect.arrayContaining(["all", "customers", "team", "needs"]));
    expect(g.can.filters).not.toContain("audit");
    // a stored Tools level of Read still reads the feed; None closes the route
    try {
      expect((await setTools("read")).status).toBe(201);
      expect((await frame(w.estimatorA)).can.filters).toContain("all");
      expect((await setTools("none")).status).toBe(201);
      expect((await activity(w.estimatorA)).status).toBe(403);
    } finally {
      expect((await setTools("full")).status).toBe(201);
    }
    // a stored Pipeline of None removes project.read: no job filters
    try {
      expect((await setPipeline("none")).status).toBe(201);
      expect((await frame(w.estimatorA)).can.filters).toEqual(["all", "team", "needs"]);
    } finally {
      expect((await setPipeline("full")).status).toBe(201);
    }
  });
});

describe.skipIf(!hasDatabase)("A23: the Activity feed over a payment the real audit trigger wrote", () => {
  let w: World;
  let gabe: Member; // Sales, sold the job
  let eli: Member; // Sales, did not
  let projectId: string;
  const activity = (m: Member, query = "") => w.request(m, "GET", `/api/tools/activity${query}`);

  beforeAll(async () => {
    w = await paymentApiWorld("a23pay");
    gabe = await w.addMember(w.companyA, "estimator", "gabe@company-a.test");
    eli = await w.addMember(w.companyA, "estimator", "eli@company-a.test");
    const job = await executedAt(w, "10000.00");
    projectId = job.projectId;
    await w.pool.query("update project set sold_by = $2, accountable_user_id = $2 where id = $1", [projectId, gabe.userId]);
    expect((await postSchedule(w, job.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    const paid = await pay(w, job.agreementId, settled("3000.00", "deposit", await today(w)));
    expect(paid.status, JSON.stringify(paid.body)).toBe(201);
  }, 240_000);
  afterAll(async () => {
    await w?.close();
  });

  it("the Owner gets the money row with amountCents and the actor's name; the seller gets it with no amount; another seller gets no money row", async () => {
    const audited = (await w.pool.query("select actor_user_id, after ->> 'amount_cents' as amount, after ->> 'project_id' as project_id, after ->> 'kind' as kind from audit_event where table_name = 'payment_event' and action = 'insert'")).rows;
    expect(audited).toEqual([{ actor_user_id: w.ownerA.userId, amount: "300000", project_id: projectId, kind: "settled" }]);

    const owner = await activity(w.ownerA, "?filter=money");
    expect(owner.status, JSON.stringify(owner.body)).toBe(200);
    expect(owner.body.rows).toHaveLength(1);
    expect(owner.body.rows[0]).toMatchObject({ kind: "money", code: "app.activity-payment-settled", projectId, amountCents: 300_000 });
    expect(owner.body.rows[0].actorName).toEqual(expect.stringMatching(/\S/));

    const seller = await activity(gabe, "?filter=all");
    expect(seller.status, JSON.stringify(seller.body)).toBe(200);
    const money = (seller.body.rows as Array<Record<string, any>>).filter((r) => r.kind === "money");
    expect(money).toHaveLength(1);
    expect(money[0]).toMatchObject({ code: "app.activity-payment-settled", projectId });
    expect(JSON.stringify(seller.body)).not.toMatch(/amount|300000|3000\.00|3,000/i);

    const other = await activity(eli, "?filter=all");
    expect(other.status).toBe(200);
    expect((other.body.rows as Array<Record<string, any>>).filter((r) => r.kind === "money")).toEqual([]);
    expect(JSON.stringify(other.body)).not.toMatch(/amount|300000/i); // team rows are every reader's; nothing of the payment
  });
});
