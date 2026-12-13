import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, newProject, type Member, type World } from "./helpers";
import { executedAt, type ExecutedAt } from "./payment-api-helpers";
import { addPrices, key, ODD_PRICES, syntheticFull } from "./quote-helpers";

// A36a-1 reads (brief docs/briefs/a36a-1-production-screen.md, "Plan gate for the reads PR"): the job's schedule chain and its work order
// versions with their decisions. Both are gated by permit.read (the Production area's read). Every value is synthetic.

const pdf = (label: string) => Buffer.from(`%PDF-1.4\n% synthetic ${label} ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");

describe.skipIf(!hasDatabase)("A36a-1 reads: schedule chain and work orders", () => {
  let w: World;
  let admin: Member;
  let pm: Member;
  let salesOther: Member;
  let gcA: Member;
  let gcB: Member;
  let job: ExecutedAt; // the Owner's job, sold by estimatorA
  let gone: { projectId: string }; // a job later deleted
  let crewMemberId: string;
  let crewTwoId: string;
  let woV1: string;
  let woV2: string;

  const url = (pid: string, tail: string) => `/api/projects/${pid}/${tail}`;
  const headEntry = async (pid: string, kind = "install") =>
    (await w.pool.query("select id from schedule_entry e where project_id = $1 and kind = $2 and not exists (select 1 from schedule_entry n where n.supersedes_id = e.id)", [pid, kind])).rows[0]?.id ?? null;
  const headWo = async (pid: string) =>
    (await w.pool.query("select id from work_order_version v where project_id = $1 and not exists (select 1 from work_order_version n where n.supersedes_id = v.id)", [pid])).rows[0]?.id ?? null;
  const entry = async (pid: string, over: Record<string, unknown> = {}) =>
    w.request(w.ownerA, "POST", url(pid, "schedule-entries"), { idempotencyKey: key("entry"), kind: "install", expectedHeadEntryId: await headEntry(pid, (over.kind as string) ?? "install"), startsOn: "2027-03-01", endsOn: "2027-03-02", status: "tentative", ...over });
  const wo = async (pid: string) =>
    w.request(w.ownerA, "POST", url(pid, "work-orders"), { idempotencyKey: key("wo"), expectedHeadWorkOrderId: await headWo(pid), notes: ["Tarp the porch before tear-off."] });
  const schedule = (m: Member | null, pid: string) => w.request(m, "GET", url(pid, "schedule-entries"));
  const orders = (m: Member | null, pid: string) => w.request(m, "GET", url(pid, "work-orders"));

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a36a1") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
    admin = await w.addMember(w.companyA, "owner_admin", "admin@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    salesOther = await w.addMember(w.companyA, "estimator", "sales-other@company-a.test");
    gcA = await w.addMember(w.companyA, "general_contractor", "gc-a@company-a.test");
    gcB = await w.addMember(w.companyA, "general_contractor", "gc-b@company-a.test");
    const crew = await w.request(w.ownerA, "POST", "/api/crew-members", { idempotencyKey: key("crew"), displayName: "Synthetic Crew One", trades: ["shingle"], userId: w.crewA.userId, form1099: false });
    expect(crew.status, JSON.stringify(crew.body)).toBe(201);
    crewMemberId = crew.body.crewMember.id;
    const ins = await w.send(w.ownerA, "POST", `/api/crew-members/${crewMemberId}/documents`, pdf("ins"), { "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": "insurance_certificate", "x-rooftec-expires-on": "2099-12-31" });
    expect(ins.status, JSON.stringify(ins.body)).toBe(201);

    const crew2 = await w.request(w.ownerA, "POST", "/api/crew-members", { idempotencyKey: key("crew"), displayName: "Synthetic Crew Two", trades: ["shingle"], form1099: false });
    expect(crew2.status, JSON.stringify(crew2.body)).toBe(201);
    crewTwoId = crew2.body.crewMember.id;

    job = await executedAt(w, "9000.00");
    gone = await newProject(w, w.ownerA, "9 Synthetic Gone Way");
    expect((await w.request(w.ownerA, "POST", url(job.projectId, "crew"), { userId: w.crewA.userId })).status).toBe(201);

    // the chain: first entry, a move for weather, a confirmation; a delivery entry too
    const first = await entry(job.projectId);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const move = await entry(job.projectId, { startsOn: "2027-03-08", endsOn: "2027-03-09", rescheduleReason: "weather", moveGroup: "5b1c2f0e-1111-4222-8333-444455556666" });
    expect(move.status, JSON.stringify(move.body)).toBe(201);
    const conf = await entry(job.projectId, { startsOn: "2027-03-08", endsOn: "2027-03-09", status: "confirmed", confirmationNote: "Customer confirmed by phone", crewMemberId, rescheduleReason: "crew" });
    expect(conf.status, JSON.stringify(conf.body)).toBe(201);
    expect((await entry(job.projectId, { kind: "delivery", expectedHeadEntryId: null, startsOn: "2027-03-07", endsOn: "2027-03-07" })).status).toBe(201);

    // two work order versions; a decision on the first (before v2) and one on v2
    const v1 = await wo(job.projectId);
    expect(v1.status, JSON.stringify(v1.body)).toBe(201);
    woV1 = v1.body.workOrder.id;
    const rej = await w.request(w.crewA, "POST", `/api/work-orders/${woV1}/decisions`, { idempotencyKey: key("dec"), decision: "rejected", typedName: "Typed Name One", reason: "Dates clash, need $75 a square" });
    expect(rej.status, JSON.stringify(rej.body)).toBe(201);
    const v2 = await wo(job.projectId);
    expect(v2.status, JSON.stringify(v2.body)).toBe(201);
    woV2 = v2.body.workOrder.id;
    const acc = await w.request(w.crewA, "POST", `/api/work-orders/${woV2}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Typed Name One" });
    expect(acc.status, JSON.stringify(acc.body)).toBe(201);
    // the Owner decides for a second crew member on behalf, with a typed name that is not the member's display name
    const behalf = await w.request(w.ownerA, "POST", `/api/work-orders/${woV2}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Typed Name Two", crewMemberId: crewTwoId });
    expect(behalf.status, JSON.stringify(behalf.body)).toBe(201);

    expect((await entry(gone.projectId)).status).toBe(201);
    await w.pool.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now(), deleted_at = now(), deleted_by = $2 where id = $1", [gone.projectId, w.ownerA.userId]);
  }, 900_000);
  afterAll(async () => w?.close());

  describe("GET /projects/:id/schedule-entries", () => {
    it("returns the whole chain newest first with the head of each kind flagged, reasons, move group, note, who and when", async () => {
      const r = await schedule(w.ownerA, job.projectId);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const list = r.body.entries as Array<Record<string, unknown>>;
      expect(list).toHaveLength(4);
      const install = list.filter((e) => e.kind === "install");
      expect(install.map((e) => e.status)).toEqual(["confirmed", "tentative", "tentative"]);
      expect(install.map((e) => e.isHead)).toEqual([true, false, false]);
      expect(list.filter((e) => e.kind === "delivery").map((e) => e.isHead)).toEqual([true]);
      expect(list.filter((e) => e.isHead)).toHaveLength(2);
      const times = list.map((e) => e.createdAt as string);
      expect([...times].sort().reverse()).toEqual(times);
      expect(install[0]).toMatchObject({ confirmationNote: "Customer confirmed by phone", createdBy: w.ownerA.userId, startsOn: "2027-03-08" });
      expect(install[1]).toMatchObject({ rescheduleReason: "weather", moveGroup: "5b1c2f0e-1111-4222-8333-444455556666", supersedesId: install[2]!.id });
      expect(install[2]).toMatchObject({ rescheduleReason: null, supersedesId: null, startsOn: "2027-03-01" });
      expect(r.body.heads).toMatchObject({ install: install[0]!.id });
      // a crew member's name comes with the entry (Sales and the Project manager have no other read that resolves the id); an entry with no crew has null
      expect(install[0]).toMatchObject({ crewMemberId, crewMemberName: "Synthetic Crew One" });
      expect(install[1]).toMatchObject({ crewMemberId: null, crewMemberName: null });
      expect(install[0]!.createdByName).toBeTruthy();
      expect(typeof r.body.heads.delivery).toBe("string");
    });

    it("an empty chain is an empty list", async () => {
      const e = await executedAt(w, "9200.00");
      const r = await schedule(w.ownerA, e.projectId);
      expect([r.status, r.body.entries, r.body.heads]).toEqual([200, [], { install: null, delivery: null }]);
    });

    it("is read by the Owner, an Admin, the Project manager and Sales (own job and another seller's job)", async () => {
      for (const [name, m] of [["Owner", w.ownerA], ["Admin", admin], ["Project manager", pm], ["Sales, sold it", w.estimatorA], ["Sales, other seller", salesOther]] as Array<[string, Member]>) {
        const r = await schedule(m, job.projectId);
        expect([name, r.status], JSON.stringify(r.body)).toEqual([name, 200]);
        expect(r.body.entries).toHaveLength(4);
      }
    });

    it("the General contractor reads it assigned or not, with two General contractors (as the readiness read does)", async () => {
      expect((await w.request(w.ownerA, "POST", url(job.projectId, "gc-assignment"), { membershipId: gcA.membershipId })).status).toBe(201);
      try {
        expect((await schedule(gcA, job.projectId)).status).toBe(200);
        expect((await schedule(gcB, job.projectId)).status).toBe(200);
      } finally {
        await w.request(w.ownerA, "POST", url(job.projectId, "gc-assignment"), { membershipId: null });
      }
    });

    it("refuses Crew (403), another company's job (404) and a signed-out caller", async () => {
      expect((await schedule(w.crewA, job.projectId)).status).toBe(403);
      expect((await schedule(w.ownerB, job.projectId)).status).toBe(404);
      expect((await schedule(null, job.projectId)).status).toBe(401);
      expect((await schedule(w.ownerA, "00000000-0000-4000-8000-000000000000")).status).toBe(404);
    });

    it("a deleted job is 404 for everyone but the Owner or an Admin", async () => {
      for (const m of [pm, w.estimatorA, gcA]) expect((await schedule(m, gone.projectId)).status).toBe(404);
      expect((await schedule(w.ownerA, gone.projectId)).status).toBe(200);
      expect((await schedule(admin, gone.projectId)).status).toBe(200);
    });
  });

  describe("GET /projects/:id/work-orders", () => {
    it("returns every version newest first, each with its decisions", async () => {
      const r = await orders(w.ownerA, job.projectId);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const list = r.body.workOrders as Array<{ id: string; number: number; content: unknown; fixedLines: unknown; isHead: boolean; decisions: Array<Record<string, unknown>> }>;
      expect(list.map((v) => v.id)).toEqual([woV2, woV1]);
      expect(list.map((v) => [v.number, v.isHead])).toEqual([[2, true], [1, false]]);
      expect(list[0]!.content).toBeTruthy();
      expect(list[0]!.fixedLines).toBeTruthy();
      expect(list[0]!.decisions).toHaveLength(2);
      expect(list[0]!.decisions[0]).toMatchObject({ workOrderVersionId: woV2, decision: "accepted", typedName: "Typed Name One", reason: null, onBehalf: false, crewMemberId });
      expect(typeof list[0]!.decisions[0]!.createdAt).toBe("string");
      expect(list[1]!.decisions[0]).toMatchObject({ workOrderVersionId: woV1, decision: "rejected", reason: "Dates clash, need $75 a square", typedName: "Typed Name One", reasonHidden: false });
      expect(r.body.headId).toBe(woV2);
    });

    it("each version names who wrote it and the contract version it was made from; each decision names its crew member and who recorded it", async () => {
      const r = await orders(w.ownerA, job.projectId);
      const list = r.body.workOrders as Array<{ id: string; createdBy: string; createdByName: string; contractVersionId: string; decisions: Array<Record<string, unknown>> }>;
      const contract = (await w.pool.query("select id, contract_version_id from work_order_version where project_id = $1 order by number", [job.projectId])).rows as Array<{ id: string; contract_version_id: string }>;
      expect(contract).toHaveLength(2);
      for (const v of list) {
        expect(v.createdBy).toBe(w.ownerA.userId);
        expect(typeof v.createdByName).toBe("string");
        expect(v.createdByName).toBeTruthy();
        expect(v.contractVersionId).toBe(contract.find((c) => c.id === v.id)!.contract_version_id);
      }
      const [first, behalf] = list[0]!.decisions;
      expect(first).toMatchObject({ crewMemberId, crewMemberName: "Synthetic Crew One", onBehalf: false, createdBy: w.crewA.userId });
      expect(typeof first!.createdByName).toBe("string");
      expect(behalf).toMatchObject({ crewMemberId: crewTwoId, crewMemberName: "Synthetic Crew Two", onBehalf: true, typedName: "Typed Name Two", createdBy: w.ownerA.userId });
      expect(behalf!.createdByName).toBe(list[0]!.createdByName);
    });

    it("a decline's reason and typed name go to the Owner, an Admin and the General contractor (crew.rate); Sales and the Project manager get null and reasonHidden", async () => {
      for (const [name, m] of [["Owner", w.ownerA], ["Admin", admin], ["General contractor", gcA], ["General contractor, other", gcB]] as Array<[string, Member]>) {
        const r = await orders(m, job.projectId);
        expect([name, r.status]).toEqual([name, 200]);
        const list = r.body.workOrders as Array<{ decisions: Array<Record<string, unknown>> }>;
        expect([name, list[1]!.decisions[0]]).toEqual([name, expect.objectContaining({ decision: "rejected", reason: "Dates clash, need $75 a square", typedName: "Typed Name One", reasonHidden: false })]);
        expect([name, list[0]!.decisions[0]]).toEqual([name, expect.objectContaining({ decision: "accepted", typedName: "Typed Name One", reasonHidden: false })]);
      }
      for (const [name, m] of [["Project manager", pm], ["Sales, sold it", w.estimatorA], ["Sales, other seller", salesOther]] as Array<[string, Member]>) {
        const r = await orders(m, job.projectId);
        expect([name, r.status]).toEqual([name, 200]);
        const list = r.body.workOrders as Array<{ decisions: Array<Record<string, unknown>> }>;
        for (const d of list.flatMap((v) => v.decisions)) {
          expect([name, d.reason, d.typedName, d.reasonHidden]).toEqual([name, null, null, true]);
          expect(["decision", "onBehalf", "crewMemberId", "createdAt"].every((k) => k in d)).toBe(true);
          // the crew member's display name is not a typed text, so it is shown; the crew-typed text is not
          expect(["crewMemberName", "createdByName"].every((k) => typeof d[k] === "string")).toBe(true);
        }
        expect(list[0]!.decisions.map((d) => d.crewMemberName)).toEqual(["Synthetic Crew One", "Synthetic Crew Two"]);
        expect(JSON.stringify(r.body)).not.toMatch(/\$75|Typed Name|Dates clash/);
      }
    });

    it("a job with no work order is an empty list", async () => {
      const e = await executedAt(w, "9300.00");
      const r = await orders(w.ownerA, e.projectId);
      expect([r.status, r.body.workOrders, r.body.headId]).toEqual([200, [], null]);
    });

    it("is read by the Owner, an Admin, the Project manager and Sales (own job and another seller's job)", async () => {
      for (const [name, m] of [["Owner", w.ownerA], ["Admin", admin], ["Project manager", pm], ["Sales, sold it", w.estimatorA], ["Sales, other seller", salesOther]] as Array<[string, Member]>) {
        const r = await orders(m, job.projectId);
        expect([name, r.status], JSON.stringify(r.body)).toEqual([name, 200]);
        expect(r.body.workOrders).toHaveLength(2);
      }
    });

    it("the General contractor reads it assigned or not, with two General contractors (as the readiness read does)", async () => {
      expect((await w.request(w.ownerA, "POST", url(job.projectId, "gc-assignment"), { membershipId: gcA.membershipId })).status).toBe(201);
      try {
        expect((await orders(gcA, job.projectId)).status).toBe(200);
        expect((await orders(gcB, job.projectId)).status).toBe(200);
      } finally {
        await w.request(w.ownerA, "POST", url(job.projectId, "gc-assignment"), { membershipId: null });
      }
    });

    it("refuses Crew (403), another company's job (404) and a signed-out caller", async () => {
      expect((await orders(w.crewA, job.projectId)).status).toBe(403);
      expect((await orders(w.ownerB, job.projectId)).status).toBe(404);
      expect((await orders(null, job.projectId)).status).toBe(401);
      expect((await orders(w.ownerA, "00000000-0000-4000-8000-000000000000")).status).toBe(404);
    });

    it("a deleted job is 404 for everyone but the Owner or an Admin", async () => {
      for (const m of [pm, w.estimatorA, gcA]) expect((await orders(m, gone.projectId)).status).toBe(404);
      expect((await orders(w.ownerA, gone.projectId)).status).toBe(200);
      expect((await orders(admin, gone.projectId)).status).toBe(200);
    });
  });

  describe("no amount, no customer", () => {
    it("neither body carries a dollar sign, a money-like key, the customer's name or a phone number", async () => {
      const moneyKey = /(cents|price|cost|total|rate|margin|amount|balance|paid|due|deposit)/i;
      const keysOf = (v: unknown, out: string[] = []): string[] => {
        if (Array.isArray(v)) v.forEach((x) => keysOf(x, out));
        else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { out.push(k); keysOf(x, out); }
        return out;
      };
      for (const m of [w.ownerA, pm, w.estimatorA, gcA]) {
        for (const r of [await schedule(m, job.projectId), await orders(m, job.projectId)]) {
          expect(r.status).toBe(200);
          const text = JSON.stringify(r.body);
          // The Owner and the General contractor (crew.rate) are shown a decline's reason, crew-typed text that may name a crew rate.
          if (m === pm || m === w.estimatorA) expect(text).not.toContain("$");
          expect(keysOf(r.body).filter((k) => moneyKey.test(k))).toEqual([]);
          expect(text).not.toMatch(/Pat Payer|\+?\d{3}[-. )]\d{3}[-. ]\d{4}/);
        }
      }
    });
  });
  // Last: a stored role change is append-only, so the cells are put back to Read at the end.
  describe("a Production cell stored as none", () => {
    it("closes both reads for the Project manager; Read opens them again", async () => {
      const store = async (level: string) => {
        // permit.read is the read of two cells, Production and the permit record: a role holds it while either covers it, so both are stored.
        for (const area of ["production", "permitRecord"]) {
          const r = await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "project_manager", area, level });
          expect(r.status, JSON.stringify(r.body)).toBe(201);
        }
      };
      await store("none");
      try {
        expect((await schedule(pm, job.projectId)).status).toBe(403);
        expect((await orders(pm, job.projectId)).status).toBe(403);
        expect((await schedule(w.ownerA, job.projectId)).status).toBe(200);
      } finally {
        await store("read");
      }
      expect((await schedule(pm, job.projectId)).status).toBe(200);
      expect((await orders(pm, job.projectId)).status).toBe(200);
    });

    it("one cell alone does not close it: Production none with the permit record at Read still reads (permit.read is both cells' read)", async () => {
      const set = (area: string, level: string) => w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "project_manager", area, level });
      expect((await set("production", "none")).status).toBe(201);
      try {
        expect((await schedule(pm, job.projectId)).status).toBe(200);
      } finally {
        expect((await set("production", "read")).status).toBe(201);
      }
    });
  });
});
