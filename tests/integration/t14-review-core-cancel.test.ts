import { manualPaymentFromData } from "@rooftec/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { counts, executedAt, ledger, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { resumePayments } from "../../server/payments";

// T14 review F1: a payment received while the agreement was executed still applies after the agreement is cancelled.
// Contract $10,000.00 split 3000.00 / 3000.00 / 4000.00. Synthetic values only.

const SPLIT = { deposit: "3000.00", progress: "3000.00", final: "4000.00" };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe.skipIf(!hasDatabase)("T14 review: payments received before a cancellation", () => {
  let stopped: World;
  let plain: World;

  beforeAll(async () => {
    stopped = await paymentApiWorld("t14cca", { paymentSeams: { stopAfter: "received" } });
    plain = await paymentApiWorld("t14ccb");
  }, 120_000);
  afterAll(async () => {
    await Promise.all([stopped?.close(), plain?.close()]);
  });

  async function fresh(w: World) {
    const e = await executedAt(w, "10000.00");
    const s = await postSchedule(w, e.agreementId, SPLIT);
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    return e;
  }

  async function cancel(w: World, projectId: string, agreementId: string) {
    const a = await agreementOf(w, projectId);
    return w.request(w.ownerA, "POST", `/api/agreements/${agreementId}/cancellation`, {
      customerSentAt: new Date(Date.now() - 600_000).toISOString(),
      receivedAt: new Date(Date.now() - 300_000).toISOString(),
      method: "hand_delivery",
      revision: a.agreement.revision,
    });
  }

  async function payCount(w: World, agreementId: string) {
    return Number((await w.pool.query("select count(*) as n from payment_event where agreement_id = $1", [agreementId])).rows[0].n);
  }

  it("1. settled received, then cancelled: the resumer applies it once; (b) a refund of it applies", async () => {
    const w = stopped;
    const e = await fresh(w);
    const day = await today(w);
    const got = await pay(w, e.agreementId, settled("3000.00", "deposit", day));
    expect(got.status, JSON.stringify(got.body)).toBe(202);
    const inboundId = got.body.inboundId as string;
    const c = await cancel(w, e.projectId, e.agreementId);
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    expect(c.body.agreement.state).toBe("cancelled");

    const r = await resumePayments(w.pool, w.requests);
    expect(r.applied).toBeGreaterThanOrEqual(1);
    const page = await ledger(w, e.projectId);
    expect(page.body.summary.collected).toBe("3000.00");
    expect(page.body.waiting).toEqual([]);
    expect(page.body.events).toHaveLength(1);
    expect(page.body.refund.owed.known).toBe(false);
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1, moneyDeliveries: 0 });

    await resumePayments(w.pool, w.requests);
    const again = await w.request(w.ownerA, "POST", `/api/inbound-events/${inboundId}/apply`, {});
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body).toMatchObject({ status: "applied", replayed: true });
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1, moneyDeliveries: 0 });

    const refund = await pay(w, e.agreementId, { kind: "refund", amount: "3000.00", relatesTo: inboundId, payerType: "homeowner", occurredOn: day });
    expect(refund.status, JSON.stringify(refund.body)).toBe(202);
    await resumePayments(w.pool, w.requests);
    const after = await ledger(w, e.projectId);
    expect(after.body.summary.collected).toBe("0.00");
    expect(after.body.waiting).toEqual([]);
    expect(await payCount(w, e.agreementId)).toBe(2);
  });

  it("2. a pending row recorded while executed applies after the cancellation", async () => {
    const w = stopped;
    const e = await fresh(w);
    const got = await pay(w, e.agreementId, { kind: "pending", amount: "3000.00", installment: "deposit", payerType: "homeowner", occurredOn: await today(w), tender: "Check 1043" });
    expect(got.status, JSON.stringify(got.body)).toBe(202);
    expect((await cancel(w, e.projectId, e.agreementId)).status).toBe(200);
    await resumePayments(w.pool, w.requests);
    const page = await ledger(w, e.projectId);
    expect(page.body.summary.pending).toBe("3000.00");
    expect(page.body.summary.collected).toBe("0.00");
    expect(page.body.waiting).toEqual([]);
    expect(await payCount(w, e.agreementId)).toBe(1);
  });

  it("3. received_while_executed is set by the guard, never by the client", async () => {
    const w = plain;
    const e = await fresh(w);
    const day = await today(w);
    const ins = (c: pg.PoolClient, payload: string, flag: boolean) =>
      c.query<{ id: string; r: boolean }>(
        `insert into inbound_event (company_id, project_id, agreement_id, source, event_id, payload_canonical, payload_sha256, capability_mode, received_by, received_xact, received_while_executed)
         select a.company_id, $2::uuid, a.id, 'manual', $3, $4, encode(sha256(convert_to($4, 'UTF8')), 'hex'), 'manual', app_user_id(), 0, $5 from agreement a where a.id = $1
         returning id, received_while_executed as r`,
        [e.agreementId, e.projectId, key("evt").replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!), payload, flag],
      );
    const payload = (kind: string, extra: Record<string, unknown>) =>
      JSON.stringify({ kind, amount: { $n: "1000" }, installment: null, relatesTo: null, payerType: "homeowner", occurredOn: day, payerContactId: null, tender: "Check 1044", reference: null, ...extra });
    const first = await asMember(w, w.ownerA, async (c) => (await ins(c, payload("settled", { installment: "deposit" }), false)).rows[0]!);
    expect(first.r).toBe(true);
    const dep = await pay(w, e.agreementId, settled("3000.00", "deposit", day));
    expect(dep.status, JSON.stringify(dep.body)).toBe(201);
    expect((await cancel(w, e.projectId, e.agreementId)).status).toBe(200);
    const refund = await asMember(w, w.ownerA, async (c) => (await ins(c, payload("refund", { relatesTo: dep.body.payment.id }), true)).rows[0]!);
    expect(refund.r).toBe(false);
  });

  it("4. race: a payment and a cancellation at once never lose the payment", async () => {
    const w = plain;
    const day = await today(w);
    const runs = await Promise.all(
      Array.from({ length: 6 }, async (_, i) => {
        const e = await fresh(w);
        const [p, c] = await Promise.all([
          pay(w, e.agreementId, settled("3000.00", "deposit", day)),
          sleep(i * 3).then(() => cancel(w, e.projectId, e.agreementId)),
        ]);
        return { e, p, c };
      }),
    );
    await resumePayments(w.pool, w.requests);
    for (const { e, p, c } of runs) {
      expect(c.status, JSON.stringify(c.body)).toBe(200);
      if (p.status !== 201 && p.status !== 202) continue;
      expect(await payCount(w, e.agreementId), JSON.stringify(p.body)).toBe(1);
      const page = await ledger(w, e.projectId);
      expect(page.body.summary.collected).toBe("3000.00");
      expect(page.body.waiting).toEqual([]);
    }
  }, 120_000);
});
