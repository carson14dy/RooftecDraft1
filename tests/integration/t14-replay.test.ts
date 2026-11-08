import { simulatedEventFromData } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, type World } from "./helpers";
import { counts, executedAt, ledger, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { recordSimulatedInbound } from "../../server/payment-inbound";

// T14 stage 3 (O6): replay and key reuse over HTTP, plan section 10 t14-replay. Contract $10,000.00 split
// 3000.00 / 3000.00 / 4000.00 unless a test says otherwise. Synthetic values only.

const SPLIT = { deposit: "3000.00", progress: "3000.00", final: "4000.00" };

describe.skipIf(!hasDatabase)("T14 replay over HTTP", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14replay", { paymentSeams: { simulatedProvider: true } });
  });
  afterAll(async () => w?.close());

  async function fresh(total = "10000.00", split: { deposit: string; progress: string; final: string } = SPLIT) {
    const e = await executedAt(w, total);
    const s = await postSchedule(w, e.agreementId, split);
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    return e;
  }
  const sim = (agreementId: string, body: Record<string, unknown>) => w.request(w.ownerA, "POST", "/api/simulated-provider/events", { agreementId, ...body });

  it("1. a manual key twice with the same body: 201 then 200 replayed; one of each row", async () => {
    const e = await fresh();
    const day = await today(w);
    const body = settled("3000.00", "deposit", day, { idempotencyKey: key("rp1") });
    const first = await pay(w, e.agreementId, body);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.replayed).toBe(false);
    const again = await pay(w, e.agreementId, body);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(again.body.payment.id).toBe(first.body.payment.id);
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1, moneyDeliveries: 1 });
  });

  it("2. the same key with a different amount: 409 key_reused, counts unchanged", async () => {
    const e = await fresh();
    const day = await today(w);
    const k = key("rp2");
    expect((await pay(w, e.agreementId, settled("3000.00", "deposit", day, { idempotencyKey: k }))).status).toBe(201);
    const before = await counts(w, e.agreementId);
    const other = await pay(w, e.agreementId, settled("2999.00", "deposit", day, { idempotencyKey: k }));
    expect(other.status, JSON.stringify(other.body)).toBe(409);
    expect(other.body.error).toBe("key_reused");
    expect(await counts(w, e.agreementId)).toEqual(before);
  });

  it("3. simulated: a duplicate changes nothing; the same event id with another amount needs reconciliation and never counts", async () => {
    const e = await fresh();
    const day = await today(w);
    const body = { eventId: "sim-evt-0001", kind: "settled", amount: "3000.00", installment: "deposit", payerType: "homeowner", occurredOn: day };
    const a = await sim(e.agreementId, body);
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    const dup = await sim(e.agreementId, body);
    expect(dup.status, JSON.stringify(dup.body)).toBe(200);
    expect(dup.body.status).toBe("duplicate");
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 0 });
    const changed = await sim(e.agreementId, { ...body, amount: "2999.00" });
    expect(changed.status, JSON.stringify(changed.body)).toBe(202);
    expect(changed.body.status).toBe("needs_reconciliation");
    expect(changed.body.conflictsWith).toBe(a.body.inboundId);
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 2, payments: 1, receipts: 0 });
    const withConflict = await w.pool.query("select id from inbound_event where agreement_id = $1 and conflicts_with_id is not null", [e.agreementId]);
    expect(withConflict.rowCount).toBe(1);
    const page = await ledger(w, e.projectId);
    expect(page.body.conflicts).toHaveLength(1);
    expect(page.body.summary.simulated).toBe("3000.00");
    expect(page.body.summary.collected).toBe("0.00");
  });

  it("4. out of order: a refund before its settle waits (related_event), then applies once", async () => {
    const e = await fresh();
    const day = await today(w);
    const settle = simulatedEventFromData({ eventId: "sim-evt-ooo-settle", kind: "settled", amount: "3000.00", installment: "deposit", payerType: "homeowner", occurredOn: day });
    const S = await asMember(w, w.ownerA, (c) => recordSimulatedInbound(c, e.agreementId, settle));
    expect(S.outcome).toBe("new");
    const refund = await sim(e.agreementId, { eventId: "sim-evt-ooo-refund", kind: "refund", amount: "500.00", relatesTo: S.inboundId, payerType: "homeowner", occurredOn: day });
    expect(refund.status, JSON.stringify(refund.body)).toBe(202);
    expect(refund.body.status).toBe("waiting");
    expect(refund.body.waitingFor).toBe("related_event");
    const mid = await ledger(w, e.projectId);
    expect(mid.body.waiting).toHaveLength(2);
    expect(mid.body.waiting.find((r: { inboundId: string }) => r.inboundId === refund.body.inboundId).reason).toBe("related_event");
    expect((await counts(w, e.agreementId)).payments).toBe(0);

    const applied = await w.request(w.ownerA, "POST", `/api/inbound-events/${S.inboundId}/apply`, {});
    expect(applied.status, JSON.stringify(applied.body)).toBe(200);
    expect(applied.body.status).toBe("applied");
    const after = await ledger(w, e.projectId);
    expect(after.body.waiting).toEqual([]);
    expect(after.body.events.map((x: { kind: string }) => x.kind).sort()).toEqual(["refund", "settled"]);
    expect(after.body.summary.simulated).toBe("2500.00");
    expect((await counts(w, e.agreementId)).payments).toBe(2);
    const twice = await w.request(w.ownerA, "POST", `/api/inbound-events/${S.inboundId}/apply`, {});
    expect(twice.status).toBe(200);
    expect(twice.body.replayed).toBe(true);
    expect((await counts(w, e.agreementId)).payments).toBe(2);
  });

  it("5. FX10-m2: a repeated progress payment (same key) is a replay; collected stays 6500.00", async () => {
    const e = await fresh("11200.00", { deposit: "3000.00", progress: "4000.00", final: "4200.00" });
    const day = await today(w);
    const dep = await pay(w, e.agreementId, settled("3000.00", "deposit", day));
    expect(dep.status, JSON.stringify(dep.body)).toBe(201);
    const k = key("rp5");
    const prog = settled("4000.00", "progress", day, { idempotencyKey: k });
    expect((await pay(w, e.agreementId, prog)).status).toBe(201);
    const refund = await pay(w, e.agreementId, { kind: "refund", amount: "500.00", relatesTo: dep.body.payment.id, payerType: "homeowner", occurredOn: day });
    expect(refund.status, JSON.stringify(refund.body)).toBe(201);
    const page = await ledger(w, e.projectId);
    expect(page.body.summary).toMatchObject({ collected: "6500.00", outstanding: "4700.00" });
    const again = await pay(w, e.agreementId, prog);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.replayed).toBe(true);
    const after = await ledger(w, e.projectId);
    expect(after.body.summary).toMatchObject({ collected: "6500.00", outstanding: "4700.00" });
    expect((await counts(w, e.agreementId)).payments).toBe(3);
  });
});
