import { createHash, randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { settleCityRuns } from "../../server/city-data";
import { lienView, recordMaterialDay, recordWorkDay } from "../../server/lien";
import { backdateExecution, sha256 } from "./agreement-helpers";
import { permitFeature, type RecordedLayers, recordedLayers } from "./city-synthetic";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { executedAt, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember, executedAgreement, paymentsWorld, type ExecutedAgreement } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// A37 engine: the follow-up task written when a job closes, the review request draft, and the closeout rules the page will draw
// (who may close, the close gate, the lien inputs, the commission basis). Synthetic values only.

const STAGES = ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"] as const;
const PDF = Buffer.from("%PDF-1.4\n% synthetic closeout document\n", "latin1");
const PDF_SHA = createHash("sha256").update(PDF).digest("hex");
const hash = sha256("synthetic-request");

describe.skipIf(!hasDatabase)("A37: closing, the follow-up task, the review request and who may do what", () => {
  let w: World;
  let jaran: Member; // General contractor
  let allen: Member; // Project manager
  let gabe: Member; // Sales
  let eli: Member; // Sales (removed in a test)
  const at = (id: string, tail = "") => `/api/projects/${id}${tail}`;
  const read = (id: string, m: Member = w.ownerA) => w.request(m, "GET", at(id, "/closeout"));
  const codes = (r: { body: any }) => (r.body.closeAllowed.reasons ?? []).map((x: { code: string }) => x.code);
  const count = async (sql: string, params: unknown[] = []) => Number((await w.pool.query<{ n: string }>(sql, params)).rows[0]!.n);
  const complete = async (id: string, kind: string, m: Member = w.ownerA, k = key("done")) =>
    w.request(m, "POST", at(id, "/completion"), { idempotencyKey: k, kind, ...(kind === "physical" ? { completedOn: await today(w) } : {}) });

  async function addPhoto(projectId: string, stage: string): Promise<void> {
    const id = randomUUID();
    const ev = await w.pool.query<{ id: string }>("insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id", [w.companyA, id]);
    await w.pool.query(
      `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
       values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6, 10, 'synced', $7, $8, $5, now())`,
      [id, w.companyA, projectId, stage, w.crewA.userId, sha256(id), `blob/${id}`, ev.rows[0]!.id],
    );
  }
  const allStages = async (projectId: string) => { for (const s of STAGES) await addPhoto(projectId, s); };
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
          [w.companyA, e.projectId, e.agreementId, kind, schema, e.versionId, json, sha256(json), PDF, PDF.length, PDF_SHA, `doc-${randomUUID()}`, hash],
        ));
    }
  }
  const setYears = async (years: number | null) => {
    const co = await w.request(w.ownerA, "GET", "/api/company");
    const r = await w.request(w.ownerA, "PATCH", "/api/company", { name: co.body.name, revision: co.body.revision, laborWarrantyYears: years });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };
  const permit = (projectId: string, body: Record<string, unknown>, m: Member = w.ownerA) =>
    w.request(m, "POST", at(projectId, "/permits"), { idempotencyKey: key("permit"), expectedCurrentPermitId: null, ...body });
  const noPermit = async (projectId: string) => expect((await permit(projectId, { permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" })).status).toBe(201);
  async function payAll(e: ExecutedAt) {
    expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    const day = await today(w);
    for (const [installment, amount] of [["deposit", "3000.00"], ["progress", "4000.00"], ["final", "3000.00"]] as const) {
      expect((await pay(w, e.agreementId, settled(amount, installment, day))).status).toBe(201);
    }
  }
  /** A job ready to close except for the physical and paperwork records the test wants to make itself. */
  async function paidJob(): Promise<ExecutedAt> {
    const e = await executedAt(w, "10000.00");
    await payAll(e);
    await allStages(e.projectId);
    await noPermit(e.projectId);
    return e;
  }
  async function readyToClose(e: ExecutedAt) {
    expect((await complete(e.projectId, "physical")).status).toBe(201);
    await bothDocs(e);
    const p = await complete(e.projectId, "paperwork");
    expect(p.status, JSON.stringify(p.body)).toBe(201);
  }
  const plus30 = async () => (await w.pool.query<{ d: string }>("select to_char(($1::date) + 30, 'YYYY-MM-DD') as d", [await today(w)])).rows[0]!.d;
  const soldBy = async (projectId: string, userId: string | null) => expect((await w.request(w.ownerA, "POST", at(projectId, "/sold-by"), { userId })).status).toBe(200);
  const taskRows = (projectId: string) => w.pool.query<{ title: string; due: string; user_id: string; project_id: string }>(
    `select t.title, to_char(t.due, 'YYYY-MM-DD') as due, m.user_id, t.project_id from tool_task t join membership m on m.id = t.membership_id where t.project_id = $1`, [projectId]);

  beforeAll(async () => {
    w = await paymentApiWorld("a37engine");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran@company-a.test");
    allen = await w.addMember(w.companyA, "project_manager", "allen@company-a.test");
    gabe = await w.addMember(w.companyA, "estimator", "gabe@company-a.test");
    eli = await w.addMember(w.companyA, "estimator", "eli@company-a.test");
  }, 180_000);
  afterAll(async () => w?.close());

  describe("the close gate (1.4g)", () => {
    it("lists the permit reason until the permit is Completed or No permit needed, and the warranty reason while the years are unset; the General contractor reads them", async () => {
      const e = await executedAt(w, "10000.00");
      const before = await read(e.projectId);
      expect(codes(before)).toEqual(expect.arrayContaining(["permit_final_not_passed", "labor_years_not_set"]));
      const messages = before.body.closeAllowed.reasons.map((r: { message: string }) => r.message);
      expect(messages).toEqual(expect.arrayContaining(["Permit: final inspection not passed", "Warranty: labor years not set"]));
      // The job's General contractor reads the same reasons.
      expect((await w.request(w.ownerA, "POST", at(e.projectId, "/gc-assignment"), { membershipId: jaran.membershipId })).status).toBe(201);
      const gc = await read(e.projectId, jaran);
      expect(gc.status).toBe(200);
      expect(codes(gc)).toEqual(expect.arrayContaining(["permit_final_not_passed", "labor_years_not_set"]));
      // A permit that is only drafted still holds; a typed finaled date on a Completed permit clears it.
      expect((await permit(e.projectId, { permitRequired: "yes", status: "drafted" })).status).toBe(201);
      expect(codes(await read(e.projectId))).toContain("permit_final_not_passed");
      const head = (await w.pool.query<{ id: string }>("select id from permit p where project_id = $1 and not exists (select 1 from permit n where n.supersedes_id = p.id)", [e.projectId])).rows[0]!.id;
      const done = await permit(e.projectId, { expectedCurrentPermitId: head, permitRequired: "yes", status: "completed", finaledOn: await today(w) });
      expect(done.status, JSON.stringify(done.body)).toBe(201);
      expect(codes(await read(e.projectId))).not.toContain("permit_final_not_passed");
      // No permit needed clears it too, and is the Owner's or an Admin's alone.
      const f = await executedAt(w, "10000.00");
      expect((await permit(f.projectId, { permitRequired: "no", noPermitReason: "Synthetic" }, allen)).status).toBe(403);
      await noPermit(f.projectId);
      expect(codes(await read(f.projectId))).not.toContain("permit_final_not_passed");
      // The warranty reason stays while the company's years are unset (never read as zero).
      expect(codes(await read(f.projectId))).toContain("labor_years_not_set");
    });

    it("keeps the money rule: a General contractor reads no amounts on the closeout read, while the Owner does", async () => {
      const e = await executedAt(w, "10000.00");
      expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
      expect((await w.request(w.ownerA, "POST", at(e.projectId, "/gc-assignment"), { membershipId: jaran.membershipId })).status).toBe(201);
      expect((await read(e.projectId)).body.money).toEqual({ contract: "10000.00", collected: "0.00", outstanding: "10000.00" });
      const gc = await read(e.projectId, jaran);
      expect(gc.status).toBe(200);
      expect(gc.body.money).toBeNull();
      expect(JSON.stringify(gc.body)).not.toContain("10000");
    });
  });

  describe("who records and who closes (A15, question 55)", () => {
    let e: ExecutedAt;
    const as = () => [["General contractor", jaran], ["Project manager", allen], ["Sales", gabe]] as const;

    it("the General contractor records physical completion and creates a callback; paperwork and closing are refused for him, the Project manager and Sales", async () => {
      e = await paidJob();
      await setYears(7);
      await soldBy(e.projectId, gabe.userId);
      expect((await w.request(w.ownerA, "POST", at(e.projectId, "/gc-assignment"), { membershipId: jaran.membershipId })).status).toBe(201);
      const physical = await complete(e.projectId, "physical", jaran);
      expect(physical.status, JSON.stringify(physical.body)).toBe(201);
      const cb = await w.request(jaran, "POST", at(e.projectId, "/callbacks"), { idempotencyKey: key("cb"), nextAction: "Check the ridge flashing" });
      expect(cb.status, JSON.stringify(cb.body)).toBe(201);
      await bothDocs(e);
      for (const [name, m] of as()) {
        for (const kind of ["paperwork", "closed"]) {
          const r = await complete(e.projectId, kind, m);
          expect([name, kind, r.status], JSON.stringify(r.body)).toEqual([name, kind, 403]);
        }
      }
      expect(await count("select count(*) as n from completion_record where project_id = $1 and kind in ('paperwork', 'closed')", [e.projectId])).toBe(0);
      expect((await complete(e.projectId, "paperwork")).status).toBe(201);
      // Everything else is satisfied now, so only the role refuses the close.
      expect((await read(e.projectId)).body.closeAllowed).toEqual({ ok: true });
      for (const [name, m] of as()) expect((await complete(e.projectId, "closed", m)).status, name).toBe(403);
    });

    it("Closeout Full for the Project manager and Sales, by role and by person, still leaves closing, paperwork and the certificate with the Owner or an Admin", async () => {
      const post = (path: string, body: unknown) => w.request(w.ownerA, "POST", path, body);
      const punch = (m: Member) => w.request(m, "POST", at(e.projectId, "/punch-items"), { idempotencyKey: key("punch"), text: "Synthetic punch item", status: "done" });
      expect((await punch(allen)).status).toBe(403); // no Full yet
      // The store's own lock (access.ts, migration 038): only the General contractor holds Closeout Full by role. Asked for the Project manager and
      // Sales, by role and by person, the store refuses, in the route and in the database; and closing, paperwork and the certificate stay refused.
      for (const [role, m] of [["project_manager", allen], ["estimator", gabe]] as const) {
        expect((await post("/api/permissions/roles", { role, area: "closeout", level: "full" })).status, `${role} by role`).toBe(403);
        expect((await post("/api/permissions/members", { membershipId: m.membershipId, area: "closeout", level: "full" })).status, `${role} by person`).toBe(403);
        expect((await w.pool.query("select permission_cell_ok($1::member_role, 'closeout', 'full') as ok", [role])).rows[0].ok, `${role} cell`).toBe(false);
      }
      expect((await post("/api/permissions/members", { membershipId: eli.membershipId, area: "closeout", level: "full" })).status).toBe(403);
      expect((await punch(allen)).status).toBe(403); // still no Full
      for (const [name, m] of [...as(), ["Sales by person", eli]] as const) {
        for (const kind of ["paperwork", "closed"]) expect((await complete(e.projectId, kind, m)).status, `${name} ${kind}`).toBe(403);
        const cert = await w.request(m, "POST", at(e.projectId, "/closeout-documents"), { idempotencyKey: key("doc"), kind: "completion_certificate" });
        expect(cert.status, `${name} certificate: ${JSON.stringify(cert.body)}`).toBe(403);
        const warranty = await w.request(m, "POST", at(e.projectId, "/closeout-documents"), { idempotencyKey: key("doc"), kind: "warranty" });
        expect(warranty.status, `${name} warranty`).toBe(403);
      }
      expect(await count("select count(*) as n from completion_record where project_id = $1 and kind = 'closed'", [e.projectId])).toBe(0);
    });

    it("W52: the commission basis is on the closeout read for the Owner and never for another role, even with Closeout Full", async () => {
      expect((await read(e.projectId)).body.commission).toMatchObject({ basis: "actual_costs" });
      for (const [name, m] of [...as(), ["Sales by person", eli], ["Crew", w.crewA]] as const) {
        const r = await read(e.projectId, m);
        expect([200, 403], name).toContain(r.status);
        if (r.status === 200) expect(r.body.commission, name).toBeNull();
      }
      const admin = await w.addMember(w.companyA, "owner_admin", "admin37@company-a.test");
      expect((await read(e.projectId, admin)).body.commission).toMatchObject({ basis: "actual_costs" });
    });

    it("closing writes one follow-up task for the seller, named in the answer with its due day, and a replay writes no second one", async () => {
      // Sample 5: before the close, the read names that person to that person only (the review request's hand-over goes to the same one); the
      // Owner, who is not the follow-up person here, gets no name (the read never names the seller: W52).
      const before = await read(e.projectId, gabe);
      expect(before.status, JSON.stringify(before.body)).toBe(200);
      expect(typeof before.body.followUpName).toBe("string");
      expect(before.body.followUpName.length).toBeGreaterThan(0);
      expect((await read(e.projectId)).body.followUpName).toBeNull();
      const k = key("close");
      const closed = await complete(e.projectId, "closed", w.ownerA, k);
      expect(closed.status, JSON.stringify(closed.body)).toBe(201);
      const due = await plus30();
      expect(closed.body.followUp).toMatchObject({ due, assignee: { userId: gabe.userId } });
      expect(typeof closed.body.followUp.assignee.name).toBe("string");
      expect(closed.body.followUp.assignee.name).toBe(before.body.followUpName);
      expect(closed.body.followUpReason).toBeUndefined();
      // A21's own read: the assignee lists the task (in their default list); another member does not.
      const mine = await w.request(gabe, "GET", "/api/tools/tasks");
      expect(mine.status, JSON.stringify(mine.body)).toBe(200);
      expect(mine.body.tasks.find((t: { id: string }) => t.id === closed.body.followUp.taskId)).toMatchObject({ projectId: e.projectId, due, listId: mine.body.defaultListId });
      for (const other of [allen, w.ownerA]) {
        const theirs = await w.request(other, "GET", "/api/tools/tasks");
        expect(theirs.status).toBe(200);
        expect(theirs.body.tasks.map((t: { id: string }) => t.id)).not.toContain(closed.body.followUp.taskId);
      }
      const rows = (await taskRows(e.projectId)).rows;
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ user_id: gabe.userId, due, project_id: e.projectId });
      expect(rows[0]!.title).toMatch(/^Follow Up: check in with Pat Payer \d+, 30 days after closing$/);
      // the title holds the customer's name and the 30 days, and no amount, phone number or email address
      const title = rows[0]!.title;
      expect(title).not.toMatch(/\$|@|\d{3}[-.\s)]*\d{3,4}[-.\s]*\d{4}/);
      for (const secret of [e.owner.phone, e.owner.email, "10000", "10,000"]) expect(title).not.toContain(secret);
      const again = await complete(e.projectId, "closed", w.ownerA, k);
      expect(again.status).toBe(200);
      expect(again.body.replayed).toBe(true);
      expect(again.body.followUp).toEqual(closed.body.followUp);
      expect(await count("select count(*) as n from tool_task where project_id = $1", [e.projectId])).toBe(1);
      // the seller's own Tasks list holds it
      expect(await count("select count(*) as n from tool_task t join tool_list l on l.id = t.list_id and l.is_default where t.project_id = $1", [e.projectId])).toBe(1);
    });

    it("with no active seller the task goes to the accountable person; with neither, to the Owner; a close never fails for want of a person", async () => {
      const revoke = (m: Member) => w.pool.query("update membership set revoked_at = now() where id = $1", [m.membershipId]);
      // seller removed, accountable person active: the accountable person
      const a = await paidJob();
      await readyToClose(a);
      await soldBy(a.projectId, eli.userId);
      await w.pool.query("update project set accountable_user_id = $2 where id = $1", [a.projectId, allen.userId]);
      await revoke(eli);
      const ca = await complete(a.projectId, "closed");
      expect(ca.status, JSON.stringify(ca.body)).toBe(201);
      expect(ca.body.followUp.assignee.userId).toBe(allen.userId);
      // no seller, accountable person removed: the Owner
      const o = await paidJob();
      await readyToClose(o);
      const zed = await w.addMember(w.companyA, "estimator", "zed@company-a.test");
      await w.pool.query("update project set accountable_user_id = $2, sold_by = null where id = $1", [o.projectId, zed.userId]);
      await revoke(zed);
      const co = await complete(o.projectId, "closed");
      expect(co.status, JSON.stringify(co.body)).toBe(201);
      expect(co.body.followUp).toMatchObject({ due: await plus30(), assignee: { userId: w.ownerA.userId } });
      expect((await taskRows(o.projectId)).rows.map((r) => r.user_id)).toEqual([w.ownerA.userId]);
    });

    it("puts the task in the assignee's existing default list, or in a list they already named Tasks when they have no default: never a silent null", async () => {
      const mkJob = async (seller: Member) => {
        const j = await paidJob();
        await readyToClose(j);
        await soldBy(j.projectId, seller.userId);
        return j;
      };
      // an existing default list "Tasks" (made by their first task) holds it, and no second default appears
      const rae = await w.addMember(w.companyA, "estimator", "rae@company-a.test");
      expect((await w.request(rae, "POST", "/api/tools/tasks", { idempotencyKey: key("t"), title: "Synthetic own task" })).status).toBe(201);
      const defaultId = (await w.request(rae, "GET", "/api/tools/tasks")).body.defaultListId as string;
      expect(defaultId).toBeTruthy();
      const j1 = await mkJob(rae);
      const c1 = await complete(j1.projectId, "closed");
      expect(c1.status, JSON.stringify(c1.body)).toBe(201);
      expect(c1.body.followUp).toMatchObject({ assignee: { userId: rae.userId } });
      const listed = await w.request(rae, "GET", "/api/tools/tasks");
      expect(listed.body.tasks.find((t: { id: string }) => t.id === c1.body.followUp.taskId)).toMatchObject({ listId: defaultId });
      expect(await count("select count(*) as n from tool_list where membership_id = $1", [rae.membershipId])).toBe(1);
      // no default, but a list named Tasks that is not the default: the name clash holds the task instead of failing
      const sam = await w.addMember(w.companyA, "estimator", "sam@company-a.test");
      const clash = (await w.pool.query<{ id: string }>("insert into tool_list (company_id, membership_id, name, is_default) values ($1, $2, 'Tasks', false) returning id", [w.companyA, sam.membershipId])).rows[0]!.id;
      const j2 = await mkJob(sam);
      const c2 = await complete(j2.projectId, "closed");
      expect(c2.status, JSON.stringify(c2.body)).toBe(201);
      expect(c2.body.followUp, JSON.stringify(c2.body)).toMatchObject({ assignee: { userId: sam.userId } });
      const listed2 = await w.request(sam, "GET", "/api/tools/tasks");
      expect(listed2.body.tasks.find((t: { id: string }) => t.id === c2.body.followUp.taskId)).toMatchObject({ listId: clash });
    });

    it("never hands the task to a General contractor or Crew member: the next in the chain gets it", async () => {
      const g = await paidJob();
      await readyToClose(g);
      await w.pool.query("update project set sold_by = $2, accountable_user_id = $3 where id = $1", [g.projectId, jaran.userId, w.crewA.userId]);
      const cg = await complete(g.projectId, "closed");
      expect(cg.status, JSON.stringify(cg.body)).toBe(201);
      expect(cg.body.followUp.assignee.userId).toBe(w.ownerA.userId);
      expect((await taskRows(g.projectId)).rows.map((r) => r.user_id)).toEqual([w.ownerA.userId]);
    });

    it("a failed follow-up write never fails the close: the close stands and the answer holds followUp null", async () => {
      const f = await paidJob();
      await readyToClose(f);
      await w.pool.query("create or replace function a37_follow_up_fails() returns trigger language plpgsql as $$ begin raise exception 'synthetic follow-up failure'; end $$");
      await w.pool.query("create trigger a37_follow_up_fails before insert on tool_task for each row execute function a37_follow_up_fails()");
      try {
        const r = await complete(f.projectId, "closed");
        expect(r.status, JSON.stringify(r.body)).toBe(201);
        expect(r.body.followUp).toBeNull();
        expect(r.body.followUpReason).toMatch(/could not be written/);
      } finally {
        await w.pool.query("drop trigger a37_follow_up_fails on tool_task");
        await w.pool.query("drop function a37_follow_up_fails()");
      }
      expect(await count("select count(*) as n from completion_record where project_id = $1 and kind = 'closed'", [f.projectId])).toBe(1);
      expect(await count("select count(*) as n from tool_task where project_id = $1", [f.projectId])).toBe(0);
    });

    it("a callback's close writes its own follow-up (its own key), naming the customer by the fallback when it has no contact", async () => {
      const o = await paidJob();
      await readyToClose(o);
      await soldBy(o.projectId, gabe.userId);
      expect((await complete(o.projectId, "closed")).status).toBe(201);
      const made = await w.request(w.ownerA, "POST", at(o.projectId, "/callbacks"), { idempotencyKey: key("cb"), nextAction: "Synthetic: look at the porch flashing" });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const cb = made.body.callback.id as string;
      await setYears(null);
      await allStages(cb);
      await noPermit(cb);
      expect((await complete(cb, "physical")).status).toBe(201);
      const closed = await complete(cb, "closed");
      expect(closed.status, JSON.stringify(closed.body)).toBe(201);
      expect(closed.body.followUp).toMatchObject({ due: await plus30(), title: "Follow Up: check in with the customer, 30 days after closing" });
      const keys = (await w.pool.query<{ project_id: string; idempotency_key: string }>("select project_id, idempotency_key from tool_task where project_id in ($1, $2)", [o.projectId, cb])).rows;
      expect(keys.map((r) => r.project_id).sort()).toEqual([o.projectId, cb].sort());
      expect(new Set(keys.map((r) => r.idempotency_key)).size).toBe(2);
      await setYears(7);
    });

    it("counts the 30 days from the close day in the company's own time zone", async () => {
      const day = async (zone: string) => (await w.pool.query<{ d: string }>("select to_char((now() at time zone $1)::date + 30, 'YYYY-MM-DD') as d", [zone])).rows[0]!.d;
      const z = await paidJob();
      await readyToClose(z);
      await w.pool.query("update company set time_zone = 'Pacific/Kiritimati' where id = $1", [w.companyA]);
      try {
        const r = await complete(z.projectId, "closed");
        expect(r.status, JSON.stringify(r.body)).toBe(201);
        // Kiritimati (UTC+14) is always a calendar day ahead of Honolulu (UTC-10), so the zone is what decides the day
        expect(r.body.followUp.due).toBe(await day("Pacific/Kiritimati"));
        expect(r.body.followUp.due).not.toBe(await day("Pacific/Honolulu"));
      } finally {
        await w.pool.query("update company set time_zone = 'America/Chicago' where id = $1", [w.companyA]);
      }
    });
  });

  describe("the review request", () => {
    let closedJob: string;
    const BODY = "Thanks again! Would you leave us a review? https://example.test/review";
    /** The job's customer's first phone number (the one a hand-over would pick). */
    const phoneOf = async (projectId: string) => (await w.pool.query<{ id: string }>(
      `select cp.id from project_contact pc join contact_point cp on cp.contact_id = pc.contact_id and cp.kind = 'phone'
        where pc.project_id = $1 order by pc.is_primary desc, cp.created_at, cp.id limit 1`, [projectId])).rows[0]!.id;
    const rr = async (projectId: string, m: Member, body?: Record<string, unknown>) =>
      w.request(m, "POST", at(projectId, "/review-request"), { body: BODY, contactPointId: await phoneOf(projectId), ...body });
    const result = (projectId: string, m: Member, body: unknown) => w.request(m, "POST", at(projectId, "/review-request/result"), body);

    beforeAll(async () => {
      const e = await paidJob();
      await readyToClose(e);
      expect((await complete(e.projectId, "closed")).status).toBe(201);
      closedJob = e.projectId;
    });

    it("is handed over by the Owner, the Project manager or Sales on their own job; the General contractor and Crew are refused; a repeat answers the same row", async () => {
      expect((await rr(closedJob, jaran)).status).toBe(403);
      expect((await rr(closedJob, w.crewA)).status).toBe(403);
      expect((await rr(closedJob, gabe)).status).toBe(403); // not their job
      const made = await rr(closedJob, allen);
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      expect(made.body.reviewRequest).toMatchObject({ projectId: closedJob, handedBy: allen.membershipId, result: null });
      const again = await rr(closedJob, w.ownerA);
      expect(again.status).toBe(200);
      expect(again.body.reviewRequest.id).toBe(made.body.reviewRequest.id);
      expect(await count("select count(*) as n from review_request where project_id = $1", [closedJob])).toBe(1);
    });

    it("hands the draft to the follow-up person (the close task's chain) and records the caller as the one who handed it; both names come back", async () => {
      // the seller, while active: Allen hands it over, Gabe is to send it
      const a = await paidJob();
      await soldBy(a.projectId, gabe.userId);
      const sellerFirst = await rr(a.projectId, allen);
      expect(sellerFirst.status, JSON.stringify(sellerFirst.body)).toBe(201);
      const names = (await asMember(w, w.ownerA, (c: pg.PoolClient) => c.query<{ user_id: string; name: string }>("select user_id, name from company_member_names()"))).rows;
      const nameOf = (m: Member) => names.find((n) => n.user_id === m.userId)!.name;
      expect(sellerFirst.body.reviewRequest).toMatchObject({ handedTo: gabe.membershipId, handedToName: nameOf(gabe), handedBy: allen.membershipId, handedByName: nameOf(allen), contactPointId: await phoneOf(a.projectId) });
      expect(nameOf(gabe)).not.toBe(nameOf(allen));
      // no seller: the accountable person
      const b = await paidJob();
      await w.pool.query("update project set sold_by = null, accountable_user_id = $2 where id = $1", [b.projectId, allen.userId]);
      expect((await rr(b.projectId, w.ownerA)).body.reviewRequest).toMatchObject({ handedTo: allen.membershipId, handedBy: w.ownerA.membershipId });
      // a General contractor as the seller is passed over: the Owner is next
      const c = await paidJob();
      await w.pool.query("update project set sold_by = $2, accountable_user_id = $3 where id = $1", [c.projectId, jaran.userId, w.crewA.userId]);
      expect((await rr(c.projectId, allen)).body.reviewRequest).toMatchObject({ handedTo: w.ownerA.membershipId, handedBy: allen.membershipId });
      // handed before the close: the design does not gate it (these three jobs are not closed)
      expect(await count("select count(*) as n from completion_record where kind = 'closed' and project_id = any($1)", [[a.projectId, b.projectId, c.projectId]])).toBe(0);
    });

    it("takes a result once, from the same roles; the database refuses a change, a delete and another draft text", async () => {
      expect((await result(closedJob, jaran, { result: "left_a_review" })).status).toBe(403);
      expect((await result(closedJob, w.ownerA, { result: "other" })).status).toBe(400); // other needs words
      const set = await result(closedJob, w.ownerA, { result: "said_not_now" });
      expect(set.status, JSON.stringify(set.body)).toBe(200);
      expect(set.body.reviewRequest.result).toMatchObject({ kind: "said_not_now", by: w.ownerA.membershipId });
      expect((await result(closedJob, w.ownerA, { result: "said_not_now" })).body.replayed).toBe(true);
      const second = await result(closedJob, w.ownerA, { result: "left_a_review" });
      expect([second.status, second.body.error]).toEqual([409, "result_set"]);
      const sqlRefused = async (text: string) => asMember(w, w.ownerA, (c: pg.PoolClient) => c.query("savepoint s").then(() => c.query(text)).then(() => "allowed", async (e: Error) => { await c.query("rollback to savepoint s"); return e.message; }));
      expect(await sqlRefused(`update review_request set result = 'no_answer', result_by_membership_id = '${w.ownerA.membershipId}' where project_id = '${closedJob}'`)).not.toBe("allowed");
      expect(await sqlRefused(`update review_request set body = 'changed' where project_id = '${closedJob}'`)).not.toBe("allowed");
      expect(await sqlRefused(`update review_request set contact_point_id = '${await phoneOf(closedJob)}' where project_id = '${closedJob}'`)).not.toBe("allowed");
      expect(await sqlRefused(`delete from review_request where project_id = '${closedJob}'`)).not.toBe("allowed");
      expect((await w.pool.query("select result from review_request where project_id = $1", [closedJob])).rows[0].result).toBe("said_not_now");
    });

    describe("checks the one number chosen, as the hand-over path does", () => {
      const none = async (projectId: string) => expect(await count("select count(*) as n from review_request where project_id = $1", [projectId])).toBe(0);
      const refused = (r: { status: number; body: any }, want: string) => {
        expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, want]);
        expect(r.body.message.length).toBeGreaterThan(10);
      };

      it("refuses when the customer opted out", async () => {
        const e = await executedAt(w, "10000.00");
        await w.pool.query("insert into encounter_outcome (company_id, project_id, kind, by_user_id) values ($1, $2, 'opt_out', $3)", [w.companyA, e.projectId, w.ownerA.userId]);
        refused(await rr(e.projectId, w.ownerA), "opted_out");
        await none(e.projectId);
      });

      it("refuses when the customer has stopped texts", async () => {
        const e = await executedAt(w, "10000.00");
        await w.pool.query("update contact set stop_text_at = now(), stop_text_by = $2 where id = $1", [e.owner.contactId, w.ownerA.userId]);
        refused(await rr(e.projectId, w.ownerA), "stopped");
        await none(e.projectId);
      });

      it("refuses a chosen number whose consent was never answered (the column cannot hold a null: unanswered is the default no)", async () => {
        const e = await executedAt(w, "10000.00");
        const p = (await w.pool.query<{ id: string }>("insert into contact_point (company_id, contact_id, kind, value, normalized) values ($1, $2, 'phone', '605-555-0177', '+16055550177') returning id", [w.companyA, e.owner.contactId])).rows[0]!.id;
        expect((await w.pool.query("select consent_text, consent_recorded_at from contact_point where id = $1", [p])).rows[0]).toEqual({ consent_text: false, consent_recorded_at: null });
        refused(await rr(e.projectId, w.ownerA, { contactPointId: p }), "no_consent");
        await none(e.projectId);
      });

      it("refuses a chosen number with consent false while another number of the customer consents, and takes the consenting one", async () => {
        const e = await executedAt(w, "10000.00");
        const no = (await w.pool.query<{ id: string }>("insert into contact_point (company_id, contact_id, kind, value, normalized, consent_text) values ($1, $2, 'phone', '605-555-0178', '+16055550178', false) returning id", [w.companyA, e.owner.contactId])).rows[0]!.id;
        expect((await w.pool.query("select consent_text from contact_point where id = $1", [e.owner.phonePointId])).rows[0].consent_text).toBe(true);
        refused(await rr(e.projectId, w.ownerA, { contactPointId: no }), "no_consent");
        await none(e.projectId);
        const yes = await rr(e.projectId, w.ownerA, { contactPointId: e.owner.phonePointId });
        expect(yes.status, JSON.stringify(yes.body)).toBe(201);
        expect(yes.body.reviewRequest.contactPointId).toBe(e.owner.phonePointId);
      });

      it("refuses a number opted out on an earlier job under another, unmerged contact (the hand-over path's contact_point_opted_out)", async () => {
        const earlier = await executedAt(w, "10000.00");
        const e = await executedAt(w, "10000.00");
        await w.pool.query("insert into encounter_outcome (company_id, project_id, kind, by_user_id) values ($1, $2, 'opt_out', $3)", [w.companyA, earlier.projectId, w.ownerA.userId]);
        const same = (await w.pool.query<{ id: string }>("insert into contact_point (company_id, contact_id, kind, value, normalized, consent_text) select company_id, $2, 'phone', value, normalized, true from contact_point where id = $1 returning id", [earlier.owner.phonePointId, e.owner.contactId])).rows[0]!.id;
        refused(await rr(e.projectId, w.ownerA, { contactPointId: same }), "opted_out");
        await none(e.projectId);
      });

      describe("a customer merged from another contact", () => {
        /** A second contact (one phone number) merged into the job's customer. */
        const mergeMember = async (survivor: string, consentText: boolean) => {
          const member = (await w.pool.query<{ id: string }>("insert into contact (company_id, name) values ($1, 'Synthetic Member') returning id", [w.companyA])).rows[0]!.id;
          await w.pool.query("insert into contact_point (company_id, contact_id, kind, value, normalized, consent_text) values ($1, $2, 'phone', '605-555-0190', '+16055550190', $3)", [w.companyA, member, consentText]);
          await w.pool.query("update contact set merged_into = $2, merged_by = $3, merged_at = now() where id = $1", [member, survivor, w.ownerA.userId]);
          return member;
        };

        it("refuses when a contact merged into the customer asked for no more texts", async () => {
          const e = await executedAt(w, "10000.00");
          const member = await mergeMember(e.owner.contactId, true);
          await w.pool.query("update contact set stop_text_at = now(), stop_text_by = $2 where id = $1", [member, w.ownerA.userId]);
          refused(await rr(e.projectId, w.ownerA, { contactPointId: e.owner.phonePointId }), "stopped");
          await none(e.projectId);
        });

        it("refuses when a merged member's number has text consent false, though the chosen number's is true", async () => {
          const e = await executedAt(w, "10000.00");
          expect((await w.pool.query("select consent_text from contact_point where id = $1", [e.owner.phonePointId])).rows[0].consent_text).toBe(true);
          await mergeMember(e.owner.contactId, false);
          refused(await rr(e.projectId, w.ownerA, { contactPointId: e.owner.phonePointId }), "no_consent");
          await none(e.projectId);
        });
      });

      it("answers 409 key_reused to a repeat with another body or number, and the same row to an identical repeat", async () => {
        const e = await executedAt(w, "10000.00");
        const second = (await w.pool.query<{ id: string }>("insert into contact_point (company_id, contact_id, kind, value, normalized, consent_text) values ($1, $2, 'phone', '605-555-0191', '+16055550191', true) returning id", [w.companyA, e.owner.contactId])).rows[0]!.id;
        const first = await rr(e.projectId, w.ownerA, { contactPointId: e.owner.phonePointId });
        expect(first.status, JSON.stringify(first.body)).toBe(201);
        const same = await rr(e.projectId, w.ownerA, { contactPointId: e.owner.phonePointId });
        expect([same.status, same.body.replayed, same.body.reviewRequest.id]).toEqual([200, true, first.body.reviewRequest.id]);
        const otherBody = await rr(e.projectId, w.ownerA, { contactPointId: e.owner.phonePointId, body: "A different message." });
        expect([otherBody.status, otherBody.body.error], JSON.stringify(otherBody.body)).toEqual([409, "key_reused"]);
        const otherNumber = await rr(e.projectId, w.ownerA, { contactPointId: second });
        expect([otherNumber.status, otherNumber.body.error], JSON.stringify(otherNumber.body)).toEqual([409, "key_reused"]);
        expect((await w.pool.query("select body, contact_point_id from review_request where project_id = $1", [e.projectId])).rows).toEqual([{ body: BODY, contact_point_id: e.owner.phonePointId }]);
      });

      it("answers 400 for a number that is not a phone number of the job's customer, or no number at all", async () => {
        const e = await executedAt(w, "10000.00");
        const other = await executedAt(w, "10000.00"); // another customer's phone number
        for (const contactPointId of [other.owner.phonePointId, e.owner.emailPointId, randomUUID(), "not-an-id"]) {
          const r = await rr(e.projectId, w.ownerA, { contactPointId });
          expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([400, "invalid"]);
        }
        const missing = await w.request(w.ownerA, "POST", at(e.projectId, "/review-request"), { body: BODY });
        expect(missing.status).toBe(400);
        await none(e.projectId);
      });

      it("takes a customer who consents on the chosen number, and stores that number", async () => {
        const e = await executedAt(w, "10000.00");
        const r = await rr(e.projectId, w.ownerA, { contactPointId: e.owner.phonePointId });
        expect(r.status, JSON.stringify(r.body)).toBe(201);
        expect(r.body.reviewRequest).toMatchObject({ contactPointId: e.owner.phonePointId, body: BODY });
        expect((await w.pool.query("select contact_point_id from review_request where project_id = $1", [e.projectId])).rows[0].contact_point_id).toBe(e.owner.phonePointId);
      });
    });

    it("Sales hands it over on their own job", async () => {
      const e = await paidJob();
      await soldBy(e.projectId, gabe.userId);
      const made = await rr(e.projectId, gabe);
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      expect(made.body.reviewRequest).toMatchObject({ projectId: e.projectId, handedTo: gabe.membershipId, handedBy: gabe.membershipId });
      expect((await result(e.projectId, gabe, { result: "no_answer" })).status).toBe(200);
    });
  });
});

