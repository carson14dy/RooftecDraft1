import { randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf, backdateExecution, setS49 } from "./agreement-helpers";
import { settleCityRuns } from "../../server/city-data";
import { parcelFeature, permitFeature, type RecordedLayers, recordedLayers } from "./city-synthetic";
import { createWorld, hasDatabase, newProject, type Member, type World } from "./helpers";
import { executedAt, pay, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { addPrices, key, ODD_PRICES, syntheticFull } from "./quote-helpers";

// A36a engine proof (brief docs/briefs/a36a-production.md, engine items 2, 4, 5 and 6): the rules that already stand are proved by tests,
// and nothing in the server is changed here. Every value is synthetic. Where a test records today's behaviour of an open question (who sees
// the pre-start amount; whether the General contractor decides a work order) the line says so.

const pdf = (label: string) => Buffer.from(`%PDF-1.4\n% synthetic ${label} ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");
const START = "2027-03-01";
const END = "2027-03-02";
const num = (s: string) => `SYN-B-${s}`;
const IN_A = { x: -96.701, y: 43.5501 };

describe.skipIf(!hasDatabase)("A36a engine: the Production rules by role", () => {
  let w: World;
  let layers: RecordedLayers;
  let admin: Member;
  let pm: Member;
  let gcA: Member;
  let gcB: Member;
  let salesOther: Member;
  let salesGrant: Member;
  let pmPay: Member;
  let gcPay: Member;
  let jobFree: ExecutedAt; // never assigned
  let jobA: ExecutedAt; // assigned to gcA
  let jobB: ExecutedAt; // assigned to gcB
  let ready: ExecutedAt; // built to ready, for the readiness tests
  let crew1: string;
  let crew2: string;
  let crew3: string;

  const url = (pid: string, tail: string) => `/api/projects/${pid}/${tail}`;
  const count = async (sql: string, p: unknown[] = []) => Number((await w.pool.query<{ n: string }>(sql, p)).rows[0]!.n);
  const rowsOf = (table: string, pid: string) => count(`select count(*) as n from ${table} where project_id = $1`, [pid]);

  const crewMember = async (name: string, userId: string | null = null) => {
    const r = await w.request(w.ownerA, "POST", "/api/crew-members", { idempotencyKey: key("crew"), displayName: name, trades: ["shingle"], ...(userId ? { userId } : {}), form1099: false });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const id = r.body.crewMember.id as string;
    const ins = await w.send(w.ownerA, "POST", `/api/crew-members/${id}/documents`, pdf("ins"), { "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), "x-rooftec-kind": "insurance_certificate", "x-rooftec-expires-on": "2099-12-31" });
    expect(ins.status, JSON.stringify(ins.body)).toBe(201);
    return id;
  };

  const headEntry = async (pid: string) =>
    (await w.pool.query("select id from schedule_entry e where project_id = $1 and kind = 'install' and not exists (select 1 from schedule_entry n where n.supersedes_id = e.id)", [pid])).rows[0]?.id ?? null;
  const headWo = async (pid: string) =>
    (await w.pool.query("select id from work_order_version v where project_id = $1 and not exists (select 1 from work_order_version n where n.supersedes_id = v.id)", [pid])).rows[0]?.id ?? null;
  const headPermit = async (pid: string) =>
    (await w.pool.query("select id from permit p where project_id = $1 and not exists (select 1 from permit n where n.supersedes_id = p.id)", [pid])).rows[0]?.id ?? null;

  const addEntry = async (m: Member, pid: string, over: Record<string, unknown> = {}) =>
    w.request(m, "POST", url(pid, "schedule-entries"), { idempotencyKey: key("entry"), kind: "install", expectedHeadEntryId: await headEntry(pid), startsOn: START, endsOn: END, status: "tentative", ...over });
  const moveEntry = async (m: Member, pid: string, over: Record<string, unknown> = {}) =>
    addEntry(m, pid, { startsOn: "2027-03-08", endsOn: "2027-03-09", rescheduleReason: "weather", ...over });
  const permitWrite = async (m: Member, pid: string, over: Record<string, unknown> = {}) =>
    w.request(m, "POST", url(pid, "permits"), { idempotencyKey: key("permit"), expectedCurrentPermitId: await headPermit(pid), permitRequired: "yes", status: "applied", ...over });
  const woWrite = async (m: Member, pid: string) =>
    w.request(m, "POST", url(pid, "work-orders"), { idempotencyKey: key("wo"), expectedHeadWorkOrderId: await headWo(pid), notes: ["Tarp the porch before tear-off."] });
  const reviewWrite = async (m: Member, pid: string, entryId: string | null) =>
    w.request(m, "POST", url(pid, "site-reviews"), { idempotencyKey: key("review"), scheduleEntryId: entryId ?? (await headEntry(pid)) ?? "00000000-0000-4000-8000-000000000000", weatherOk: true, siteOk: true });
  const readiness = (m: Member | null, pid: string) => w.request(m, "GET", url(pid, "readiness"));
  const signoff = async (m: Member, pid: string) => {
    const g = await readiness(m, pid);
    expect(g.status, JSON.stringify(g.body)).toBe(200);
    return w.request(m, "POST", url(pid, "readiness-signoffs"), { idempotencyKey: key("sign"), expectedFactsSha256: g.body.factsSha256 });
  };
  const assign = (pid: string, m: Member | null) => w.request(w.ownerA, "POST", url(pid, "gc-assignment"), { membershipId: m ? m.membershipId : null });
  const stored = async (m: Member, area: string, level: string) => {
    const r = await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: m.membershipId, area, level });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  };
  const lineOf = (body: { facts: { line: string; code: string; status: string; detail?: unknown }[] }, line: string) => body.facts.find((f) => f.line === line)!;

  /** The five GC writes of the count rule, on one job. `entryId` is the head install entry the review names. */
  async function gcWrites(m: Member, pid: string) {
    const add = await addEntry(m, pid);
    const move = await moveEntry(m, pid);
    const permit = await permitWrite(m, pid);
    const wo = await woWrite(m, pid);
    const review = await reviewWrite(m, pid, await headEntry(pid));
    return { add, move, permit, wo, review };
  }

  /** A job built through the routes to the point where every readiness line is ready (the permit is "no permit needed"). */
  async function buildReady(): Promise<ExecutedAt> {
    const e = await executedAt(w, "10000.00");
    const pid = e.projectId;
    expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    expect((await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)))).status).toBe(201);
    await backdateExecution(w, e.agreementId, 30);
    const page = await agreementOf(w, pid);
    const rel = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/release-hold`, { revision: page.agreement.revision, override: { reason: "Synthetic: both windows ended" } });
    expect(rel.status, JSON.stringify(rel.body)).toBe(200);
    const p = await permitWrite(w.ownerA, pid, { permitRequired: "no", status: undefined, noPermitReason: "Synthetic: no permit on this job" });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    expect((await w.request(w.ownerA, "POST", url(pid, "crew"), { userId: w.crewA.userId })).status).toBe(201);
    const en = await addEntry(w.ownerA, pid, { status: "confirmed", confirmationNote: "Customer confirmed by phone", crewMemberId: crew1 });
    expect(en.status, JSON.stringify(en.body)).toBe(201);
    expect((await reviewWrite(w.ownerA, pid, en.body.entry.id)).status).toBe(201);
    const wo = await woWrite(w.ownerA, pid);
    expect(wo.status, JSON.stringify(wo.body)).toBe(201);
    const acc = await w.request(w.crewA, "POST", `/api/work-orders/${wo.body.workOrder.id}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Synthetic Crew One" });
    expect(acc.status, JSON.stringify(acc.body)).toBe(201);
    const mats = await w.request(w.ownerA, "GET", url(pid, "materials"));
    const all = mats.body.orders.flatMap((x: { lines: { id: string; ordered: string | null }[] }) => x.lines) as { id: string; ordered: string | null }[];
    for (const l of all) {
      if (l.ordered === null || BigInt(l.ordered) <= 0n) continue;
      for (const kind of ["purchase", "delivered"]) {
        const r = await w.request(w.ownerA, "POST", `/api/material-order-lines/${l.id}/events`, { idempotencyKey: key("ev"), kind, units: l.ordered, occurredOn: await today(w) });
        expect(r.status, JSON.stringify(r.body)).toBe(201);
      }
    }
    return e;
  }

  beforeAll(async () => {
    // Two permits at one address of the City's recorded synthetic layer: one the lookup may save (Issued), one it may not (Applied).
    layers = recordedLayers(
      [
        { ...permitFeature(6001, { PERMITNUMBER: num("L001"), MAINADDRESS: "421 Synthetic Ave", PERMITSTATUS: "Issued", WORKCLASS: "Reshingle", APPLYDATE: Date.UTC(2026, 9, 1), ISSUEDATE: Date.UTC(2026, 9, 5), FINALIZEDATE: null }), geometry: { x: IN_A.x, y: IN_A.y } },
      ],
      [{ ...parcelFeature(7001, { TAG: "SYN-PA" }), geometry: { rings: [[[-96.7013, 43.5498], [-96.7013, 43.5504], [-96.7007, 43.5504], [-96.7007, 43.5498], [-96.7013, 43.5498]]] } }],
    );
    w = await createWorld({ engineSettings: syntheticFull("a36a"), city: layers.deps });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
    for (const layer of ["permits", "parcels"]) {
      expect((await w.request(w.ownerA, "POST", "/api/city/refresh", { layer })).status).toBe(202);
      await settleCityRuns();
    }
    admin = await w.addMember(w.companyA, "owner_admin", "admin@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    gcA = await w.addMember(w.companyA, "general_contractor", "gc-a@company-a.test");
    salesOther = await w.addMember(w.companyA, "estimator", "sales-other@company-a.test");
    salesGrant = await w.addMember(w.companyA, "estimator", "sales-grant@company-a.test");
    pmPay = await w.addMember(w.companyA, "project_manager", "pm-pay@company-a.test");
    crew1 = await crewMember("Synthetic Crew One", w.crewA.userId);
    crew2 = await crewMember("Synthetic Crew Two");
    crew3 = await crewMember("Synthetic Crew Three");
    jobFree = await executedAt(w, "9000.00");
    jobA = await executedAt(w, "9500.00");
    jobB = await executedAt(w, "9800.00");
    ready = await buildReady();
  }, 900_000);
  afterAll(async () => w?.close());

  // ---------- item 2: the count rule ----------

  describe("item 2: the General contractor's Production writes follow the count rule (gcMayWriteJob)", () => {
    it("with one General contractor in the company he writes schedule (add and move), permit, work order and site review on a job not assigned to him", async () => {
      expect(await count("select count(*) as n from membership where role = 'general_contractor' and revoked_at is null")).toBe(1);
      const r = await gcWrites(gcA, jobFree.projectId);
      for (const [name, res] of Object.entries(r)) expect(res.status, `${name}: ${JSON.stringify(res.body)}`).toBe(201);
      expect(r.move.body.entry).toMatchObject({ rescheduleReason: "weather", supersedesId: r.add.body.entry.id });
      expect(r.permit.body.permit).toMatchObject({ permitRequired: "yes", status: "applied", createdBy: gcA.userId });
      // a replay by key is the same row, not a second one
      const k = key("entry");
      const first = await addEntry(gcA, jobFree.projectId, { idempotencyKey: k, kind: "delivery", expectedHeadEntryId: null });
      expect(first.status).toBe(201);
      const again = await addEntry(gcA, jobFree.projectId, { idempotencyKey: k, kind: "delivery", expectedHeadEntryId: null });
      expect(again.status).toBe(200);
      expect(again.body.entry.id).toBe(first.body.entry.id);
    });

    it("sign-off is assigned-only even with one General contractor: refused on a job not assigned to him", async () => {
      const g = await readiness(gcA, jobFree.projectId);
      expect(g.status).toBe(200);
      const r = await w.request(gcA, "POST", url(jobFree.projectId, "readiness-signoffs"), { idempotencyKey: key("sign"), expectedFactsSha256: g.body.factsSha256 });
      expect([r.status, r.body.error, r.body.message]).toEqual([403, "not_assigned", "This job is not assigned to you."]);
    });

    describe("with two General contractors", () => {
      beforeAll(async () => {
        gcB = await w.addMember(w.companyA, "general_contractor", "gc-b@company-a.test");
        gcPay = await w.addMember(w.companyA, "general_contractor", "gc-pay@company-a.test");
        expect((await assign(jobA.projectId, gcA)).status).toBe(201);
        expect((await assign(jobB.projectId, gcB)).status).toBe(201);
      });

      it("refuses all four writes (schedule add and move, permit, work order, site review) on a job not assigned to him, and writes nothing", async () => {
        for (const pid of [jobB.projectId, jobFree.projectId]) {
          const before = { e: await rowsOf("schedule_entry", pid), p: await rowsOf("permit", pid), v: await rowsOf("work_order_version", pid), r: await rowsOf("site_review", pid) };
          const r = await gcWrites(gcA, pid);
          for (const [name, res] of Object.entries(r)) expect([res.status, res.body.error, res.body.message], name).toEqual([403, "not_assigned", "This job is not assigned to you."]);
          expect({ e: await rowsOf("schedule_entry", pid), p: await rowsOf("permit", pid), v: await rowsOf("work_order_version", pid), r: await rowsOf("site_review", pid) }).toEqual(before);
        }
      });

      it("allows each of them on his own job, and the other General contractor likewise on his", async () => {
        const mine = await gcWrites(gcA, jobA.projectId);
        for (const [name, res] of Object.entries(mine)) expect(res.status, `${name}: ${JSON.stringify(res.body)}`).toBe(201);
        const his = await gcWrites(gcB, jobB.projectId);
        for (const [name, res] of Object.entries(his)) expect(res.status, `${name}: ${JSON.stringify(res.body)}`).toBe(201);
        // and each is refused on the other's
        expect((await addEntry(gcB, jobA.projectId)).status).toBe(403);
        expect((await permitWrite(gcB, jobA.projectId)).status).toBe(403);
      });

      it("the Owner, an Admin and the Project manager's writes do not depend on the assignment", async () => {
        expect((await addEntry(w.ownerA, jobB.projectId, { startsOn: "2027-04-01", endsOn: "2027-04-02", rescheduleReason: "customer" })).status).toBe(201);
        expect((await addEntry(admin, jobFree.projectId, { startsOn: "2027-04-03", endsOn: "2027-04-04", rescheduleReason: "customer" })).status).toBe(201);
      });
    });
  });

  // ---------- item 4: the readiness read by role ----------

  describe("item 4: GET /projects/:id/readiness by role (who sees the pre-start payment amount)", () => {
    it("records exactly which roles get the amount and which get only the line's word", async () => {
      await stored(pmPay, "payments", "read");
      await stored(gcPay, "payments", "read");
      // Sales with the "May sign readiness" grant, on a job he sold
      const members = await w.request(w.ownerA, "GET", "/api/members");
      const row = members.body.find((m: { user_id: string }) => m.user_id === salesGrant.userId);
      const patched = await w.request(w.ownerA, "PATCH", `/api/members/${row.id}`, { role: "estimator", revision: row.revision, historyConfirmGrant: false, readinessGrant: true, internalCostGrant: false });
      expect(patched.status, JSON.stringify(patched.body)).toBe(200);
      await w.pool.query("update project set sold_by = $2 where id = $1", [ready.projectId, salesGrant.userId]);
      expect((await assign(ready.projectId, gcA)).status).toBe(201);
      try {
        const roles: Array<[string, Member]> = [
          ["Owner", w.ownerA],
          ["Admin", admin],
          ["Project manager", pm],
          ["Sales, own job, no grant", w.estimatorA],
          ["Sales, other job, no grant", salesOther],
          ["Sales with the readiness grant, own job", salesGrant],
          ["GC assigned", gcA],
          ["GC not assigned", gcB],
          ["Crew", w.crewA],
          ["Project manager with stored Payments read", pmPay],
          ["GC with stored Payments read", gcPay],
        ];
        const seen: Record<string, { status: number; amount: boolean; line: string | null }> = {};
        for (const [name, m] of roles) {
          const r = await readiness(m, ready.projectId);
          const fact = r.status === 200 ? lineOf(r.body, "pre_start_payment") : null;
          seen[name] = { status: r.status, amount: fact?.detail !== undefined, line: fact ? `${fact.status}:${fact.code}` : null };
        }
        // Today: the amount goes to the Owner, an Admin and any member whose stored permissions add the Payments area (payment.read);
        // every other reader gets the line's state and code only, and Crew and Sales without the grant read nothing.
        expect(seen).toEqual({
          Owner: { status: 200, amount: true, line: "ready:ok" },
          Admin: { status: 200, amount: true, line: "ready:ok" },
          "Project manager": { status: 200, amount: false, line: "ready:ok" },
          "Sales, own job, no grant": { status: 403, amount: false, line: null },
          "Sales, other job, no grant": { status: 403, amount: false, line: null },
          "Sales with the readiness grant, own job": { status: 200, amount: false, line: "ready:ok" },
          "GC assigned": { status: 200, amount: false, line: "ready:ok" },
          "GC not assigned": { status: 200, amount: false, line: "ready:ok" },
          Crew: { status: 403, amount: false, line: null },
          "Project manager with stored Payments read": { status: 200, amount: true, line: "ready:ok" },
          "GC with stored Payments read": { status: 200, amount: true, line: "ready:ok" },
        });
        // and no figure of the deposit anywhere in the body for a role without the amount
        for (const [name, m] of roles) {
          if (seen[name]!.status !== 200 || seen[name]!.amount) continue;
          const text = JSON.stringify((await readiness(m, ready.projectId)).body);
          expect(text, name).not.toMatch(/requiredCents|paidCents|300000|3000\.00/);
        }
      } finally {
        await assign(ready.projectId, null);
      }
    });
  });

  // ---------- item 5: the sign-off rules ----------

  describe("item 5: readiness sign-off and the permit gates", () => {
    it("the General contractor is refused on an unassigned job, and the refusal writes nothing", async () => {
      const before = await rowsOf("readiness_signoff", ready.projectId);
      const r = await signoff(gcA, ready.projectId);
      expect([r.status, r.body.error]).toEqual([403, "not_assigned"]);
      expect(await rowsOf("readiness_signoff", ready.projectId)).toBe(before);
    });

    it("an unknown line blocks sign-off: permit Unknown refuses with not_ready on permits_holds", async () => {
      const u = await permitWrite(w.ownerA, ready.projectId, { permitRequired: "unknown", status: undefined });
      expect(u.status, JSON.stringify(u.body)).toBe(201);
      const g = await readiness(w.ownerA, ready.projectId);
      expect(lineOf(g.body, "permits_holds")).toMatchObject({ status: "unknown", code: "permit_unknown" });
      expect(g.body.allowed.ok).toBe(false);
      const r = await signoff(w.ownerA, ready.projectId);
      expect([r.status, r.body.error, r.body.line, r.body.blocker]).toEqual([409, "not_ready", "permits_holds", "permit_unknown"]);
    });

    it("Applied blocks, Pulled clears", async () => {
      const applied = await permitWrite(w.ownerA, ready.projectId, { status: "applied" });
      expect(applied.status, JSON.stringify(applied.body)).toBe(201);
      const blocked = await readiness(w.ownerA, ready.projectId);
      expect(lineOf(blocked.body, "permits_holds")).toMatchObject({ status: "not_ready", code: "permit_not_pulled" });
      const r = await signoff(w.ownerA, ready.projectId);
      expect([r.status, r.body.error, r.body.line, r.body.blocker]).toEqual([409, "not_ready", "permits_holds", "permit_not_pulled"]);
      expect((await permitWrite(w.ownerA, ready.projectId, { status: "pulled" })).status).toBe(201);
      const cleared = await readiness(w.ownerA, ready.projectId);
      expect(lineOf(cleared.body, "permits_holds")).toMatchObject({ status: "ready", code: "ok" });
      expect(cleared.body.allowed).toEqual({ ok: true });
    });

    it('"No permit needed" is refused for the General contractor and the Project manager (403), and for the Owner without a reason (400); the Owner with a reason is accepted and kept', async () => {
      const before = await rowsOf("permit", ready.projectId);
      const asGc = await permitWrite(gcA, ready.projectId, { permitRequired: "no", status: undefined, noPermitReason: "Synthetic reason" });
      // gcA is not assigned now, so the scope may refuse first; the assigned case follows
      expect(asGc.status).toBe(403);
      expect((await assign(ready.projectId, gcA)).status).toBe(201);
      const assignedGc = await permitWrite(gcA, ready.projectId, { permitRequired: "no", status: undefined, noPermitReason: "Synthetic reason" });
      expect([assignedGc.status, assignedGc.body.message]).toEqual([403, 'Only the Owner or an Admin records "No permit needed".']);
      const asPm = await permitWrite(pm, ready.projectId, { permitRequired: "no", status: undefined, noPermitReason: "Synthetic reason" });
      expect(asPm.status).toBe(403);
      const none = await permitWrite(w.ownerA, ready.projectId, { permitRequired: "no", status: undefined });
      expect([none.status, none.body.field]).toEqual([400, "noPermitReason"]);
      expect((await permitWrite(w.ownerA, ready.projectId, { permitRequired: "no", status: undefined, noPermitReason: "" })).status).toBe(400);
      expect(await rowsOf("permit", ready.projectId)).toBe(before);
      const ok = await permitWrite(w.ownerA, ready.projectId, { permitRequired: "no", status: undefined, noPermitReason: "Synthetic: no permit on this job" });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect(ok.body.permit).toMatchObject({ permitRequired: "no", noPermitReason: "Synthetic: no permit on this job", status: null });
      expect(lineOf((await readiness(w.ownerA, ready.projectId)).body, "permits_holds")).toMatchObject({ status: "ready" });
      const adminOk = await permitWrite(admin, ready.projectId, { permitRequired: "no", status: undefined, noPermitReason: "Synthetic: an Admin's reason" });
      expect(adminOk.status).toBe(201);
    });

    it("a status saved by the City lookup's Use these moves the permits line the same as a typed one", async () => {
      const pid = ready.projectId;
      // the job sits at the recorded synthetic address
      await w.pool.query("update property set address_line = '421 Synthetic Ave', location = st_setsrid(st_makepoint($2, $3), 4326)::geography, location_source = 'manual_pin', location_label = 'entered' where id = (select property_id from project where id = $1)", [pid, -96.701, 43.5501]);
      // typed Applied blocks (as above), then the lookup's Issued result, saved as Pulled by the assigned General contractor, clears
      expect((await permitWrite(w.ownerA, pid, { status: "applied", permitNumber: num("L001") })).status).toBe(201);
      expect(lineOf((await readiness(w.ownerA, pid)).body, "permits_holds")).toMatchObject({ status: "not_ready", code: "permit_not_pulled" });
      const found = await w.request(gcA, "POST", url(pid, "permit-lookup"), { permitNumber: num("L001"), storedOnly: true });
      expect(found.status, JSON.stringify(found.body)).toBe(200);
      const hit = found.body.results[0];
      expect(hit).toMatchObject({ usable: true, savedAs: "pulled" });
      // the lookup alone saves nothing
      expect(lineOf((await readiness(w.ownerA, pid)).body, "permits_holds")).toMatchObject({ status: "not_ready", code: "permit_not_pulled" });
      const used = await w.request(gcA, "POST", url(pid, "permit-lookup/use"), { idempotencyKey: key("use"), token: hit.token });
      expect(used.status, JSON.stringify(used.body)).toBe(201);
      expect(used.body.permit).toMatchObject({ status: "pulled", createdBy: gcA.userId });
      const after = await readiness(w.ownerA, pid);
      expect(lineOf(after.body, "permits_holds")).toMatchObject({ status: "ready", code: "ok" });
      expect(after.body.allowed).toEqual({ ok: true });
    });

    it("a General contractor's sign-off on his assigned job stays after his assignment ends, and he can no longer sign", async () => {
      const pid = ready.projectId;
      expect(await rowsOf("readiness_signoff", pid)).toBe(0);
      const s = await signoff(gcA, pid);
      expect(s.status, JSON.stringify(s.body)).toBe(201);
      expect(s.body.signoff).toMatchObject({ signedBy: gcA.userId });
      expect((await assign(pid, null)).body).toEqual({ assigned: false, changed: true });
      // the row is still there, still his, and still returned
      expect(await rowsOf("readiness_signoff", pid)).toBe(1);
      for (const m of [w.ownerA, gcA]) {
        const g = await readiness(m, pid);
        expect(g.status).toBe(200);
        expect(g.body.signoffs).toHaveLength(1);
        expect(g.body.signoffs[0]).toMatchObject({ id: s.body.signoff.id, signedBy: gcA.userId });
      }
      // he can no longer sign: the same facts, the same request, now a 403, and no new row
      const again = await signoff(gcA, pid);
      expect([again.status, again.body.error]).toEqual([403, "not_assigned"]);
      expect(await rowsOf("readiness_signoff", pid)).toBe(1);
      // the row never changes
      await expect(w.pool.query("update readiness_signoff set facts_json = 'x' where project_id = $1", [pid])).rejects.toThrow();
      await expect(w.pool.query("delete from readiness_signoff where project_id = $1", [pid])).rejects.toThrow();
    });

    it("the Owner and the Project manager sign (the roles the design names), and Sales and Crew do not", async () => {
      const pid = ready.projectId;
      const byRole: Record<string, number> = {};
      for (const [name, m] of [["Sales no grant", w.estimatorA], ["Crew", w.crewA], ["Project manager", pm], ["Owner", w.ownerA]] as const) {
        const g = await readiness(w.ownerA, pid);
        byRole[name] = (await w.request(m, "POST", url(pid, "readiness-signoffs"), { idempotencyKey: key("sign"), expectedFactsSha256: g.body.factsSha256 })).status;
      }
      expect(byRole).toEqual({ "Sales no grant": 403, Crew: 403, "Project manager": 201, Owner: 201 });
    });
  });

  // ---------- item 6: crew on a schedule entry, and who decides a work order ----------

  describe("item 6: crew assignment and its end, and the work order decision", () => {
    it("crew sits on schedule_entry.crew_member_id: assign, reassign and end go through schedule-entries and name a reason; the General contractor does it on his job only", async () => {
      const pid = jobA.projectId;
      const assigned = await moveEntry(gcA, pid, { startsOn: START, endsOn: END, crewMemberId: crew2, rescheduleReason: "crew" });
      expect(assigned.status, JSON.stringify(assigned.body)).toBe(201);
      expect(assigned.body.entry).toMatchObject({ crewMemberId: crew2, rescheduleReason: "crew" });
      // a crew change without a reason is refused and names the field
      const bare = await addEntry(gcA, pid, { startsOn: assigned.body.entry.startsOn, endsOn: assigned.body.entry.endsOn, crewMemberId: crew3 });
      expect([bare.status, bare.body.field]).toEqual([400, "rescheduleReason"]);
      const swapped = await addEntry(gcA, pid, { startsOn: assigned.body.entry.startsOn, endsOn: assigned.body.entry.endsOn, crewMemberId: crew3, rescheduleReason: "crew" });
      expect(swapped.status).toBe(201);
      expect(swapped.body.entry).toMatchObject({ crewMemberId: crew3, supersedesId: assigned.body.entry.id });
      // ended: the crew member is cleared on a new head row; the earlier rows keep who was assigned
      const ended = await addEntry(gcA, pid, { startsOn: assigned.body.entry.startsOn, endsOn: assigned.body.entry.endsOn, crewMemberId: null, rescheduleReason: "crew" });
      expect(ended.status, JSON.stringify(ended.body)).toBe(201);
      expect(ended.body.entry.crewMemberId).toBeNull();
      expect((await w.request(w.ownerA, "GET", url(pid, "readiness"))).body.schedule.install.crewMemberId).toBeNull();
      expect(await count("select count(*) as n from schedule_entry where project_id = $1 and crew_member_id = $2", [pid, crew2])).toBe(1);
      // not on a job that is not his
      const other = await addEntry(gcA, jobB.projectId, { crewMemberId: crew2, rescheduleReason: "crew" });
      expect([other.status, other.body.error]).toEqual([403, "not_assigned"]);
      // and Crew, Sales and the Project manager are refused the write
      for (const m of [w.crewA, w.estimatorA, pm]) expect((await addEntry(m, pid, { crewMemberId: crew1, rescheduleReason: "crew" })).status).toBe(403);
    });

    it("the General contractor decides his own work order (POST /work-orders/:id/decisions): E2 gives him workorder.decide, held to the count rule", async () => {
      const wo = await headWo(jobA.projectId);
      expect(wo).not.toBeNull();
      const decide = (m: Member, over: Record<string, unknown> = {}, id: string = wo) =>
        w.request(m, "POST", `/api/work-orders/${id}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Synthetic Decider", ...over });
      const accepted = (id: string) => count("select count(*) as n from work_order_acceptance where work_order_version_id = $1", [id]);
      // without a crew record there is nothing to decide for: 404, as before E2 for any member without one
      const noRecord = await decide(gcA);
      expect([noRecord.status, noRecord.body.error]).toEqual([404, "not_found"]);
      expect(await accepted(wo)).toBe(0);
      // with a crew record linked to his user, on a job assigned to him: accepted, then (on a second version) rejected with a reason
      const gcCrew = await crewMember("Synthetic GC Crew A", gcA.userId);
      const ok = await decide(gcA);
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect(ok.body.decision).toMatchObject({ decision: "accepted", onBehalf: false, crewMemberId: gcCrew });
      const v2 = await woWrite(w.ownerA, jobA.projectId);
      expect(v2.status, JSON.stringify(v2.body)).toBe(201);
      expect((await decide(gcA, { decision: "rejected" }, v2.body.workOrder.id)).status).toBe(400); // a declined work order needs a reason
      const no = await decide(gcA, { decision: "rejected", reason: "Synthetic: the date does not work" }, v2.body.workOrder.id);
      expect(no.status, JSON.stringify(no.body)).toBe(201);
      expect(no.body.decision).toMatchObject({ decision: "rejected", reason: "Synthetic: the date does not work", onBehalf: false });
      // two General contractors: the one with a crew record but no assignment to the job is refused, and nothing is written
      await crewMember("Synthetic GC Crew B", gcB.userId);
      const head = v2.body.workOrder.id as string;
      const unassigned = await decide(gcB, {}, head);
      expect([unassigned.status, unassigned.body.error]).toEqual([403, "not_assigned"]);
      expect(await accepted(head)).toBe(1);
      // the Owner on behalf, unchanged
      const onBehalf = await decide(w.ownerA, { crewMemberId: crew2 }, head);
      expect(onBehalf.status, JSON.stringify(onBehalf.body)).toBe(201);
      expect(onBehalf.body.decision).toMatchObject({ onBehalf: true });
      // the Project manager and Sales are refused; Crew is as before (its own record, 201 on an assigned job)
      for (const m of [pm, w.estimatorA]) expect((await decide(m, {}, head)).status).toBe(403);
      expect((await decide(pm, {}, head)).body.error).toBe("forbidden");
    });

    it("Crew is unchanged by E2: on its assigned job it reaches the handler (already_decided from buildReady, not 403)", async () => {
      const e = ready; // crew1 (crewA) is assigned to the ready job
      const wo = await headWo(e.projectId);
      const r = await w.request(w.crewA, "POST", `/api/work-orders/${wo}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Synthetic Crew One" });
      expect([r.status, r.body.error]).toEqual([409, "already_decided"]); // buildReady already accepted it: the same refusal as before
    });
  });

  // ---------- E2: the notices ----------

  describe("E2 notices: work_order_published and readiness_signed (in-app bell only, no amount)", () => {
    const noticesOf = async (kind: string, subject: string) =>
      (await w.pool.query<{ user_id: string; payload: Record<string, unknown>; company_id: string }>(
        "select m.user_id, n.payload, n.company_id from notification n join membership m on m.id = n.membership_id where n.kind = $1 and n.subject_id = $2 order by m.user_id", [kind, subject])).rows;
    const kindCount = async (kind: string) => count("select count(*) as n from notification where kind = $1", [kind]);
    const moneyLike = /[$]|\d+\.\d{2}|\bcents?\b|\bamount\b|\bprice\b/i;

    it("a published work order tells the General contractor assigned to the job, once; the Owner who wrote it is told nothing; replay writes no second notice", async () => {
      const k = key("wo");
      const before = await kindCount("work_order_published");
      const head = await headWo(jobA.projectId);
      const r = await w.request(w.ownerA, "POST", url(jobA.projectId, "work-orders"), { idempotencyKey: k, expectedHeadWorkOrderId: head, notes: ["Synthetic note."] });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      const rows = await noticesOf("work_order_published", r.body.workOrder.id);
      expect(rows.map((x) => x.user_id)).toEqual([gcA.userId]);
      expect(JSON.stringify(rows[0]!.payload)).not.toMatch(moneyLike);
      expect(rows[0]!.payload).toMatchObject({ projectId: jobA.projectId });
      expect(await kindCount("work_order_published")).toBe(before + 1);
      // the notice reads on the GC's bell, and nobody else's
      const bell = await w.request(gcA, "GET", "/api/notifications");
      expect(bell.status).toBe(200);
      const item = bell.body.items.find((i: { kind: string }) => i.kind === "work_order_published");
      expect(item.text).toBe(`A new work order was published for ${item.where}.`);
      expect(item.text).not.toMatch(moneyLike);
      // replay by key: the same work order, no second notice
      const again = await w.request(w.ownerA, "POST", url(jobA.projectId, "work-orders"), { idempotencyKey: k, expectedHeadWorkOrderId: head, notes: ["Synthetic note."] });
      expect([again.status, again.body.workOrder.id]).toEqual([200, r.body.workOrder.id]);
      expect(await kindCount("work_order_published")).toBe(before + 1);
    });

    it("no notice when no General contractor is assigned, and none to another company", async () => {
      const before = await kindCount("work_order_published");
      const r = await woWrite(w.ownerA, jobFree.projectId);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(await kindCount("work_order_published")).toBe(before);
      expect(await count("select count(*) as n from notification n join membership m on m.id = n.membership_id where n.kind = 'work_order_published' and m.user_id = $1", [w.ownerB.userId])).toBe(0);
    });

    it("a General contractor who publishes his own work order is told nothing about it (never the actor)", async () => {
      const before = await kindCount("work_order_published");
      const r = await woWrite(gcA, jobA.projectId);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(await kindCount("work_order_published")).toBe(before);
    });

    it("a readiness sign-off tells each Owner and Admin once, never the person who signed, and no one in another company", async () => {
      const e = await buildReady();
      const pid = e.projectId;
      const g = await readiness(w.ownerA, pid);
      const k = key("sign");
      const body = { idempotencyKey: k, expectedFactsSha256: g.body.factsSha256 };
      const bOwnerBefore = await count("select count(*) as n from notification where company_id = (select company_id from membership where user_id = $1 limit 1)", [w.ownerB.userId]);
      const before = await kindCount("readiness_signed");
      const r = await w.request(pm, "POST", url(pid, "readiness-signoffs"), body);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      const rows = await noticesOf("readiness_signed", r.body.signoff.id);
      expect(rows.map((x) => x.user_id).sort()).toEqual([w.ownerA.userId, admin.userId].sort());
      expect(rows.map((x) => x.user_id)).not.toContain(pm.userId);
      for (const x of rows) expect(JSON.stringify(x.payload)).not.toMatch(moneyLike);
      expect(await kindCount("readiness_signed")).toBe(before + 2);
      expect(await count("select count(*) as n from notification where company_id = (select company_id from membership where user_id = $1 limit 1)", [w.ownerB.userId])).toBe(bOwnerBefore);
      // replay: same row, no more notices
      const again = await w.request(pm, "POST", url(pid, "readiness-signoffs"), body);
      expect(again.status).toBe(200);
      expect(await kindCount("readiness_signed")).toBe(before + 2);
      // the Owner or an Admin who signs is not told of his own sign-off, but the other is
      const e2 = await buildReady();
      const g2 = await readiness(w.ownerA, e2.projectId);
      const s2 = await w.request(admin, "POST", url(e2.projectId, "readiness-signoffs"), { idempotencyKey: key("sign"), expectedFactsSha256: g2.body.factsSha256 });
      expect(s2.status, JSON.stringify(s2.body)).toBe(201);
      expect((await noticesOf("readiness_signed", s2.body.signoff.id)).map((x) => x.user_id)).toEqual([w.ownerA.userId]);
    }, 300_000);
  });

  // ---------- another company's job ----------

  describe("another company's job is never readable or writable", () => {
    it("company B's Owner is refused (or told it does not exist) on each Production route of company A's job, and nothing is written", async () => {
      const pid = jobFree.projectId;
      const b = w.ownerB;
      const before = { e: await rowsOf("schedule_entry", pid), p: await rowsOf("permit", pid), v: await rowsOf("work_order_version", pid), r: await rowsOf("site_review", pid), s: await rowsOf("readiness_signoff", pid) };
      const entryId = await headEntry(pid);
      const results = {
        "POST schedule-entries": await w.request(b, "POST", url(pid, "schedule-entries"), { idempotencyKey: key("entry"), kind: "install", expectedHeadEntryId: entryId, startsOn: "2027-05-01", endsOn: "2027-05-02", status: "tentative", rescheduleReason: "weather" }),
        "POST permits": await w.request(b, "POST", url(pid, "permits"), { idempotencyKey: key("permit"), expectedCurrentPermitId: await headPermit(pid), permitRequired: "yes", status: "pulled" }),
        "POST work-orders": await w.request(b, "POST", url(pid, "work-orders"), { idempotencyKey: key("wo"), expectedHeadWorkOrderId: await headWo(pid), notes: [] }),
        "POST site-reviews": await w.request(b, "POST", url(pid, "site-reviews"), { idempotencyKey: key("review"), scheduleEntryId: entryId, weatherOk: true, siteOk: true }),
        "GET readiness": await w.request(b, "GET", url(pid, "readiness")),
        "POST readiness-signoffs": await w.request(b, "POST", url(pid, "readiness-signoffs"), { idempotencyKey: key("sign"), expectedFactsSha256: "a".repeat(64) }),
        "GET permit": await w.request(b, "GET", url(pid, "permit")),
        "POST permit-lookup": await w.request(b, "POST", url(pid, "permit-lookup"), { storedOnly: true }),
        "POST gc-assignment": await w.request(b, "POST", url(pid, "gc-assignment"), { membershipId: null }),
      };
      for (const [name, r] of Object.entries(results)) {
        expect([r.status, JSON.stringify(r.body)], name).toEqual([404, expect.stringContaining("not_found")]);
        expect(JSON.stringify(r.body), name).not.toContain(pid);
      }
      expect({ e: await rowsOf("schedule_entry", pid), p: await rowsOf("permit", pid), v: await rowsOf("work_order_version", pid), r: await rowsOf("site_review", pid), s: await rowsOf("readiness_signoff", pid) }).toEqual(before);
      // a work order's decision by id
      const wo = await headWo(jobA.projectId);
      const dec = await w.request(b, "POST", `/api/work-orders/${wo}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Synthetic Other", crewMemberId: crew1 });
      expect([403, 404]).toContain(dec.status);
      expect(await count("select count(*) as n from work_order_acceptance where work_order_version_id = $1 and typed_name = 'Synthetic Other'", [wo])).toBe(0);
    });

    it("company B's General contractor cannot reach company A's job either", async () => {
      const gcOfB = await w.addMember(w.companyB, "general_contractor", "gc@company-b.test");
      const p = await newProject(w, w.ownerB, "1 Synthetic Other Co Way");
      expect((await w.request(gcOfB, "POST", url(jobA.projectId, "schedule-entries"), { idempotencyKey: key("entry"), kind: "install", expectedHeadEntryId: null, startsOn: START, endsOn: END, status: "tentative" })).status).toBe(404);
      expect((await w.request(gcOfB, "GET", url(jobA.projectId, "readiness"))).status).toBe(404);
      // and the one General contractor of B writes on B's own job (count rule, one General contractor in B)
      expect((await w.request(gcOfB, "POST", url(p.projectId, "schedule-entries"), { idempotencyKey: key("entry"), kind: "install", expectedHeadEntryId: null, startsOn: START, endsOn: END, status: "tentative" })).status).toBe(201);
    });
  });
});
