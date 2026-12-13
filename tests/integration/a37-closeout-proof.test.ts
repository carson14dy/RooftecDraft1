import { createHash, randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lienDeadline } from "@rooftec/domain";

import { attemptWithMessage, backdateExecution, sha256 } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// A37 screen, proof first: the server's answers the Closeout page will draw, for each role, before the page is built. Synthetic values only.
// What this file asserts is what the server does today. Where the written rule (plan :1726-1729, brief "Rules the screen proves") is not what the
// server does, the test says so in its title ("GAP") and pins the present answer, so a later change to the read breaks it on purpose.

const STAGES = ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"] as const;
const PDF = Buffer.from("%PDF-1.4\n% synthetic closeout document\n", "latin1");
const PDF_SHA = createHash("sha256").update(PDF).digest("hex");
const COVERS_THROUGH = "2028-12-31" as never;
const plus = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

describe.skipIf(!hasDatabase)("A37 proof: the closeout rules and the read per role", () => {
  let w: World;
  let admin: Member;
  let jaran: Member; // General contractor, assigned to the matrix job
  let kai: Member; // General contractor, not assigned (two GCs: the count rule needs an assignment)
  let allen: Member; // Project manager
  let gabe: Member; // Sales, sold the matrix job
  let eli: Member; // Sales, did not
  let matrix: ExecutedAt; // sold by gabe, unpaid, assigned to jaran, one work day
  let noSeller: ExecutedAt;
  let bare: string; // a Project with no agreement
  const at = (id: string, tail = "") => `/api/projects/${id}${tail}`;
  const get = (m: Member, path: string) => w.request(m, "GET", path);
  const reasonCodes = (r: { body: any }): string[] => (r.body.closeAllowed.reasons ?? []).map((x: { code: string }) => x.code);
  const count = async (sql: string, params: unknown[] = []) => Number((await w.pool.query<{ n: string }>(sql, params)).rows[0]!.n);
  const complete = async (id: string, kind: string, m: Member = w.ownerA, k = key("done")) =>
    w.request(m, "POST", at(id, "/completion"), { idempotencyKey: k, kind, ...(kind === "physical" ? { completedOn: await today(w) } : {}) });
  const assign = async (projectId: string, m: Member) => expect((await w.request(w.ownerA, "POST", at(projectId, "/gc-assignment"), { membershipId: m.membershipId })).status).toBe(201);
  const workDay = (e: ExecutedAt, day: string) => w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: key("wd"), day });
  const delivery = (e: ExecutedAt, day: string) => w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/material-days`, { idempotencyKey: key("md"), day, kind: "delivery" });
  const setYears = async (years: number | null) => {
    const co = await w.request(w.ownerA, "GET", "/api/company");
    expect((await w.request(w.ownerA, "PATCH", "/api/company", { name: co.body.name, revision: co.body.revision, laborWarrantyYears: years })).status).toBe(200);
  };

  async function addPhoto(projectId: string, stage: string): Promise<void> {
    const id = randomUUID();
    const ev = await w.pool.query<{ id: string }>("insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id", [w.companyA, id]);
    await w.pool.query(
      `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
       values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6, 10, 'synced', $7, $8, $5, now())`,
      [id, w.companyA, projectId, stage, w.crewA.userId, sha256(id), `blob/${id}`, ev.rows[0]!.id],
    );
  }
  async function bothDocs(e: ExecutedAt) {
    for (const kind of ["completion_certificate", "warranty"] as const) {
      const schema = kind === "warranty" ? "rooftec.warranty/1" : "rooftec.completion-certificate/1";
      const day = (await w.pool.query<{ d: string }>(`select to_char(r.completed_on, 'YYYY-MM-DD') d from completion_record r where r.project_id = $1 and r.kind = 'physical' and not exists (select 1 from completion_record n where n.supersedes_id = r.id)`, [e.projectId])).rows[0]?.d ?? null;
      const json = JSON.stringify(kind === "warranty" ? { laborYears: 7, number: null, schema } : { number: null, physicalCompletionOn: day, schema });
      await asMember(w, w.ownerA, (c: pg.PoolClient) =>
        c.query(
          `insert into closeout_document (company_id, project_id, agreement_id, kind, schema, contract_version_id, canonical_json, canonical_sha256, pdf, byte_size, sha256,
                                          number, number_unknown_reason, supersedes_id, idempotency_key, request_sha256)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, null, 'numbering format not set', null, $12, $13)`,
          [w.companyA, e.projectId, e.agreementId, kind, schema, e.versionId, json, sha256(json), PDF, PDF.length, PDF_SHA, `doc-${randomUUID()}`, sha256("synthetic-request")],
        ));
    }
  }
  /** An executed job, paid in full, with all four stage photos and "No permit needed": ready for the physical and paperwork records. */
  async function paidJob(): Promise<ExecutedAt> {
    const e = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    const day = await today(w);
    for (const [installment, amount] of [["deposit", "3000.00"], ["progress", "4000.00"], ["final", "3000.00"]] as const) expect((await pay(w, e.agreementId, settled(amount, installment, day))).status).toBe(201);
    for (const s of STAGES) await addPhoto(e.projectId, s);
    const p = await w.request(w.ownerA, "POST", at(e.projectId, "/permits"), { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    return e;
  }

  beforeAll(async () => {
    w = await paymentApiWorld("a37proof");
    admin = await w.addMember(w.companyA, "owner_admin", "admin-a37p@company-a.test");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran-a37p@company-a.test");
    kai = await w.addMember(w.companyA, "general_contractor", "kai-a37p@company-a.test");
    allen = await w.addMember(w.companyA, "project_manager", "allen-a37p@company-a.test");
    gabe = await w.addMember(w.companyA, "estimator", "gabe-a37p@company-a.test");
    eli = await w.addMember(w.companyA, "estimator", "eli-a37p@company-a.test");
    // Lien days accepted once for the company (the 120 days of plan 1.4f).
    expect((await w.request(w.ownerA, "POST", "/api/company/lien-days", { days: 120 })).status).toBe(201);
    matrix = await executedAt(w, "10000.00");
    await w.pool.query("update project set sold_by = $2 where id = $1", [matrix.projectId, gabe.userId]);
    expect((await postSchedule(w, matrix.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    expect((await workDay(matrix, await today(w))).status).toBe(201);
    await assign(matrix.projectId, jaran);
    noSeller = await executedAt(w, "8000.00");
    await w.pool.query("update project set sold_by = null where id = $1", [noSeller.projectId]);
    const created = await w.request(w.ownerA, "POST", "/api/projects", {
      idempotencyKey: key("project"), workType: "replacement", leadSource: "phone_call", nextAction: "Measure the roof", nextActionDue: "2026-11-12",
      property: { addressLine: "7 Synthetic Bare Way", city: "Sioux Falls", state: "SD" },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    bare = created.body.project.id;
  }, 240_000);
  afterAll(async () => w?.close());

  describe("lien dates (plan 1.4f)", () => {
    const lienRoles = () => [["Owner", w.ownerA], ["Admin", admin], ["Project manager", allen], ["Sales (sold it)", gabe], ["Sales (did not)", eli], ["GC assigned", jaran], ["GC not assigned", kai]] as const;

    it("the overview's lien equals the domain's: 120 days from the later of the last work day and the last delivery, and it follows a later delivery then a later work day", async () => {
      const e = await executedAt(w, "9000.00");
      await backdateExecution(w, e.agreementId, 20);
      const t = await today(w);
      const domain = (last: string) => { const d = lienDeadline({ last: { known: true, value: last as never }, days: 120n, coversThrough: COVERS_THROUGH }); return d.known ? d.value : null; };
      expect((await workDay(e, plus(t, -10))).status).toBe(201);
      expect((await delivery(e, plus(t, -3))).status).toBe(201);
      for (const [name, m] of lienRoles()) {
        const r = await get(m, at(e.projectId, "/overview"));
        expect(r.status, name).toBe(200);
        expect(r.body.lien, name).toEqual({ known: true, deadline: domain(plus(t, -3)), label: "provisional - counsel", basis: "material_delivery" });
      }
      expect((await workDay(e, plus(t, -1))).status).toBe(201);
      expect((await get(w.ownerA, at(e.projectId, "/overview"))).body.lien).toEqual({ known: true, deadline: domain(plus(t, -1)), label: "provisional - counsel", basis: "work_day" });
      // A callback or warranty visit is kept and never moves it.
      expect((await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: key("wd"), day: t, kind: "callback" })).status).toBe(201);
      expect((await get(w.ownerA, at(e.projectId, "/overview"))).body.lien.deadline).toBe(domain(plus(t, -1)));
    });

    it("reads unknown with no date and no deadline while neither a work day nor a delivery is recorded, and with no agreement", async () => {
      const e = await executedAt(w, "9000.00");
      for (const [name, m] of lienRoles()) {
        const r = await get(m, at(e.projectId, "/overview"));
        expect(r.body.lien, name).toEqual({ known: false, deadline: null, label: "no work day or material delivery recorded", basis: null });
      }
      expect((await get(w.ownerA, at(bare, "/overview"))).body.lien).toMatchObject({ known: false, deadline: null });
    });

    it("GAP: the closeout read itself holds no lien field; the page takes its lien dates from the overview (company.read), not from GET closeout", async () => {
      for (const [name, m] of lienRoles()) expect(JSON.stringify((await get(m, at(matrix.projectId, "/closeout"))).body), name).not.toMatch(/lien/i);
      // the lien history (work days and deliveries) is the payments read's, which only the money roles open
      expect((await get(w.ownerA, at(matrix.projectId, "/payments"))).body.lien.workDays).toHaveLength(1);
      for (const m of [allen, gabe, jaran, kai]) expect((await get(m, at(matrix.projectId, "/payments"))).status).toBe(403);
    });
  });

  describe("the read per role (GET /projects/:id/closeout, /summary, /overview)", () => {
    const CODES = ["physical_missing", "paperwork_missing", "certificate_missing", "warranty_missing", "not_paid", "labor_years_not_set", "permit_final_not_passed"];
    const everyone = () => [["Owner", w.ownerA], ["Admin", admin], ["Project manager", allen], ["Sales (sold it)", gabe], ["Sales (did not)", eli], ["GC assigned", jaran], ["GC not assigned", kai]] as const;
    let storedPhone = ""; // the phone as stored and shown to a person (605-555-01NN), not only its normalized digits
    beforeAll(async () => {
      const r = await w.pool.query<{ value: string }>("select cp.value from project_contact pc join contact_point cp on cp.contact_id = pc.contact_id and cp.kind = 'phone' where pc.project_id = $1", [matrix.projectId]);
      expect(r.rows).toHaveLength(1);
      storedPhone = r.rows[0]!.value;
      expect(storedPhone).toMatch(/^605-555-01\d\d$/);
    });
    const noContact = (name: string, body: unknown) => {
      const text = JSON.stringify(body);
      for (const secret of ["Pat Payer", matrix.owner.phone, storedPhone, matrix.owner.email]) expect(text, `${name} holds ${secret}`).not.toContain(secret);
    };
    /** Every string in the body that reads as money: a formatted amount ("10000.00", "10,000.00") or a dollar sign before a digit. */
    const moneyText = (body: unknown): string[] => {
      const found: string[] = [];
      const walk = (v: unknown) => {
        if (typeof v === "string") { if (/\$\s?\d|^-?\d[\d,]*\.\d{2}$/.test(v)) found.push(v); }
        else if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === "object") Object.values(v).forEach(walk);
      };
      walk(body);
      return found;
    };

    it("Owner and Admin read the close reasons with their wording, the money and the W52 basis", async () => {
      for (const m of [w.ownerA, admin]) {
        const r = await get(m, at(matrix.projectId, "/closeout"));
        expect(r.status).toBe(200);
        expect(reasonCodes(r)).toEqual(CODES);
        expect(r.body.closeAllowed.reasons.map((x: { message: string }) => x.message)).toEqual(expect.arrayContaining(["Permit: final inspection not passed", "Warranty: labor years not set"]));
        expect(r.body.laborWarranty).toEqual({ years: null, display: "Not set" });
        expect(r.body.money).toEqual({ contract: "10000.00", collected: "0.00", outstanding: "10000.00" });
        expect(r.body.commission).toMatchObject({ basis: "actual_costs" });
        expect(r.body.flags.paid).toEqual({ known: true, value: false });
      }
    });

    it("every other role that opens the page reads the same reasons and wording, and no amount, no commission, no customer name, phone or email", async () => {
      for (const [name, m] of everyone().filter(([n]) => n !== "Owner" && n !== "Admin")) {
        const r = await get(m, at(matrix.projectId, "/closeout"));
        expect(r.status, name).toBe(200);
        expect(reasonCodes(r), name).toEqual(CODES);
        expect(r.body.closeAllowed.reasons.map((x: { message: string }) => x.message), name).toContain("Permit: final inspection not passed");
        // the money reason keeps its role rule: the reason is read, an amount never is
        const money = r.body.closeAllowed.reasons.find((x: { code: string }) => x.code === "not_paid");
        expect(money.message, name).toBe("A balance, a pending payment or a held payment remains.");
        expect(r.body.money, name).toBeNull();
        expect(r.body.commission, name).toBeNull();
        expect(moneyText(r.body), name).toEqual([]);
        noContact(name, r.body);
      }
      expect((await get(w.crewA, at(matrix.projectId, "/closeout"))).status).toBe(403);
    });

    it("a job with no agreement: paid reads unknown, never zero, and the reason is paid_unknown, for the Owner and the General contractor alike", async () => {
      for (const m of [w.ownerA, kai]) {
        const r = await get(m, at(bare, "/closeout"));
        expect(r.status).toBe(200);
        expect(r.body.flags.paid).toMatchObject({ known: false });
        expect(reasonCodes(r)).toContain("paid_unknown");
        expect(r.body.money).toBeNull();
      }
    });

    it("the summary: Owner, Admin, Project manager and both General contractors read it; Sales and Crew are refused; only the Owner and an Admin see the amounts", async () => {
      for (const [name, m] of everyone()) {
        const r = await get(m, at(matrix.projectId, "/summary"));
        const sales = name.startsWith("Sales");
        expect(r.status, name).toBe(sales ? 403 : 200);
        if (sales) continue;
        const money = name === "Owner" || name === "Admin";
        // the summary carries its amounts as integer cents under "money"; a role without the right gets no such block and no formatted amount anywhere
        if (money) expect(r.body.summary.money.contract.value, name).toBe("1000000");
        else {
          expect(r.body.summary.money ?? null, name).toBeNull();
          expect(moneyText(r.body), name).toEqual([]);
          expect(JSON.stringify(r.body), name).not.toContain("1000000");
        }
        noContact(name, r.body);
      }
      expect((await get(w.crewA, at(matrix.projectId, "/summary"))).status).toBe(403);
    });

    it("the overview names no customer, phone or email to anyone, the unassigned General contractor included (D112.2)", async () => {
      for (const [name, m] of everyone()) {
        const r = await get(m, at(matrix.projectId, "/overview"));
        expect(r.status, name).toBe(200);
        noContact(name, r.body);
      }
      for (const p of ["/overview", "/closeout", "/summary"]) expect((await get(w.crewA, at(matrix.projectId, p))).status).toBe(403);
    });

    it("GAP: Sales reads another seller's job and a General contractor reads a job not assigned to him (the read has no own-job or assignment scope; only writes do)", async () => {
      expect((await get(eli, at(matrix.projectId, "/closeout"))).status).toBe(200);
      expect((await get(kai, at(matrix.projectId, "/closeout"))).status).toBe(200);
      expect((await get(kai, at(matrix.projectId, "/overview"))).status).toBe(200);
    });

    it("W52: the Owner and an Admin are told whether the job has a seller (no name, no amount); nobody else gets the commission block", async () => {
      for (const [name, m] of [["Owner", w.ownerA], ["Admin", admin]] as const) {
        const withSeller = await get(m, at(matrix.projectId, "/closeout"));
        const without = await get(m, at(noSeller.projectId, "/closeout"));
        expect(withSeller.body.commission.hasSeller, name).toBe(true);
        expect(without.body.commission.hasSeller, name).toBe(false);
        expect(Object.keys(without.body.commission).sort(), name).toEqual(["basis", "hasSeller", "line", "profit"]);
        expect(JSON.stringify(withSeller.body), name).not.toMatch(/gabe|sold_by|soldBy/i);
      }
      for (const [name, m] of everyone().filter(([n]) => n !== "Owner" && n !== "Admin")) {
        for (const id of [matrix.projectId, noSeller.projectId]) {
          const r = await get(m, at(id, "/closeout"));
          expect([name, r.body.commission], name).toEqual([name, null]);
        }
      }
    });
  });

  describe("who does what on the completion route (closeout.manage; paperwork needs closeout.paperwork; closed needs job.close)", () => {
    let e: ExecutedAt;
    const post = (m: Member, path: string, body: Record<string, unknown>) => w.request(m, "POST", at(e.projectId, path), body);
    // Each test below sets up its own job into `e`, so none depends on another's run or order.
    /** Paid, labor years set, assigned to Jaran, physical completion recorded by the Owner. */
    async function physicalJob(): Promise<ExecutedAt> {
      e = await paidJob();
      await setYears(7);
      await assign(e.projectId, jaran);
      expect((await complete(e.projectId, "physical", w.ownerA)).status).toBe(201);
      return e;
    }
    /** A physicalJob with the certificate and the warranty document stored: only paperwork and the close remain. */
    async function readyJob(): Promise<ExecutedAt> {
      await physicalJob();
      await bothDocs(e);
      return e;
    }

    it("with two General contractors, the one assigned records physical completion, a punch item, a check and a callback; the other is refused on each", async () => {
      e = await paidJob();
      await setYears(7);
      await assign(e.projectId, jaran);
      const punch = { idempotencyKey: key("punch"), text: "Synthetic punch item", status: "done" };
      const check = { idempotencyKey: key("check"), lineKey: "cleanup", done: true };
      for (const [path, body] of [["/punch-items", punch], ["/closeout-checks", check]] as const) {
        const r = await post(kai, path, body);
        expect([path, r.status, r.body.error]).toEqual([path, 403, "not_assigned"]);
      }
      const refused = await complete(e.projectId, "physical", kai);
      expect([refused.status, refused.body.error]).toEqual([403, "not_assigned"]);
      expect(await count("select count(*) as n from completion_record where project_id = $1", [e.projectId])).toBe(0);
      const physical = await complete(e.projectId, "physical", jaran);
      expect(physical.status, JSON.stringify(physical.body)).toBe(201);
      expect((await post(jaran, "/punch-items", { ...punch, idempotencyKey: key("punch") })).status).toBe(201);
      expect((await post(jaran, "/closeout-checks", check)).status).toBe(201);
      const refusedCallback = await post(kai, "/callbacks", { idempotencyKey: key("cb"), nextAction: "Check the ridge flashing" });
      expect([refusedCallback.status, refusedCallback.body.error]).toEqual([403, "not_assigned"]);
    });

    it("with two General contractors the assigned one creates a callback (201) that stays unassigned; his later writes on it are refused until the Owner assigns him; the other is refused creating", async () => {
      await physicalJob();
      const body = { idempotencyKey: key("cb"), nextAction: "Check the ridge flashing" };
      const cb = await post(jaran, "/callbacks", body);
      expect(cb.status, JSON.stringify(cb.body)).toBe(201);
      const id = cb.body.callback.id as string;
      // Carson's rule (2026-11-16): only the Owner, an Admin or a Project manager assigns. Creating the callback assigns nobody.
      expect(await count("select count(*) as n from project_gc_assignment where project_id = $1", [id])).toBe(0);
      expect(await count("select count(*) as n from project_stage_status where project_id = $1", [id])).toBeGreaterThan(0);
      expect((await get(jaran, at(e.projectId, "/closeout"))).body.callbacks.map((k: { id: string }) => k.id)).toEqual([id]);
      // The same request again is the same callback, 200, and still nobody is assigned.
      const replay = await post(jaran, "/callbacks", body);
      expect([replay.status, replay.body.callback?.id, replay.body.replayed]).toEqual([200, id, true]);
      expect(await count("select count(*) as n from project where callback_of_project_id = $1", [e.projectId])).toBe(1);
      expect(await count("select count(*) as n from project_gc_assignment where project_id = $1", [id])).toBe(0);
      // After the creating transaction his writes on the callback are refused, like any job not assigned to him.
      const punch = { idempotencyKey: key("cb-punch"), text: "Synthetic callback punch item", status: "done" };
      const cbPost = (m: Member, path: string, b: Record<string, unknown>) => w.request(m, "POST", at(id, path), b);
      const refusedPunch = await cbPost(jaran, "/punch-items", punch);
      expect([refusedPunch.status, refusedPunch.body.error]).toEqual([403, "not_assigned"]);
      const refusedDone = await complete(id, "physical", jaran);
      expect([refusedDone.status, refusedDone.body.error]).toEqual([403, "not_assigned"]);
      expect(await count("select count(*) as n from punch_item where project_id = $1", [id])).toBe(0);
      // The Owner assigns him; then he works it.
      await assign(id, jaran);
      expect((await cbPost(jaran, "/punch-items", punch)).status).toBe(201);
      // The other General contractor never made it and is refused creating on the original.
      const refusedCreate = await post(kai, "/callbacks", { idempotencyKey: key("cb2"), nextAction: "x" });
      expect([refusedCreate.status, refusedCreate.body.error]).toEqual([403, "not_assigned"]);
      expect(await count("select count(*) as n from project where callback_of_project_id = $1", [e.projectId])).toBe(1);
      const owners = await post(w.ownerA, "/callbacks", { idempotencyKey: key("cb3"), nextAction: "Owner's callback" });
      expect(owners.status, JSON.stringify(owners.body)).toBe(201);
      expect(await count("select count(*) as n from project_gc_assignment where project_id = $1", [owners.body.callback.id])).toBe(0);
    });

    it("with one General contractor in the company, the callback is unassigned and his writes on it are allowed (the count rule)", async () => {
      await physicalJob();
      // The company has one General contractor while Kai is removed; restored at the end so the later tests see two.
      await w.pool.query("update membership set revoked_at = now() where id = $1", [kai.membershipId]);
      try {
        const cb = await post(jaran, "/callbacks", { idempotencyKey: key("cb-one"), nextAction: "One-GC callback" });
        expect(cb.status, JSON.stringify(cb.body)).toBe(201);
        const id = cb.body.callback.id as string;
        expect(await count("select count(*) as n from project_gc_assignment where project_id = $1", [id])).toBe(0);
        const punch = await w.request(jaran, "POST", at(id, "/punch-items"), { idempotencyKey: key("cb-one-punch"), text: "Synthetic callback punch item", status: "done" });
        expect(punch.status, JSON.stringify(punch.body)).toBe(201);
        const owners = await post(w.ownerA, "/callbacks", { idempotencyKey: key("cb-one-owner"), nextAction: "Owner's callback, one GC" });
        expect(owners.status, JSON.stringify(owners.body)).toBe(201);
        expect(await count("select count(*) as n from project_gc_assignment where project_id = $1", [owners.body.callback.id])).toBe(0);
      } finally {
        await w.pool.query("update membership set revoked_at = null where id = $1", [kai.membershipId]);
      }
    });

    // Migration 106's exit, proved at the database. The route-level 403s above come from the route's own job-scope check (server/job-scope.ts, assertGcScope,
    // run from authorize() before the handler), which answers first; these tests write as the General contractor in SQL, so only the trigger can refuse.
    const GUARD = /^42501: not_assigned: This job is not assigned to you\./;
    const stageRows = (c: pg.PoolClient, id: string) => c.query<{ n: string }>("select count(*)::text as n from project_stage_status where project_id = $1", [id]).then((r) => Number(r.rows[0]!.n));
    const touchStage = (c: pg.PoolClient, id: string) => attemptWithMessage(c, "update project_stage_status set state = state where project_id = $1", [id]);
    const addPunch = (c: pg.PoolClient, id: string, m: Member) =>
      attemptWithMessage(c,
        `insert into punch_item (company_id, project_id, text, status, idempotency_key, request_sha256, created_by, created_xact)
         values (app_company_id(), $1, 'Synthetic callback punch item', 'open', $2, $3, $4, 0)`,
        [id, `sql-${randomUUID()}`, sha256("synthetic-punch"), m.userId]);

    it("the database: the exit closes once the callback is committed: in a second transaction as the creating General contractor, a guarded write on it raises not_assigned until he is assigned", async () => {
      await physicalJob();
      const cb = await post(jaran, "/callbacks", { idempotencyKey: key("cb-sql"), nextAction: "Check the ridge flashing" });
      expect(cb.status, JSON.stringify(cb.body)).toBe(201);
      const id = cb.body.callback.id as string;
      expect(await count("select count(*) as n from project_gc_assignment where project_id = $1", [id])).toBe(0);
      await asMember(w, jaran, async (c) => {
        expect(await stageRows(c, id)).toBeGreaterThan(0);
        expect(await touchStage(c, id)).toMatch(GUARD);
        expect(await addPunch(c, id, jaran)).toMatch(GUARD);
      });
      await assign(id, jaran);
      await asMember(w, jaran, async (c) => {
        expect(await touchStage(c, id)).toBe("no error");
        expect(await addPunch(c, id, jaran)).toBe("no error");
      });
    });

    it("the database: the exit stays shut for a callback whose source job is not assigned to him, even when the callback row is written in his own transaction", async () => {
      const own = await physicalJob(); // assigned to Jaran
      const other = await paidJob(); // assigned to Kai only
      await assign(other.projectId, kai);
      expect((await complete(other.projectId, "physical", w.ownerA)).status).toBe(201);
      // The callback row is written by the table owner in the transaction, so its xmin is that transaction's: only the source job's assignment decides.
      const inOneTransaction = async (source: ExecutedAt, as: Member) => {
        const c = await w.pool.connect();
        try {
          await c.query("begin");
          await c.query("select set_config('app.company_id', $1, true), set_config('app.user_id', $2, true)", [w.companyA, as.userId]);
          const ins = await c.query<{ id: string }>(
            `insert into project (company_id, property_id, work_type, idempotency_key, lead_source, lead_source_other, accountable_user_id, next_action, next_action_due, callback_of_project_id, callback_of_version_id)
             select p.company_id, p.property_id, p.work_type, $2, 'other', 'callback', $3, 'Synthetic callback', current_date, p.id, agreement_contract_version(p.company_id, $4)
               from project p where p.id = $1 returning id`,
            [source.projectId, `sql-${randomUUID()}`, as.userId, source.agreementId],
          );
          const id = ins.rows[0]!.id;
          await c.query(
            "insert into project_stage_status (company_id, project_id, stage_key, state) select company_id, $1, key, 'not_started'::stage_state from stage_definition where company_id = $2",
            [id, w.companyA],
          );
          expect(await stageRows(c, id)).toBeGreaterThan(0);
          await c.query("set local role rooftec_app");
          return await touchStage(c, id);
        } finally {
          await c.query("rollback").catch(() => undefined);
          c.release();
        }
      };
      // control: the same transaction on a callback of his own job passes (the exit is open there)
      expect(await inOneTransaction(own, jaran)).toBe("no error");
      // the callback of Kai's job: Jaran is refused
      expect(await inOneTransaction(other, jaran)).toMatch(GUARD);
      // and Kai, assigned to that source job, passes
      expect(await inOneTransaction(other, kai)).toBe("no error");
    });

    it("neither General contractor can record paperwork, close, or make the certificate or the warranty document, assigned or not; Crew is refused every route", async () => {
      await readyJob();
      for (const [name, m] of [["GC assigned", jaran], ["GC not assigned", kai]] as const) {
        for (const kind of ["paperwork", "closed"]) {
          const r = await complete(e.projectId, kind, m);
          // the assignment check answers first for the unassigned one; for the assigned one the role refuses
          expect([name, kind, r.status, r.body.error], JSON.stringify(r.body)).toEqual([name, kind, 403, name === "GC assigned" ? "forbidden" : "not_assigned"]);
        }
        for (const kind of ["completion_certificate", "warranty"]) expect((await post(m, "/closeout-documents", { idempotencyKey: key("doc"), kind })).status, `${name} ${kind}`).toBe(403);
      }
      for (const kind of ["physical", "paperwork", "closed"]) expect((await complete(e.projectId, kind, w.crewA)).status, `Crew ${kind}`).toBe(403);
      expect(await count("select count(*) as n from completion_record where project_id = $1 and kind in ('paperwork', 'closed')", [e.projectId])).toBe(0);
    });

    it("an Admin records paperwork and closes the job, like the Owner; the close writes its one follow-up task and no delivery", async () => {
      await readyJob();
      const paperwork = await complete(e.projectId, "paperwork", admin);
      expect(paperwork.status, JSON.stringify(paperwork.body)).toBe(201);
      expect((await get(admin, at(e.projectId, "/closeout"))).body.closeAllowed).toEqual({ ok: true });
      const deliveriesBefore = await count("select count(*) as n from delivery where project_id = $1", [e.projectId]);
      const closed = await complete(e.projectId, "closed", admin);
      expect(closed.status, JSON.stringify(closed.body)).toBe(201);
      expect(closed.body.record).toMatchObject({ kind: "closed", by: admin.userId });
      expect(closed.body.followUp.title).toMatch(/^Follow Up: check in with /);
      expect(await count("select count(*) as n from tool_task where project_id = $1", [e.projectId])).toBe(1);
      expect(await count("select count(*) as n from delivery where project_id = $1", [e.projectId])).toBe(deliveriesBefore);
      expect(await count("select count(*) as n from completion_record where project_id = $1 and kind = 'closed'", [e.projectId])).toBe(1);
    });

    it("follow-up messages are drafts for a person to send: the close and the review request write a task and a stored draft, and no delivery, text or email", async () => {
      await readyJob();
      const deliveries = () => count("select count(*) as n from delivery where project_id = $1", [e.projectId]);
      const before = await deliveries(); // taken ahead of the close, so the close is covered too
      expect((await complete(e.projectId, "paperwork", admin)).status).toBe(201);
      expect((await complete(e.projectId, "closed", admin)).status).toBe(201);
      const phone = (await w.pool.query<{ id: string }>(
        `select cp.id from project_contact pc join contact_point cp on cp.contact_id = pc.contact_id and cp.kind = 'phone' where pc.project_id = $1 order by pc.is_primary desc, cp.created_at, cp.id limit 1`, [e.projectId])).rows[0]!.id;
      const body = "Thanks again! Would you leave us a review? https://example.test/review";
      const made = await post(admin, "/review-request", { body, contactPointId: phone });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      expect(made.body.reviewRequest).toMatchObject({ body, result: null, handedBy: admin.membershipId });
      expect(made.body.reviewRequest.handedTo).toBeTruthy(); // a person is named to send it
      expect(await deliveries()).toBe(before);
      // the request's own row stays a draft: one row, no result recorded, nothing marked sent
      const row = await w.pool.query<{ result: string | null; result_at: string | null; body: string }>("select result, result_at, body from review_request where project_id = $1", [e.projectId]);
      expect(row.rows).toEqual([{ result: null, result_at: null, body }]);
      expect(await count("select count(*) as n from tool_task where project_id = $1 and title like 'Follow Up:%'", [e.projectId])).toBe(1);
    });

    it("the certificate and the warranty document are made by the Owner or an Admin only; an Admin makes the certificate", async () => {
      const f = await paidJob();
      expect((await complete(f.projectId, "physical", w.ownerA)).status).toBe(201);
      const asAdmin = await w.request(admin, "POST", at(f.projectId, "/closeout-documents"), { idempotencyKey: key("doc"), kind: "completion_certificate" });
      expect(asAdmin.status, JSON.stringify(asAdmin.body)).toBe(201);
      for (const [name, m] of [["PM", allen], ["Sales", gabe], ["GC", jaran], ["Crew", w.crewA]] as const) {
        expect((await w.request(m, "POST", at(f.projectId, "/closeout-documents"), { idempotencyKey: key("doc"), kind: "completion_certificate" })).status, name).toBe(403);
      }
    });
  });

  describe("who can open the certificate and warranty documents (GET /api/closeout-documents/:id/document.pdf, closeout.read)", () => {
    it("Owner, Admin, Project manager, any Sales and any General contractor open the stored PDF; Crew and a stranger do not (the open item of docs/plan/open-items.md:318)", async () => {
      const f = await paidJob();
      await assign(f.projectId, jaran);
      expect((await complete(f.projectId, "physical", w.ownerA)).status).toBe(201);
      const doc = (await w.request(w.ownerA, "POST", at(f.projectId, "/closeout-documents"), { idempotencyKey: key("doc"), kind: "completion_certificate" })).body.document;
      const url = `/api/closeout-documents/${doc.id}/document.pdf`;
      for (const [name, m] of [["Owner", w.ownerA], ["Admin", admin], ["Project manager", allen], ["Sales (did not sell it)", eli], ["Sales (sold)", gabe], ["GC assigned", jaran], ["GC not assigned", kai]] as const) {
        const r = await w.fetchBytes(m, url);
        expect([name, r.status]).toEqual([name, 200]);
        expect(r.bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
      }
      expect((await w.fetchBytes(w.crewA, url)).status).toBe(403);
      expect((await w.fetchBytes(w.ownerB, url)).status).toBe(404);
      // the read lists the documents (id, kind, hash) to every role that opens the page
      for (const m of [allen, gabe, jaran]) expect((await get(m, at(f.projectId, "/closeout"))).body.documents[0]).toMatchObject({ id: doc.id, kind: "completion_certificate" });
    });
  });
});