describe.skipIf(!hasDatabase)("A37: a finaled date from the City lookup clears the close gate like a typed one", () => {
  let w: World;
  let layers: RecordedLayers;
  beforeAll(async () => {
    layers = recordedLayers(
      [{ ...permitFeature(5012, { PERMITNUMBER: "SYN-B-F001", MAINADDRESS: "430 Synthetic Ave", PERMITSTATUS: "Finaled", WORKCLASS: "Reshingle", APPLYDATE: Date.UTC(2026, 9, 1), ISSUEDATE: Date.UTC(2026, 9, 5), FINALIZEDATE: Date.UTC(2026, 10, 2, 18) }), geometry: null }],
      [],
    );
    w = await createWorld({ city: layers.deps });
    for (const layer of ["permits", "parcels"]) {
      expect((await w.request(w.ownerA, "POST", "/api/city/refresh", { layer })).status).toBe(202);
      await settleCityRuns();
    }
  }, 120_000);
  afterAll(async () => w?.close());

  it("lists the permit reason, then not, once Use these saves the City's finaled date", async () => {
    const created = await w.request(w.ownerA, "POST", "/api/projects", {
      idempotencyKey: key("project"), workType: "replacement", leadSource: "phone_call", nextAction: "Measure the roof", nextActionDue: "2026-11-12",
      property: { addressLine: "430 Synthetic Ave", city: "Sioux Falls", state: "SD" },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const id = created.body.project.id as string;
    const reasons = async () => ((await w.request(w.ownerA, "GET", `/api/projects/${id}/closeout`)).body.closeAllowed.reasons ?? []).map((r: { code: string }) => r.code);
    expect(await reasons()).toContain("permit_final_not_passed");
    const hit = (await w.request(w.ownerA, "POST", `/api/projects/${id}/permit-lookup`, { permitNumber: "SYN-B-F001", storedOnly: true })).body.results[0];
    expect(hit).toMatchObject({ savedAs: "completed", completedWork: true });
    const used = await w.request(w.ownerA, "POST", `/api/projects/${id}/permit-lookup/use`, { idempotencyKey: key("use"), token: hit.token });
    expect(used.body.permit).toMatchObject({ status: "completed", finaledOn: "2026-11-02" });
    expect(await reasons()).not.toContain("permit_final_not_passed");
  });
});

describe.skipIf(!hasDatabase)("A37: the lien inputs (1.4f)", () => {
  let w: World;
  const DAYS = { days: 120n, coversThrough: "2028-12-31" };
  const NOT_ACCEPTED = { days: null, coversThrough: "2028-12-31" } as unknown as { days: bigint; coversThrough: string };
  beforeAll(async () => { w = await paymentsWorld("a37lien"); });
  afterAll(async () => w?.close?.());

  const sql = async (text: string, params: unknown[]) => (await w.pool.query(text, params)).rows[0].d as string;
  const day = (ea: ExecutedAgreement, plus = 0) => sql("select to_char(((now() at time zone $1)::date) + $2::int,'YYYY-MM-DD') d", [ea.timeZone, plus]);
  const plus120 = (d: string) => sql("select to_char(($1::date) + 120, 'YYYY-MM-DD') d", [d]);
  const work = (ea: ExecutedAgreement, d: string, kind: "work" | "callback" | "warranty_visit" = "work") =>
    asMember(w, w.ownerA, (c: pg.PoolClient) => recordWorkDay(c, ea.agreementId, { day: d as never, kind, correctsId: null, note: null, key: key("wd"), requestSha256: sha256(`w|${kind}|${d}`) }, NOT_ACCEPTED));
  const material = (ea: ExecutedAgreement, d: string, kind: "delivery" | "return" | "credit" | "pickup" = "delivery") =>
    asMember(w, w.ownerA, (c: pg.PoolClient) => recordMaterialDay(c, ea.agreementId, { day: d as never, kind, correctsId: null, note: null, key: key("md"), requestSha256: sha256(`m|${kind}|${d}`) }, NOT_ACCEPTED));
  const view = (ea: ExecutedAgreement, input = DAYS) => asMember(w, w.ownerA, (c: pg.PoolClient) => lienView(c, ea.agreementId, input));
  const aged = async () => {
    const ea = await executedAgreement(w);
    await backdateExecution(w, ea.agreementId, 20);
    return ea;
  };
  async function completedOn(ea: ExecutedAgreement, ago: number): Promise<void> {
    const c = await w.pool.connect();
    try {
      await c.query("begin");
      await c.query("set local session_replication_role = replica");
      await c.query(
        `insert into completion_record (company_id, project_id, kind, idempotency_key, request_sha256, created_by, created_at, created_xact, completed_on)
         values ($1, $2, 'physical', $3, $4, $5, now(), 0, (select (now() at time zone c.time_zone)::date from company c where c.id = $1) - $6::int)`,
        [w.companyA, ea.projectId, key("phys"), sha256("physical"), w.ownerA.userId, ago],
      );
      await c.query("commit");
    } finally {
      c.release();
    }
  }

  it("counts from the later of the last work day and the last material delivery", async () => {
    const a = await aged();
    await work(a, await day(a, -10));
    await material(a, await day(a, -3));
    const v = await view(a);
    expect(v.lienBasis).toBe("material_delivery");
    expect(v.lienDeadline).toEqual({ known: true, value: await plus120(await day(a, -3)) });
    const b = await aged();
    await work(b, await day(b, -2));
    await material(b, await day(b, -9));
    const vb = await view(b);
    expect(vb.lienBasis).toBe("work_day");
    expect(vb.lienDeadline).toEqual({ known: true, value: await plus120(await day(b, -2)) });
  });

  it("a callback, a warranty visit, a return, a credit or a pick-up never moves the date", async () => {
    const a = await aged();
    await work(a, await day(a, -10));
    await material(a, await day(a, -8));
    const before = await view(a);
    await work(a, await day(a, -1), "callback");
    await work(a, await day(a, -1), "warranty_visit");
    for (const kind of ["return", "credit", "pickup"] as const) await material(a, await day(a, -1), kind);
    const after = await view(a);
    expect(after.lastWorkDay).toEqual({ known: true, value: await day(a, -10) });
    expect(after.lastMaterialDay).toEqual({ known: true, value: await day(a, -8) });
    expect(after.lienDeadline).toEqual(before.lienDeadline);
    expect(after.lienDeadline).toEqual({ known: true, value: await plus120(await day(a, -8)) });
  });

  it("physical completion stops the count: a later work day or delivery stays listed and does not move the date", async () => {
    const a = await aged();
    await work(a, await day(a, -9));
    await material(a, await day(a, -6));
    await work(a, await day(a, -2));
    await material(a, await day(a, -1));
    await completedOn(a, 4);
    const v = await view(a);
    expect(v.workDays).toHaveLength(2);
    expect(v.materialDays).toHaveLength(2);
    expect(v.lienDeadline).toEqual({ known: true, value: await plus120(await day(a, -6)) });
  });

  it("reads unknown, never a date, when the 120-day setting is not accepted, when the covered period ends early, and when no date is recorded", async () => {
    const a = await aged();
    await work(a, await day(a, -5));
    const unset = (await view(a, NOT_ACCEPTED)).lienDeadline;
    expect(unset.known).toBe(false);
    expect((unset as { reason: string }).reason.length).toBeGreaterThan(5);
    expect((await view(a, { days: 120n, coversThrough: "2026-01-01" })).lienDeadline.known).toBe(false);
    const none = await aged();
    expect((await view(none)).lienDeadline).toEqual({ known: false, reason: "no work day or material delivery recorded" });
  });
});
