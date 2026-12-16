import { randomBytes, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { agreementOf, attemptWithMessage, backdateExecution, setS49 } from "./agreement-helpers";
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
      expect([none.status, none.body.error, none.body.warnings.map((x: { key: string }) => x.key)]).toEqual([409, "acknowledge_required", ["permit.no_permit_reason_missing"]]);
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
      expect([bare.status, bare.body.error, bare.body.warnings.map((x: { key: string }) => x.key)]).toEqual([409, "acknowledge_required", ["schedule.reason_missing"]]);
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
    it("Gates 3: the Owner's decision for an inactive crew member warns '{name} is inactive.', writes nothing, and is then recorded with the press", async () => {
      const e = ready;
      const wo = await headWo(e.projectId);
      const gone = await crewMember("Synthetic Crew Retired");
      await withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) => c.query("update crew_member set active = false where id = $1", [gone]));
      const k = key("dec");
      const send = (over: Record<string, unknown> = {}) =>
        w.request(w.ownerA, "POST", `/api/work-orders/${wo}/decisions`, { idempotencyKey: k, decision: "accepted", typedName: "Synthetic Owner", crewMemberId: gone, ...over });
      const r = await send();
      expect([r.status, r.body.error, r.body.message, r.body.warnings.map((x: { key: string }) => x.key)]).toEqual([409, "acknowledge_required", "Synthetic Crew Retired is inactive.", ["workorder.crew_inactive"]]);
      expect(await count("select count(*) as n from work_order_acceptance where crew_member_id = $1", [gone])).toBe(0);
      const ok = await send({ acknowledge: r.body.warnings.map((x: { fingerprint: string }) => x.fingerprint) });
      expect([ok.status, ok.body.decision.onBehalf]).toEqual([201, true]);
      expect(await count("select count(*) as n from warning_ack where warning_key = 'workorder.crew_inactive' and subject_id = $1", [e.projectId])).toBe(1);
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

  // ---------- E3: the General contractor's work-day proposal ("ask to move") ----------

  describe("E3: the work-day proposal (propose, withdraw, accept or return)", () => {
    const wdp = (pid: string) => `/api/projects/${pid}/work-day-proposals`;
    // The day defaults to today: the jobs here were executed today, so it is the one day the proposal's window (executed day to today) holds.
    const propose = async (m: Member | null, pid: string, over: Record<string, unknown> = {}) => w.request(m, "POST", wdp(pid), { idempotencyKey: key("wdp"), day: await today(w), note: "Weather pushed the tear-off.", ...over });
    const withdraw = (m: Member, id: string, over: Record<string, unknown> = {}) => w.request(m, "POST", `/api/work-day-proposals/${id}/withdraw`, { idempotencyKey: key("wdw"), ...over });
    const decide = (m: Member, id: string, over: Record<string, unknown> = {}) => w.request(m, "POST", `/api/work-day-proposals/${id}/decision`, { idempotencyKey: key("wdd"), decision: "accepted", ...over });
    const workDays = (agreementId: string) => count("select count(*) as n from work_day where agreement_id = $1", [agreementId]);
    const proposals = (pid: string) => rowsOf("work_day_proposal", pid);
    const keysOf = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(keysOf) : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...keysOf(x)]) : []);
    const noMoney = (body: unknown) => {
      expect(keysOf(body).filter((k) => /amount|price|cents|cost|total|balance|paid|rate/i.test(k))).toEqual([]);
      expect(JSON.stringify(body)).not.toContain("$");
    };

    it("every role on the propose route: only the General contractor with the job in his count, and nothing is written for the others", async () => {
      const pid = jobA.projectId;
      const before = await proposals(pid);
      for (const [name, m] of [["Owner", w.ownerA], ["Admin", admin], ["Project manager", pm], ["Sales", salesOther], ["Crew", w.crewA]] as const) {
        const r = await propose(m, pid);
        expect([name, r.status, r.body.error], name).toEqual([name, 403, "forbidden"]);
      }
      // two General contractors: each writes only the job assigned to him
      for (const [name, m, p] of [["gcB on gcA's job", gcB, jobA.projectId], ["gcPay (assigned nothing)", gcPay, jobA.projectId], ["gcA on a free job", gcA, jobFree.projectId], ["gcA on gcB's job", gcA, jobB.projectId]] as const) {
        const r = await propose(m, p);
        expect([name, r.status, r.body.error, r.body.message], name).toEqual([name, 403, "not_assigned", "This job is not assigned to you."]);
      }
      expect((await propose(null, pid)).status).toBe(401);
      expect(await proposals(pid)).toBe(before);
    });

    it("validation: the key, the day and the note", async () => {
      const pid = jobA.projectId;
      const cases: [string, Record<string, unknown>][] = [
        ["no key", { idempotencyKey: undefined }],
        ["short key", { idempotencyKey: "short" }],
        ["no day", { day: undefined }],
        ["bad day", { day: "2027-02-30" }],
        ["note of 501 characters", { note: "x".repeat(501) }],
        ["empty note", { note: "  " }],
        ["note a number", { note: 5 }],
        ["an unknown field", { amount: "10.00" }],
      ];
      for (const [name, over] of cases) {
        const r = await propose(gcA, pid, over);
        expect([name, r.status, r.body.error], name).toEqual([name, 400, "invalid"]);
      }
      expect(await proposals(pid)).toBe(0);
    });

    it("a job with no executed agreement warns (409 acknowledge_required) and writes nothing; acknowledged, the proposal is stored", async () => {
      const p = await newProject(w, w.ownerA, "9 Synthetic Unsigned Way");
      expect((await assign(p.projectId, gcA)).status).toBe(201);
      const k = key("wdp");
      const r = await propose(gcA, p.projectId, { idempotencyKey: k });
      expect([r.status, r.body.error, r.body.warnings.map((x: { key: string }) => x.key)]).toEqual([409, "acknowledge_required", ["workday.before_execution"]]);
      expect(await proposals(p.projectId)).toBe(0);
      const ok = await propose(gcA, p.projectId, { idempotencyKey: k, acknowledge: [r.body.warnings[0].fingerprint] });
      expect([ok.status, ok.body.proposal.status]).toEqual([201, "open"]);
      expect(await proposals(p.projectId)).toBe(1);
    });

    it("one open proposal per job: a second answers 409; a replay by key is the same row; the key reused for another day is refused", async () => {
      const pid = jobA.projectId;
      const k = key("wdp");
      const first = await propose(gcA, pid, { idempotencyKey: k });
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      expect(first.body.proposal).toMatchObject({ projectId: pid, day: await today(w), note: "Weather pushed the tear-off.", status: "open", proposedBy: gcA.userId, workDayId: null, reason: null });
      noMoney(first.body);
      const second = await propose(gcA, pid);
      expect([second.status, second.body.error, second.body.warnings.map((x: { key: string }) => x.key)]).toEqual([409, "acknowledge_required", ["workday.second_open_proposal"]]);
      const again = await propose(gcA, pid, { idempotencyKey: k });
      expect([again.status, again.body.proposal.id]).toEqual([200, first.body.proposal.id]);
      const reused = await propose(gcA, pid, { idempotencyKey: k, note: "A different note." });
      expect([reused.status, reused.body.error]).toEqual([409, "key_reused"]);
      expect(await proposals(pid)).toBe(1);
      // the other job is not held by this one's open proposal
      expect((await propose(gcB, jobB.projectId)).status).toBe(201);
      // clean up for the next tests
      expect((await withdraw(gcA, first.body.proposal.id)).status).toBe(200);
      expect((await withdraw(gcB, (await w.request(gcB, "GET", wdp(jobB.projectId))).body.proposals[0].id)).status).toBe(200);
    });

    it("withdraw: the proposer only, while open; then nothing can decide it", async () => {
      const pid = jobA.projectId;
      const p = await propose(gcA, pid);
      expect(p.status, JSON.stringify(p.body)).toBe(201);
      const id = p.body.proposal.id as string;
      for (const [name, m] of [["gcB", gcB], ["gcPay", gcPay], ["Owner", w.ownerA], ["Admin", admin], ["Project manager", pm], ["Sales", salesOther], ["Crew", w.crewA]] as const) {
        const r = await withdraw(m, id);
        expect([name, r.status], name).toEqual([name, 403]);
      }
      expect((await w.pool.query("select status from work_day_proposal where id = $1", [id])).rows[0].status).toBe("open");
      const ok = await withdraw(gcA, id);
      expect([ok.status, ok.body.proposal.status, ok.body.proposal.decidedBy]).toEqual([200, "withdrawn", gcA.userId]);
      expect((await withdraw(gcA, id)).status).toBe(409);
      const dec = await decide(w.ownerA, id);
      expect([dec.status, dec.body.error]).toEqual([409, "already_decided"]);
      const ret = await decide(w.ownerA, id, { decision: "returned", reason: "Too late." });
      expect(ret.status).toBe(409);
      // the job is free for a new proposal
      const next = await propose(gcA, pid);
      expect(next.status).toBe(201);
      expect((await withdraw(gcA, next.body.proposal.id)).status).toBe(200);
    });

    it("the database keeps its guards: a decided row never changes and a row is never deleted", async () => {
      const p = await propose(gcA, jobA.projectId);
      const id = p.body.proposal.id as string;
      expect((await w.pool.query("select count(*) as n from pg_trigger where tgrelid = 'work_day_proposal'::regclass and tgname in ('work_day_proposal_guard', 'a15_gc_job_scope', 'work_day_proposal_no_delete')")).rows[0].n).toBe("3");
      expect((await withdraw(gcA, id)).status).toBe(200);
      await expect(w.pool.query("delete from work_day_proposal where id = $1", [id])).rejects.toThrow(/append-only/);
      await expect(w.pool.query("update work_day_proposal set status = 'open', decided_by = null, decided_at = null where id = $1", [id])).rejects.toThrow(/work_day_proposal_decided/);
    });

    it("accept: Owner or Admin only; it records the work day through the work-day route's own code, once, and the lien deadline reads it", async () => {
      const e = jobA;
      const day = await today(w);
      const note = "Tear-off done on the south slope.";
      const p = await propose(gcA, e.projectId, { day, note });
      expect(p.status, JSON.stringify(p.body)).toBe(201);
      const id = p.body.proposal.id as string;
      const before = await workDays(e.agreementId);
      // who may decide
      for (const [name, m] of [["gcA (the proposer)", gcA], ["gcB", gcB], ["Project manager", pm], ["Sales", salesOther], ["Crew", w.crewA]] as const) {
        const r = await decide(m, id);
        expect([name, r.status], name).toEqual([name, 403]);
      }
      expect((await decide(w.ownerA, id, { idempotencyKey: undefined })).status).toBe(400);
      expect((await decide(w.ownerA, id, { decision: "maybe" })).status).toBe(400);
      expect((await decide(w.ownerA, id, { reason: "not for an acceptance" })).status).toBe(400);
      expect(await workDays(e.agreementId)).toBe(before);

      const k = key("wdd");
      const acc = await decide(admin, id, { idempotencyKey: k });
      expect(acc.status, JSON.stringify(acc.body)).toBe(200);
      expect(acc.body.proposal).toMatchObject({ status: "accepted", decidedBy: admin.userId, reason: null });
      noMoney(acc.body);
      expect(await workDays(e.agreementId)).toBe(before + 1);
      // exactly the row the work-day route writes for the same day and note
      const direct = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: key("wd"), day, note });
      expect(direct.status, JSON.stringify(direct.body)).toBe(201);
      const cols = "agreement_id, party, kind, to_char(work_day, 'YYYY-MM-DD') as day, corrects_id, note, crew_member_id";
      const viaProposal = (await w.pool.query(`select ${cols}, entered_by from work_day where id = $1`, [acc.body.proposal.workDayId])).rows[0];
      const viaRoute = (await w.pool.query(`select ${cols}, entered_by from work_day where id = $1`, [direct.body.workDay.id])).rows[0];
      expect(viaProposal).toEqual({ ...viaRoute, entered_by: admin.userId });
      expect(viaProposal).toMatchObject({ party: "contractor", kind: "work", day, note, corrects_id: null });
      // the Payments page lists it through the same lien view
      const page = await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/payments`);
      expect(page.status).toBe(200);
      expect(JSON.stringify(page.body.lien.workDays)).toContain(acc.body.proposal.workDayId);
      // replay by key: 200, the same proposal, no second work day; another key or another answer is refused
      const rep = await decide(admin, id, { idempotencyKey: k });
      expect([rep.status, rep.body.replayed, rep.body.proposal.workDayId]).toEqual([200, true, acc.body.proposal.workDayId]);
      expect(await workDays(e.agreementId)).toBe(before + 2); // the direct route's day is the second
      expect((await decide(w.ownerA, id)).status).toBe(409);
      expect((await decide(w.ownerA, id, { decision: "returned", reason: "Changed my mind." })).status).toBe(409);
      expect((await withdraw(gcA, id)).status).toBe(409);
      // the GC reads it; no amount
      const list = await w.request(gcA, "GET", wdp(e.projectId));
      expect(list.status).toBe(200);
      expect(list.body.proposals[0]).toMatchObject({ id, status: "accepted" });
      noMoney(list.body);
    });

    it("one work day per accepted proposal: a key already used for another work day, by an accepted proposal or by the work-day route, is refused 409 and the proposal stays open", async () => {
      const e = jobA;
      const day = await today(w);
      const note = "Synthetic: ridge cap set.";
      // the key of an accepted proposal A, used to accept proposal B (same day and note, so the work-day code answers "replayed")
      const a = await propose(gcA, e.projectId, { day, note });
      expect(a.status, JSON.stringify(a.body)).toBe(201);
      const k = key("wdd");
      const accA = await decide(w.ownerA, a.body.proposal.id, { idempotencyKey: k });
      expect(accA.status, JSON.stringify(accA.body)).toBe(200);
      const b = await propose(gcA, e.projectId, { day, note });
      expect(b.status, JSON.stringify(b.body)).toBe(201);
      const days = await workDays(e.agreementId);
      const reused = await decide(w.ownerA, b.body.proposal.id, { idempotencyKey: k });
      expect([reused.status, reused.body.error, reused.body.message]).toEqual([409, "key_reused", "This key was already used for another work day."]);
      expect(await workDays(e.agreementId)).toBe(days);
      expect((await w.pool.query("select status, work_day_id from work_day_proposal where id = $1", [b.body.proposal.id])).rows[0]).toEqual({ status: "open", work_day_id: null });
      expect((await w.pool.query("select count(*) as n from work_day_proposal where work_day_id = $1", [accA.body.proposal.workDayId])).rows[0].n).toBe("1");
      // a key already used on POST /agreements/:id/work-days
      const kd = key("wd");
      const direct = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: kd, day, note });
      expect(direct.status, JSON.stringify(direct.body)).toBe(201);
      const viaRoute = await decide(w.ownerA, b.body.proposal.id, { idempotencyKey: kd });
      expect([viaRoute.status, viaRoute.body.error]).toEqual([409, "key_reused"]);
      expect((await w.pool.query("select status, work_day_id from work_day_proposal where id = $1", [b.body.proposal.id])).rows[0]).toEqual({ status: "open", work_day_id: null });
      expect(await workDays(e.agreementId)).toBe(days + 1); // only the direct route's day
      // a fresh key accepts it, and the work day is a new one
      const ok = await decide(w.ownerA, b.body.proposal.id);
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(ok.body.proposal.workDayId).not.toBe(accA.body.proposal.workDayId);
      expect(ok.body.proposal.workDayId).not.toBe(direct.body.workDay.id);
    });

    it("the database: a work day is linked to one accepted proposal only, and it is a work day of the proposed day and the work kind", async () => {
      const e = jobA;
      const day = await today(w);
      const inA = <T>(fn: (c: import("pg").PoolClient) => Promise<T>) => withTenant(w.requests, { companyId: w.companyA, userId: admin.userId }, fn);
      const link = (id: string, workDayId: string) => inA((c) => attemptWithMessage(c, "update work_day_proposal set status = 'accepted', work_day_id = $2, decision_key = $3 where id = $1", [id, workDayId, key("wdd")]));
      // a work day on another day and one of another kind, written with the triggers set aside (test-only, as backdateExecution does)
      const seed = async (workDay: string, kind: string) => {
        const c = await w.pool.connect();
        try {
          await c.query("begin");
          await c.query("set local session_replication_role = replica");
          const r = await c.query<{ id: string }>(
            `insert into work_day (company_id, agreement_id, party, work_day, kind, idempotency_key, request_sha256, entered_by, entered_xact)
             values ($1, $2, 'contractor', $3::date, $4, $5, $6, $7, 0) returning id`,
            [w.companyA, e.agreementId, workDay, kind, key("syn-wd"), "b".repeat(64), w.ownerA.userId],
          );
          await c.query("commit");
          return r.rows[0]!.id;
        } catch (error) {
          await c.query("rollback").catch(() => undefined);
          throw error;
        } finally {
          c.release();
        }
      };
      const otherDay = await seed((await w.pool.query<{ d: string }>("select to_char($1::date - 1, 'YYYY-MM-DD') as d", [day])).rows[0]!.d, "work");
      const otherKind = await seed(day, "callback");
      // this test makes its own accepted proposal (the one whose work day the unique index holds), so it passes when run alone
      const first = await propose(gcA, e.projectId, { day, note: "Synthetic: the proposal that holds a work day." });
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      const accepted = await decide(w.ownerA, first.body.proposal.id);
      expect([accepted.status, accepted.body.proposal?.status], JSON.stringify(accepted.body)).toEqual([200, "accepted"]);
      const p = await propose(gcA, e.projectId, { day, note: "Synthetic: a day to link." });
      expect(p.status, JSON.stringify(p.body)).toBe(201);
      const id = p.body.proposal.id as string;
      expect(await link(id, otherDay)).toMatch(/^23503: an accepted proposal names a work day of its own job, its proposed day and the work kind/);
      expect(await link(id, otherKind)).toMatch(/^23503: an accepted proposal names a work day of its own job, its proposed day and the work kind/);
      // a work day another proposal already holds is refused by the unique index, not by the guard
      const held = accepted.body.proposal.workDayId as string;
      expect((await w.pool.query("select to_char(work_day, 'YYYY-MM-DD') as d, kind from work_day where id = $1", [held])).rows[0]).toEqual({ d: day, kind: "work" });
      expect(await link(id, held)).toMatch(/^23505: duplicate key value violates unique constraint "work_day_proposal_one_work_day"/);
      expect((await w.pool.query("select status, work_day_id from work_day_proposal where id = $1", [id])).rows[0]).toEqual({ status: "open", work_day_id: null });
      expect((await withdraw(gcA, id)).status).toBe(200);
    });

    it("a returned proposal replays only with the same key and the same reason; another reason is 409", async () => {
      const e = jobB;
      const p = await propose(gcB, e.projectId, { day: await today(w) });
      expect(p.status, JSON.stringify(p.body)).toBe(201);
      const k = key("wdd");
      expect((await decide(w.ownerA, p.body.proposal.id, { idempotencyKey: k, decision: "returned", reason: "Not that day." })).status).toBe(200);
      const same = await decide(w.ownerA, p.body.proposal.id, { idempotencyKey: k, decision: "returned", reason: "Not that day." });
      expect([same.status, same.body.replayed]).toEqual([200, true]);
      const other = await decide(w.ownerA, p.body.proposal.id, { idempotencyKey: k, decision: "returned", reason: "A different reason." });
      expect([other.status, other.body.error]).toEqual([409, "key_reused"]);
      expect((await w.pool.query("select decision_reason from work_day_proposal where id = $1", [p.body.proposal.id])).rows[0].decision_reason).toBe("Not that day.");
    });

    it("withdraw takes a key: required; the same key replays 200 with the same body; another key on a withdrawn proposal is 409 already_decided; a key used elsewhere is 409 key_reused", async () => {
      const pid = jobA.projectId;
      const first = await propose(gcA, pid);
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      const id = first.body.proposal.id as string;
      for (const [name, over] of [["no key", { idempotencyKey: undefined }], ["short key", { idempotencyKey: "short" }], ["an unknown field", { reason: "x" }]] as const) {
        const r = await withdraw(gcA, id, over);
        expect([name, r.status, r.body.error], name).toEqual([name, 400, "invalid"]);
      }
      expect((await w.pool.query("select status from work_day_proposal where id = $1", [id])).rows[0].status).toBe("open");
      const k = key("wdw");
      const ok = await withdraw(gcA, id, { idempotencyKey: k });
      expect([ok.status, ok.body.proposal.status], JSON.stringify(ok.body)).toEqual([200, "withdrawn"]);
      const again = await withdraw(gcA, id, { idempotencyKey: k });
      expect([again.status, again.body]).toEqual([200, ok.body]);
      const other = await withdraw(gcA, id);
      expect([other.status, other.body.error]).toEqual([409, "already_decided"]);
      // the withdraw key of one proposal is refused on another, and the other stays open
      const second = await propose(gcA, pid);
      expect(second.status, JSON.stringify(second.body)).toBe(201);
      const reused = await withdraw(gcA, second.body.proposal.id, { idempotencyKey: k });
      expect([reused.status, reused.body.error]).toEqual([409, "key_reused"]);
      expect((await w.pool.query("select status from work_day_proposal where id = $1", [second.body.proposal.id])).rows[0].status).toBe("open");
      expect((await withdraw(gcA, second.body.proposal.id)).status).toBe(200);
    });

    it("a decision key is the company's: the key of one proposal's answer is 409 key_reused on another proposal, accepted or returned, and a withdraw key too", async () => {
      const day = await today(w);
      const a = await propose(gcA, jobA.projectId, { day });
      expect(a.status, JSON.stringify(a.body)).toBe(201);
      const k = key("wdd");
      expect((await decide(w.ownerA, a.body.proposal.id, { idempotencyKey: k, decision: "returned", reason: "Not that day." })).status).toBe(200);
      const b = await propose(gcA, jobA.projectId, { day });
      expect(b.status, JSON.stringify(b.body)).toBe(201);
      const ret = await decide(w.ownerA, b.body.proposal.id, { idempotencyKey: k, decision: "returned", reason: "Not that day." });
      expect([ret.status, ret.body.error]).toEqual([409, "key_reused"]);
      const acc = await decide(w.ownerA, b.body.proposal.id, { idempotencyKey: k });
      expect([acc.status, acc.body.error]).toEqual([409, "key_reused"]);
      const kw = key("wdw");
      const wd = await withdraw(gcA, b.body.proposal.id, { idempotencyKey: k });
      expect([wd.status, wd.body.error]).toEqual([409, "key_reused"]);
      expect((await w.pool.query("select status, decision_key from work_day_proposal where id = $1", [b.body.proposal.id])).rows[0]).toEqual({ status: "open", decision_key: null });
      expect((await withdraw(gcA, b.body.proposal.id, { idempotencyKey: kw })).status).toBe(200);
      // a withdraw key refused as a decision key on a later proposal
      const c = await propose(gcA, jobA.projectId, { day });
      expect(c.status, JSON.stringify(c.body)).toBe(201);
      const viaWithdrawKey = await decide(w.ownerA, c.body.proposal.id, { idempotencyKey: kw, decision: "returned", reason: "Not that day." });
      expect([viaWithdrawKey.status, viaWithdrawKey.body.error]).toEqual([409, "key_reused"]);
      expect((await withdraw(gcA, c.body.proposal.id)).status).toBe(200);
    });

    it("a propose key is the proposer's own: a second General contractor reusing the first one's key gets 409, not the first one's proposal", async () => {
      const e = jobA;
      const k = key("wdp");
      const first = await propose(gcA, e.projectId, { idempotencyKey: k });
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      try {
        expect((await assign(e.projectId, gcB)).status).toBe(201);
        const second = await propose(gcB, e.projectId, { idempotencyKey: k });
        expect([second.status, second.body.error, second.body.proposal]).toEqual([409, "key_reused", undefined]);
      } finally {
        expect((await assign(e.projectId, gcA)).status).toBe(201);
      }
      const again = await propose(gcA, e.projectId, { idempotencyKey: k });
      expect([again.status, again.body.proposal.id]).toEqual([200, first.body.proposal.id]);
      expect((await withdraw(gcA, first.body.proposal.id)).status).toBe(200);
    });

    it("a propose key used on two jobs at once: one is stored, the other is 409 key_reused (never 500, never the company's key index error)", async () => {
      const k = key("wdp");
      const [a, b] = await Promise.all([propose(gcA, jobA.projectId, { idempotencyKey: k }), propose(gcB, jobB.projectId, { idempotencyKey: k })]);
      const got = [a, b].map((r) => [r.status, r.body.error]).sort((x, y) => Number(x[0]) - Number(y[0]));
      expect(got, JSON.stringify([a.body, b.body])).toEqual([[201, undefined], [409, "key_reused"]]);
      for (const [m, r] of [[gcA, a], [gcB, b]] as const) if (r.status === 201) expect((await withdraw(m, r.body.proposal.id)).status).toBe(200);
    });

    it("the day window: a future day and a day before the agreement was executed are refused at proposal time (400, plain reason), a day in the window is accepted (201)", async () => {
      const e = jobA;
      const day = (sql: string) => w.pool.query<{ d: string }>(sql, [e.agreementId]).then((r) => r.rows[0]!.d);
      const future = await day("select to_char((now() at time zone time_zone)::date + 5, 'YYYY-MM-DD') as d from agreement where id = $1");
      const beforeExecution = await day("select to_char((executed_at at time zone time_zone)::date - 1, 'YYYY-MM-DD') as d from agreement where id = $1");
      const executedDay = await day("select to_char((executed_at at time zone time_zone)::date, 'YYYY-MM-DD') as d from agreement where id = $1");
      const before = await proposals(e.projectId);
      const todayIs = await today(w);
      for (const [name, bad] of [["future day", future], ["day before execution", beforeExecution]] as const) {
        const r = await propose(gcA, e.projectId, { day: bad });
        expect([name, r.status, r.body.error], name).toEqual([name, 400, "invalid"]);
        expect(r.body.message, name).toBe(`day is between the executed day (${executedDay}) and today (${todayIs}).`);
      }
      expect(await proposals(e.projectId)).toBe(before);
      // the same days are refused by the work-day route itself: one rule, one function
      for (const bad of [future, beforeExecution]) {
        const direct = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: key("wd"), day: bad });
        expect([direct.status, direct.body.error, direct.body.message]).toEqual([400, "invalid", `day is between the executed day (${executedDay}) and today (${todayIs}).`]);
      }
      const ok = await propose(gcA, e.projectId, { day: todayIs });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      expect(ok.body.proposal.day).toBe(todayIs);
      expect((await withdraw(gcA, ok.body.proposal.id)).status).toBe(200);
    });

    it("return: it needs a reason of 1 to 500 characters, records no work day, and frees the job", async () => {
      const e = jobB;
      const p = await propose(gcB, e.projectId, { day: await today(w) });
      expect(p.status, JSON.stringify(p.body)).toBe(201);
      const id = p.body.proposal.id as string;
      const before = await workDays(e.agreementId);
      for (const over of [{ reason: undefined }, { reason: "   " }, { reason: "x".repeat(501) }, { reason: 5 }]) {
        const r = await decide(w.ownerA, id, { decision: "returned", ...over });
        expect([r.status, r.body.error], JSON.stringify(over)).toEqual([400, "invalid"]);
      }
      const k = key("wdd");
      const ok = await decide(w.ownerA, id, { idempotencyKey: k, decision: "returned", reason: "Not the day we agreed." });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(ok.body.proposal).toMatchObject({ status: "returned", reason: "Not the day we agreed.", workDayId: null, decidedBy: w.ownerA.userId });
      expect(await workDays(e.agreementId)).toBe(before);
      const rep = await decide(w.ownerA, id, { idempotencyKey: k, decision: "returned", reason: "Not the day we agreed." });
      expect([rep.status, rep.body.replayed]).toEqual([200, true]);
      expect((await decide(w.ownerA, id, { decision: "returned", reason: "Again." })).status).toBe(409);
      expect((await decide(w.ownerA, id)).status).toBe(409);
      expect((await withdraw(gcB, id)).status).toBe(409);
      const next = await propose(gcB, e.projectId);
      expect(next.status).toBe(201);
      expect((await withdraw(gcB, next.body.proposal.id)).status).toBe(200);
    });

    it("who reads a job's proposals: the count-rule General contractor, Owner, Admin, Project manager and Sales; not Crew, not another General contractor", async () => {
      const pid = jobA.projectId;
      for (const [name, m, status] of [["gcA", gcA, 200], ["Owner", w.ownerA, 200], ["Admin", admin, 200], ["Project manager", pm, 200], ["Sales", salesOther, 200], ["Sales with a grant", salesGrant, 200], ["Crew", w.crewA, 403], ["gcB on gcA's job", gcB, 403], ["gcPay", gcPay, 403]] as const) {
        const r = await w.request(m, "GET", wdp(pid));
        expect([name, r.status], name).toEqual([name, status]);
        if (status === 200) noMoney(r.body);
      }
      expect((await w.request(null, "GET", wdp(pid))).status).toBe(401);
    });

    it("a proposal shows in the job's history by its own word: for the Owner, and for the proposer as his own act (never as \"Record\")", async () => {
      const p = await propose(gcA, jobA.projectId, { note: "Synthetic: a history entry." });
      expect(p.status, JSON.stringify(p.body)).toBe(201);
      expect((await withdraw(gcA, p.body.proposal.id)).status).toBe(200);
      for (const [name, m] of [["Owner", w.ownerA], ["proposer", gcA]] as const) {
        const h = await w.request(m, "GET", url(jobA.projectId, "history"));
        expect(h.status, name).toBe(200);
        const mine = (h.body.history as { record: string; kind: string; action: string }[]).filter((r) => r.record === "Work day proposal");
        expect(mine.map((r) => [r.kind, r.action]), name).toEqual(expect.arrayContaining([["Field", "added"], ["Field", "changed"]]));
        expect((h.body.history as { record: string }[]).filter((r) => r.record === "Record"), name).toEqual([]);
      }
    });

    it("the read follows project.read: when the Owner stores Pipeline none for Sales they read no proposals (403), as they read no job; the defaults stay 200", async () => {
      const pid = jobA.projectId;
      const sales = [salesOther, salesGrant];
      for (const m of [pm, gcA, w.ownerA, ...sales]) expect((await w.request(m, "GET", wdp(pid))).status).toBe(200);
      // the Owner stores a role level (the store has "none", "read" and "full" for a role; a person's own entry can only add or remove)
      // Sales hold project.read as a role default; the stored "read" afterwards gives back exactly that (Sales' own Pipeline cell reads None, so no stored level can be removed)
      const store = async (l: string) => expect((await w.request(w.ownerA, "POST", "/api/permissions/roles", { role: "estimator", area: "pipeline", level: l })).status).toBe(201);
      await store("none");
      try {
        for (const m of sales) {
          const r = await w.request(m, "GET", wdp(pid));
          expect([r.status, r.body.error]).toEqual([403, "forbidden"]);
        }
        for (const m of [pm, gcA, w.ownerA]) expect((await w.request(m, "GET", wdp(pid))).status).toBe(200);
      } finally {
        await store("read");
      }
      for (const m of sales) expect((await w.request(m, "GET", wdp(pid))).status).toBe(200);
    });

    it("a notice goes to each Owner and Admin, never the proposer, with the job number and no amount; a replay adds none", async () => {
      const kindCount = async () => count("select count(*) as n from notification where kind = 'workday_proposed'");
      const before = await kindCount();
      const k = key("wdp");
      const p = await propose(gcA, jobA.projectId, { idempotencyKey: k });
      expect(p.status, JSON.stringify(p.body)).toBe(201);
      const rows = (await w.pool.query<{ user_id: string; payload: Record<string, unknown> }>(
        "select m.user_id, n.payload from notification n join membership m on m.id = n.membership_id where n.kind = 'workday_proposed' and n.subject_id = $1 order by m.user_id", [p.body.proposal.id])).rows;
      expect(rows.map((r) => r.user_id).sort()).toEqual([w.ownerA.userId, admin.userId].sort());
      for (const r of rows) {
        expect(r.payload).toMatchObject({ projectId: jobA.projectId, day: await today(w) });
        noMoney(r.payload);
      }
      expect(await kindCount()).toBe(before + 2);
      expect((await propose(gcA, jobA.projectId, { idempotencyKey: k })).status).toBe(200);
      expect((await propose(gcA, jobA.projectId)).status).toBe(409);
      expect(await kindCount()).toBe(before + 2);
      const bell = await w.request(w.ownerA, "GET", "/api/notifications");
      const item = bell.body.items.find((i: { kind: string }) => i.kind === "workday_proposed");
      expect(item.text).toBe(`A work day was proposed for ${item.where}.`);
      for (const m of [pm, salesOther, gcA, w.crewA]) {
        const b = await w.request(m, "GET", "/api/notifications");
        expect(b.body.items.filter((i: { kind: string }) => i.kind === "workday_proposed")).toEqual([]);
      }
      expect((await withdraw(gcA, p.body.proposal.id)).status).toBe(200);
    });

    it("another company's Owner and General contractor reach nothing: 404 where the job or proposal is looked up, 403 where the role answers first, and nothing is written", async () => {
      const p = await propose(gcA, jobA.projectId);
      const id = p.body.proposal.id as string;
      const before = await proposals(jobA.projectId);
      const gcOther = await w.addMember(w.companyB, "general_contractor", "gc-company-b@company-b.test");
      // [who, route, status]: the Owner's role answers first on propose and withdraw (the General contractor's), the General contractor's on the decision (the Owner's)
      const cases: [string, Member, (m: Member) => ReturnType<typeof propose>, number][] = [
        ["Owner B: GET list", w.ownerB, (m) => w.request(m, "GET", wdp(jobA.projectId)), 404],
        ["Owner B: POST propose", w.ownerB, (m) => propose(m, jobA.projectId), 403],
        ["Owner B: POST withdraw", w.ownerB, (m) => withdraw(m, id), 403],
        ["Owner B: POST decision", w.ownerB, (m) => decide(m, id), 404],
        ["GC B: GET list", gcOther, (m) => w.request(m, "GET", wdp(jobA.projectId)), 404],
        ["GC B: POST propose on company A's job", gcOther, (m) => propose(m, jobA.projectId), 404],
        ["GC B: POST withdraw", gcOther, (m) => withdraw(m, id), 404],
        ["GC B: POST decision", gcOther, (m) => decide(m, id), 403],
      ];
      for (const [name, m, run, status] of cases) {
        const r = await run(m);
        expect([name, r.status, r.body.error], name).toEqual([name, status, status === 404 ? "not_found" : "forbidden"]);
        expect(JSON.stringify(r.body), name).not.toContain(jobA.projectId);
      }
      expect(await proposals(jobA.projectId)).toBe(before);
      expect((await w.pool.query("select status from work_day_proposal where id = $1", [id])).rows[0].status).toBe("open");
      expect((await withdraw(gcA, id)).status).toBe(200);
      // company B keeps one General contractor for the count-rule test below: this one's membership ends
      await w.pool.query("update membership set revoked_at = now() where id = $1", [gcOther.membershipId]);
    });
  });

  // ---------- migration 104: the database guards, and the one-General-contractor count, in a company of its own ----------

  // Company C holds one General contractor first, then two, so the count rule is proved at both counts without touching company A or B. Its job
  // has an executed agreement and a first work order written straight into the tables (the owner's pool, triggers set aside for the seed only:
  // the same test-only tool backdateExecution uses); every guard under test then runs as rooftec_app, through the signed tenant context.
  describe("migration 104: crew_member_guard and work_order_acceptance_guard, and the sole General contractor's proposal", () => {
    let C: string;
    let ownerC: Member;
    let gc1: Member;
    let gc2: Member;
    let pmC: Member;
    let salesC: Member;
    let crewC: Member;
    let pid: string;
    let versionId: string;
    let gc1Record: string;
    let crewRecord: string;
    let strangerRecord: string; // a record linked to nobody
    const sha = "a".repeat(64);
    const inC = <T>(m: Member, fn: (c: import("pg").PoolClient) => Promise<T>) => withTenant(w.requests, { companyId: C, userId: m.userId }, fn);
    const tryIn = (m: Member, sql: string, params: unknown[]) => inC(m, (c) => attemptWithMessage(c, sql, params));
    const crewSql = "insert into crew_member (company_id, display_name, user_id, idempotency_key, request_sha256) values ($1, $2, $3, $4, $5) returning id";
    const crewParams = (name: string, userId: string | null) => [C, name, userId, `crew-${randomUUID()}`, sha];
    const addRecord = (name: string, userId: string | null) => inC(ownerC, async (c) => (await c.query<{ id: string }>(crewSql, crewParams(name, userId))).rows[0]!.id);
    const relink = (m: Member, recordId: string, userId: string | null) => tryIn(m, "update crew_member set user_id = $2 where id = $1", [recordId, userId]);
    const decisionSql = `insert into work_order_acceptance (company_id, work_order_version_id, crew_member_id, decision, typed_name, on_behalf, idempotency_key, request_sha256)
                         values ($1, $2, $3, 'accepted', 'Synthetic Decider', $4, $5, $6)`;
    const decide = (m: Member, recordId: string, onBehalf = false) => tryIn(m, decisionSql, [C, versionId, recordId, onBehalf, `dec-${randomUUID()}`, sha]);
    const OWN_ONLY = /^42501: a crew member decides only for themselves, on a job they are assigned to$/;
    const ROSTER_ONLY = /^42501: only an active Owner\/Admin keeps the crew roster(; a General contractor changes a rate override only)?$/;
    const LINK_REFUSED = /^23514: a crew member links only to an active Crew/; // 104 widens the end of this sentence, not the refusal
    const gcCount = async () => count("select count(*) as n from membership where company_id = $1 and role = 'general_contractor' and revoked_at is null", [C]);
    const wdp = (id: string) => `/api/projects/${id}/work-day-proposals`;

    beforeAll(async () => {
      C = (await w.pool.query<{ id: string }>("insert into company (name) values ('Company C Roofing') returning id")).rows[0]!.id;
      ownerC = await w.addMember(C, "owner_admin", "owner-c@company-c.test");
      gc1 = await w.addMember(C, "general_contractor", "gc-1@company-c.test");
      pmC = await w.addMember(C, "project_manager", "pm@company-c.test");
      salesC = await w.addMember(C, "estimator", "sales@company-c.test");
      crewC = await w.addMember(C, "crew", "crew@company-c.test");
      pid = (await newProject(w, ownerC, "3 Synthetic Company C Way")).projectId;
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        await c.query("set local session_replication_role = replica");
        const a = await c.query<{ id: string }>(
          `insert into agreement (company_id, project_id, option_id, version_id, version_number, quote_document_sha256, rules_pack_version, rules_pack_sha256, rules_pack_counsel,
                                  time_zone, paper_of_record, contract_sha256, notice_sha256, idempotency_key, request_sha256, state, approved_by, created_xact,
                                  executed_at, executed_by, executed_xact, execution_key, acceptance_evidence_id)
           values ($1, $2, gen_random_uuid(), gen_random_uuid(), 1, $3, 'synthetic', $3, 'signed', 'America/Chicago', 'rooftec_pdf', $3, $3, 'syn-agreement-key', $3,
                   'executed', $4, 0, now(), $4, 0, 'syn-execution-key', gen_random_uuid())
           returning id`,
          [C, pid, sha, ownerC.userId],
        );
        const v = await c.query<{ id: string }>(
          `insert into work_order_version (company_id, project_id, agreement_id, number, contract_version_id, schema, content_json, content_sha256, idempotency_key, request_sha256, created_by, created_xact)
           values ($1, $2, $3, 1, gen_random_uuid(), 'rooftec.work-order/1', '{}', encode(sha256(convert_to('{}', 'UTF8')), 'hex'), 'syn-work-order-key', $4, $5, 0)
           returning id`,
          [C, pid, a.rows[0]!.id, sha, ownerC.userId],
        );
        versionId = v.rows[0]!.id;
        await c.query("commit");
      } catch (error) {
        await c.query("rollback");
        throw error;
      } finally {
        c.release();
      }
      strangerRecord = await addRecord("Synthetic Stranger", null);
      crewRecord = await addRecord("Synthetic Crew C", crewC.userId); // a Crew link was always allowed
    }, 120_000);

    it("(a) the Owner links a crew record to a General contractor's login (104) and to a Crew login; a Project manager, Sales or another company's login is still refused, on insert and on relink", async () => {
      gc1Record = await addRecord("Synthetic GC One", gc1.userId);
      expect(await count("select count(*) as n from crew_member where company_id = $1 and user_id = $2", [C, gc1.userId])).toBe(1);
      for (const [name, userId] of [["Project manager", pmC.userId], ["Sales", salesC.userId], ["another company's Owner", w.ownerB.userId], ["a user with no login here", randomUUID()]] as const) {
        expect(await tryIn(ownerC, crewSql, crewParams(`Synthetic ${name}`, userId)), `insert: ${name}`).toMatch(userId.length === 36 && name === "a user with no login here" ? /^23503|^23514/ : LINK_REFUSED);
        expect(await relink(ownerC, strangerRecord, userId), `relink: ${name}`).toMatch(name === "a user with no login here" ? /^23503|^23514/ : LINK_REFUSED);
      }
      // a General contractor whose membership is revoked is no longer a login to link to
      const gone = await w.addMember(C, "general_contractor", "gc-gone@company-c.test");
      await w.pool.query("update membership set revoked_at = now() where id = $1", [gone.membershipId]);
      expect(await tryIn(ownerC, crewSql, crewParams("Synthetic Revoked", gone.userId))).toMatch(LINK_REFUSED);
      expect(await gcCount()).toBe(1);
    });

    it("(b) a General contractor may not keep the roster: he is refused when he links a crew record (to anyone, himself included) and when he relinks one", async () => {
      expect(await tryIn(gc1, crewSql, crewParams("Synthetic GC Made", gc1.userId))).toMatch(ROSTER_ONLY);
      expect(await tryIn(gc1, crewSql, crewParams("Synthetic GC Made Other", crewC.userId))).toMatch(ROSTER_ONLY);
      expect(await tryIn(gc1, crewSql, crewParams("Synthetic GC Unlinked", null))).toMatch(ROSTER_ONLY);
      expect(await relink(gc1, strangerRecord, gc1.userId)).toMatch(ROSTER_ONLY);
      expect(await relink(gc1, crewRecord, gc1.userId)).toMatch(ROSTER_ONLY);
      expect(await relink(gc1, crewRecord, null)).toMatch(ROSTER_ONLY);
      expect(await tryIn(gc1, "update crew_member set display_name = 'Renamed' where id = $1", [crewRecord])).toMatch(ROSTER_ONLY);
      // 037 (not 104): a General contractor may change a record's rate override and nothing else, so the link above stays out of his reach
      expect(await tryIn(gc1, "update crew_member set rate_override_cents = 4500 where id = $1", [crewRecord])).toBe("no error");
      for (const [name, m] of [["Project manager", pmC], ["Sales", salesC], ["Crew", crewC]] as const) expect(await relink(m, strangerRecord, m.userId), name).toMatch(ROSTER_ONLY);
      expect((await w.pool.query("select user_id from crew_member where id = $1", [strangerRecord])).rows[0].user_id).toBeNull();
      expect((await w.pool.query("select user_id from crew_member where id = $1", [crewRecord])).rows[0].user_id).toBe(crewC.userId);
    });

    it("(e) one General contractor in the company: he decides his own work order on a job not assigned to him; he still decides for no one else, and never on behalf", async () => {
      expect(await gcCount()).toBe(1);
      expect(await count("select count(*) as n from project_gc_assignment where company_id = $1", [C])).toBe(0);
      expect(await decide(gc1, gc1Record)).toBe("no error");
      // for another member's record, a record of nobody, or on behalf: refused, and each by its own guard
      for (const [name, record] of [["Crew's record", crewRecord], ["a record linked to nobody", strangerRecord]] as const) expect(await decide(gc1, record), name).toMatch(OWN_ONLY);
      expect(await decide(gc1, gc1Record, true)).toMatch(/^42501: only an active Owner\/Admin records a decision on behalf/);
      expect(await decide(gc1, crewRecord, true)).toMatch(/^42501: only an active Owner\/Admin records a decision on behalf/);
      // the Project manager and Sales are not asked about the job: the role comes first
      for (const m of [pmC, salesC]) expect(await decide(m, gc1Record)).toMatch(/^42501: only an active Crew or General contractor login decides for itself|^42501: only an active Crew login decides for itself/);
      // the Owner on behalf, and Crew without an assignment, are as before 104
      expect(await decide(ownerC, crewRecord, true)).toBe("no error");
      expect(await decide(crewC, crewRecord)).toMatch(OWN_ONLY);
      expect(await count("select count(*) as n from work_order_acceptance where company_id = $1", [C])).toBe(0); // every attempt was rolled back
    });

    it("the one-General-contractor count for a proposal: the sole General contractor proposes a work day on a job not assigned to him (201), and the Owner is told", async () => {
      expect(await gcCount()).toBe(1);
      const day = await today(w);
      const r = await w.request(gc1, "POST", wdp(pid), { idempotencyKey: key("wdp"), day, note: "Synthetic: tear-off finished." });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.proposal).toMatchObject({ projectId: pid, day, status: "open", proposedBy: gc1.userId });
      expect(await count("select count(*) as n from notification n join membership m on m.id = n.membership_id where n.kind = 'workday_proposed' and n.subject_id = $1 and m.user_id = $2", [r.body.proposal.id, ownerC.userId])).toBe(1);
      expect((await w.request(gc1, "POST", `/api/work-day-proposals/${r.body.proposal.id}/withdraw`, { idempotencyKey: key("wdw") })).status).toBe(200);
    });

    it("(d) two General contractors: the one not assigned to the job is refused by the database, the assigned one decides, and ending the assignment ends the right", async () => {
      gc2 = await w.addMember(C, "general_contractor", "gc-2@company-c.test");
      const gc2Record = await addRecord("Synthetic GC Two", gc2.userId);
      expect(await gcCount()).toBe(2);
      // nobody is assigned: both are refused, though each decides for his own record
      expect(await decide(gc1, gc1Record)).toMatch(OWN_ONLY);
      expect(await decide(gc2, gc2Record)).toMatch(OWN_ONLY);
      // gc1 is assigned: he decides; gc2, assigned to nothing, is still refused
      const assign1 = await w.request(ownerC, "POST", `/api/projects/${pid}/gc-assignment`, { membershipId: gc1.membershipId });
      expect(assign1.status, JSON.stringify(assign1.body)).toBe(201);
      expect(await decide(gc1, gc1Record)).toBe("no error");
      expect(await decide(gc2, gc2Record)).toMatch(OWN_ONLY);
      // (c) with the job assigned to him, only the record's own login test is left to refuse another member's record
      for (const [name, record] of [["gc2's record", gc2Record], ["Crew's record", crewRecord], ["a record linked to nobody", strangerRecord]] as const) expect(await decide(gc1, record), name).toMatch(OWN_ONLY);
      expect(await decide(gc1, gc1Record, true)).toMatch(/^42501: only an active Owner\/Admin records a decision on behalf/);
      // the assignment moves to gc2
      expect((await w.request(ownerC, "POST", `/api/projects/${pid}/gc-assignment`, { membershipId: gc2.membershipId })).status).toBe(201);
      expect(await decide(gc2, gc2Record)).toBe("no error");
      expect(await decide(gc1, gc1Record)).toMatch(OWN_ONLY);
      // and ends
      expect((await w.request(ownerC, "POST", `/api/projects/${pid}/gc-assignment`, { membershipId: null })).status).toBe(200);
      expect(await decide(gc2, gc2Record)).toMatch(OWN_ONLY);
      // Crew is unchanged: with an open assignment on the job, it decides for its own record
      await w.pool.query("insert into crew_assignment (company_id, project_id, user_id, assigned_by) values ($1, $2, $3, $4)", [C, pid, crewC.userId, ownerC.userId]);
      expect(await decide(crewC, crewRecord)).toBe("no error");
      expect(await decide(crewC, gc1Record)).toMatch(OWN_ONLY);
      expect(await count("select count(*) as n from work_order_acceptance where company_id = $1", [C])).toBe(0);
    });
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
