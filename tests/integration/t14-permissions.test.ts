import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, keysOf, type Member, type World } from "./helpers";
import { counts, executedAt, invoice, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { key } from "./quote-helpers";

// T14 stage 3 (O8): the money routes against every role (plan section 10, t14-permissions). Crew and an Estimator are
// refused with 403 (FX02, B1.2, B1.3), no session is 401, and another company's ids answer 404 (B1.5). Nothing a
// refused request sends writes a row. Every value is synthetic.

const SPLIT = { deposit: "3000.00", progress: "3000.00", final: "4000.00" };

interface Probe {
  name: string;
  method: string;
  path: string;
  body?: unknown;
}

describe.skipIf(!hasDatabase)("T14 permissions: the money routes", () => {
  let w: World;
  let ea: ExecutedAt;
  let day: string;
  let paymentId: string;
  let receiptId: string;
  let invoiceId: string;
  let before: Awaited<ReturnType<typeof counts>>;

  beforeAll(async () => {
    w = await paymentApiWorld("t14perm", { paymentSeams: { simulatedProvider: true } });
    ea = await executedAt(w, "10000.00");
    // A15: Sales read an agreement and its deliveries only on a job they sold.
    await w.pool.query("update project set sold_by = $2 where id = $1", [ea.projectId, w.estimatorA.userId]);
    const s = await postSchedule(w, ea.agreementId, SPLIT);
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    day = await today(w);
    // A settled deposit: the payment's id is its inbound id, and it has a receipt and a draft receipt delivery.
    const p = await pay(w, ea.agreementId, settled("3000.00", "deposit", day));
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    paymentId = p.body.inboundId;
    receiptId = p.body.receipt.id;
    const inv = await invoice(w, ea.agreementId, "progress");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    invoiceId = inv.body.document.id;
    before = await counts(w, ea.agreementId);
  });
  afterAll(async () => w?.close());

  /** The nine money routes, each with a body a valid Owner/Admin could send. Built at call time (ids are known then). */
  const probes = (): Probe[] => [
    { name: "R1 payments ledger", method: "GET", path: `/api/projects/${ea.projectId}/payments` },
    {
      name: "R2 payment schedule",
      method: "POST",
      path: `/api/agreements/${ea.agreementId}/payment-schedules`,
      body: { idempotencyKey: key("p"), deposit: "3000.00", progress: "3000.00", final: "4000.00", dueUpon: { deposit: "a", progress: "b", final: "c" } },
    },
    { name: "R3 manual payment", method: "POST", path: `/api/agreements/${ea.agreementId}/payments`, body: { idempotencyKey: key("p"), ...settled("1.00", "progress", day) } },
    { name: "R4 apply inbound event", method: "POST", path: `/api/inbound-events/${paymentId}/apply`, body: {} },
    {
      name: "R5 simulated provider event",
      method: "POST",
      path: "/api/simulated-provider/events",
      body: { agreementId: ea.agreementId, eventId: "perm-evt-0001", kind: "settled", amount: "1.00", installment: "progress", payerType: "homeowner", occurredOn: day },
    },
    { name: "R6 invoice", method: "POST", path: `/api/agreements/${ea.agreementId}/invoices`, body: { idempotencyKey: key("p"), installment: "final" } },
    {
      name: "R7 credit memo",
      method: "POST",
      path: `/api/payment-documents/${invoiceId}/credit-memos`,
      body: { idempotencyKey: key("p"), amount: "1.00", reason: "Goodwill" },
    },
    { name: "R8 payment document PDF", method: "GET", path: `/api/payment-documents/${invoiceId}/pdf` },
    { name: "R9 work day", method: "POST", path: `/api/agreements/${ea.agreementId}/work-days`, body: { idempotencyKey: key("p"), day } },
  ];

  /** Sends every probe as one member and checks the status each time; a mismatch prints the route, the status and the body. */
  async function sweep(label: string, member: Member | null, expected: number) {
    for (const p of probes()) {
      const r = await w.request(member, p.method, p.path, p.body);
      expect(r.status, `${label} ${p.name} ${p.method} ${p.path} -> ${JSON.stringify(r.body)}`).toBe(expected);
    }
  }

  describe("the status of each route, by role", () => {
    it("Crew: every money route answers 403", async () => {
      await sweep("crew", w.crewA, 403);
    });

    it("Estimator: every money route answers 403", async () => {
      await sweep("estimator", w.estimatorA, 403);
    });

    it("Project manager and General contractor (A14): every money route answers 403, as for Sales", async () => {
      const pm = await w.addMember(w.companyA, "project_manager", "pm-t14@company-a.test");
      const gc = await w.addMember(w.companyA, "general_contractor", "gc-t14@company-a.test");
      await sweep("project manager", pm, 403);
      await sweep("general contractor", gc, 403);
    });

    it("no session: every money route answers 401", async () => {
      await sweep("no session", null, 401);
    });

    it("another company (Owner/Admin of company B): every money route answers 404", async () => {
      await sweep("company B", w.ownerB, 404);
    });

    it("refused requests wrote nothing: the counts are as before the sweeps", async () => {
      expect(await counts(w, ea.agreementId)).toEqual(before);
    });
  });

  describe("the Crew job view and the deliveries", () => {
    it("the crew job view carries no money keys", async () => {
      const assigned = await w.request(w.ownerA, "POST", `/api/projects/${ea.projectId}/crew`, { userId: w.crewA.userId });
      expect([200, 201]).toContain(assigned.status);
      const jobs = await w.request(w.crewA, "GET", "/api/crew/jobs");
      expect(jobs.status, JSON.stringify(jobs.body)).toBe(200);
      expect(jobs.body.map((j: { id: string }) => j.id)).toContain(ea.projectId);
      const moneyKeys = [...keysOf(jobs.body)].filter((k) => k.endsWith("_cents") || ["collected", "outstanding", "amount", "contract", "dueNow"].includes(k));
      expect(moneyKeys).toEqual([]);
    });

    it("money deliveries are hidden from the Estimator, and shown to Owner/Admin", async () => {
      const money = new Set(["invoice", "receipt", "payment_reminder"]);
      const owner = await w.request(w.ownerA, "GET", `/api/projects/${ea.projectId}/deliveries`);
      expect(owner.status, JSON.stringify(owner.body)).toBe(200);
      expect(owner.body.deliveries.some((d: { purpose: string }) => d.purpose === "receipt")).toBe(true);
      const est = await w.request(w.estimatorA, "GET", `/api/projects/${ea.projectId}/deliveries`);
      expect(est.status, JSON.stringify(est.body)).toBe(200);
      expect(est.body.deliveries.filter((d: { purpose: string }) => money.has(d.purpose))).toEqual([]);
      // The Estimator sees the other deliveries, exactly as Owner/Admin does without the money rows.
      const ownerNonMoney = owner.body.deliveries.filter((d: { purpose: string }) => !money.has(d.purpose));
      expect(est.body.deliveries).toEqual(ownerNonMoney);
    });

    it("the Agreement screen tells the Estimator there is no payment access", async () => {
      const est = await w.request(w.estimatorA, "GET", `/api/projects/${ea.projectId}/agreement`);
      expect(est.status, JSON.stringify(est.body)).toBe(200);
      expect(est.body.can.payment).toBe(false);
      expect(est.body.payments).toBeNull();
      // Owner/Admin does have it, so the Estimator's answer is not vacuous.
      const owner = await w.request(w.ownerA, "GET", `/api/projects/${ea.projectId}/agreement`);
      expect(owner.body.can.payment).toBe(true);
      expect(owner.body.payments).not.toBeNull();
    });
  });

  describe("grants do not open the money routes", () => {
    it("GET /api/me shows no payment access for the Estimator or Crew", async () => {
      const est = await w.request(w.estimatorA, "GET", "/api/me");
      const crew = await w.request(w.crewA, "GET", "/api/me");
      expect(est.status).toBe(200);
      expect(crew.status).toBe(200);
      for (const body of [est.body, crew.body]) expect(Object.keys(body).some((k) => /payment/i.test(k))).toBe(false);
      expect(est.body.role).toBe("estimator");
      expect(crew.body.role).toBe("crew");
    });

    it("after the Estimator is granted every grant, every money route still answers 403", async () => {
      const members = await w.request(w.ownerA, "GET", "/api/members");
      expect(members.status).toBe(200);
      const row = members.body.find((m: { user_id: string }) => m.user_id === w.estimatorA.userId);
      expect(row, "the Estimator's membership").toBeDefined();
      const patched = await w.request(w.ownerA, "PATCH", `/api/members/${row.id}`, {
        role: "estimator",
        readinessGrant: true,
        internalCostGrant: true,
        historyConfirmGrant: true,
        revision: row.revision,
      });
      expect(patched.status, JSON.stringify(patched.body)).toBe(200);
      const me = await w.request(w.estimatorA, "GET", "/api/me");
      expect(me.body).toMatchObject({ internalCostGrant: true, historyConfirmGrant: true, readinessGrant: true });
      await sweep("estimator with grants", w.estimatorA, 403);
      expect(await counts(w, ea.agreementId)).toEqual(before);
    });
  });
});
