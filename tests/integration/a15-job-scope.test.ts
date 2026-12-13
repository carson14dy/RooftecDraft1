import { createHash, randomUUID } from "node:crypto";

import { JOB_NOT_ASSIGNED } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, type ExecutedAt, invoice, ledger, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// A15 (plan 1.4, 1.4a; FX02 extended): own jobs for Sales, assigned jobs for the General contractor, and the money each role gets.
// Gabe and Eli are Sales, Allen is the Project manager, Jaran is the General contractor; Kai joins as a second General contractor
// later in the file, which changes the job-scope rule from "every job" to "the jobs assigned to him". Every value is synthetic.

describe.skipIf(!hasDatabase)("A15: own jobs, assigned jobs and money by role", () => {
  let w: World;
  let jaran: Member;
  let kai: Member;
  let gabe: Member;
  let eli: Member;
  let allen: Member;
  let gabes: ExecutedAt;
  let elis: ExecutedAt;
  let jarans: ExecutedAt;
  let day = "";
  const get = (m: Member | null, path: string) => w.request(m, "GET", path);
  const post = (m: Member | null, path: string, body?: unknown) => w.request(m, "POST", path, body);
  const sold = (projectId: string, m: Member | null) => w.pool.query("update project set sold_by = $2 where id = $1", [projectId, m?.userId ?? null]);
  const cost = (m: Member, projectId: string, over: Record<string, unknown> = {}) =>
    post(m, `/api/projects/${projectId}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "dump", state: "paid", amount: "25.00", ...over });
  const gcRow = (m: Member) => m.membershipId;
  const jpeg = (size = 600) => {
    const b = Buffer.alloc(size, 7);
    b.set([0xff, 0xd8, 0xff, 0xe0], 0);
    b.set([0xff, 0xd9], size - 2);
    return b;
  };
  const photoMeta = (projectId: string) => {
    const bytes = jpeg();
    return { id: randomUUID(), projectId, stage: "before_work", capturedAt: new Date(Date.now() - 60_000).toISOString(), mime: "image/jpeg", sizeBytes: bytes.length, sha256: createHash("sha256").update(bytes).digest("hex") };
  };

  beforeAll(async () => {
    w = await paymentApiWorld("a15");
    day = await today(w);
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@company-a.test");
    gabe = await w.addMember(w.companyA, "estimator", "gabe@company-a.test");
    eli = await w.addMember(w.companyA, "estimator", "eli@company-a.test");
    allen = await w.addMember(w.companyA, "project_manager", "allen@company-a.test");
    gabes = await executedAt(w, "10000.00");
    elis = await executedAt(w, "12000.00");
    jarans = await executedAt(w, "9000.00");
    await sold(gabes.projectId, gabe);
    await sold(elis.projectId, eli);
    // Money on Gabe's job: a schedule, a deposit with its receipt and an invoice.
    expect((await postSchedule(w, gabes.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    expect((await pay(w, gabes.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
    expect((await invoice(w, gabes.agreementId, "progress")).status).toBe(201);
  }, 240_000);
  afterAll(async () => {
    await w?.close();
  });

  describe("Sales: the amount on a job they sold, none on another", () => {
    it("gives Gabe the quote, the version and the agreement on his job, and the same answers with every amount left out on Eli's (own job: sold or accountable); the customer paper stays refused", async () => {
      const mine = [`/api/projects/${gabes.projectId}/quote`, `/api/quote-versions/${gabes.versionId}`, `/api/projects/${gabes.projectId}/agreement`];
      const theirs = [`/api/projects/${elis.projectId}/quote`, `/api/quote-versions/${elis.versionId}`, `/api/projects/${elis.projectId}/agreement`];
      for (const p of mine) expect((await get(gabe, p)).status, p).toBe(200);
      const ownTotal = JSON.stringify((await get(gabe, mine[0]!)).body);
      expect(ownTotal).toMatch(/total/i);
      for (const p of theirs) {
        const r = await get(gabe, p);
        expect(r.status, p).toBe(200);
        const hit = JSON.stringify(r.body).match(/.{40}(12000|1200000|total|"price|deposit|installment).{20}/i);
        expect(hit?.[0] ?? null, p).toBeNull();
      }
      expect((await get(gabe, `/api/quote-versions/${elis.versionId}/document.pdf`)).status).toBe(403);
      expect((await get(gabe, `/api/QUOTE-VERSIONS/${elis.versionId}/document.pdf`)).status).toBe(403); // any letter case reaches the same rule, never a 500
      expect((await get(gabe, `/api/QUOTE-VERSIONS/${elis.versionId}`)).status).toBe(200);
      expect((await get(gabe, `/api/QUOTE-VERSIONS/${elis.versionId}`)).body.version).toBeDefined();
      // The job's balance is still a word to him, with no amount, and Eli reads his own.
      expect((await get(gabe, `/api/projects/${elis.projectId}/balance`)).status).toBe(200);
      expect((await get(eli, `/api/projects/${elis.projectId}/quote`)).status).toBe(200);
      // "Accountable for" counts as own too.
      await w.pool.query("update project set accountable_user_id = $2 where id = $1", [elis.projectId, gabe.userId]);
      expect(JSON.stringify((await get(gabe, `/api/projects/${elis.projectId}/quote`)).body)).toMatch(/total/i);
      await w.pool.query("update project set accountable_user_id = $2 where id = $1", [elis.projectId, w.ownerA.userId]);
      expect(JSON.stringify((await get(gabe, `/api/projects/${elis.projectId}/quote`)).body)).not.toMatch(/total/i);
    });

    it("lets only the Owner or an Admin name the seller, in the route and the database; a Sales lead is its entering rep's sale", async () => {
      expect((await post(gabe, `/api/projects/${elis.projectId}/sold-by`, { userId: gabe.userId })).status).toBe(403);
      expect((await post(allen, `/api/projects/${elis.projectId}/sold-by`, { userId: allen.userId })).status).toBe(403);
      const row = async () => (await w.pool.query<{ sold_by: string | null }>("select sold_by from project where id = $1", [elis.projectId])).rows[0]!.sold_by;
      expect((await post(w.ownerA, `/api/projects/${elis.projectId}/sold-by`, { userId: gabe.userId })).status).toBe(200);
      expect(await row()).toBe(gabe.userId);
      expect((await post(w.ownerA, `/api/projects/${elis.projectId}/sold-by`, { userId: eli.userId })).status).toBe(200);
      const msg = await asMember(w, gabe, (c) => attemptWithMessage(c, "update project set sold_by = $2 where id = $1", [elis.projectId, gabe.userId]));
      expect(msg).toMatch(/^42501/);
      const made = await post(gabe, "/api/projects", { idempotencyKey: randomUUID(), workType: "replacement", leadSource: "phone_call", nextAction: "Call", nextActionDue: "2026-12-20", property: { lat: 43.61, lng: -96.71 } });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const sale = (await w.pool.query<{ sold_by: string }>("select sold_by from project where id = $1", [made.body.project.id])).rows[0]!;
      expect(sale.sold_by).toBe(gabe.userId);
    });
  });

  describe("payments and the balance word", () => {
    it("leaves the ledger, received payments, invoices, receipts and the outstanding amount to the Owner and an Admin", async () => {
      const own = await ledger(w, gabes.projectId);
      expect(own.status).toBe(200);
      expect(own.body.summary.outstanding).toBeTruthy();
      const docs = own.body.documents as Array<{ id: string }>;
      expect(docs.length).toBeGreaterThan(0);
      for (const m of [gabe, eli, allen, jaran, w.crewA]) {
        expect((await ledger(w, gabes.projectId, m)).status, m.email).toBe(403);
        expect((await get(m, `/api/projects/${gabes.projectId}/change-orders`)).status, m.email).toBe(403);
        for (const d of docs) expect((await get(m, `/api/payment-documents/${d.id}/pdf`)).status, m.email).toBe(403);
      }
    });

    it("gives Sales the schedule's amounts on their own job only, and the Project manager's on every job, with the balance word for each", async () => {
      const g = await get(gabe, `/api/projects/${gabes.projectId}/balance`);
      expect(g.status).toBe(200);
      expect(g.body.balance.word).toBe("Outstanding");
      expect(g.body.schedule.installments.map((i: { kind: string; amount: string }) => [i.kind, i.amount])).toEqual([["deposit", "3000.00"], ["progress", "4000.00"], ["final", "3000.00"]]);
      expect(JSON.stringify(g.body)).not.toMatch(/"\w*(paid|received|collected|receipt|invoice|outstanding|receivable)\w*":/i);
      const e = await get(eli, `/api/projects/${gabes.projectId}/balance`);
      expect(e.status).toBe(200);
      expect(e.body).toEqual({ balance: { word: "Outstanding" } });
      // The Project manager reads the schedule on every job; a job with no schedule yet reads Unknown, never zero.
      const a1 = await get(allen, `/api/projects/${gabes.projectId}/balance`);
      expect(a1.body.balance.word).toBe("Outstanding");
      expect(a1.body.schedule.installments).toHaveLength(3);
      const a2 = await get(allen, `/api/projects/${elis.projectId}/balance`);
      expect(a2.status).toBe(200);
      expect(a2.body).toEqual({ balance: { word: "Unknown" }, schedule: { known: false } });
      expect((await get(gabe, `/api/projects/${elis.projectId}/balance`)).body).toEqual({ balance: { word: "Unknown" } });
      expect((await get(w.crewA, `/api/projects/${gabes.projectId}/balance`)).status).toBe(403);
    });

    it("gives the General contractor the word \"Not paid\" and no amount, and the Owner's own answer stays whole", async () => {
      const j = await get(jaran, `/api/projects/${gabes.projectId}/balance`);
      expect(j.status).toBe(200);
      expect(j.body).toEqual({ balance: { word: "Not paid" } });
      expect((await get(w.ownerA, `/api/projects/${gabes.projectId}/balance`)).body.schedule.installments).toHaveLength(3);
    });
  });

  describe("assigning a job's General contractor", () => {
    it("lets the Owner, an Admin and a Project manager assign and end an assignment, nobody else, and keeps every assignment", async () => {
      const admin = await w.addMember(w.companyA, "owner_admin", "admin@company-a.test");
      const body = { membershipId: gcRow(jaran) };
      for (const m of [gabe, jaran, w.crewA, w.estimatorA]) expect((await post(m, `/api/projects/${jarans.projectId}/gc-assignment`, body)).status, m.email).toBe(403);
      expect((await post(allen, `/api/projects/${jarans.projectId}/gc-assignment`, body)).status).toBe(201);
      expect((await post(allen, `/api/projects/${jarans.projectId}/gc-assignment`, body)).body).toEqual({ assigned: true, changed: false });
      const one = await get(jaran, `/api/projects/${jarans.projectId}/gc-assignment`);
      expect(one.body.current.generalContractor.userId).toBe(jaran.userId);
      // The count the page needs for the General contractor's write rule (gcMayWriteJob), the same one jobFacts counts; nothing else about the others.
      expect(one.body.generalContractors).toBe(1);
      expect((await get(w.ownerA, `/api/projects/${jarans.projectId}/gc-assignment`)).body.generalContractors).toBe(1);
      expect(one.body.current.assignedBy.userId).toBe(allen.userId);
      expect(one.body.current.assignedAt).toBeTruthy();
      expect((await post(admin, `/api/projects/${jarans.projectId}/gc-assignment`, { membershipId: null })).body).toEqual({ assigned: false, changed: true });
      expect((await post(w.ownerA, `/api/projects/${jarans.projectId}/gc-assignment`, body)).status).toBe(201);
      const hist = (await get(w.ownerA, `/api/projects/${jarans.projectId}/gc-assignment`)).body.history;
      expect(hist).toHaveLength(2);
      expect(hist.filter((h: { endedAt: string | null }) => h.endedAt).length).toBe(1);
      // The database: only the Owner, an Admin or a Project manager writes it, an assignment only ends, and never a delete.
      const raw = "insert into project_gc_assignment (company_id, project_id, membership_id, assigned_by) values (app_company_id(), $1, $2, $3)";
      expect(await asMember(w, gabe, (c) => attemptWithMessage(c, raw, [elis.projectId, gcRow(jaran), gabe.userId]))).toMatch(/^42501.*assigns a job/);
      expect(await asMember(w, jaran, (c) => attemptWithMessage(c, raw, [elis.projectId, gcRow(jaran), jaran.userId]))).toMatch(/^42501.*assigns a job/);
      expect(await asMember(w, allen, (c) => attemptWithMessage(c, raw, [elis.projectId, gcRow(gabe), allen.userId]))).toMatch(/^23514.*active General contractor/);
      expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "delete from project_gc_assignment where project_id = $1", [jarans.projectId]))).toMatch(/permission denied|append-only/);
      expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "update project_gc_assignment set assigned_at = now() - interval '1 day' where project_id = $1 and ended_at is null", [jarans.projectId]))).toMatch(/^42501.*only ends/);
    });
  });

  describe("the job-scope rule for the General contractor's writes", () => {
    it("accepts Jaran's Materials, Production and Closeout writes on every job while he is the only General contractor", async () => {
      expect((await cost(jaran, gabes.projectId)).status).toBe(201);
      expect((await cost(jaran, elis.projectId)).status).toBe(201);
      const punch = await post(jaran, `/api/projects/${elis.projectId}/punch-items`, { idempotencyKey: key("punch"), text: "Touch up the flashing at the chimney.", status: "open" });
      expect(punch.status, JSON.stringify(punch.body)).toBeLessThan(400);
    });

    it("takes a photo from Jaran only on a job assigned to him, with one General contractor or two (the assignment rule)", async () => {
      const mine = photoMeta(jarans.projectId);
      const other = photoMeta(gabes.projectId);
      expect((await post(jaran, "/api/photos", other)).status).toBe(403);
      expect((await post(jaran, "/api/photos", other)).body.message).toBe(JOB_NOT_ASSIGNED);
      expect((await post(jaran, "/api/photos", mine)).status).toBe(201);
      // His photos on the other job: he looks and changes nothing.
      expect((await get(jaran, `/api/projects/${gabes.projectId}/photos`)).status).toBe(200);
      const sql = "insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256) values ($1, app_company_id(), $2, 'before_work', $3, now(), 'image/jpeg', 600, $4)";
      const m = photoMeta(gabes.projectId);
      expect(await asMember(w, jaran, (c) => attemptWithMessage(c, sql, [m.id, gabes.projectId, jaran.userId, m.sha256]))).toMatch(/^42501.*not assigned to you/);
    });

    it("refuses Jaran's writes on a job not assigned to him once a second General contractor joins, with the one plain line, in the route and the database", async () => {
      kai = await w.addMember(w.companyA, "general_contractor", "kai@company-a.test");
      // Jaran keeps jarans' job; nothing is assigned to Kai.
      const refused = await cost(jaran, gabes.projectId);
      expect(refused.status).toBe(403);
      expect(refused.body.message).toBe("This job is not assigned to you.");
      expect((await cost(jaran, jarans.projectId)).status).toBe(201);
      expect((await cost(kai, jarans.projectId)).status).toBe(403);
      const punch = await post(jaran, `/api/projects/${elis.projectId}/punch-items`, { idempotencyKey: key("punch"), text: "Not mine.", status: "open" });
      expect(punch.status).toBe(403);
      expect(punch.body.message).toBe(JOB_NOT_ASSIGNED);
      // Reads are open: he reads the jobs that are not his.
      expect((await get(jaran, `/api/projects/${gabes.projectId}/materials`)).status).toBe(200);
      expect((await get(jaran, `/api/projects/${gabes.projectId}/closeout`)).status).toBe(200);
      // The database says the same, whatever the route did.
      const sql = "insert into cost_entry (company_id, project_id, posts_to_project_id, idempotency_key, request_sha256, line_key, state, amount_cents, created_by, created_xact) values (app_company_id(), $1, $1, $2, $3, 'dump', 'paid', 100, $4, current_xact())";
      const msg = await asMember(w, jaran, (c) => attemptWithMessage(c, sql, [gabes.projectId, key("raw"), "0".repeat(64), jaran.userId]));
      expect(msg).toMatch(/not assigned to you/);
      expect(await asMember(w, jaran, (c) => attemptWithMessage(c, "insert into schedule_entry (company_id, project_id, kind, starts_on, ends_on, status, idempotency_key, request_sha256, created_by, created_xact) values (app_company_id(), $1, 'install', current_date, current_date, 'tentative', $2, $3, $4, current_xact())", [gabes.projectId, key("raw"), "0".repeat(64), jaran.userId]))).toMatch(/not assigned to you/);
      // Assigned, Kai works Gabe's job and Jaran does not; the Owner, an Admin and the Project manager work every job as before.
      expect((await post(w.ownerA, `/api/projects/${gabes.projectId}/gc-assignment`, { membershipId: gcRow(kai) })).status).toBe(201);
      expect((await cost(kai, gabes.projectId)).status).toBe(201);
      expect((await cost(jaran, gabes.projectId)).status).toBe(403);
      expect((await cost(w.ownerA, gabes.projectId)).status).toBe(201);
      // A removed General contractor is not counted: with Kai gone, Jaran again works every job.
      await w.pool.query("update membership set revoked_at = now() where id = $1", [kai.membershipId]);
      expect((await cost(jaran, gabes.projectId)).status).toBe(201);
      await w.pool.query("update membership set revoked_at = null where id = $1", [kai.membershipId]);
    });

    it("lets a General contractor sign readiness only on a job assigned to him", async () => {
      const r = await post(jaran, `/api/projects/${gabes.projectId}/readiness-signoffs`, { idempotencyKey: key("sign"), expectedFactsSha256: "0".repeat(64) });
      expect(r.status).toBe(403);
      expect(r.body.message).toBe(JOB_NOT_ASSIGNED);
      const mine = await post(jaran, `/api/projects/${jarans.projectId}/readiness-signoffs`, { idempotencyKey: key("sign"), expectedFactsSha256: "0".repeat(64) });
      expect(mine.status).not.toBe(403);
    });
  });

  describe("review round 1", () => {
    it("lets Sales act only on a job they sold: a quote version, an option and a hand-over on another's job answer 403 with no total, in the route and the database", async () => {
      const body = { idempotencyKey: key("prep"), pricing: { mode: "direct-rate", basis: "cash" }, expectedHeadVersionId: null };
      const r = await post(gabe, `/api/projects/${elis.projectId}/quote-versions`, body);
      expect(r.status).toBe(403);
      expect(r.body.message).toMatch(/not yours/);
      expect(JSON.stringify(r.body)).not.toMatch(/total|\d{4,}/i);
      expect((await post(gabe, `/api/projects/${elis.projectId}/estimate-options`, { idempotencyKey: key("opt"), name: "B" })).status).toBe(403);
      const d = await post(gabe, "/api/deliveries", { idempotencyKey: key("dlv"), mode: "manual", purpose: "quote", versionId: elis.versionId, recipients: [{ projectContactId: randomUUID(), channel: "in_person" }] });
      expect(d.status).toBe(403);
      // The Project manager does what Sales do on every job; the seller does it on his own.
      expect((await post(allen, `/api/projects/${elis.projectId}/estimate-options`, { idempotencyKey: key("opt"), name: "B" })).status).toBe(201);
      expect((await post(eli, `/api/projects/${elis.projectId}/estimate-options`, { idempotencyKey: key("opt"), name: "C" })).status).toBe(201);
      const sql = "insert into estimate_option (company_id, project_id, position, name, created_by) values (app_company_id(), $1, 9, 'x', $2)";
      expect(await asMember(w, gabe, (c) => attemptWithMessage(c, sql, [elis.projectId, gabe.userId]))).toMatch(/^42501.*not yours/);
    });

    it("names only Sales, the Owner or an Admin as the seller, in the route and the database", async () => {
      for (const m of [allen, jaran, w.crewA]) {
        expect((await post(w.ownerA, `/api/projects/${elis.projectId}/sold-by`, { userId: m.userId })).status, m.email).toBe(400);
        expect(await asMember(w, w.ownerA, (c) => attemptWithMessage(c, "update project set sold_by = $2 where id = $1", [elis.projectId, m.userId])), m.email).toMatch(/^23514.*Sales member/);
      }
      expect((await post(w.ownerA, `/api/projects/${elis.projectId}/sold-by`, { userId: eli.userId })).status).toBe(200);
    });

    it("gives the General contractor the supplier prices and labor rates, and no customer rate", async () => {
      const r = await get(jaran, "/api/pricebook/costs");
      expect(r.status).toBe(200);
      expect(r.body.laborRates).toMatchObject({ laborPerSquare: "100.00", laborAddOnPerSquare: "20.00" });
      expect(Array.isArray(r.body.supplierPrices)).toBe(true);
      expect(JSON.stringify(r.body)).not.toMatch(/PRC-|baseCash|baseInsurance|pitchAddOn|selling|overhead|margin/i);
      for (const m of [w.crewA]) expect((await get(m, "/api/pricebook/costs")).status).toBe(403);
      expect((await get(gabe, "/api/pricebook/costs")).status).toBe(403);
    });

    it("refuses an unassigned General contractor's update of a project and of a photo once a second one joins (the runtime role)", async () => {
      const second = await w.addMember(w.companyA, "general_contractor", "mia@company-a.test");
      const upd = await asMember(w, jaran, (c) => attemptWithMessage(c, "update project set next_action = 'Not mine' where id = $1", [elis.projectId]));
      expect(upd).toMatch(/not assigned to you/);
      // An assigned one is let through by this guard (the project's own guards then decide).
      expect(await asMember(w, jaran, (c) => attemptWithMessage(c, "update project set next_action = 'Mine' where id = $1", [jarans.projectId]))).not.toMatch(/not assigned to you/);
      // A photo on a job whose assignment has ended cannot change either: an update asks the same question as an insert.
      const meta = photoMeta(elis.projectId);
      await w.pool.query(
        "insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256) values ($1, $2, $3, 'before_work', $4, now(), 'image/jpeg', 600, $5)",
        [meta.id, w.companyA, elis.projectId, jaran.userId, meta.sha256],
      );
      expect(await asMember(w, jaran, (c) => attemptWithMessage(c, "update photo set bytes_received = 1 where id = $1", [meta.id]))).toMatch(/not assigned to you/);
      await w.pool.query("update membership set revoked_at = now() where id = $1", [second.membershipId]);
    });
  });

  describe("review round 2", () => {
    it("keeps \"accountable for\" out of Sales' hands: only the Owner, an Admin or a Project manager changes it, in the database; a Sales lead names its own rep", async () => {
      const upd = "update project set accountable_user_id = $2 where id = $1";
      expect(await asMember(w, gabe, (c) => attemptWithMessage(c, upd, [elis.projectId, gabe.userId]))).toMatch(/^42501.*accountable/);
      expect(await asMember(w, jaran, (c) => attemptWithMessage(c, upd, [elis.projectId, jaran.userId]))).toMatch(/^42501.*(accountable|not assigned|changes no lead)/);
      expect(await asMember(w, allen, (c) => attemptWithMessage(c, upd, [elis.projectId, allen.userId]))).not.toMatch(/accountable/);
      await w.pool.query("update project set accountable_user_id = $2 where id = $1", [elis.projectId, w.ownerA.userId]);
      const made = await post(gabe, "/api/projects", { idempotencyKey: randomUUID(), workType: "replacement", leadSource: "phone_call", accountableUserId: w.ownerA.userId, nextAction: "Call", nextActionDue: "2026-12-20", property: { lat: 43.7, lng: -96.72 } });
      expect(made.status).toBe(403);
    });

    it("lets the General contractor move a job between Materials and Closeout (through the job-count rule) and edit no lead", async () => {
      const stage = (m: Member, projectId: string, key: string) => post(m, `/api/projects/${projectId}/stages/${key}`, { state: "in_progress", revision: 1 });
      const ok = await stage(jaran, jarans.projectId, "materials");
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect((await stage(jaran, jarans.projectId, "quote")).status).toBe(403);
      expect((await post(jaran, `/api/projects/${jarans.projectId}/retire`, { reason: "x" })).status).toBe(403);
      expect((await w.request(jaran, "PATCH", `/api/projects/${jarans.projectId}`, {})).status).toBe(403);
      // With two General contractors (Kai and Mia hold the seat from the earlier tests) a job that is not his is refused with the one line.
      const other = await stage(jaran, gabes.projectId, "closeout");
      expect(other.status).toBe(403);
      expect(other.body.message).toBe(JOB_NOT_ASSIGNED);
      const raw = "update project_stage_status set state = 'in_progress' where project_id = $1 and stage_key = 'closeout'";
      expect(await asMember(w, jaran, (c) => attemptWithMessage(c, raw, [gabes.projectId]))).toMatch(/not assigned to you/);
    });

    it("applies a stored change to the payment schedule's amounts at the person's next action", async () => {
      const amounts = async (m: Member, p: string) => ((await get(m, `/api/projects/${p}/balance`)).body.schedule?.installments ?? []).length;
      expect(await amounts(allen, gabes.projectId)).toBe(3);
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "project_manager", area: "paymentSchedule", level: "none" })).status).toBe(201);
      expect(await amounts(allen, gabes.projectId)).toBe(0);
      expect((await get(allen, `/api/projects/${gabes.projectId}/balance`)).body.balance.word).toBeDefined(); // the word stays
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "project_manager", area: "paymentSchedule", level: "read" })).status).toBe(201);
      expect(await amounts(allen, gabes.projectId)).toBe(3);
      // The General contractor can be given it for one person; Sales can lose it for their own job.
      expect((await post(w.ownerA, "/api/permissions/members", { membershipId: jaran.membershipId, area: "paymentSchedule", level: "read" })).status).toBe(201);
      expect(await amounts(jaran, gabes.projectId)).toBe(3);
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "estimator", area: "paymentSchedule", level: "none" })).status).toBe(201);
      expect(await amounts(gabe, gabes.projectId)).toBe(0);
    });
  });

  describe("review round 3", () => {
    it("takes the amounts from the Project manager, and from Sales on their own job, when Customer amounts is stored as none (answer 200 with amountsWithheld, the PDF 403)", async () => {
      const quote = (m: Member, p: string) => get(m, `/api/projects/${p}/quote`);
      const pdf = (m: Member) => get(m, `/api/quote-versions/${gabes.versionId}/document.pdf`);
      expect(JSON.stringify((await quote(allen, gabes.projectId)).body)).toMatch(/total/i);
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "project_manager", area: "amounts", level: "none" })).status).toBe(201);
      const pm = await quote(allen, gabes.projectId);
      expect(pm.status).toBe(200);
      expect(pm.body.amountsWithheld).toBe(true);
      expect(JSON.stringify(pm.body)).not.toMatch(/total/i);
      expect((await pdf(allen)).status).toBe(403);
      expect((await post(w.ownerA, "/api/permissions/roles", { role: "estimator", area: "amounts", level: "none" })).status).toBe(201);
      const own = await quote(gabe, gabes.projectId); // his own job
      expect(own.status).toBe(200);
      expect(own.body.amountsWithheld).toBe(true);
      expect((await pdf(gabe)).status).toBe(403);
      // The Owner's own answer is whole, and putting the permission back restores the amounts.
      expect(JSON.stringify((await quote(w.ownerA, gabes.projectId)).body)).toMatch(/total/i);
      for (const role of ["project_manager", "estimator"]) expect((await post(w.ownerA, "/api/permissions/roles", { role, area: "amounts", level: "read" })).status).toBe(201);
      expect(JSON.stringify((await quote(allen, gabes.projectId)).body)).toMatch(/total/i);
      expect(JSON.stringify((await quote(gabe, gabes.projectId)).body)).toMatch(/total/i);
    });

    it("lets a General contractor change no column of a job, and only the Owner, an Admin or a Project manager name someone else as accountable on a new lead (the runtime role)", async () => {
      expect(await asMember(w, jaran, (c) => attemptWithMessage(c, "update project set next_action = 'Mine' where id = $1", [jarans.projectId]))).toMatch(/^42501/);
      const insert = "insert into project (company_id, property_id, work_type, idempotency_key, lead_source, accountable_user_id, next_action, next_action_due) select company_id, property_id, 'repair', $2, 'phone_call', $3, 'x', current_date from project where id = $1";
      expect(await asMember(w, gabe, (c) => attemptWithMessage(c, insert, [jarans.projectId, key("raw"), w.ownerA.userId]))).toMatch(/^42501.*names someone else/);
      expect(await asMember(w, jaran, (c) => attemptWithMessage(c, insert, [jarans.projectId, key("raw"), w.ownerA.userId]))).toMatch(/^42501.*names someone else/);
      expect(await asMember(w, allen, (c) => attemptWithMessage(c, insert, [jarans.projectId, key("raw"), w.ownerA.userId]))).not.toMatch(/names someone else/);
    });
  });
});
