import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, type World } from "./helpers";
import { counts, executedAt, invoice, ledger, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { recordManualInbound } from "../../server/payment-inbound";
import { manualPaymentFromData } from "@rooftec/domain";

// T14 stage 3 (O6): concurrency over HTTP, plan section 10 t14-concurrency. Each test fires 8 requests at once.
// Contract $10,000.00 split 3000.00 / 3000.00 / 4000.00. Synthetic values only.

const SPLIT = { deposit: "3000.00", progress: "3000.00", final: "4000.00" };
const N = 8;
const all = <T>(make: (i: number) => Promise<T>) => Promise.all(Array.from({ length: N }, (_, i) => make(i)));
const sum = async (w: World, sql: string, id: string) => (await w.pool.query<{ n: string }>(sql, [id])).rows[0]!.n;

describe.skipIf(!hasDatabase)("T14 concurrency over HTTP", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14conc");
  });
  afterAll(async () => w?.close());

  async function fresh() {
    const e = await executedAt(w, "10000.00");
    const s = await postSchedule(w, e.agreementId, SPLIT);
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    return e;
  }

  it("1. 8 identical posts (one key): one 201, seven 200 replayed; one payment, one receipt, one delivery", async () => {
    const e = await fresh();
    const body = settled("3000.00", "deposit", await today(w), { idempotencyKey: key("c1") });
    const rs = await all(() => pay(w, e.agreementId, body));
    expect(rs.map((r) => r.status), JSON.stringify(rs.map((r) => r.body))).toSatisfy((s: number[]) => s.every((x) => x === 200 || x === 201));
    expect(rs.filter((r) => r.status === 201)).toHaveLength(1);
    expect(rs.filter((r) => r.status === 200 && r.body.replayed === true)).toHaveLength(N - 1);
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1, moneyDeliveries: 1 });
  });

  it("2. 8 refunds of 500.00 against a settled 3000.00: exactly 6 succeed, 2 exceed the settled amount", async () => {
    const e = await fresh();
    const day = await today(w);
    const dep = await pay(w, e.agreementId, settled("3000.00", "deposit", day));
    expect(dep.status, JSON.stringify(dep.body)).toBe(201);
    const rs = await all(() => pay(w, e.agreementId, { kind: "refund", amount: "500.00", relatesTo: dep.body.payment.id, payerType: "homeowner", occurredOn: day }));
    const bodies = JSON.stringify(rs.map((r) => [r.status, r.body.error]));
    expect(rs.filter((r) => r.status === 201), bodies).toHaveLength(6);
    const refused = rs.filter((r) => r.status === 409);
    expect(refused, bodies).toHaveLength(2);
    for (const r of refused) expect(r.body.error).toBe("exceeds_settled");
    expect(await sum(w, "select coalesce(sum(amount_cents), 0)::text as n from payment_event where agreement_id = $1 and kind = 'refund'", e.agreementId)).toBe("300000");
    expect(await sum(w, "select count(*)::text as n from inbound_event where agreement_id = $1 and payload_canonical like '%\"kind\":\"refund\"%'", e.agreementId)).toBe("6");
    expect((await ledger(w, e.projectId)).body.summary.collected).toBe("0.00");
  });

  it("3. 8 invoices for the deposit (different keys): one 201, seven warn (payment.second_invoice, gates 2)", async () => {
    const e = await fresh();
    const rs = await all(() => invoice(w, e.agreementId, "deposit"));
    const bodies = JSON.stringify(rs.map((r) => [r.status, r.body.error]));
    expect(rs.filter((r) => r.status === 201), bodies).toHaveLength(1);
    const refused = rs.filter((r) => r.status === 409);
    expect(refused, bodies).toHaveLength(N - 1);
    for (const r of refused) expect([r.body.error, r.body.warnings.map((x: { key: string }) => x.key)]).toEqual(["acknowledge_required", ["payment.second_invoice"]]);
    expect((await counts(w, e.agreementId)).invoices).toBe(1);
  });

  it("4. 8 credit memos of 500.00 against a 3000.00 invoice: exactly 6 succeed, 2 exceed the amount due", async () => {
    const e = await fresh();
    const inv = await invoice(w, e.agreementId, "deposit");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const rs = await all(() => w.request(w.ownerA, "POST", `/api/payment-documents/${inv.body.document.id}/credit-memos`, { idempotencyKey: key("cm"), amount: "500.00", reason: "Goodwill adjustment" }));
    const bodies = JSON.stringify(rs.map((r) => [r.status, r.body.error]));
    expect(rs.filter((r) => r.status === 201), bodies).toHaveLength(6);
    const refused = rs.filter((r) => r.status === 409);
    expect(refused, bodies).toHaveLength(2);
    for (const r of refused) expect(r.body.error).toBe("exceeds_due");
    expect(await sum(w, "select coalesce(sum(amount_cents), 0)::text as n from payment_document where agreement_id = $1 and kind = 'credit_memo'", e.agreementId)).toBe("300000");
  });

  it("5. 8 concurrent applies of one recorded manual payment: all 200, one not replayed; one payment, one receipt", async () => {
    const e = await fresh();
    const input = manualPaymentFromData({ kind: "settled", amount: "3000.00", installment: "deposit", payerType: "homeowner", occurredOn: await today(w), tender: "Check 1042" });
    const rec = await asMember(w, w.ownerA, (c) => recordManualInbound(c, e.agreementId, key("c5"), input));
    const rs = await all(() => w.request(w.ownerA, "POST", `/api/inbound-events/${rec.inboundId}/apply`, {}));
    const bodies = JSON.stringify(rs.map((r) => [r.status, r.body]));
    for (const r of rs) expect(r.status, bodies).toBe(200);
    expect(rs.filter((r) => r.body.status === "applied" && r.body.replayed === false), bodies).toHaveLength(1);
    expect(rs.filter((r) => r.body.replayed === true)).toHaveLength(N - 1);
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1 });
  });
});
